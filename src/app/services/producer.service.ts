import { Service, NgZone, OnDestroy, inject } from '@angular/core';
import type {
  IGenerateBatchRequest,
  IInitRequest,
  ProducerWorkerResponse,
} from '../interfaces/producer-worker.interface';
import { createProducerWorker } from '../workers/producer-worker.factory';

interface IPendingRequest {
  resolve: (value: Int32Array | undefined) => void;
  reject: (reason: Error) => void;
}

@Service()
export class ProducerService implements OnDestroy {
  private readonly worker = createProducerWorker();
  private readonly ngZone = inject(NgZone);
  private nextId = 0;
  private readonly pending = new Map<number, IPendingRequest>();

  constructor() {
    // Outside the zone so every worker reply doesn't trigger an app-wide
    // change-detection pass; the views refresh from signal writes instead.
    this.ngZone.runOutsideAngular(() => {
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
    });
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
