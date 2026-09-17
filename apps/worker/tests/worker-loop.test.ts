import { describe, it, expect, vi } from 'vitest';
import {
  WorkerLoop,
  subscribeWorkerSignals,
  loadWorkerConfig,
  type WorkerPassResult,
  type ProcessSignalSource,
  type WorkerSignalTarget,
  type WorkerLoopOptions,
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

describe('FND-WRK-3: WorkerLoop and signal subscription', () => {
  describe('Initialization and Configuration', () => {
    it('creates instance via constructor or create static method', () => {
      // WorkerLoop without pass must throw an error (no default pass)
      expect(() => new WorkerLoop({ batchSize: 20 } as unknown as WorkerLoopOptions)).toThrow(TypeError);
      expect(() => WorkerLoop.create({ batchSize: 30 } as unknown as WorkerLoopOptions)).toThrow(TypeError);
      expect(() => new WorkerLoop({ pass: 'invalid' } as unknown as WorkerLoopOptions)).toThrow(TypeError);
      expect(() => new WorkerLoop({ pass: null } as unknown as WorkerLoopOptions)).toThrow(TypeError);
      expect(() => new WorkerLoop({ pass: undefined } as unknown as WorkerLoopOptions)).toThrow(TypeError);

      const loop1 = new WorkerLoop({ batchSize: 20, pass: () => 0 });
      const loop2 = WorkerLoop.create({ batchSize: 30, pass: () => 0 });

      expect(loop1).toBeInstanceOf(WorkerLoop);
      expect(loop2).toBeInstanceOf(WorkerLoop);
    });

    it('loads settings from loadWorkerConfig and respects direct overrides', async () => {
      const configRes = loadWorkerConfig({
        KRONA_WORKER_POLL_INTERVAL: '4s',
        KRONA_WORKER_BATCH_SIZE: '25',
        KRONA_WORKER_CONCURRENCY: '6',
        KRONA_WORKER_SHUTDOWN_GRACE: '15s',
      });
      expect(configRes.ok).toEqual(true);
      if (!configRes.ok) {
        return;
      }
      const config = configRes.value;

      const pollSleepCalls: number[] = [];
      let passCount = 0;

      const loop = new WorkerLoop({
        config,
        pass: async () => {
          passCount++;
          if (passCount >= 2) {
            void loop.stop();
          }
          return 5; // less than batchSize (25)
        },
        sleep: (ms) => {
          if (ms === config.pollIntervalMs) {
            pollSleepCalls.push(ms);
          }
          return Promise.resolve();
        },
      });

      await loop.start();

      expect(passCount).toEqual(2);
      expect(pollSleepCalls).toEqual([4000]);
    });
  });

  describe('Pass results extraction', () => {
    it('handles numeric count, object shapes and ok: true shapes', async () => {
      const testCases: readonly WorkerPassResult[] = [
        10,
        { claimedCount: 10 },
        { claimed: 10 },
        { count: 10 },
        { ok: true, value: { claimedCount: 10 } },
      ];

      for (const passResult of testCases) {
        const pollSleepCalls: number[] = [];
        let executions = 0;
        const loop = new WorkerLoop({
          batchSize: 10,
          pollIntervalMs: 500,
          pass: async () => {
            executions++;
            if (executions === 1) {
              return passResult;
            }
            void loop.stop();
            return 0;
          },
          sleep: (ms) => {
            if (ms === 500) {
              pollSleepCalls.push(ms);
            }
            return Promise.resolve();
          },
        });

        await loop.start();
        expect(executions).toEqual(2);
        // Because first pass was full (10), no sleep after pass 1
        expect(pollSleepCalls).toEqual([]);
      }
    });
  });

  describe('Acceptance Criteria Guards (10 Corruptions)', () => {
    it('guard 1: fails if passes overlap (next pass starts before previous settles)', async () => {
      let activePasses = 0;
      let maxConcurrentPasses = 0;
      let passCount = 0;

      const loop = new WorkerLoop({
        batchSize: 10,
        pollIntervalMs: 10,
        pass: async () => {
          activePasses++;
          maxConcurrentPasses = Math.max(maxConcurrentPasses, activePasses);
          passCount++;

          // simulate async execution delay
          await flushMicrotasks(2);

          activePasses--;
          if (passCount >= 4) {
            void loop.stop();
          }
          return 10;
        },
        sleep: () => Promise.resolve(),
      });

      await loop.start();

      expect(passCount).toEqual(4);
      expect(maxConcurrentPasses).toEqual(1);
      expect(activePasses).toEqual(0);
    });

    it('guard 2: fails if pause is not respected after incomplete pass (< batchSize)', async () => {
      const pollSleepCalls: number[] = [];
      let passCount = 0;

      const loop = new WorkerLoop({
        batchSize: 50,
        pollIntervalMs: 1200,
        pass: async () => {
          passCount++;
          if (passCount >= 2) {
            void loop.stop();
          }
          return 15; // incomplete: 15 < 50
        },
        sleep: (ms) => {
          if (ms === 1200) {
            pollSleepCalls.push(ms);
          }
          return Promise.resolve();
        },
      });

      await loop.start();

      expect(passCount).toEqual(2);
      expect(pollSleepCalls).toEqual([1200]);
    });

    it('guard 3: fails if loop pauses after full pass (claimedCount === batchSize)', async () => {
      const pollSleepCalls: number[] = [];
      let passCount = 0;
      const sleepCallsAfterPass1: number[] = [];

      const loop = new WorkerLoop({
        batchSize: 20,
        pollIntervalMs: 800,
        pass: async () => {
          passCount++;
          if (passCount === 1) {
            return 20; // exactly full batch
          }
          if (passCount === 2) {
            sleepCallsAfterPass1.push(...pollSleepCalls);
            void loop.stop();
            return 5; // incomplete batch
          }
          return 0;
        },
        sleep: (ms) => {
          if (ms === 800) {
            pollSleepCalls.push(ms);
          }
          return Promise.resolve();
        },
      });

      await loop.start();

      expect(passCount).toEqual(2);
      expect(sleepCallsAfterPass1).toEqual([]);
    });

    it('guard 4: fails if pass failure halts the loop', async () => {
      let passCount = 0;
      const caughtErrors: unknown[] = [];

      const loop = new WorkerLoop({
        batchSize: 10,
        pollIntervalMs: 100,
        pass: async () => {
          passCount++;
          if (passCount === 1) {
            throw new Error('database connection refused');
          }
          if (passCount === 2) {
            void loop.stop();
            return 4;
          }
          return 0;
        },
        onError: (err) => {
          caughtErrors.push(err);
        },
        sleep: () => Promise.resolve(),
      });

      await loop.start();

      expect(passCount).toEqual(2);
      expect(caughtErrors.length).toEqual(1);
      const err = caughtErrors[0];
      expect(err).toBeInstanceOf(Error);
      expect((err as Error).message).toEqual('database connection refused');
    });

    it('guard 5: fails if next pass after failure starts without pause', async () => {
      const pollSleepCalls: number[] = [];
      let passCount = 0;
      const sleepBeforePass2: number[] = [];

      const loop = new WorkerLoop({
        batchSize: 10,
        pollIntervalMs: 1500,
        pass: async () => {
          passCount++;
          if (passCount === 1) {
            return { ok: false, error: new Error('pass query failed') };
          }
          if (passCount === 2) {
            sleepBeforePass2.push(...pollSleepCalls);
            void loop.stop();
            return 0;
          }
          return 0;
        },
        onError: () => {
          // handled
        },
        sleep: (ms) => {
          if (ms === 1500) {
            pollSleepCalls.push(ms);
          }
          return Promise.resolve();
        },
      });

      await loop.start();

      expect(passCount).toEqual(2);
      expect(sleepBeforePass2).toEqual([1500]);
    });

    it('guard 6: fails if stop does not await active pass in progress', async () => {
      let passStarted = false;
      let passFinished = false;
      let passResolve!: (val: number) => void;
      const passDeferred = new Promise<number>((resolve) => {
        passResolve = resolve;
      });

      let passCount = 0;
      const loop = new WorkerLoop({
        batchSize: 10,
        shutdownGraceMs: 5000,
        pass: () => {
          passCount++;
          if (passCount === 1) {
            passStarted = true;
            return passDeferred;
          }
          return 0;
        },
        sleep: (ms) => {
          if (ms === 5000) {
            // Grace timeout: keep pending so pass has time to finish
            return new Promise<void>(() => {});
          }
          return Promise.resolve();
        },
      });

      const startPromise = loop.start();

      await flushMicrotasks(2);
      expect(passStarted).toEqual(true);

      let stopSettled = false;
      const stopPromise = loop.stop().then((res) => {
        stopSettled = true;
        return res;
      });

      await flushMicrotasks(2);
      expect(stopSettled).toEqual(false);
      expect(passFinished).toEqual(false);

      passFinished = true;
      passResolve(5);

      const stopResult = await stopPromise;
      await startPromise;

      expect(stopSettled).toEqual(true);
      expect(passFinished).toEqual(true);
      expect(stopResult.status).toEqual('completed');
      expect(stopResult.outcome).toEqual('completed');
      expect(stopResult.ok).toEqual(true);
      expect(stopResult.completed).toEqual(true);
      expect(stopResult.timedOut).toEqual(false);
    });

    it('guard 7: fails if stop waits longer than shutdownGraceMs on hanging pass', async () => {
      let passStarted = false;
      const hangingDeferred = new Promise<number>(() => {
        // never resolves
      });
      const sleepCallsDuringStop: number[] = [];

      const loop = new WorkerLoop({
        batchSize: 10,
        shutdownGraceMs: 2500,
        pass: () => {
          passStarted = true;
          return hangingDeferred;
        },
        sleep: (ms) => {
          if (ms === 2500) {
            sleepCallsDuringStop.push(ms);
            // resolve immediately to simulate elapsed grace time
            return Promise.resolve();
          }
          return Promise.resolve();
        },
      });

      void loop.start();

      await flushMicrotasks(2);
      expect(passStarted).toEqual(true);

      const stopResult = await loop.stop();

      expect(stopResult.status).toEqual('timeout');
      expect(stopResult.outcome).toEqual('timeout');
      expect(stopResult.ok).toEqual(false);
      expect(stopResult.completed).toEqual(false);
      expect(stopResult.timedOut).toEqual(true);
      expect(stopResult.timeout).toEqual(true);
      expect(sleepCallsDuringStop).toEqual([2500]);
    });

    it('guard 8: fails if new pass starts after loop stop', async () => {
      let passCount = 0;

      const loop = new WorkerLoop({
        batchSize: 10,
        pollIntervalMs: 50,
        pass: async () => {
          passCount++;
          if (passCount > 1) {
            throw new Error('loop failed to stop after stop()');
          }
          return 0;
        },
        sleep: () => Promise.resolve(),
      });

      const startPromise = loop.start();
      await flushMicrotasks(2);

      const stopResult = await loop.stop();
      await startPromise;

      expect(stopResult.status).toEqual('completed');
      expect(passCount).toEqual(1);

      await flushMicrotasks(10);

      expect(passCount).toEqual(1);
    });

    it('guard 9: fails if SIGTERM listener is not subscribed on process signal source', () => {
      let stopCalled = false;
      const mockSource = createMockSignalEmitter();
      const mockTarget: WorkerSignalTarget = {
        stop: () => {
          stopCalled = true;
          return Promise.resolve({
            status: 'completed',
            outcome: 'completed',
            ok: true,
            success: true,
            completed: true,
            timedOut: false,
            timeout: false,
          });
        },
      };

      const unsubscribe = subscribeWorkerSignals(mockTarget, mockSource);

      expect(mockSource.listenerCount('SIGTERM')).toEqual(1);
      expect(mockSource.listenerCount('SIGINT')).toEqual(1);

      mockSource.emit('SIGTERM');
      expect(stopCalled).toEqual(true);

      unsubscribe();
    });

    it('guard 10: fails if unsubscribe does not remove signal listeners', () => {
      const mockSource = createMockSignalEmitter();
      let stopCount = 0;
      const mockTarget = () => {
        stopCount++;
      };

      const unsubscribe = subscribeWorkerSignals(mockTarget, mockSource);

      expect(mockSource.listenerCount('SIGTERM')).toEqual(1);
      expect(mockSource.listenerCount('SIGINT')).toEqual(1);

      unsubscribe();

      expect(mockSource.listenerCount('SIGTERM')).toEqual(0);
      expect(mockSource.listenerCount('SIGINT')).toEqual(0);

      mockSource.emit('SIGTERM');
      mockSource.emit('SIGINT');
      expect(stopCount).toEqual(0);

      // Calling unsubscribe again is safe
      unsubscribe();
      expect(mockSource.listenerCount('SIGTERM')).toEqual(0);
      expect(mockSource.listenerCount('SIGINT')).toEqual(0);
    });

    it('guard 11: fails if pause timer is not cancelled upon stop or wake', async () => {
      vi.useFakeTimers();
      try {
        let passCount = 0;
        const loop = new WorkerLoop({
          batchSize: 10,
          pollIntervalMs: 60_000,
          pass: () => {
            passCount++;
            return 0; // incomplete pass -> pauses
          },
        });

        const startPromise = loop.start();
        await vi.advanceTimersByTimeAsync(0);

        expect(passCount).toEqual(1);
        expect(vi.getTimerCount()).toBeGreaterThanOrEqual(1);

        loop.wake();
        await vi.advanceTimersByTimeAsync(0);

        const stopResult = await loop.stop();
        await startPromise;

        expect(stopResult.ok).toEqual(true);
        expect(stopResult.status).toEqual('completed');
        expect(vi.getTimerCount()).toEqual(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it('guard 12: fails if shutdown grace timer is not cancelled after pass completion', async () => {
      vi.useFakeTimers();
      try {
        let finishPass!: () => void;
        const passDeferred = new Promise<number>((resolve) => {
          finishPass = () => resolve(5);
        });

        let passCount = 0;
        const loop = new WorkerLoop({
          batchSize: 10,
          shutdownGraceMs: 30_000,
          pass: () => {
            passCount++;
            return passDeferred;
          },
        });

        const startPromise = loop.start();
        await vi.advanceTimersByTimeAsync(0);
        expect(passCount).toEqual(1);

        const stopPromise = loop.stop();
        await vi.advanceTimersByTimeAsync(0);

        expect(vi.getTimerCount()).toBeGreaterThanOrEqual(1);

        finishPass();
        const stopResult = await stopPromise;
        await startPromise;

        expect(stopResult.ok).toEqual(true);
        expect(stopResult.status).toEqual('completed');
        expect(vi.getTimerCount()).toEqual(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it('guard 13: fails if unsubscribe does not remove signal listeners via removeListener when off is absent', () => {
      const listeners = new Map<string, Array<(...args: readonly unknown[]) => void>>();
      const sourceWithOnlyRemoveListener: ProcessSignalSource = {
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

      let stopCalled = false;
      const target = {
        stop: () => {
          stopCalled = true;
          return Promise.resolve({
            status: 'completed' as const,
            outcome: 'completed' as const,
            ok: true,
            completed: true,
            timedOut: false,
          });
        },
      };

      const unsubscribe = subscribeWorkerSignals(target, sourceWithOnlyRemoveListener);

      expect((listeners.get('SIGTERM') ?? []).length).toEqual(1);
      expect((listeners.get('SIGINT') ?? []).length).toEqual(1);

      unsubscribe();

      expect((listeners.get('SIGTERM') ?? []).length).toEqual(0);
      expect((listeners.get('SIGINT') ?? []).length).toEqual(0);

      const termListeners = listeners.get('SIGTERM') ?? [];
      for (const l of termListeners) {
        l();
      }
      expect(stopCalled).toEqual(false);
    });
  });

  describe('Edge cases and invariants', () => {
    it('stop is idempotent and safe when called multiple times', async () => {
      let passCount = 0;
      const loop = new WorkerLoop({
        batchSize: 10,
        pass: async () => {
          passCount++;
          if (passCount >= 5) {
            void loop.stop();
          }
          return 0;
        },
        sleep: () => Promise.resolve(),
      });

      void loop.start();
      await flushMicrotasks(2);

      const res1 = await loop.stop();
      const res2 = await loop.stop();
      const res3 = await loop.stop();

      expect(passCount).toBeGreaterThanOrEqual(1);
      expect(res1.status).toEqual('completed');
      expect(res2.status).toEqual('completed');
      expect(res3.status).toEqual('completed');
      expect(res1).toEqual(res2);
      expect(res2).toEqual(res3);
    });

    it('interrupts sleeping pause immediately on stop', async () => {
      let passCount = 0;
      let sleepStarted = false;

      const loop = new WorkerLoop({
        batchSize: 10,
        pollIntervalMs: 60000,
        pass: async () => {
          passCount++;
          if (passCount >= 3) {
            void loop.stop();
          }
          return 0;
        },
        sleep: (ms) => {
          if (ms === 60000) {
            sleepStarted = true;
            // Returns promise that never finishes on its own
            return new Promise<void>(() => {});
          }
          return Promise.resolve();
        },
      });

      void loop.start();
      await flushMicrotasks(5);
      expect(sleepStarted).toEqual(true);

      const stopResult = await loop.stop();
      expect(stopResult.status).toEqual('completed');
      expect(passCount).toEqual(1);
    });

    it('does not crash if onError throws an exception', async () => {
      let passCount = 0;
      const loop = new WorkerLoop({
        batchSize: 10,
        pollIntervalMs: 50,
        pass: async () => {
          passCount++;
          if (passCount === 1) {
            throw new Error('primary failure');
          }
          void loop.stop();
          return 0;
        },
        onError: () => {
          throw new Error('logger crashed');
        },
        sleep: () => Promise.resolve(),
      });

      await loop.start();
      expect(passCount).toEqual(2);
    });

    it('supports inverted arguments in subscribeWorkerSignals', () => {
      const mockSource = createMockSignalEmitter();
      let stopped = false;
      const target = {
        stop: () => {
          stopped = true;
        },
      };

      const unsub = subscribeWorkerSignals(mockSource, target);
      expect(mockSource.listenerCount('SIGTERM')).toEqual(1);

      mockSource.emit('SIGINT');
      expect(stopped).toEqual(true);
      unsub();
      expect(mockSource.listenerCount('SIGINT')).toEqual(0);
    });
  });
});
