import { describe, it, expect, vi } from 'vitest';
import {
  startWorker,
  WorkerLoop,
  subscribeWorkerSignals,
  type ProcessSignalSource,
  type WorkerLogger,
  type StartWorkerOptions,
  type WorkerPassFn,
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

function createMockLogger(): WorkerLogger & { messages: Array<{ level: string; args: readonly unknown[] }> } {
  const messages: Array<{ level: string; args: readonly unknown[] }> = [];
  return {
    messages,
    info: (...args: readonly unknown[]) => messages.push({ level: 'info', args }),
    warn: (...args: readonly unknown[]) => messages.push({ level: 'warn', args }),
    error: (...args: readonly unknown[]) => messages.push({ level: 'error', args }),
    debug: (...args: readonly unknown[]) => messages.push({ level: 'debug', args }),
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
  describe('Required options validation (single call style with four required fields)', () => {
    it('fails if options argument is missing, null, or not an object', async () => {
      // @ts-expect-error missing options argument
      await expect(startWorker()).rejects.toThrow(TypeError);
      // @ts-expect-error null options argument
      await expect(startWorker(null as unknown as StartWorkerOptions)).rejects.toThrow(TypeError);
      // @ts-expect-error string options argument
      await expect(startWorker('invalid' as unknown as StartWorkerOptions)).rejects.toThrow(TypeError);
      // @ts-expect-error number options argument
      await expect(startWorker(123 as unknown as StartWorkerOptions)).rejects.toThrow(TypeError);
    });

    it('guard: fails with TypeError mentioning "env" if env field is missing or undefined', async () => {
      const mockSignals = createMockSignalEmitter();
      const mockLogger = createMockLogger();
      const pass = () => 0;

      // @ts-expect-error missing env
      await expect(startWorker({ pass, signalSource: mockSignals, logger: mockLogger })).rejects.toThrow(/env/i);
      // @ts-expect-error undefined env
      await expect(startWorker({ env: undefined as unknown as Record<string, string>, pass, signalSource: mockSignals, logger: mockLogger })).rejects.toThrow(/env/i);
    });

    it('guard: fails if env is null', async () => {
      const mockSignals = createMockSignalEmitter();
      const mockLogger = createMockLogger();
      const pass = () => 0;

      // @ts-expect-error null env
      await expect(startWorker({ env: null as unknown as Record<string, string>, pass, signalSource: mockSignals, logger: mockLogger })).rejects.toThrow();
    });

    it('guard: fails if env field is not an object', async () => {
      const mockSignals = createMockSignalEmitter();
      const mockLogger = createMockLogger();
      const pass = () => 0;

      // @ts-expect-error string env
      await expect(startWorker({ env: 'not-an-object' as unknown as Record<string, string>, pass, signalSource: mockSignals, logger: mockLogger })).rejects.toThrow();
      // @ts-expect-error number env
      await expect(startWorker({ env: 12345 as unknown as Record<string, string>, pass, signalSource: mockSignals, logger: mockLogger })).rejects.toThrow();
    });

    it('guard: fails with TypeError mentioning "pass" if pass field is missing or invalid', async () => {
      const mockSignals = createMockSignalEmitter();
      const mockLogger = createMockLogger();

      // @ts-expect-error missing pass
      await expect(startWorker({ env: {}, signalSource: mockSignals, logger: mockLogger })).rejects.toThrow(/pass/i);
      // @ts-expect-error null pass
      await expect(startWorker({ env: {}, pass: null as unknown as WorkerPassFn, signalSource: mockSignals, logger: mockLogger })).rejects.toThrow(/pass/i);
      // @ts-expect-error undefined pass
      await expect(startWorker({ env: {}, pass: undefined as unknown as WorkerPassFn, signalSource: mockSignals, logger: mockLogger })).rejects.toThrow(/pass/i);
      // @ts-expect-error invalid pass type string
      await expect(startWorker({ env: {}, pass: 'not-a-fn' as unknown as WorkerPassFn, signalSource: mockSignals, logger: mockLogger })).rejects.toThrow(/pass/i);
      // @ts-expect-error invalid pass type number
      await expect(startWorker({ env: {}, pass: 12345 as unknown as WorkerPassFn, signalSource: mockSignals, logger: mockLogger })).rejects.toThrow(/pass/i);
    });

    it('guard: fails with TypeError mentioning "signalSource" if signalSource field is missing or invalid', async () => {
      const mockLogger = createMockLogger();
      const pass = () => 0;

      // @ts-expect-error missing signalSource
      await expect(startWorker({ env: {}, pass, logger: mockLogger })).rejects.toThrow(/signalSource/i);
      // @ts-expect-error null signalSource
      await expect(startWorker({ env: {}, pass, signalSource: null as unknown as ProcessSignalSource, logger: mockLogger })).rejects.toThrow(/signalSource/i);
      // @ts-expect-error undefined signalSource
      await expect(startWorker({ env: {}, pass, signalSource: undefined as unknown as ProcessSignalSource, logger: mockLogger })).rejects.toThrow(/signalSource/i);
      // @ts-expect-error empty object signalSource without listener methods
      await expect(startWorker({ env: {}, pass, signalSource: {} as unknown as ProcessSignalSource, logger: mockLogger })).rejects.toThrow(/signalSource/i);
      // @ts-expect-error string signalSource
      await expect(startWorker({ env: {}, pass, signalSource: 'invalid' as unknown as ProcessSignalSource, logger: mockLogger })).rejects.toThrow(/signalSource/i);
    });

    it('guard (FND-WRK-5 debt): startWorker without signalSource rejects and does not run pass', async () => {
      let passRun = false;
      const pass = () => {
        passRun = true;
        return 0;
      };
      const mockLogger = createMockLogger();

      // @ts-expect-error missing signalSource
      await expect(startWorker({ env: {}, pass, logger: mockLogger })).rejects.toThrow(/signalSource/i);
      expect(passRun).toBe(false);
    });


    it('guard: fails with TypeError mentioning "logger" if logger field is missing or undefined', async () => {
      const mockSignals = createMockSignalEmitter();
      const pass = () => 0;

      // @ts-expect-error missing logger
      await expect(startWorker({ env: {}, pass, signalSource: mockSignals })).rejects.toThrow(/logger/i);
      // @ts-expect-error undefined logger
      await expect(startWorker({ env: {}, pass, signalSource: mockSignals, logger: undefined as unknown as WorkerLogger })).rejects.toThrow(/logger/i);
    });
  });

  describe('Process isolation: real process is never used', () => {
    it('does not attach listeners to real global process in startWorker', async () => {
      const onSpy = vi.spyOn(process, 'on');
      const addListenerSpy = vi.spyOn(process, 'addListener');
      const mockSignals = createMockSignalEmitter();
      const mockLogger = createMockLogger();

      const worker = await startWorker({
        env: {
          KRONA_WORKER_POLL_INTERVAL: '100ms',
          KRONA_WORKER_SHUTDOWN_GRACE: '100ms',
        },
        pass: () => 0,
        signalSource: mockSignals,
        logger: mockLogger,
      });

      try {
        expect(onSpy).not.toHaveBeenCalled();
        expect(addListenerSpy).not.toHaveBeenCalled();
      } finally {
        await worker.stop();
        onSpy.mockRestore();
        addListenerSpy.mockRestore();
      }
    });

    it('does not attach listeners to real global process in subscribeWorkerSignals', () => {
      const onSpy = vi.spyOn(process, 'on');
      const addListenerSpy = vi.spyOn(process, 'addListener');
      const mockSignals = createMockSignalEmitter();
      const unsub = subscribeWorkerSignals(
        {
          stop: () =>
            Promise.resolve({
              ok: true,
              status: 'completed' as const,
              completed: true,
              timedOut: false,
            }),
        },
        mockSignals,
      );
      try {
        expect(onSpy).not.toHaveBeenCalled();
        expect(addListenerSpy).not.toHaveBeenCalled();
      } finally {
        unsub();
        onSpy.mockRestore();
        addListenerSpy.mockRestore();
      }
    });

    it('guard: subscribeWorkerSignals fails if signalSource is missing and does not fall back to process', () => {
      const onSpy = vi.spyOn(process, 'on');
      const addListenerSpy = vi.spyOn(process, 'addListener');
      const testSubscribe = subscribeWorkerSignals as unknown as (
        target: unknown,
        source?: unknown,
      ) => unknown;
      try {
        expect(() => testSubscribe({ stop: () => {} })).toThrow(/signalSource/i);
        expect(() => testSubscribe({ stop: () => {} }, null)).toThrow(/signalSource/i);
        expect(() => testSubscribe({ stop: () => {} }, undefined)).toThrow(/signalSource/i);
        expect(() => testSubscribe({ stop: () => {} }, {})).toThrow(/signalSource/i);
        expect(onSpy).not.toHaveBeenCalled();
        expect(addListenerSpy).not.toHaveBeenCalled();
      } finally {
        onSpy.mockRestore();
        addListenerSpy.mockRestore();
      }
    });
  });

  describe('Configuration validation and failure guards', () => {
    it('guard: fails and does not start loop if config fails with invalid interval', async () => {
      let passInvoked = false;
      const mockSignals = createMockSignalEmitter();
      const mockLogger = createMockLogger();

      const invalidEnv = {
        KRONA_WORKER_POLL_INTERVAL: 'invalid_interval_value',
      };

      await expect(
        startWorker({
          env: invalidEnv,
          pass: () => {
            passInvoked = true;
            return 0;
          },
          signalSource: mockSignals,
          logger: mockLogger,
        }),
      ).rejects.toThrow();

      expect(passInvoked).toEqual(false);
      expect(mockSignals.listenerCount('SIGTERM')).toEqual(0);
      expect(mockSignals.listenerCount('SIGINT')).toEqual(0);
    });

    it('guard: fails and does not start loop if batch size is negative', async () => {
      let passInvoked = false;
      const mockSignals = createMockSignalEmitter();
      const mockLogger = createMockLogger();

      const invalidEnv = {
        KRONA_WORKER_BATCH_SIZE: '-10',
      };

      await expect(
        startWorker({
          env: invalidEnv,
          pass: () => {
            passInvoked = true;
            return 0;
          },
          signalSource: mockSignals,
          logger: mockLogger,
        }),
      ).rejects.toThrow();

      expect(passInvoked).toEqual(false);
      expect(mockSignals.listenerCount('SIGTERM')).toEqual(0);
    });

    it('guard: fails and does not start loop if concurrency is 0', async () => {
      let passInvoked = false;
      const mockSignals = createMockSignalEmitter();
      const mockLogger = createMockLogger();

      const invalidEnv = {
        KRONA_WORKER_CONCURRENCY: '0',
      };

      await expect(
        startWorker({
          env: invalidEnv,
          pass: () => {
            passInvoked = true;
            return 0;
          },
          signalSource: mockSignals,
          logger: mockLogger,
        }),
      ).rejects.toThrow();

      expect(passInvoked).toEqual(false);
      expect(mockSignals.listenerCount('SIGTERM')).toEqual(0);
    });
  });

  describe('Signal subscription and lifecycle', () => {
    it('guard: subscribes stop to signals and signal terminates the worker', async () => {
      const mockSignals = createMockSignalEmitter();
      const mockLogger = createMockLogger();
      let passCount = 0;

      const worker = await startWorker({
        env: {
          KRONA_WORKER_POLL_INTERVAL: '200ms',
          KRONA_WORKER_BATCH_SIZE: '10',
          KRONA_WORKER_SHUTDOWN_GRACE: '100ms',
        },
        pass: async () => {
          passCount++;
          return 0;
        },
        signalSource: mockSignals,
        logger: mockLogger,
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
      const mockLogger = createMockLogger();
      let passCount = 0;

      const worker = await startWorker({
        env: {
          KRONA_WORKER_POLL_INTERVAL: '500ms',
          KRONA_WORKER_SHUTDOWN_GRACE: '100ms',
        },
        pass: () => {
          passCount++;
          return 0;
        },
        signalSource: mockSignals,
        logger: mockLogger,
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

    it('guard: stop() unregisters listeners when signal source only provides addListener/removeListener', async () => {
      const listeners = new Map<string, Array<(...args: readonly unknown[]) => void>>();
      const minimalSignals: ProcessSignalSource = {
        addListener(event: string, listener: (...args: readonly unknown[]) => void) {
          const list = listeners.get(event) ?? [];
          list.push(listener);
          listeners.set(event, list);
        },
        removeListener(event: string, listener: (...args: readonly unknown[]) => void) {
          const list = listeners.get(event) ?? [];
          listeners.set(
            event,
            list.filter((l) => l !== listener),
          );
        },
      };
      const mockLogger = createMockLogger();

      const worker = await startWorker({
        env: {
          KRONA_WORKER_POLL_INTERVAL: '500ms',
          KRONA_WORKER_SHUTDOWN_GRACE: '100ms',
        },
        pass: () => 0,
        signalSource: minimalSignals,
        logger: mockLogger,
      });

      expect((listeners.get('SIGTERM') ?? []).length).toEqual(1);
      expect((listeners.get('SIGINT') ?? []).length).toEqual(1);

      await worker.stop();

      expect((listeners.get('SIGTERM') ?? []).length).toEqual(0);
      expect((listeners.get('SIGINT') ?? []).length).toEqual(0);
    });
  });

  describe('Options propagation: sleep and onError', () => {
    it('propagates custom sleep and onError to WorkerLoop', async () => {
      const errors: unknown[] = [];
      let sleepCalls = 0;
      const mockSignals = createMockSignalEmitter();
      const mockLogger = createMockLogger();

      const worker = await startWorker({
        env: {
          KRONA_WORKER_POLL_INTERVAL: '500ms',
          KRONA_WORKER_SHUTDOWN_GRACE: '100ms',
        },
        pass: () => {
          throw new Error('pass failure inside worker');
        },
        signalSource: mockSignals,
        logger: mockLogger,
        onError: (err) => {
          errors.push(err);
        },
        sleep: () => {
          sleepCalls++;
          return new Promise<void>((resolve) => setTimeout(resolve, 5));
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
