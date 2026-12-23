import { IInstrument } from '../interfaces/instrument.interface';

// The Wasm producer returns a flat Int32Array with this many values per trade:
// [instrument id, trade price, trade quantity, bid, ask, bid quantity, ask quantity]
// (all prices in integer cents).
export const TRADE_RECORD_SIZE = 7;

const NAMED_SYMBOLS = ['ALFA', 'BETA', 'GAMA', 'DELT', 'EPSI'];

export interface IInstrumentAccumulator {
  symbol: string;
  lastPriceCents: number | null;
  bidCents: number | null;
  askCents: number | null;
  bidQty: number;
  askQty: number;
  cumQty: number;
  cumPriceCentsQty: number;
}

export function symbolFor(index: number): string {
  return NAMED_SYMBOLS[index] ?? `INST${index + 1}`;
}

export function createAccumulator(index: number): IInstrumentAccumulator {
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

// Folds every trade of a batch into the totals of the instrument it belongs to.
// Every trade is counted exactly once; records for unknown instruments are ignored.
export function applyTrades(accumulators: IInstrumentAccumulator[], data: Int32Array): void {
  for (let i = 0; i + TRADE_RECORD_SIZE <= data.length; i += TRADE_RECORD_SIZE) {
    const accumulator = accumulators[data[i]];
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
}

// Prices/VWAP are kept in integer cents throughout generation and accumulation;
// dollars only appear here, at the boundary where display data is produced.
export function toInstrument(accumulator: IInstrumentAccumulator): IInstrument {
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
