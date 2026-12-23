// Test helpers that build the flat Int32Array the Wasm producer returns:
// 7 values per trade, prices in integer cents.
export type Trade = readonly [
  instrumentId: number,
  priceCents: number,
  quantity: number,
  bidCents: number,
  askCents: number,
  bidQuantity: number,
  askQuantity: number,
];

export function trade(
  instrumentId: number,
  priceCents: number,
  quantity: number,
  bidCents: number,
  askCents: number,
  bidQuantity: number,
  askQuantity: number,
): Trade {
  return [instrumentId, priceCents, quantity, bidCents, askCents, bidQuantity, askQuantity];
}

export function batchOf(...trades: Trade[]): Int32Array {
  return Int32Array.from(trades.flat());
}
