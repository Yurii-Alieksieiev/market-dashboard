/// <reference lib="webworker" />

import type {
  IBatchResponse,
  IErrorResponse,
  IReadyResponse,
  ProducerWorkerRequest,
} from '../interfaces/producer-worker.interface';

interface IProducerWasmExports {
  memory: WebAssembly.Memory;
  init(instrumentCount: number, seed: number): void;
  generateBatch(size: number): number;
}

let wasmPromise: Promise<IProducerWasmExports> | null = null;

function loadWasm(): Promise<IProducerWasmExports> {
  if (!wasmPromise) {
    wasmPromise = instantiate().catch((error: unknown) => {
      wasmPromise = null; // allow a later request to retry
      throw error;
    });
  }
  return wasmPromise;
}

async function instantiate(): Promise<IProducerWasmExports> {
  const imports = {
    env: {
      abort: (_msg: number, _file: number, line: number, column: number) => {
        throw new Error(`producer.wasm aborted at ${line}:${column}`);
      },
    },
  };

  const response = await fetch('wasm/producer.wasm');
  if (!response.ok) {
    throw new Error(`Failed to fetch producer.wasm: ${response.status}`);
  }
  const bytes = await response.arrayBuffer();
  const { instance } = await WebAssembly.instantiate(bytes, imports);
  return instance.exports as unknown as IProducerWasmExports;
}

function liftInt32Array(memory: WebAssembly.Memory, pointer: number): Int32Array {
  if (!pointer) {
    return new Int32Array(0);
  }
  const view = new DataView(memory.buffer);
  const byteOffset = view.getUint32(pointer + 4, true);
  const byteLength = view.getUint32(pointer + 8, true);
  return new Int32Array(
    memory.buffer,
    byteOffset,
    byteLength / Int32Array.BYTES_PER_ELEMENT,
  ).slice();
}

addEventListener('message', ({ data }: MessageEvent<ProducerWorkerRequest>) => {
  void handleRequest(data);
});

async function handleRequest(request: ProducerWorkerRequest): Promise<void> {
  try {
    const exports = await loadWasm();

    if (request.type === 'init') {
      exports.init(request.instrumentCount, request.seed);
      const response: IReadyResponse = { id: request.id, type: 'ready' };
      postMessage(response);
      return;
    }

    const pointer = exports.generateBatch(request.size) >>> 0;
    const data = liftInt32Array(exports.memory, pointer);
    const response: IBatchResponse = { id: request.id, type: 'batch', data };
    postMessage(response, [data.buffer]);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown worker error';
    const response: IErrorResponse = { id: request.id, type: 'error', message };
    postMessage(response);
  }
}
