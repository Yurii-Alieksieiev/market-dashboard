// Kept in its own file because `import.meta` can't be loaded by Jest (CommonJS),
// so unit tests replace this module with a fake worker.
export function createProducerWorker(): Worker {
  return new Worker(new URL('./producer.worker', import.meta.url));
}
