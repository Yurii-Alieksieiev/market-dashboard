const bids = new StaticArray<i32>(50);   // state kept between calls
let count = 0;
let rngState: u32 = 1;

export function init(instrumentCount: i32, seed: i32): void {
  count = instrumentCount;
  seedRandom(seed);
  for (let i = 0; i < count; i++) bids[i] = randomInt(1000, 15000); // $10.00-$150.00
}

function seedRandom(seed: i32): void {
  rngState = (seed as u32) || 1; // avoid a zero state, which stalls xorshift
}

function nextRandom(): f64 {
  rngState ^= rngState << 13;
  rngState ^= rngState >> 17;
  rngState ^= rngState << 5;
  return (rngState as f64) / 4294967296.0; // -> [0, 1)
}

function randomInt(min: i32, max: i32): i32 {
  return min + <i32>(nextRandom() * <f64>(max - min + 1));
}

export function generateBatch(size: i32): Int32Array {
  const out = new Int32Array(size * 7);
  for (let i = 0; i < size; i++) {
    const id = randomInt(0, count - 1);
    const bid = <i32>max(1, min(100000000, bids[id] + randomInt(-5, 5)));
    const ask = bid + randomInt(1, 5);
    bids[id] = bid;

    const o = i * 7;
    out[o] = id;
    out[o + 1] = randomInt(0, 1) == 0 ? bid : ask; // trade price
    out[o + 2] = randomInt(1, 100);                // trade quantity
    out[o + 3] = bid;
    out[o + 4] = ask;
    out[o + 5] = randomInt(0, 1000);               // bid quantity
    out[o + 6] = randomInt(0, 1000);               // ask quantity
  }
  return out;
}
