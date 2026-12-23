import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { IInstrument } from '../../interfaces/instrument.interface';
import { MarketDataService } from '../../services/market-data.service';
import { MarketStatus } from '../../types/market-status.type';
import { DashboardComponent } from './dashboard.component';

// The dashboard only needs MarketDataService's public API. Mocking the producer
// module keeps the real Web Worker (which Jest can't run) out of the import graph.
jest.mock('../../services/producer.service', () => ({
  ProducerService: class ProducerService {},
}));

class FakeMarketData {
  readonly status = signal<MarketStatus>('running');
  readonly instruments = signal<IInstrument[]>([]);
  readonly errorMessage = signal('Could not start the market generator.');
  readonly togglePause = jest.fn();
}

function instrument(overrides: Partial<IInstrument> & { symbol: string }): IInstrument {
  return {
    lastPrice: null,
    spread: null,
    volume: 0,
    vwap: null,
    imbalance: null,
    ...overrides,
  };
}

function createComponent(marketData = new FakeMarketData()) {
  TestBed.configureTestingModule({
    imports: [DashboardComponent],
    providers: [{ provide: MarketDataService, useValue: marketData }],
  });
  const fixture: ComponentFixture<DashboardComponent> = TestBed.createComponent(DashboardComponent);
  fixture.detectChanges();
  return { fixture, component: fixture.componentInstance, marketData };
}

function rowsOf(fixture: ComponentFixture<DashboardComponent>): string[][] {
  const rows: HTMLTableRowElement[] = Array.from(fixture.nativeElement.querySelectorAll('tbody tr'));
  return rows.map((row) =>
    Array.from(row.querySelectorAll('td')).map((cell) => cell.textContent?.trim() ?? ''),
  );
}

function controlButton(fixture: ComponentFixture<DashboardComponent>): HTMLButtonElement {
  return fixture.nativeElement.querySelector('.toolbar app-button button');
}

describe('DashboardComponent', () => {
  describe('instrument table', () => {
    it('renders one row per instrument with formatted metrics', () => {
      const marketData = new FakeMarketData();
      marketData.instruments.set([
        instrument({
          symbol: 'ALFA',
          lastPrice: 102,
          spread: 0.04,
          volume: 4210,
          vwap: 101.5,
          imbalance: 0.2,
        }),
        instrument({
          symbol: 'BETA',
          lastPrice: 99.37,
          spread: 0.02,
          volume: 3875,
          vwap: 99.62,
          imbalance: -0.35,
        }),
      ]);
      const { fixture } = createComponent(marketData);

      expect(rowsOf(fixture)).toEqual([
        ['ALFA', '$102.00', '$0.04', '4,210', '$101.50', '+0.20'],
        ['BETA', '$99.37', '$0.02', '3,875', '$99.62', '-0.35'],
      ]);
    });

    it('shows unavailable values and zero volume for an instrument without data', () => {
      const marketData = new FakeMarketData();
      marketData.instruments.set([instrument({ symbol: 'EPSI' })]);
      const { fixture } = createComponent(marketData);

      expect(rowsOf(fixture)).toEqual([['EPSI', '—', '—', '0', '—', '—']]);
    });

    it('updates the rows when new values are published', () => {
      const marketData = new FakeMarketData();
      marketData.instruments.set([instrument({ symbol: 'ALFA' })]);
      const { fixture } = createComponent(marketData);

      marketData.instruments.set([instrument({ symbol: 'ALFA', lastPrice: 12.5, volume: 7 })]);
      fixture.detectChanges();

      expect(rowsOf(fixture)[0].slice(0, 2)).toEqual(['ALFA', '$12.50']);
      expect(rowsOf(fixture)[0][3]).toBe('7');
    });

    it('colours the imbalance by sign and leaves zero and unavailable values neutral', () => {
      const marketData = new FakeMarketData();
      marketData.instruments.set([
        instrument({ symbol: 'ALFA', imbalance: 0.2 }),
        instrument({ symbol: 'BETA', imbalance: -0.35 }),
        instrument({ symbol: 'GAMA', imbalance: 0 }),
        instrument({ symbol: 'DELT', imbalance: null }),
      ]);
      const { fixture } = createComponent(marketData);

      const imbalanceCells: HTMLElement[] = Array.from(
        fixture.nativeElement.querySelectorAll('tbody tr td:last-child'),
      );
      expect(imbalanceCells.map((cell) => cell.classList.contains('positive'))).toEqual([
        true,
        false,
        false,
        false,
      ]);
      expect(imbalanceCells.map((cell) => cell.classList.contains('negative'))).toEqual([
        false,
        true,
        false,
        false,
      ]);
    });

    it('never renders a rounded-to-zero imbalance as -0.00 or +0.00', () => {
      const marketData = new FakeMarketData();
      marketData.instruments.set([
        instrument({ symbol: 'ALFA', imbalance: -0.001 }),
        instrument({ symbol: 'BETA', imbalance: 0.004 }),
      ]);
      const { fixture } = createComponent(marketData);

      expect(rowsOf(fixture).map((row) => row[5])).toEqual(['0.00', '0.00']);
      const cells: HTMLElement[] = Array.from(
        fixture.nativeElement.querySelectorAll('tbody tr td:last-child'),
      );
      expect(cells.some((cell) => cell.classList.contains('negative'))).toBe(false);
      expect(cells.some((cell) => cell.classList.contains('positive'))).toBe(false);
    });
  });

  describe('roundedImbalance', () => {
    it('keeps unavailable values unavailable', () => {
      const { component } = createComponent();

      expect(component.roundedImbalance(null)).toBeNull();
    });

    it('rounds tiny values to a plain 0 so they never render as -0.00', () => {
      const { component } = createComponent();

      expect(Object.is(component.roundedImbalance(-0.001), 0)).toBe(true);
      expect(Object.is(component.roundedImbalance(0.004), 0)).toBe(true);
    });

    it('rounds to two decimals and keeps the sign of real values', () => {
      const { component } = createComponent();

      expect(component.roundedImbalance(-0.346)).toBe(-0.35);
      expect(component.roundedImbalance(0.2)).toBe(0.2);
      expect(component.roundedImbalance(-1)).toBe(-1);
    });
  });

  describe('producer status and control', () => {
    it('shows Pause while running and Resume while paused', () => {
      const marketData = new FakeMarketData();
      const { fixture } = createComponent(marketData);
      expect(controlButton(fixture).textContent?.trim()).toBe('Pause');
      expect(fixture.nativeElement.querySelector('app-status-pill').textContent).toContain(
        'Running',
      );

      marketData.status.set('paused');
      fixture.detectChanges();

      expect(controlButton(fixture).textContent?.trim()).toBe('Resume');
      expect(fixture.nativeElement.querySelector('app-status-pill').textContent).toContain(
        'Paused',
      );
    });

    it('asks the service to pause or resume when the button is clicked', () => {
      const { fixture, marketData } = createComponent();

      controlButton(fixture).click();

      expect(marketData.togglePause).toHaveBeenCalledTimes(1);
    });

    it.each<MarketStatus>(['loading', 'error'])('disables the control while %s', (status) => {
      const marketData = new FakeMarketData();
      marketData.status.set(status);
      const { fixture } = createComponent(marketData);

      expect(controlButton(fixture).disabled).toBe(true);
    });

    it('shows the error message only when the producer failed to start', () => {
      const marketData = new FakeMarketData();
      const { fixture } = createComponent(marketData);
      expect(fixture.nativeElement.querySelector('.banner')).toBeNull();

      marketData.status.set('error');
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('.banner').textContent).toContain(
        'Could not start the market generator.',
      );
    });
  });
});
