export interface IInstrument {
  symbol: string;
  lastPrice: number | null;
  spread: number | null;
  volume: number;
  vwap: number | null;
  imbalance: number | null;
}
