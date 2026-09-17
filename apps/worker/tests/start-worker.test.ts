import { describe, it, expect } from 'vitest';
import {
  startWorker,
  WorkerLoop,
  type ProcessSignalSource,
} from '../src/index.js';

interface MockSignalEmitter extends ProcessSignalSource {
  readonly listeners: Map<string, Array<(...args: readonly unknown[]) => void>>;
  emit(event: string, ...args: readonly unknown[]): void;
  listenerCount(event: string): number;
}

function createMockSignalEmitter(): MockSignalEmitter {
  const listeners = new Map<string, Array<(...args: readonly unknown[]) => void>>();

  const on = (event: string, listener: (...args: readonly unknown[]) => void) => {
    const list = listeners.get(event) ?? [];
    list.push(listener);
    listeners.set(event, list);
  };

  const off = (event: string, listener: (...args: readonly unknown[]) => void) => {
    const list = listeners.get(event) ?? [];
    listeners.set(
      event,
      list.filter((l) => l !== listener),
    );
  };

  return {
    listeners,
    on,
    addListener: on,
    off,
    removeListener: off,
    emit(event: string, ...args: readonly unknown[]) {
      const list = listeners.get(event) ?? [];
      for (const listener of [...list]) {
        listener(...args);
      }
    },
    listenerCount(event: string): number {
      return (listeners.get(event) ?? []).length;
    },
  };
}

async function flushMicrotasks(count = 5): Promise<void> {
  for (let i = 0; i < count; i++) {
    await new Promise<void>((resolve) => {
      queueMicrotask(resolve);
    });
  }
}

describe('FND-WRK-4: startWorker entrypoint', () => {
  describe('Configuration validation', () => {
    it('guard: fails and does not start loop if config fails to load (options object)', async () => {
      let passInvoked = false;
      const pass = () => {
        passInvoked = true;
        return 0;
      };

      const invalidEnv = {
        KRONA_WORKER_POLL_INTERVAL: 'invalid_interval_value',
      };

      await expect(
        startWorker({
          env: invalidEnv,
          pass,
        }),
      ).rejects.toThrow();

      expect(passInvoked).toEqual(false);
    });

    it('guard: fails and does not start loop if config fails to load (positional arguments)', async () => {
      let passInvoked = false;
      const pass = () => {
        passInvoked = true;
        return 0;
      };

      const invalidEnv = {
        KRONA_WORKER_BATCH_SIZE: '-10',
      };

      await expect(startWorker(invalidEnv, pass)).rejects.toThrow();
      expect(passInvoked).toEqual(false);
    });

    it('fails if pass function is missing', async () => {
      // @ts-expect-error missing pass function
      await expect(startWorker({ env: {} })).rejects.toThrow();
      // @ts-expect-error missing pass function
      await expect(startWorker({})).rejects.toThrow();
      // @ts-expect-error missing pass function
      await expect(startWorker()).rejects.toThrow();
    });
  });

  describe('Signal subscription and lifecycle', () => {
    it('guard: subscribes stop to signals and signal terminates the worker', async () => {
      const mockSignals = createMockSignalEmitter();
      let passCount = 0;

      const worker = await startWorker({
        env: {
          KRONA_WORKER_POLL_INTERVAL: '200ms',
          KRONA_WORKER_BATCH_SIZE: '10',
        },
        pass: async () => {
          passCount++;
          return 0;
        },
        signalSource: mockSignals,
        sleep: () => new Promise<void>((resolve) => setTimeout(resolve, 1)),
      });

      try {
        expect(mockSignals.listenerCount('SIGTERM')).toEqual(1);
        expect(mockSignals.listenerCount('SIGINT')).toEqual(1);
        expect(worker.loop).toBeInstanceOf(WorkerLoop);
        expect(worker.config).toBeDefined();

        // Emit SIGTERM on signal source
        mockSignals.emit('SIGTERM');

        await flushMicrotasks(10);
        const settledCount = passCount;
        await flushMicrotasks(5);

        // Loop must have stopped — no further passes run
        expect(passCount).toEqual(settledCount);

        const stopResult = await worker.stop();
        expect(stopResult.ok).toEqual(true);
        expect(stopResult.status).toEqual('completed');
      } finally {
        await worker.stop();
      }
    });

    it('guard: stop() unregisters signal listeners from signal source', async () => {
      const mockSignals = createMockSignalEmitter();
      let passCount = 0;

      const worker = await startWorker({
        env: {
          KRONA_WORKER_POLL_INTERVAL: '500ms',
        },
        pass: () => {
          passCount++;
          return 0;
        },
        signalSource: mockSignals,
        sleep: () => new Promise<void>((resolve) => setTimeout(resolve, 1)),
      });

      try {
        expect(mockSignals.listenerCount('SIGTERM')).toEqual(1);
        expect(mockSignals.listenerCount('SIGINT')).toEqual(1);

        const stopResult = await worker.stop();

        expect(stopResult.ok).toEqual(true);
        expect(stopResult.status).toEqual('completed');
        expect(mockSignals.listenerCount('SIGTERM')).toEqual(0);
        expect(mockSignals.listenerCount('SIGINT')).toEqual(0);

        const countAfterStop = passCount;
        mockSignals.emit('SIGTERM');
        mockSignals.emit('SIGINT');
        await flushMicrotasks(5);
        expect(passCount).toEqual(countAfterStop);
      } finally {
        await worker.stop();
      }
    });
  });

  describe('Invocation styles and options', () => {
    it('supports positional arguments: (env, pass, signalSource, logger)', async () => {
      const mockSignals = createMockSignalEmitter();
      let passCount = 0;
      const logMessages: unknown[][] = [];
      const logger = {
        info: (...args: readonly unknown[]) => logMessages.push([...args]),
        log: (...args: readonly unknown[]) => logMessages.push([...args]),
      };

      const worker = await startWorker(
        { KRONA_WORKER_POLL_INTERVAL: '300ms' },
        async () => {
          passCount++;
          return 0;
        },
        mockSignals,
        logger,
      );

      try {
        expect(worker).toBeDefined();
        expect(worker.loop).toBeInstanceOf(WorkerLoop);
        expect(worker.config).toBeDefined();
        expect(mockSignals.listenerCount('SIGTERM')).toEqual(1);

        await flushMicrotasks(5);
        expect(passCount).toBeGreaterThanOrEqual(1);

        const stopRes = await worker.stop();
        expect(stopRes.status).toEqual('completed');
        expect(mockSignals.listenerCount('SIGTERM')).toEqual(0);
      } finally {
        await worker.stop();
      }
    });

    it('supports options aliases: runPass, signals, source, log', async () => {
      const mockSignals = createMockSignalEmitter();
      let passCount = 0;
      const logMessages: unknown[][] = [];

      const worker = await startWorker({
        env: {},
        runPass: async () => {
          passCount++;
          return 0;
        },
        signals: mockSignals,
        log: (...args: readonly unknown[]) => logMessages.push([...args]),
        sleep: () => new Promise<void>((resolve) => setTimeout(resolve, 1)),
      });

      try {
        expect(mockSignals.listenerCount('SIGTERM')).toEqual(1);
        await flushMicrotasks(5);
        expect(passCount).toBeGreaterThanOrEqual(1);

        const stopRes = await worker.stop();
        expect(stopRes.ok).toEqual(true);
        expect(mockSignals.listenerCount('SIGTERM')).toEqual(0);
      } finally {
        await worker.stop();
      }
    });

    it('propagates custom sleep and onError to WorkerLoop', async () => {
      const errors: unknown[] = [];
      let sleepCalls = 0;

      const worker = await startWorker({
        env: { KRONA_WORKER_POLL_INTERVAL: '500ms' },
        pass: () => {
          throw new Error('pass failure inside worker');
        },
        onError: (err) => {
          errors.push(err);
        },
        sleep: () => {
          sleepCalls++;
          return new Promise<void>((resolve) => setTimeout(resolve, 1));
        },
      });

      try {
        await flushMicrotasks(5);
        expect(errors.length).toBeGreaterThanOrEqual(1);
        expect(sleepCalls).toBeGreaterThanOrEqual(1);

        const stopResult = await worker.stop();
        expect(stopResult.ok).toEqual(true);
      } finally {
        await worker.stop();
      }
    });
  });
});
