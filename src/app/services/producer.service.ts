import { Service, OnDestroy } from '@angular/core';
import type {
  IGenerateBatchRequest,
  IInitRequest,
  ProducerWorkerResponse,
} from '../interfaces/producer-worker.interface';

interface IPendingRequest {
  resolve: (value: Int32Array | undefined) => void;
  reject: (reason: Error) => void;
}

@Service()
export class ProducerService implements OnDestroy {
  private readonly worker = new Worker(
    new URL('../workers/producer.worker', import.meta.url),
  );
  private nextId = 0;
  private readonly pending = new Map<number, IPendingRequest>();

  constructor() {
    this.worker.addEventListener(
      'message',
      ({ data: response }: MessageEvent<ProducerWorkerResponse>) => {
        const entry = this.pending.get(response.id);
        if (!entry) {
          return;
        }
        this.pending.delete(response.id);

        if (response.type === 'error') {
          entry.reject(new Error(response.message));
        } else if (response.type === 'batch') {
          entry.resolve(response.data);
        } else {
          entry.resolve(undefined);
        }
      },
    );
  }

  ngOnDestroy(): void {
    this.worker.terminate();
  }

  async init(instrumentCount: number, seed: number): Promise<void> {
    await this.request<IInitRequest>({ type: 'init', instrumentCount, seed });
  }

  async generateBatch(size: number): Promise<Int32Array> {
    const data = await this.request<IGenerateBatchRequest>({ type: 'generateBatch', size });
    return data ?? new Int32Array(0);
  }

  private request<T extends IInitRequest | IGenerateBatchRequest>(
    message: Omit<T, 'id'>,
  ): Promise<Int32Array | undefined> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ ...message, id });
    });
  }
}
