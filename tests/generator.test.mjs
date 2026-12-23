import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { instantiate } from '../build/producer.js';

const module = await WebAssembly.compile(
  await readFile(new URL('../build/producer.wasm', import.meta.url)),
);

async function createGenerator(count, seed) {
  const wasm = await instantiate(module, { env: {} });
  wasm.init(count, seed);
  return wasm;
}

test('returns the requested batch size', async () => {
  const wasm = await createGenerator(5, 1);
  for (const size of [1, 100, 1000]) {
    assert.equal(wasm.generateBatch(size).length, size * 7);
  }
});

test('generates valid values', async () => {
  const wasm = await createGenerator(50, 2);
  for (let run = 0; run < 20; run++) {
    const data = wasm.generateBatch(1000);
    for (let i = 0; i < data.length; i += 7) {
      const [id, price, qty, bid, ask, bidQty, askQty] = data.subarray(i, i + 7);
      assert.ok(id >= 0 && id < 50);
      assert.ok(bid > 0 && bid < ask);
      assert.ok(price === bid || price === ask);
      assert.ok(qty > 0);
      assert.ok(bidQty >= 0 && askQty >= 0);
    }
  }
});

test('same seed gives the same output', async () => {
  const a = await createGenerator(5, 42);
  const b = await createGenerator(5, 42);
  assert.deepEqual(a.generateBatch(100), b.generateBatch(100));
});

test('prices move gradually between batches', async () => {
  const wasm = await createGenerator(1, 7);
  let previous = wasm.generateBatch(1)[3];
  for (let run = 0; run < 100; run++) {
    const bid = wasm.generateBatch(1)[3];
    assert.ok(Math.abs(bid - previous) <= 5);
    previous = bid;
  }
});

test('initial price is randomized between $10 and $150 per instrument', async () => {
  const wasm = await createGenerator(50, 3);
  const data = wasm.generateBatch(50);
  const seenBids = new Set();
  for (let i = 0; i < data.length; i += 7) {
    const bid = data[i + 3];
    // each returned bid already includes one trade's +/-5 cent drift past the
    // randomized $10-$150 starting price, so allow that much slack here
    assert.ok(bid >= 1000 - 5 && bid <= 15000 + 5);
    seenBids.add(bid);
  }
  // with 50 instruments randomized independently, they should not all start identical
  assert.ok(seenBids.size > 1);
});
