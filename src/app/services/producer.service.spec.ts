import { NgZone } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type {
  ProducerWorkerRequest,
  ProducerWorkerResponse,
} from '../interfaces/producer-worker.interface';
import { ProducerService } from './producer.service';

type MessageListener = (event: MessageEvent<ProducerWorkerResponse>) => void;

class MockWorker {
  static instances: MockWorker[] = [];

  readonly posted: ProducerWorkerRequest[] = [];
  readonly listenerZoneFlags: boolean[] = [];
  readonly terminate = jest.fn();
  private listeners: MessageListener[] = [];

  constructor() {
    MockWorker.instances.push(this);
  }

  addEventListener(type: string, listener: MessageListener): void {
    if (type === 'message') {
      this.listenerZoneFlags.push(NgZone.isInAngularZone());
      this.listeners.push(listener);
    }
  }

  postMessage(message: ProducerWorkerRequest): void {
    this.posted.push(message);
  }

  reply(response: ProducerWorkerResponse): void {
    for (const listener of this.listeners) {
      listener({ data: response } as MessageEvent<ProducerWorkerResponse>);
    }
  }
}

// The real factory uses `import.meta` (not loadable by Jest) and spawns a real Worker.
jest.mock('../workers/producer-worker.factory', () => ({
  createProducerWorker: () => new MockWorker(),
}));

describe('ProducerService', () => {
  beforeEach(() => {
    MockWorker.instances = [];
  });

  function createService() {
    // Created inside the zone on purpose, so the "outside Angular" check is meaningful.
    const service = TestBed.inject(NgZone).run(() => TestBed.inject(ProducerService));
    const worker = MockWorker.instances[0];
    return { service, worker };
  }

  it('starts a single worker and listens for its replies outside the Angular zone', () => {
    const { worker } = createService();

    expect(MockWorker.instances).toHaveLength(1);
    expect(worker.listenerZoneFlags).toEqual([false]);
  });

  describe('init', () => {
    it('sends the settings to the worker and resolves when it is ready', async () => {
      const { service, worker } = createService();

      const result = service.init(25, 1234);

      expect(worker.posted).toEqual([{ type: 'init', instrumentCount: 25, seed: 1234, id: 0 }]);
      worker.reply({ id: 0, type: 'ready' });
      await expect(result).resolves.toBeUndefined();
    });

    it('rejects with the worker error message', async () => {
      const { service, worker } = createService();

      const result = service.init(5, 1);
      worker.reply({ id: 0, type: 'error', message: 'wasm failed to load' });

      await expect(result).rejects.toThrow('wasm failed to load');
    });
  });

  describe('generateBatch', () => {
    it('requests the batch size and resolves with the generated data', async () => {
      const { service, worker } = createService();
      const data = Int32Array.of(0, 10050, 3, 10040, 10050, 100, 200);

      const result = service.generateBatch(1);

      expect(worker.posted).toEqual([{ type: 'generateBatch', size: 1, id: 0 }]);
      worker.reply({ id: 0, type: 'batch', data });
      await expect(result).resolves.toBe(data);
    });

    it('resolves with an empty array if the worker answers without data', async () => {
      const { service, worker } = createService();

      const result = service.generateBatch(10);
      worker.reply({ id: 0, type: 'ready' });

      const batch = await result;
      expect(batch).toBeInstanceOf(Int32Array);
      expect(batch).toHaveLength(0);
    });

    it('rejects with the worker error message', async () => {
      const { service, worker } = createService();

      const result = service.generateBatch(10);
      worker.reply({ id: 0, type: 'error', message: 'generator not initialised' });

      await expect(result).rejects.toThrow('generator not initialised');
    });
  });

  describe('request matching', () => {
    it('gives every request its own increasing id', () => {
      const { service, worker } = createService();

      void service.init(5, 1);
      void service.generateBatch(10);
      void service.generateBatch(20);

      expect(worker.posted.map((message) => message.id)).toEqual([0, 1, 2]);
    });

    it('routes out-of-order replies to the request they belong to', async () => {
      const { service, worker } = createService();
      const first = Int32Array.of(1);
      const second = Int32Array.of(2);

      const firstResult = service.generateBatch(1);
      const secondResult = service.generateBatch(1);
      worker.reply({ id: 1, type: 'batch', data: second });
      worker.reply({ id: 0, type: 'batch', data: first });

      await expect(firstResult).resolves.toBe(first);
      await expect(secondResult).resolves.toBe(second);
    });

    it('rejects only the request that failed', async () => {
      const { service, worker } = createService();

      const failing = service.generateBatch(1);
      const succeeding = service.generateBatch(1);
      const data = Int32Array.of(5);
      worker.reply({ id: 0, type: 'error', message: 'boom' });
      worker.reply({ id: 1, type: 'batch', data });

      await expect(failing).rejects.toThrow('boom');
      await expect(succeeding).resolves.toBe(data);
    });

    it('ignores replies for unknown requests and answers each request only once', async () => {
      const { service, worker } = createService();
      const data = Int32Array.of(7);

      const result = service.generateBatch(1);
      worker.reply({ id: 99, type: 'batch', data: Int32Array.of(9) });
      worker.reply({ id: 0, type: 'batch', data });
      worker.reply({ id: 0, type: 'batch', data: Int32Array.of(8) });

      await expect(result).resolves.toBe(data);
    });
  });

  it('terminates the worker when the service is destroyed', () => {
    const { worker } = createService();

    TestBed.resetTestingModule();

    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });
});
