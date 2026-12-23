import { Service, NgZone, OnDestroy, inject, signal } from '@angular/core';
import { ProducerService } from './producer.service';
import { IInstrument } from '../interfaces/instrument.interface';
import { IProducerSettings } from '../interfaces/producer-settings.interface';
import { MarketStatus } from '../types/market-status.type';

export const DEFAULT_PRODUCER_SETTINGS: IProducerSettings = {
  instrumentCount: 5,
  updatesPerBatch: 100,
  batchInterval: 500,
};

const NAMED_SYMBOLS = ['ALFA', 'BETA', 'GAMA', 'DELT', 'EPSI'];

interface IInstrumentAccumulator {
  symbol: string;
  lastPriceCents: number | null;
  bidCents: number | null;
  askCents: number | null;
  bidQty: number;
  askQty: number;
  cumQty: number;
  cumPriceCentsQty: number;
}

function symbolFor(index: number): string {
  return NAMED_SYMBOLS[index] ?? `INST${index + 1}`;
}

function createAccumulator(index: number): IInstrumentAccumulator {
  return {
    symbol: symbolFor(index),
    lastPriceCents: null,
    bidCents: null,
    askCents: null,
    bidQty: 0,
    askQty: 0,
    cumQty: 0,
    cumPriceCentsQty: 0,
  };
}

// Prices/VWAP are kept in integer cents throughout generation and accumulation;
// dollars only appear here, at the boundary where display data is produced.
function toInstrument(accumulator: IInstrumentAccumulator): IInstrument {
  const totalQty = accumulator.bidQty + accumulator.askQty;
  return {
    symbol: accumulator.symbol,
    lastPrice: accumulator.lastPriceCents !== null ? accumulator.lastPriceCents / 100 : null,
    spread:
      accumulator.bidCents !== null && accumulator.askCents !== null
        ? (accumulator.askCents - accumulator.bidCents) / 100
        : null,
    volume: accumulator.cumQty,
    vwap:
      accumulator.cumQty > 0 ? accumulator.cumPriceCentsQty / accumulator.cumQty / 100 : null,
    imbalance: totalQty > 0 ? (accumulator.bidQty - accumulator.askQty) / totalQty : null,
  };
}

const DEFAULT_ERROR_MESSAGE =
  'Could not start the market generator. Reload the page to try again.';

// Trades are folded into the totals as soon as each batch arrives, but the
// table is only refreshed at most this often.
const UI_REFRESH_INTERVAL_MS = 250;

@Service()
export class MarketDataService implements OnDestroy {
  private readonly producer = inject(ProducerService);
  private readonly ngZone = inject(NgZone);

  private readonly statusSignal = signal<MarketStatus>('loading');
  private readonly instrumentsSignal = signal<IInstrument[]>([]);
  private readonly settingsSignal = signal<IProducerSettings>(DEFAULT_PRODUCER_SETTINGS);
  private readonly errorMessageSignal = signal(DEFAULT_ERROR_MESSAGE);

  readonly status = this.statusSignal.asReadonly();
  readonly instruments = this.instrumentsSignal.asReadonly();
  readonly settings = this.settingsSignal.asReadonly();
  readonly errorMessage = this.errorMessageSignal.asReadonly();

  private accumulators: IInstrumentAccumulator[] = [];
  private timerId: ReturnType<typeof setInterval> | undefined;
  private publishTimeoutId: ReturnType<typeof setTimeout> | undefined;
  private lastPublishAt = 0;
  private hasLoadedOnce = false;
  private runId = 0;

  constructor() {
    void this.applySettings(DEFAULT_PRODUCER_SETTINGS);
  }

  ngOnDestroy(): void {
    this.stopTimer();
    this.cancelPendingPublish();
  }

  togglePause(): void {
    const current = this.statusSignal();
    if (current === 'running') {
      this.statusSignal.set('paused');
      this.stopTimer();
      this.publishNow(); // show the exact totals at the moment of pausing
    } else if (current === 'paused') {
      this.statusSignal.set('running');
      this.startTimer(this.runId);
    }
  }

  async applySettings(settings: IProducerSettings): Promise<void> {
    const runId = ++this.runId; // invalidates any in-flight tick() from a previous run
    this.stopTimer();
    this.cancelPendingPublish();
    this.lastPublishAt = 0;
    if (!this.hasLoadedOnce) {
      this.statusSignal.set('loading');
    }
    this.settingsSignal.set(settings);

    try {
      const seed = Date.now() & 0x7fffffff;
      await this.producer.init(settings.instrumentCount, seed);
      if (runId !== this.runId) {
        return; // superseded by a newer applySettings call
      }
      this.hasLoadedOnce = true;
      this.accumulators = Array.from({ length: settings.instrumentCount }, (_, index) =>
        createAccumulator(index),
      );
      this.instrumentsSignal.set(this.accumulators.map(toInstrument));
      this.statusSignal.set('running');
      this.startTimer(runId);
    } catch (error) {
      if (runId === this.runId) {
        const detail = error instanceof Error ? error.message : String(error);
        this.errorMessageSignal.set(`${DEFAULT_ERROR_MESSAGE} (${detail})`);
        this.statusSignal.set('error');
      }
    }
  }

  private startTimer(runId: number): void {
    this.stopTimer();
    // Outside the zone so each timer tick, worker message and promise hop
    // doesn't trigger its own app-wide change detection; only the signal
    // write in publishNow() refreshes the view.
    this.timerId = this.ngZone.runOutsideAngular(() =>
      setInterval(() => void this.tick(runId), this.settingsSignal().batchInterval),
    );
  }

  private stopTimer(): void {
    if (this.timerId !== undefined) {
      clearInterval(this.timerId);
      this.timerId = undefined;
    }
  }

  private async tick(runId: number): Promise<void> {
    const data = await this.producer.generateBatch(this.settingsSignal().updatesPerBatch);
    if (runId !== this.runId) {
      return; // a newer run started while this batch was in flight; discard it
    }
    for (let i = 0; i < data.length; i += 7) {
      const id = data[i];
      const accumulator = this.accumulators[id];
      if (!accumulator) {
        continue;
      }
      const priceCents = data[i + 1];
      const qty = data[i + 2];
      accumulator.lastPriceCents = priceCents;
      accumulator.bidCents = data[i + 3];
      accumulator.askCents = data[i + 4];
      accumulator.bidQty = data[i + 5];
      accumulator.askQty = data[i + 6];
      accumulator.cumQty += qty;
      accumulator.cumPriceCentsQty += priceCents * qty;
    }
    this.schedulePublish();
  }

  private schedulePublish(): void {
    if (this.publishTimeoutId !== undefined) {
      return;
    }
    const elapsed = performance.now() - this.lastPublishAt;
    const delay = Math.max(0, UI_REFRESH_INTERVAL_MS - elapsed);
    this.publishTimeoutId = this.ngZone.runOutsideAngular(() =>
      setTimeout(() => this.publishNow(), delay),
    );
  }

  private publishNow(): void {
    this.cancelPendingPublish();
    this.lastPublishAt = performance.now();
    this.instrumentsSignal.set(this.accumulators.map(toInstrument));
  }

  private cancelPendingPublish(): void {
    if (this.publishTimeoutId !== undefined) {
      clearTimeout(this.publishTimeoutId);
      this.publishTimeoutId = undefined;
    }
  }
}
