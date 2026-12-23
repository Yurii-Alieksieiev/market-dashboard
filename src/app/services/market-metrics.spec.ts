import { batchOf, trade } from '../../testing/trade-fixtures';
import {
  IInstrumentAccumulator,
  applyTrades,
  createAccumulator,
  symbolFor,
  toInstrument,
} from './market-metrics';

function accumulatorsFor(count: number): IInstrumentAccumulator[] {
  return Array.from({ length: count }, (_, index) => createAccumulator(index));
}

describe('market metrics', () => {
  describe('worked example: 10 units at $100, then 30 units at $102', () => {
    // The latest snapshot has bid $101.96 / ask $102.00 and quantities 600 / 400.
    const firstTrade = trade(0, 10000, 10, 9996, 10000, 500, 500);
    const secondTrade = trade(0, 10200, 30, 10196, 10200, 600, 400);

    function expectWorkedExample(accumulators: IInstrumentAccumulator[]): void {
      const instrument = toInstrument(accumulators[0]);
      expect(instrument.lastPrice).toBe(102);
      expect(instrument.volume).toBe(40);
      expect(instrument.vwap).toBeCloseTo(101.5, 10);
      expect(instrument.spread).toBeCloseTo(0.04, 10);
      expect(instrument.imbalance).toBeCloseTo(0.2, 10);
    }

    it('produces the documented last price, volume, VWAP, spread and imbalance', () => {
      const accumulators = accumulatorsFor(1);
      applyTrades(accumulators, batchOf(firstTrade, secondTrade));
      expectWorkedExample(accumulators);
    });

    it('gives the same result when the trades arrive in separate batches', () => {
      const accumulators = accumulatorsFor(1);
      applyTrades(accumulators, batchOf(firstTrade));
      applyTrades(accumulators, batchOf(secondTrade));
      expectWorkedExample(accumulators);
    });
  });

  describe('before any data arrives and zero denominators', () => {
    it('shows unavailable values and zero volume for an instrument without trades', () => {
      const instrument = toInstrument(createAccumulator(0));

      expect(instrument).toEqual({
        symbol: 'ALFA',
        lastPrice: null,
        spread: null,
        volume: 0,
        vwap: null,
        imbalance: null,
      });
    });

    it('shows imbalance as unavailable when bid and ask quantities are both zero', () => {
      const accumulators = accumulatorsFor(1);
      applyTrades(accumulators, batchOf(trade(0, 10000, 5, 9996, 10000, 0, 0)));

      const instrument = toInstrument(accumulators[0]);
      expect(instrument.imbalance).toBeNull();
      // The other metrics are still available.
      expect(instrument.volume).toBe(5);
      expect(instrument.vwap).toBe(100);
      expect(instrument.spread).toBeCloseTo(0.04, 10);
    });

    it('shows VWAP as unavailable while the total traded quantity is zero', () => {
      const accumulators = accumulatorsFor(1);
      applyTrades(accumulators, batchOf(trade(0, 10000, 0, 9996, 10000, 10, 10)));

      const instrument = toInstrument(accumulators[0]);
      expect(instrument.volume).toBe(0);
      expect(instrument.vwap).toBeNull();
      expect(instrument.lastPrice).toBe(100);
    });

    it('treats a one-sided book as a full imbalance, not as unavailable', () => {
      const accumulators = accumulatorsFor(1);
      applyTrades(accumulators, batchOf(trade(0, 10000, 5, 9996, 10000, 300, 0)));
      expect(toInstrument(accumulators[0]).imbalance).toBe(1);

      applyTrades(accumulators, batchOf(trade(0, 10000, 5, 9996, 10000, 0, 300)));
      expect(toInstrument(accumulators[0]).imbalance).toBe(-1);
    });
  });

  describe('isolation between instruments', () => {
    it('keeps every instrument separate when trades are interleaved in one batch', () => {
      const accumulators = accumulatorsFor(3);
      applyTrades(
        accumulators,
        batchOf(
          trade(0, 10000, 10, 9996, 10000, 500, 500),
          trade(2, 5000, 4, 4998, 5000, 100, 300),
          trade(0, 10200, 30, 10196, 10200, 600, 400),
          trade(2, 5100, 6, 5098, 5100, 200, 200),
        ),
      );

      const [first, , third] = accumulators.map(toInstrument);
      expect(first.volume).toBe(40);
      expect(first.lastPrice).toBe(102);
      expect(first.vwap).toBeCloseTo(101.5, 10);

      // (5000 * 4 + 5100 * 6) / 10 = 5060 cents
      expect(third.volume).toBe(10);
      expect(third.lastPrice).toBe(51);
      expect(third.vwap).toBeCloseTo(50.6, 10);
      expect(third.spread).toBeCloseTo(0.02, 10);
      expect(third.imbalance).toBe(0);
    });

    it('leaves an instrument that received no trades completely untouched', () => {
      const accumulators = accumulatorsFor(2);
      applyTrades(accumulators, batchOf(trade(0, 10000, 10, 9996, 10000, 500, 500)));

      expect(toInstrument(accumulators[1])).toEqual({
        symbol: 'BETA',
        lastPrice: null,
        spread: null,
        volume: 0,
        vwap: null,
        imbalance: null,
      });
    });

    it('does not let one instrument change another instrument’s totals', () => {
      const accumulators = accumulatorsFor(2);
      applyTrades(accumulators, batchOf(trade(1, 7000, 3, 6998, 7000, 50, 150)));
      const before = toInstrument(accumulators[1]);

      applyTrades(accumulators, batchOf(trade(0, 12000, 99, 11990, 12000, 900, 100)));

      expect(toInstrument(accumulators[1])).toEqual(before);
    });
  });

  describe('counting rules', () => {
    it('counts every trade exactly once, including repeats of an instrument in one batch', () => {
      const accumulators = accumulatorsFor(1);
      applyTrades(
        accumulators,
        batchOf(
          trade(0, 10000, 1, 9996, 10000, 10, 10),
          trade(0, 10000, 2, 9996, 10000, 10, 10),
          trade(0, 10000, 3, 9996, 10000, 10, 10),
        ),
      );

      expect(toInstrument(accumulators[0]).volume).toBe(6);
    });

    it('does not count bid or ask quantities as trading volume', () => {
      const accumulators = accumulatorsFor(1);
      applyTrades(accumulators, batchOf(trade(0, 10000, 7, 9996, 10000, 9000, 8000)));

      expect(toInstrument(accumulators[0]).volume).toBe(7);
    });

    it('uses the latest bid/ask quantities for the imbalance instead of accumulating them', () => {
      const accumulators = accumulatorsFor(1);
      applyTrades(
        accumulators,
        batchOf(
          trade(0, 10000, 5, 9996, 10000, 600, 400),
          trade(0, 10000, 5, 9996, 10000, 100, 300),
        ),
      );

      // (100 - 300) / (100 + 300)
      expect(toInstrument(accumulators[0]).imbalance).toBe(-0.5);
    });

    it('weights the VWAP by quantity, so larger trades contribute more', () => {
      const accumulators = accumulatorsFor(1);
      applyTrades(
        accumulators,
        batchOf(
          trade(0, 10000, 1, 9996, 10000, 10, 10),
          trade(0, 11000, 99, 10996, 11000, 10, 10),
        ),
      );

      // (100 * 1 + 110 * 99) / 100 = 109.90, not the plain average of 105
      expect(toInstrument(accumulators[0]).vwap).toBeCloseTo(109.9, 10);
    });

    it('keeps the running price sum in whole cents', () => {
      const accumulators = accumulatorsFor(1);
      applyTrades(
        accumulators,
        batchOf(
          trade(0, 10001, 3, 9997, 10001, 10, 10),
          trade(0, 10002, 7, 9998, 10002, 10, 10),
        ),
      );

      expect(Number.isInteger(accumulators[0].cumPriceCentsQty)).toBe(true);
      expect(accumulators[0].cumPriceCentsQty).toBe(10001 * 3 + 10002 * 7);
    });
  });

  describe('defensive handling of the producer output', () => {
    it('ignores records for instruments that do not exist', () => {
      const accumulators = accumulatorsFor(1);

      expect(() =>
        applyTrades(
          accumulators,
          batchOf(
            trade(5, 10000, 10, 9996, 10000, 10, 10),
            trade(-1, 10000, 10, 9996, 10000, 10, 10),
          ),
        ),
      ).not.toThrow();

      expect(toInstrument(accumulators[0]).volume).toBe(0);
    });

    it('does nothing for an empty batch and ignores an incomplete trailing record', () => {
      const accumulators = accumulatorsFor(1);
      applyTrades(accumulators, new Int32Array(0));
      expect(toInstrument(accumulators[0]).volume).toBe(0);

      const complete = batchOf(trade(0, 10000, 10, 9996, 10000, 10, 10));
      const truncated = new Int32Array(complete.length + 3);
      truncated.set(complete);
      truncated.set([0, 10000, 99], complete.length);
      applyTrades(accumulators, truncated);

      expect(toInstrument(accumulators[0]).volume).toBe(10);
    });
  });

  describe('symbols', () => {
    it('uses the named symbols first and generated ones after them', () => {
      expect([0, 1, 2, 3, 4].map(symbolFor)).toEqual(['ALFA', 'BETA', 'GAMA', 'DELT', 'EPSI']);
      expect(symbolFor(5)).toBe('INST6');
      expect(symbolFor(49)).toBe('INST50');
    });
  });
});
