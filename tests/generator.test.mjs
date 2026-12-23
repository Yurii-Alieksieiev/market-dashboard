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

test('returns an empty batch when zero updates are requested', async () => {
  const wasm = await createGenerator(5, 1);
  assert.equal(wasm.generateBatch(0).length, 0);
});

test('an instrument can appear more than once in a single batch', async () => {
  const wasm = await createGenerator(3, 4);
  const data = wasm.generateBatch(200);
  const ids = [];
  for (let i = 0; i < data.length; i += 7) ids.push(data[i]);
  assert.equal(ids.length, 200);
  assert.ok(new Set(ids).size < ids.length);
  assert.ok(ids.every((id) => id >= 0 && id < 3));
});

test('every instrument keeps its own price state between updates', async () => {
  const wasm = await createGenerator(5, 11);
  const data = wasm.generateBatch(2000);
  const lastBid = new Map();
  let comparisons = 0;
  for (let i = 0; i < data.length; i += 7) {
    const id = data[i];
    const bid = data[i + 3];
    if (lastBid.has(id)) {
      // consecutive updates of the same instrument only move by a few cents
      assert.ok(Math.abs(bid - lastBid.get(id)) <= 5);
      comparisons++;
    }
    lastBid.set(id, bid);
  }
  assert.ok(comparisons > 1900);
  assert.equal(lastBid.size, 5);
});

test('re-initialising resets the instruments and the generator state', async () => {
  const reused = await createGenerator(50, 9);
  reused.generateBatch(500);
  reused.init(2, 42);
  const afterReinit = reused.generateBatch(100);

  // only the two new instruments are generated ...
  for (let i = 0; i < afterReinit.length; i += 7) {
    assert.ok(afterReinit[i] === 0 || afterReinit[i] === 1);
  }
  // ... and the run is identical to a brand-new generator with the same settings
  const fresh = await createGenerator(2, 42);
  assert.deepEqual(afterReinit, fresh.generateBatch(100));
});

test('different seeds give different output', async () => {
  const a = await createGenerator(5, 1);
  const b = await createGenerator(5, 2);
  assert.notDeepEqual(a.generateBatch(100), b.generateBatch(100));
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
