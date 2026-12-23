import { TestBed } from '@angular/core/testing';
import { batchOf, trade } from '../../testing/trade-fixtures';
import { IProducerSettings } from '../interfaces/producer-settings.interface';
import { DEFAULT_PRODUCER_SETTINGS, MarketDataService } from './market-data.service';
import { ProducerService } from './producer.service';

// The real ProducerService starts a Web Worker (and uses import.meta), neither of
// which exists under Jest. These tests inject a controllable fake instead.
jest.mock('./producer.service', () => ({ ProducerService: class ProducerService {} }));

interface IDeferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
}

function deferred<T>(): IDeferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

class FakeProducer {
  readonly initCalls: { instrumentCount: number; seed: number }[] = [];
  readonly batchSizes: number[] = [];
  nextInit: () => Promise<void> = () => Promise.resolve();
  nextBatch: (size: number) => Promise<Int32Array> = () => Promise.resolve(new Int32Array(0));

  init(instrumentCount: number, seed: number): Promise<void> {
    this.initCalls.push({ instrumentCount, seed });
    return this.nextInit();
  }

  generateBatch(size: number): Promise<Int32Array> {
    this.batchSizes.push(size);
    return this.nextBatch(size);
  }
}

// One trade of 10 units for the first instrument, returned on every request.
const TEN_UNIT_TRADE = batchOf(trade(0, 10000, 10, 9996, 10000, 500, 500));

function setup(producer = new FakeProducer()) {
  TestBed.configureTestingModule({
    providers: [{ provide: ProducerService, useValue: producer }],
  });
  const service = TestBed.inject(MarketDataService);
  return { service, producer };
}

// Lets already-resolved promises (the fake producer) settle without advancing time.
const flush = () => jest.advanceTimersByTimeAsync(0);
const advance = (ms: number) => jest.advanceTimersByTimeAsync(ms);

// Pausing publishes the exact totals immediately, so it is the way to read them
// without depending on the table's refresh throttle.
function totalVolume(service: MarketDataService, index = 0): number {
  service.togglePause();
  const volume = service.instruments()[index].volume;
  service.togglePause();
  return volume;
}

describe('MarketDataService', () => {
  beforeEach(() => jest.useFakeTimers());

  afterEach(() => {
    TestBed.resetTestingModule();
    jest.useRealTimers();
  });

  describe('starting up', () => {
    it('starts a run with the default settings and begins generating', async () => {
      const { service, producer } = setup();
      expect(service.status()).toBe('loading');

      await flush();

      expect(producer.initCalls).toHaveLength(1);
      expect(producer.initCalls[0].instrumentCount).toBe(
        DEFAULT_PRODUCER_SETTINGS.instrumentCount,
      );
      const { seed } = producer.initCalls[0];
      expect(Number.isInteger(seed)).toBe(true);
      expect(seed).toBeGreaterThanOrEqual(0);
      expect(seed).toBeLessThanOrEqual(0x7fffffff);
      expect(service.settings()).toEqual(DEFAULT_PRODUCER_SETTINGS);
      expect(service.status()).toBe('running');
    });

    it('shows unavailable values and zero volume before any data arrives', async () => {
      const { service } = setup();
      await flush();

      const instruments = service.instruments();
      expect(instruments.map((instrument) => instrument.symbol)).toEqual([
        'ALFA',
        'BETA',
        'GAMA',
        'DELT',
        'EPSI',
      ]);
      for (const instrument of instruments) {
        expect(instrument).toMatchObject({
          lastPrice: null,
          spread: null,
          volume: 0,
          vwap: null,
          imbalance: null,
        });
      }
    });

    it('requests a batch of the configured size on every configured interval', async () => {
      const { producer } = setup();
      await flush();

      await advance(499);
      expect(producer.batchSizes).toEqual([]);
      await advance(1);
      expect(producer.batchSizes).toEqual([100]);
      await advance(500);
      expect(producer.batchSizes).toEqual([100, 100]);
    });

    it('reports an initialization failure with its reason and recovers on the next Apply', async () => {
      const producer = new FakeProducer();
      producer.nextInit = () => Promise.reject(new Error('Failed to fetch producer.wasm: 404'));
      const { service } = setup(producer);
      await flush();

      expect(service.status()).toBe('error');
      expect(service.errorMessage()).toContain('Failed to fetch producer.wasm: 404');
      service.togglePause();
      expect(service.status()).toBe('error');

      producer.nextInit = () => Promise.resolve();
      await service.applySettings(DEFAULT_PRODUCER_SETTINGS);
      expect(service.status()).toBe('running');
    });

    it('reports a failure that is not an Error object', async () => {
      const producer = new FakeProducer();
      producer.nextInit = () => Promise.reject('worker crashed');
      const { service } = setup(producer);
      await flush();

      expect(service.status()).toBe('error');
      expect(service.errorMessage()).toContain('worker crashed');
    });
  });

  describe('metrics from generated batches', () => {
    it('accumulates every trade across batches', async () => {
      const { service, producer } = setup();
      await flush();
      producer.nextBatch = () => Promise.resolve(TEN_UNIT_TRADE);

      await advance(1500); // three batches

      expect(totalVolume(service)).toBe(30);
      const [first, second] = service.instruments();
      expect(first.lastPrice).toBe(100);
      expect(first.vwap).toBe(100);
      expect(first.spread).toBeCloseTo(0.04, 10);
      expect(first.imbalance).toBe(0);
      // Instruments without trades stay isolated and unavailable.
      expect(second.volume).toBe(0);
      expect(second.vwap).toBeNull();
    });

    it('refreshes the table less often than data arrives without losing any trade', async () => {
      const { service, producer } = setup();
      await flush();
      await service.applySettings({ instrumentCount: 2, updatesPerBatch: 10, batchInterval: 50 });
      producer.nextBatch = () => Promise.resolve(TEN_UNIT_TRADE);

      const refreshes = new Set<unknown>();
      for (let batch = 0; batch < 20; batch++) {
        await advance(50);
        refreshes.add(service.instruments());
      }

      // 20 batches arrived in one second, but the table was refreshed only a handful of times.
      expect(refreshes.size).toBeGreaterThan(1);
      expect(refreshes.size).toBeLessThanOrEqual(6);
      // Every one of the 20 trades still counts.
      expect(totalVolume(service)).toBe(200);
    });
  });

  describe('pause and resume', () => {
    it('stops generating while paused and keeps the exact totals', async () => {
      const { service, producer } = setup();
      await flush();
      producer.nextBatch = () => Promise.resolve(TEN_UNIT_TRADE);
      await advance(1500);

      service.togglePause();
      expect(service.status()).toBe('paused');
      const requestsWhenPaused = producer.batchSizes.length;
      expect(service.instruments()[0].volume).toBe(30);

      await advance(5000);

      expect(producer.batchSizes).toHaveLength(requestsWhenPaused);
      expect(service.instruments()[0].volume).toBe(30);
    });

    it('resumes from the preserved totals without generating data for the paused interval', async () => {
      const { service, producer } = setup();
      await flush();
      producer.nextBatch = () => Promise.resolve(TEN_UNIT_TRADE);
      await advance(1500);
      service.togglePause();
      await advance(5000);
      const requestsWhenPaused = producer.batchSizes.length;

      service.togglePause();
      expect(service.status()).toBe('running');
      // No catch-up batches for the five seconds spent paused.
      expect(producer.batchSizes).toHaveLength(requestsWhenPaused);

      await advance(500);
      expect(producer.batchSizes).toHaveLength(requestsWhenPaused + 1);
      expect(totalVolume(service)).toBe(40);
    });

    it('ignores pause and resume while the producer is still loading', () => {
      const { service } = setup();

      service.togglePause();

      expect(service.status()).toBe('loading');
    });

    it('stops all timers when the service is destroyed', async () => {
      const { service, producer } = setup();
      await flush();
      await advance(1000);
      const requestsBeforeDestroy = producer.batchSizes.length;

      service.ngOnDestroy();
      await advance(5000);

      expect(producer.batchSizes).toHaveLength(requestsBeforeDestroy);
    });
  });

  describe('applying settings', () => {
    const newSettings: IProducerSettings = {
      instrumentCount: 3,
      updatesPerBatch: 20,
      batchInterval: 100,
    };

    it('starts a new run that clears the previous values and totals', async () => {
      const { service, producer } = setup();
      await flush();
      producer.nextBatch = () => Promise.resolve(TEN_UNIT_TRADE);
      await advance(1500);
      expect(totalVolume(service)).toBe(30);

      await service.applySettings(newSettings);

      expect(producer.initCalls).toHaveLength(2);
      expect(producer.initCalls[1].instrumentCount).toBe(3);
      expect(service.settings()).toEqual(newSettings);
      const instruments = service.instruments();
      expect(instruments).toHaveLength(3);
      for (const instrument of instruments) {
        expect(instrument).toMatchObject({
          lastPrice: null,
          spread: null,
          volume: 0,
          vwap: null,
          imbalance: null,
        });
      }
    });

    it('starts generating again with the new settings when the previous run was paused', async () => {
      const { service, producer } = setup();
      await flush();
      service.togglePause();
      expect(service.status()).toBe('paused');
      producer.batchSizes.length = 0;

      await service.applySettings(newSettings);

      expect(service.status()).toBe('running');
      await advance(100);
      expect(producer.batchSizes).toEqual([20]);
    });

    it('does not touch the producer until Apply is called', async () => {
      const { service, producer } = setup();
      await flush();
      const settingsBefore = service.settings();

      // Nothing but applySettings changes what the producer is running with.
      await advance(2000);

      expect(producer.initCalls).toHaveLength(1);
      expect(service.settings()).toBe(settingsBefore);
    });
  });

  describe('results from a previous run', () => {
    it('are discarded when a batch of the old run resolves after Apply', async () => {
      const { service, producer } = setup();
      await flush();
      const lateBatch = deferred<Int32Array>();
      producer.nextBatch = () => lateBatch.promise;
      await advance(500); // the old run requests a batch that stays pending
      expect(producer.batchSizes).toHaveLength(1);

      producer.nextBatch = () => Promise.resolve(new Int32Array(0));
      await service.applySettings(DEFAULT_PRODUCER_SETTINGS);
      lateBatch.resolve(batchOf(trade(0, 10000, 999, 9996, 10000, 1, 1)));
      await advance(1000);

      const [first] = service.instruments();
      expect(totalVolume(service)).toBe(0);
      expect(first.lastPrice).toBeNull();
    });

    it('are discarded when an older Apply finishes after a newer one', async () => {
      const { service, producer } = setup();
      await flush();
      const slowInit = deferred<void>();
      producer.nextInit = () => slowInit.promise;
      const older = service.applySettings({
        instrumentCount: 9,
        updatesPerBatch: 7,
        batchInterval: 100,
      });
      producer.nextInit = () => Promise.resolve();
      const newer: IProducerSettings = {
        instrumentCount: 3,
        updatesPerBatch: 20,
        batchInterval: 200,
      };
      await service.applySettings(newer);
      expect(service.instruments()).toHaveLength(3);

      slowInit.resolve();
      await older;

      expect(service.instruments()).toHaveLength(3);
      expect(service.settings()).toEqual(newer);
      producer.batchSizes.length = 0;
      await advance(1000);
      // Only the newer run generates, at its own batch size.
      expect(new Set(producer.batchSizes)).toEqual(new Set([20]));
    });

    it('cannot turn the status into an error when an older Apply fails late', async () => {
      const { service, producer } = setup();
      await flush();
      const slowInit = deferred<void>();
      producer.nextInit = () => slowInit.promise;
      const older = service.applySettings({
        instrumentCount: 9,
        updatesPerBatch: 7,
        batchInterval: 100,
      });
      producer.nextInit = () => Promise.resolve();
      await service.applySettings(DEFAULT_PRODUCER_SETTINGS);

      slowInit.reject(new Error('boom'));
      await older;

      expect(service.status()).toBe('running');
      expect(service.errorMessage()).not.toContain('boom');
    });
  });
});
