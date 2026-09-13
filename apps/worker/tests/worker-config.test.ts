import { describe, expect, it } from 'vitest';
import { isErr, isOk, ValidationError, type Result } from '@krona/core';
import { loadWorkerConfig, type WorkerConfig } from '../src/index.js';
import { loadWorkerConfig as loadWorkerConfigDirect } from '../src/worker-config.js';

describe('WORKER-2 — loadWorkerConfig', () => {
  function expectOk(result: Result<WorkerConfig, ValidationError>): WorkerConfig {
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) {
      throw new Error(`Expected ok result, got error: ${JSON.stringify(result.error)}`);
    }
    return result.value;
  }

  function expectError(result: Result<WorkerConfig, ValidationError>): ValidationError {
    expect(isErr(result)).toBe(true);
    if (isOk(result)) {
      throw new Error(`Expected error result, got value: ${JSON.stringify(result.value)}`);
    }
    expect(result.error).toBeInstanceOf(ValidationError);
    return result.error;
  }

  function getDetails(err: ValidationError): Record<string, unknown> {
    const errRecord = err as unknown as Record<string, unknown>;
    const details = (err.details ?? errRecord) as Record<string, unknown>;
    return {
      field: details.field ?? errRecord.field,
      reason: details.reason ?? errRecord.reason,
      ...details,
    };
  }

  describe('Surface and Exports', () => {
    it('exports loadWorkerConfig from apps/worker/src/index.ts', () => {
      expect(typeof loadWorkerConfig).toBe('function');
    });

    it('exports loadWorkerConfig from apps/worker/src/worker-config.ts directly', () => {
      expect(typeof loadWorkerConfigDirect).toBe('function');
      expect(loadWorkerConfigDirect).toBe(loadWorkerConfig);
    });
  });

  describe('Requirement 1: env input validation and prototype safety', () => {
    it('rejects non-object inputs (null, undefined, primitives, array)', () => {
      const invalidInputs = [
        null,
        undefined,
        [],
        ['KRONA_WORKER_BATCH_SIZE', '10'],
        42,
        0,
        -1,
        'string-env',
        true,
        false,
        Symbol('env'),
      ];

      for (const input of invalidInputs) {
        const err = expectError(loadWorkerConfig(input));
        const details = getDetails(err);
        expect(details.field).toBe('env');
        expect(details.reason).toBe('invalid_type');
      }
    });

    it('is prototype-safe: ignores inherited properties from prototype chain', () => {
      const proto = {
        KRONA_WORKER_POLL_INTERVAL: '10s',
        KRONA_WORKER_SHUTDOWN_GRACE: '45s',
        KRONA_WORKER_BATCH_SIZE: '100',
        KRONA_WORKER_CONCURRENCY: '10',
      };
      const env = Object.create(proto);

      const config = expectOk(loadWorkerConfig(env));
      expect(config).toEqual({
        pollIntervalMs: 5000,
        shutdownGraceMs: 30000,
        batchSize: 50,
        concurrency: 4,
      });
    });

    it('handles null-prototype objects cleanly without crashing', () => {
      const env = Object.create(null);
      env.KRONA_WORKER_BATCH_SIZE = '25';
      env.KRONA_WORKER_CONCURRENCY = '5';

      const config = expectOk(loadWorkerConfig(env));
      expect(config.batchSize).toBe(25);
      expect(config.concurrency).toBe(5);
      expect(config.pollIntervalMs).toBe(5000);
      expect(config.shutdownGraceMs).toBe(30000);
    });

    it('does not read process.env inside the function', () => {
      const oldEnv = { ...process.env };
      try {
        process.env.KRONA_WORKER_BATCH_SIZE = '999';
        process.env.KRONA_WORKER_CONCURRENCY = '99';
        process.env.KRONA_WORKER_POLL_INTERVAL = '50s';
        process.env.KRONA_WORKER_SHUTDOWN_GRACE = '500s';

        const config = expectOk(loadWorkerConfig({}));
        expect(config.batchSize).toBe(50);
        expect(config.concurrency).toBe(4);
        expect(config.pollIntervalMs).toBe(5000);
        expect(config.shutdownGraceMs).toBe(30000);
      } finally {
        process.env = oldEnv;
      }
    });
  });

  describe('Requirement 2: Default values for missing keys and empty strings', () => {
    it('returns default values when passed empty object {}', () => {
      const config = expectOk(loadWorkerConfig({}));
      expect(config).toEqual({
        pollIntervalMs: 5000,
        shutdownGraceMs: 30000,
        batchSize: 50,
        concurrency: 4,
      });
    });

    it('returns default values when keys are set to empty string ""', () => {
      const env = {
        KRONA_WORKER_POLL_INTERVAL: '',
        KRONA_WORKER_SHUTDOWN_GRACE: '',
        KRONA_WORKER_BATCH_SIZE: '',
        KRONA_WORKER_CONCURRENCY: '',
      };
      const config = expectOk(loadWorkerConfig(env));
      expect(config).toEqual({
        pollIntervalMs: 5000,
        shutdownGraceMs: 30000,
        batchSize: 50,
        concurrency: 4,
      });
    });

    it('allows overriding each key individually while keeping defaults for others', () => {
      // Override poll interval only
      const cfg1 = expectOk(loadWorkerConfig({ KRONA_WORKER_POLL_INTERVAL: '10s' }));
      expect(cfg1).toEqual({
        pollIntervalMs: 10000,
        shutdownGraceMs: 30000,
        batchSize: 50,
        concurrency: 4,
      });

      // Override shutdown grace only
      const cfg2 = expectOk(loadWorkerConfig({ KRONA_WORKER_SHUTDOWN_GRACE: '1m' }));
      expect(cfg2).toEqual({
        pollIntervalMs: 5000,
        shutdownGraceMs: 60000,
        batchSize: 50,
        concurrency: 4,
      });

      // Override batch size only
      const cfg3 = expectOk(loadWorkerConfig({ KRONA_WORKER_BATCH_SIZE: '100' }));
      expect(cfg3).toEqual({
        pollIntervalMs: 5000,
        shutdownGraceMs: 30000,
        batchSize: 100,
        concurrency: 4,
      });

      // Override concurrency only
      const cfg4 = expectOk(loadWorkerConfig({ KRONA_WORKER_CONCURRENCY: '16' }));
      expect(cfg4).toEqual({
        pollIntervalMs: 5000,
        shutdownGraceMs: 30000,
        batchSize: 50,
        concurrency: 16,
      });
    });

    it('allows overriding all keys at once', () => {
      const config = expectOk(
        loadWorkerConfig({
          KRONA_WORKER_POLL_INTERVAL: '2s',
          KRONA_WORKER_SHUTDOWN_GRACE: '15s',
          KRONA_WORKER_BATCH_SIZE: '200',
          KRONA_WORKER_CONCURRENCY: '20',
        })
      );
      expect(config).toEqual({
        pollIntervalMs: 2000,
        shutdownGraceMs: 15000,
        batchSize: 200,
        concurrency: 20,
      });
    });
  });

  describe('Requirement 3: Interval validation and parseDuration integration', () => {
    it('rejects non-string values for KRONA_WORKER_POLL_INTERVAL', () => {
      const invalidValues = [1000, true, false, {}, [], null];
      for (const val of invalidValues) {
        const err = expectError(loadWorkerConfig({ KRONA_WORKER_POLL_INTERVAL: val }));
        const details = getDetails(err);
        expect(details.field).toBe('KRONA_WORKER_POLL_INTERVAL');
        expect(details.reason).toBe('invalid_type');
      }
    });

    it('rejects non-string values for KRONA_WORKER_SHUTDOWN_GRACE', () => {
      const invalidValues = [30000, true, false, {}, [], null];
      for (const val of invalidValues) {
        const err = expectError(loadWorkerConfig({ KRONA_WORKER_SHUTDOWN_GRACE: val }));
        const details = getDetails(err);
        expect(details.field).toBe('KRONA_WORKER_SHUTDOWN_GRACE');
        expect(details.reason).toBe('invalid_type');
      }
    });

    it('forwards parseDuration error directly without wrapping for poll interval', () => {
      // Invalid unit
      const errUnit = expectError(loadWorkerConfig({ KRONA_WORKER_POLL_INTERVAL: '10x' }));
      const detailsUnit = getDetails(errUnit);
      expect(detailsUnit.field).toBe('duration');
      expect(detailsUnit.reason).toBe('invalid_unit');

      // Invalid value (e.g. negative or fractional or zero)
      const errVal = expectError(loadWorkerConfig({ KRONA_WORKER_POLL_INTERVAL: '-5s' }));
      const detailsVal = getDetails(errVal);
      expect(detailsVal.field).toBe('duration');
      expect(detailsVal.reason).toBe('invalid_value');

      const errZero = expectError(loadWorkerConfig({ KRONA_WORKER_POLL_INTERVAL: '0s' }));
      const detailsZero = getDetails(errZero);
      expect(detailsZero.field).toBe('duration');
      expect(detailsZero.reason).toBe('invalid_value');
    });

    it('forwards parseDuration error directly without wrapping for shutdown grace', () => {
      // Invalid unit
      const errUnit = expectError(loadWorkerConfig({ KRONA_WORKER_SHUTDOWN_GRACE: '20days_typo' }));
      const detailsUnit = getDetails(errUnit);
      expect(detailsUnit.field).toBe('duration');
      expect(detailsUnit.reason).toBe('invalid_unit');

      // Invalid value
      const errVal = expectError(loadWorkerConfig({ KRONA_WORKER_SHUTDOWN_GRACE: '1.5m' }));
      const detailsVal = getDetails(errVal);
      expect(detailsVal.field).toBe('duration');
      expect(detailsVal.reason).toBe('invalid_value');
    });
  });

  describe('Requirement 4: Integer validation (regex ^[1-9]\\d*$ and BigInt parsing)', () => {
    it('rejects invalid strings for KRONA_WORKER_BATCH_SIZE (0, negative, leading zero, fractional, non-numeric, whitespace)', () => {
      const invalidCases = [
        '0',
        '-1',
        '-50',
        '+50',
        '007',
        '050',
        '1.5',
        '50.0',
        'abc',
        '50 ',
        ' 50',
        '50\n',
        '1e2',
        'NaN',
        'Infinity',
        '10_000',
      ];

      for (const val of invalidCases) {
        const err = expectError(loadWorkerConfig({ KRONA_WORKER_BATCH_SIZE: val }));
        const details = getDetails(err);
        expect(details.field).toBe('KRONA_WORKER_BATCH_SIZE');
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects non-string values for KRONA_WORKER_BATCH_SIZE', () => {
      const nonStrings = [50, true, false, {}, [], null];
      for (const val of nonStrings) {
        const err = expectError(loadWorkerConfig({ KRONA_WORKER_BATCH_SIZE: val }));
        const details = getDetails(err);
        expect(details.field).toBe('KRONA_WORKER_BATCH_SIZE');
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects invalid strings for KRONA_WORKER_CONCURRENCY', () => {
      const invalidCases = [
        '0',
        '-4',
        '+4',
        '04',
        '004',
        '2.5',
        'four',
        '4 ',
        ' 4',
        '1e1',
      ];

      for (const val of invalidCases) {
        const err = expectError(loadWorkerConfig({ KRONA_WORKER_CONCURRENCY: val }));
        const details = getDetails(err);
        expect(details.field).toBe('KRONA_WORKER_CONCURRENCY');
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('rejects non-string values for KRONA_WORKER_CONCURRENCY', () => {
      const nonStrings = [4, true, false, {}, [], null];
      for (const val of nonStrings) {
        const err = expectError(loadWorkerConfig({ KRONA_WORKER_CONCURRENCY: val }));
        const details = getDetails(err);
        expect(details.field).toBe('KRONA_WORKER_CONCURRENCY');
        expect(details.reason).toBe('invalid_value');
      }
    });

    it('handles extremely large integers without crashing (BigInt safety)', () => {
      const hugeVal = '9999999999999999999999999999999999999999';
      const errBatch = expectError(loadWorkerConfig({ KRONA_WORKER_BATCH_SIZE: hugeVal }));
      const detailsBatch = getDetails(errBatch);
      expect(detailsBatch.field).toBe('KRONA_WORKER_BATCH_SIZE');
      expect(detailsBatch.reason).toBe('out_of_range');

      const errConc = expectError(
        loadWorkerConfig({
          KRONA_WORKER_BATCH_SIZE: '1000',
          KRONA_WORKER_CONCURRENCY: hugeVal,
        })
      );
      const detailsConc = getDetails(errConc);
      expect(detailsConc.field).toBe('KRONA_WORKER_CONCURRENCY');
      expect(detailsConc.reason).toBe('out_of_range');
    });
  });

  describe('Requirement 5: Bounds and Range validation (out_of_range)', () => {
    describe('pollIntervalMs: [100 .. 3600000]', () => {
      it('accepts boundary values (100ms and 3600000ms / 1h)', () => {
        const lower = expectOk(loadWorkerConfig({ KRONA_WORKER_POLL_INTERVAL: '100ms' }));
        expect(lower.pollIntervalMs).toBe(100);

        const upper = expectOk(loadWorkerConfig({ KRONA_WORKER_POLL_INTERVAL: '1h' }));
        expect(upper.pollIntervalMs).toBe(3600000);

        const upperMs = expectOk(loadWorkerConfig({ KRONA_WORKER_POLL_INTERVAL: '3600000ms' }));
        expect(upperMs.pollIntervalMs).toBe(3600000);
      });

      it('rejects below 100ms', () => {
        const err99 = expectError(loadWorkerConfig({ KRONA_WORKER_POLL_INTERVAL: '99ms' }));
        const details99 = getDetails(err99);
        expect(details99.field).toBe('KRONA_WORKER_POLL_INTERVAL');
        expect(details99.reason).toBe('out_of_range');

        const err1 = expectError(loadWorkerConfig({ KRONA_WORKER_POLL_INTERVAL: '1ms' }));
        const details1 = getDetails(err1);
        expect(details1.field).toBe('KRONA_WORKER_POLL_INTERVAL');
        expect(details1.reason).toBe('out_of_range');
      });

      it('rejects above 3600000ms', () => {
        const errAbove = expectError(loadWorkerConfig({ KRONA_WORKER_POLL_INTERVAL: '3600001ms' }));
        const detailsAbove = getDetails(errAbove);
        expect(detailsAbove.field).toBe('KRONA_WORKER_POLL_INTERVAL');
        expect(detailsAbove.reason).toBe('out_of_range');

        const err2h = expectError(loadWorkerConfig({ KRONA_WORKER_POLL_INTERVAL: '2h' }));
        const details2h = getDetails(err2h);
        expect(details2h.field).toBe('KRONA_WORKER_POLL_INTERVAL');
        expect(details2h.reason).toBe('out_of_range');
      });
    });

    describe('shutdownGraceMs: [0 .. 600000]', () => {
      it('accepts upper boundary value (600000ms / 10m)', () => {
        const upper = expectOk(loadWorkerConfig({ KRONA_WORKER_SHUTDOWN_GRACE: '10m' }));
        expect(upper.shutdownGraceMs).toBe(600000);

        const upperMs = expectOk(loadWorkerConfig({ KRONA_WORKER_SHUTDOWN_GRACE: '600000ms' }));
        expect(upperMs.shutdownGraceMs).toBe(600000);
      });

      it('rejects above 600000ms', () => {
        const errAbove = expectError(loadWorkerConfig({ KRONA_WORKER_SHUTDOWN_GRACE: '600001ms' }));
        const detailsAbove = getDetails(errAbove);
        expect(detailsAbove.field).toBe('KRONA_WORKER_SHUTDOWN_GRACE');
        expect(detailsAbove.reason).toBe('out_of_range');

        const err11m = expectError(loadWorkerConfig({ KRONA_WORKER_SHUTDOWN_GRACE: '11m' }));
        const details11m = getDetails(err11m);
        expect(details11m.field).toBe('KRONA_WORKER_SHUTDOWN_GRACE');
        expect(details11m.reason).toBe('out_of_range');
      });
    });

    describe('batchSize: [1 .. 10000]', () => {
      it('accepts boundary values (1 and 10000)', () => {
        // With batchSize 1, concurrency must also be 1 (concurrency <= batchSize)
        const lower = expectOk(
          loadWorkerConfig({
            KRONA_WORKER_BATCH_SIZE: '1',
            KRONA_WORKER_CONCURRENCY: '1',
          })
        );
        expect(lower.batchSize).toBe(1);

        const upper = expectOk(loadWorkerConfig({ KRONA_WORKER_BATCH_SIZE: '10000' }));
        expect(upper.batchSize).toBe(10000);
      });

      it('rejects above 10000', () => {
        const err10001 = expectError(loadWorkerConfig({ KRONA_WORKER_BATCH_SIZE: '10001' }));
        const details10001 = getDetails(err10001);
        expect(details10001.field).toBe('KRONA_WORKER_BATCH_SIZE');
        expect(details10001.reason).toBe('out_of_range');

        const errHuge = expectError(loadWorkerConfig({ KRONA_WORKER_BATCH_SIZE: '50000' }));
        const detailsHuge = getDetails(errHuge);
        expect(detailsHuge.field).toBe('KRONA_WORKER_BATCH_SIZE');
        expect(detailsHuge.reason).toBe('out_of_range');
      });
    });

    describe('concurrency: [1 .. 256]', () => {
      it('accepts boundary values (1 and 256 when batchSize >= 256)', () => {
        const lower = expectOk(loadWorkerConfig({ KRONA_WORKER_CONCURRENCY: '1' }));
        expect(lower.concurrency).toBe(1);

        const upper = expectOk(
          loadWorkerConfig({
            KRONA_WORKER_BATCH_SIZE: '500',
            KRONA_WORKER_CONCURRENCY: '256',
          })
        );
        expect(upper.concurrency).toBe(256);
      });

      it('rejects above 256 even if batchSize is larger', () => {
        const err257 = expectError(
          loadWorkerConfig({
            KRONA_WORKER_BATCH_SIZE: '1000',
            KRONA_WORKER_CONCURRENCY: '257',
          })
        );
        const details257 = getDetails(err257);
        expect(details257.field).toBe('KRONA_WORKER_CONCURRENCY');
        expect(details257.reason).toBe('out_of_range');

        const errHuge = expectError(
          loadWorkerConfig({
            KRONA_WORKER_BATCH_SIZE: '1000',
            KRONA_WORKER_CONCURRENCY: '500',
          })
        );
        const detailsHuge = getDetails(errHuge);
        expect(detailsHuge.field).toBe('KRONA_WORKER_CONCURRENCY');
        expect(detailsHuge.reason).toBe('out_of_range');
      });
    });
  });

  describe('Requirement 6: Invariant concurrency <= batchSize', () => {
    it('accepts when concurrency equals batchSize', () => {
      const eq1 = expectOk(
        loadWorkerConfig({
          KRONA_WORKER_BATCH_SIZE: '1',
          KRONA_WORKER_CONCURRENCY: '1',
        })
      );
      expect(eq1.batchSize).toBe(1);
      expect(eq1.concurrency).toBe(1);

      const eq10 = expectOk(
        loadWorkerConfig({
          KRONA_WORKER_BATCH_SIZE: '10',
          KRONA_WORKER_CONCURRENCY: '10',
        })
      );
      expect(eq10.batchSize).toBe(10);
      expect(eq10.concurrency).toBe(10);

      const eq50 = expectOk(
        loadWorkerConfig({
          KRONA_WORKER_BATCH_SIZE: '50',
          KRONA_WORKER_CONCURRENCY: '50',
        })
      );
      expect(eq50.batchSize).toBe(50);
      expect(eq50.concurrency).toBe(50);
    });

    it('accepts when concurrency is less than batchSize', () => {
      const config = expectOk(
        loadWorkerConfig({
          KRONA_WORKER_BATCH_SIZE: '100',
          KRONA_WORKER_CONCURRENCY: '10',
        })
      );
      expect(config.batchSize).toBe(100);
      expect(config.concurrency).toBe(10);
    });

    it('rejects when default concurrency (4) exceeds explicit small batchSize', () => {
      // batchSize 2, concurrency defaults to 4 -> 4 > 2
      const err = expectError(loadWorkerConfig({ KRONA_WORKER_BATCH_SIZE: '2' }));
      const details = getDetails(err);
      expect(details.field).toBe('KRONA_WORKER_CONCURRENCY');
      expect(details.reason).toBe('out_of_range');
    });

    it('rejects when explicit concurrency exceeds explicit batchSize', () => {
      const err = expectError(
        loadWorkerConfig({
          KRONA_WORKER_BATCH_SIZE: '10',
          KRONA_WORKER_CONCURRENCY: '15',
        })
      );
      const details = getDetails(err);
      expect(details.field).toBe('KRONA_WORKER_CONCURRENCY');
      expect(details.reason).toBe('out_of_range');
    });

    it('rejects when explicit concurrency exceeds default batchSize (50)', () => {
      const err = expectError(loadWorkerConfig({ KRONA_WORKER_CONCURRENCY: '51' }));
      const details = getDetails(err);
      expect(details.field).toBe('KRONA_WORKER_CONCURRENCY');
      expect(details.reason).toBe('out_of_range');
    });
  });

  describe('Requirement 7 & 8: Result object, immutability, freezing, and security', () => {
    it('returns first error without throwing exceptions', () => {
      expect(() => {
        loadWorkerConfig({
          KRONA_WORKER_POLL_INTERVAL: 'invalid_interval',
          KRONA_WORKER_BATCH_SIZE: 'invalid_batch',
        });
      }).not.toThrow();
    });

    it('does not leak sensitive input values in ValidationError details', () => {
      const secretVal = 'SUPER_SECRET_TOKEN_DO_NOT_LEAK';
      const err = expectError(loadWorkerConfig({ KRONA_WORKER_BATCH_SIZE: secretVal }));
      const errString = JSON.stringify(err);
      expect(errString.includes(secretVal)).toBe(false);

      const details = getDetails(err);
      expect(details.field).toBe('KRONA_WORKER_BATCH_SIZE');
      expect(details.reason).toBe('invalid_value');
    });

    it('returns frozen Result value (Object.isFrozen)', () => {
      const config = expectOk(loadWorkerConfig({}));
      expect(Object.isFrozen(config)).toBe(true);
      expect(() => {
        // @ts-expect-error mutating readonly property
        config.batchSize = 999;
      }).toThrow();
    });

    it('does not mutate the input env object', () => {
      const env = {
        KRONA_WORKER_POLL_INTERVAL: '10s',
        KRONA_WORKER_BATCH_SIZE: '100',
      };
      const snapshot = { ...env };
      expectOk(loadWorkerConfig(env));
      expect(env).toEqual(snapshot);
    });

    it('works safely when the input env object itself is frozen', () => {
      const env = Object.freeze({
        KRONA_WORKER_POLL_INTERVAL: '10s',
        KRONA_WORKER_BATCH_SIZE: '100',
        KRONA_WORKER_CONCURRENCY: '10',
      });
      const config = expectOk(loadWorkerConfig(env));
      expect(config.batchSize).toBe(100);
      expect(config.concurrency).toBe(10);
      expect(config.pollIntervalMs).toBe(10000);
    });
  });
});
