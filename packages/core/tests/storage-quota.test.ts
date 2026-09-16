import { describe, expect, it } from 'vitest';
import {
  STORAGE_QUOTA_BYTES_BY_PLAN,
  STORAGE_QUOTA_FILES_BY_PLAN,
  STORAGE_QUOTA_WARN_RATIO,
  checkStorageQuota,
  remainingQuota,
  isOk,
  isErr,
  type StorageUsage,
} from '../src/index';

describe('packages/core storage quota (FND-CORE-44)', () => {
  describe('constants and exports', () => {
    it('exports STORAGE_QUOTA_BYTES_BY_PLAN as frozen object with free and max', () => {
      expect(STORAGE_QUOTA_BYTES_BY_PLAN).toBeDefined();
      expect(Object.isFrozen(STORAGE_QUOTA_BYTES_BY_PLAN)).toBe(true);
      expect(STORAGE_QUOTA_BYTES_BY_PLAN.free).toBe(1n * 1024n * 1024n * 1024n);
      expect(STORAGE_QUOTA_BYTES_BY_PLAN.max).toBe(500n * 1024n * 1024n * 1024n);
    });

    it('exports STORAGE_QUOTA_FILES_BY_PLAN as frozen object with free and max', () => {
      expect(STORAGE_QUOTA_FILES_BY_PLAN).toBeDefined();
      expect(Object.isFrozen(STORAGE_QUOTA_FILES_BY_PLAN)).toBe(true);
      expect(STORAGE_QUOTA_FILES_BY_PLAN.free).toBe(1000);
      expect(STORAGE_QUOTA_FILES_BY_PLAN.max).toBe(500000);
    });

    it('exports STORAGE_QUOTA_WARN_RATIO equal to 0.9', () => {
      expect(STORAGE_QUOTA_WARN_RATIO).toBe(0.9);
    });

    it('exports checkStorageQuota as function', () => {
      expect(typeof checkStorageQuota).toBe('function');
    });

    it('exports remainingQuota as function', () => {
      expect(typeof remainingQuota).toBe('function');
    });
  });

  describe('checkStorageQuota: input validation in strict order', () => {
    const validUsage: StorageUsage = {
      usedBytes: 100n * 1024n * 1024n,
      fileCount: 100,
    };

    describe('1. usage must be object (not null, not array)', () => {
      const invalidUsages: unknown[] = [null, undefined, 123, 'string', true, false, []];

      it.each(invalidUsages)('rejects invalid usage type: %s', (badUsage) => {
        // @ts-expect-error testing invalid input types
        const res = checkStorageQuota({ usage: badUsage, plan: 'free' });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'usage', reason: 'invalid_type' });
        }
      });
    });

    describe('2. usedBytes must be bigint and non-negative', () => {
      it('rejects non-bigint usedBytes', () => {
        const res = checkStorageQuota({
          usage: { usedBytes: 1024, fileCount: 10 } as unknown,
          plan: 'free',
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'usedBytes', reason: 'invalid_value' });
        }
      });

      it('rejects negative usedBytes', () => {
        const res = checkStorageQuota({
          usage: { usedBytes: -1n, fileCount: 10 },
          plan: 'free',
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'usedBytes', reason: 'invalid_value' });
        }
      });

      it('rejects string usedBytes', () => {
        const res = checkStorageQuota({
          usage: { usedBytes: '1024', fileCount: 10 } as unknown,
          plan: 'free',
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'usedBytes', reason: 'invalid_value' });
        }
      });

      it('accepts zero usedBytes', () => {
        const res = checkStorageQuota({
          usage: { usedBytes: 0n, fileCount: 0 },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
      });
    });

    describe('3. fileCount must be integer and non-negative', () => {
      it('rejects non-integer fileCount', () => {
        const res = checkStorageQuota({
          usage: { usedBytes: 100n, fileCount: 10.5 } as unknown,
          plan: 'free',
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'fileCount', reason: 'invalid_value' });
        }
      });

      it('rejects negative fileCount', () => {
        const res = checkStorageQuota({
          usage: { usedBytes: 100n, fileCount: -1 } as unknown,
          plan: 'free',
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'fileCount', reason: 'invalid_value' });
        }
      });

      it('rejects non-number fileCount', () => {
        const res = checkStorageQuota({
          usage: { usedBytes: 100n, fileCount: '10' } as unknown,
          plan: 'free',
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'fileCount', reason: 'invalid_value' });
        }
      });

      it('accepts zero fileCount', () => {
        const res = checkStorageQuota({
          usage: { usedBytes: 0n, fileCount: 0 },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
      });
    });

    describe('4. plan must be valid TenantPlan', () => {
      it('rejects invalid plan', () => {
        const res = checkStorageQuota({
          usage: validUsage,
          plan: 'invalid' as unknown,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'plan', reason: 'invalid_value' });
        }
      });

      it('rejects null plan', () => {
        const res = checkStorageQuota({
          usage: validUsage,
          plan: null as unknown,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'plan', reason: 'invalid_value' });
        }
      });

      it('accepts free plan', () => {
        const res = checkStorageQuota({ usage: validUsage, plan: 'free' });
        expect(isOk(res)).toBe(true);
      });

      it('accepts max plan', () => {
        const res = checkStorageQuota({ usage: validUsage, plan: 'max' });
        expect(isOk(res)).toBe(true);
      });
    });

    describe('validation order: strict precedence', () => {
      it('rejects usage type before usedBytes validation', () => {
        const res = checkStorageQuota({
          usage: null,
          plan: 'free' as unknown,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.details.field).toBe('usage');
        }
      });

      it('rejects usedBytes before fileCount', () => {
        const res = checkStorageQuota({
          usage: { usedBytes: 'invalid', fileCount: -1 } as unknown,
          plan: 'free',
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.details.field).toBe('usedBytes');
        }
      });

      it('rejects fileCount before plan', () => {
        const res = checkStorageQuota({
          usage: { usedBytes: 100n, fileCount: -1 } as unknown,
          plan: 'invalid' as unknown,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.details.field).toBe('fileCount');
        }
      });
    });
  });

  describe('checkStorageQuota: quota check priority (files before bytes)', () => {
    describe('1. file count exceeded has priority over bytes exceeded', () => {
      it('returns exceeded with reason files when both limits breached', () => {
        const res = checkStorageQuota({
          usage: {
            usedBytes: 1000n * 1024n * 1024n * 1024n,
            fileCount: 1500,
          },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value).toEqual({ status: 'exceeded', reason: 'files' });
      });

      it('returns exceeded with reason files when files exceeded but bytes not', () => {
        const res = checkStorageQuota({
          usage: {
            usedBytes: 500n * 1024n * 1024n,
            fileCount: 1001,
          },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value).toEqual({ status: 'exceeded', reason: 'files' });
      });

      it('returns exceeded with reason bytes when bytes exceeded but files not', () => {
        const res = checkStorageQuota({
          usage: {
            usedBytes: 2n * 1024n * 1024n * 1024n,
            fileCount: 500,
          },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value).toEqual({ status: 'exceeded', reason: 'bytes' });
      });
    });

    describe('2. file count boundary: > quota is exceeded, <= quota is ok/warning', () => {
      it('returns ok when fileCount is exactly one below free quota', () => {
        const res = checkStorageQuota({
          usage: { usedBytes: 0n, fileCount: 999 },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.status).toBe('ok');
      });

      it('returns ok when fileCount is exactly at free quota', () => {
        const res = checkStorageQuota({
          usage: { usedBytes: 0n, fileCount: 1000 },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.status).not.toBe('exceeded');
      });

      it('returns exceeded when fileCount is one over free quota', () => {
        const res = checkStorageQuota({
          usage: { usedBytes: 0n, fileCount: 1001 },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value).toEqual({ status: 'exceeded', reason: 'files' });
      });

      it('returns ok when fileCount is exactly at max quota', () => {
        const res = checkStorageQuota({
          usage: { usedBytes: 0n, fileCount: 500000 },
          plan: 'max',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.status).not.toBe('exceeded');
      });

      it('returns exceeded when fileCount is one over max quota', () => {
        const res = checkStorageQuota({
          usage: { usedBytes: 0n, fileCount: 500001 },
          plan: 'max',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value).toEqual({ status: 'exceeded', reason: 'files' });
      });
    });

    describe('3. bytes boundary: > quota is exceeded, <= quota is ok/warning', () => {
      it('returns ok when usedBytes is well below quota threshold', () => {
        const freeQuota = STORAGE_QUOTA_BYTES_BY_PLAN.free;
        const res = checkStorageQuota({
          usage: { usedBytes: freeQuota / 10n, fileCount: 0 },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.status).toBe('ok');
      });

      it('returns ok when usedBytes is exactly at free quota', () => {
        const freeQuota = STORAGE_QUOTA_BYTES_BY_PLAN.free;
        const res = checkStorageQuota({
          usage: { usedBytes: freeQuota, fileCount: 0 },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.status).not.toBe('exceeded');
      });

      it('returns exceeded when usedBytes is one byte over free quota', () => {
        const freeQuota = STORAGE_QUOTA_BYTES_BY_PLAN.free;
        const res = checkStorageQuota({
          usage: { usedBytes: freeQuota + 1n, fileCount: 0 },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value).toEqual({ status: 'exceeded', reason: 'bytes' });
      });

      it('returns ok when usedBytes is exactly at max quota', () => {
        const maxQuota = STORAGE_QUOTA_BYTES_BY_PLAN.max;
        const res = checkStorageQuota({
          usage: { usedBytes: maxQuota, fileCount: 0 },
          plan: 'max',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.status).not.toBe('exceeded');
      });

      it('returns exceeded when usedBytes is one byte over max quota', () => {
        const maxQuota = STORAGE_QUOTA_BYTES_BY_PLAN.max;
        const res = checkStorageQuota({
          usage: { usedBytes: maxQuota + 1n, fileCount: 0 },
          plan: 'max',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value).toEqual({ status: 'exceeded', reason: 'bytes' });
      });
    });
  });

  describe('checkStorageQuota: usage ratio calculation', () => {
    describe('ok status: ratio < STORAGE_QUOTA_WARN_RATIO', () => {
      it('returns ok with correct ratio for low usage', () => {
        const quota = STORAGE_QUOTA_BYTES_BY_PLAN.free;
        const used = quota / 2n;
        const res = checkStorageQuota({
          usage: { usedBytes: used, fileCount: 0 },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.status).toBe('ok');
        expect(res.value.usedRatio).toBeCloseTo(0.5, 5);
      });

      it('returns ok for zero usage', () => {
        const res = checkStorageQuota({
          usage: { usedBytes: 0n, fileCount: 0 },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.status).toBe('ok');
        expect(res.value.usedRatio).toBe(0);
      });
    });

    describe('warning status: ratio >= STORAGE_QUOTA_WARN_RATIO', () => {
      it('returns ok when ratio is just below threshold (bigint division precision)', () => {
        const quota = STORAGE_QUOTA_BYTES_BY_PLAN.free;
        const used = (quota * 900n) / 1000n;
        const res = checkStorageQuota({
          usage: { usedBytes: used, fileCount: 0 },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.status).toBe('ok');
        expect(res.value.usedRatio).toBeLessThan(0.9);
      });

      it('returns warning when ratio is at or above threshold', () => {
        const quota = STORAGE_QUOTA_BYTES_BY_PLAN.free;
        const used = (quota * 91n) / 100n;
        const res = checkStorageQuota({
          usage: { usedBytes: used, fileCount: 0 },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.status).toBe('warning');
        expect(res.value.usedRatio).toBeGreaterThanOrEqual(0.9);
      });

      it('returns warning when ratio is well above threshold', () => {
        const quota = STORAGE_QUOTA_BYTES_BY_PLAN.free;
        const used = (quota * 95n) / 100n;
        const res = checkStorageQuota({
          usage: { usedBytes: used, fileCount: 0 },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.status).toBe('warning');
        expect(res.value.usedRatio).toBeGreaterThanOrEqual(0.9);
      });
    });

    describe('ratio precision on large volumes: bigint division for accuracy', () => {
      it('calculates precise ratio for hundreds of GB without precision loss', () => {
        const used = 300n * 1024n * 1024n * 1024n;
        const res = checkStorageQuota({
          usage: { usedBytes: used, fileCount: 0 },
          plan: 'max',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.status).toBe('ok');
        expect(res.value.usedRatio).toBeCloseTo(0.6, 5);
      });

      it('calculates precise ratio near warning threshold on large volumes', () => {
        const used = 450n * 1024n * 1024n * 1024n;
        const res = checkStorageQuota({
          usage: { usedBytes: used, fileCount: 0 },
          plan: 'max',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.status).toBe('warning');
        expect(res.value.usedRatio).toBeCloseTo(0.9, 5);
      });

      it('maintains ratio accuracy at fractional GB precision', () => {
        const used = 455n * 1024n * 1024n * 1024n;
        const res = checkStorageQuota({
          usage: { usedBytes: used, fileCount: 0 },
          plan: 'max',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.status).toBe('warning');
        expect(res.value.usedRatio).toBeGreaterThanOrEqual(0.9);
        expect(res.value.usedRatio).toBeLessThanOrEqual(0.92);
      });
    });
  });

  describe('checkStorageQuota: return value immutability', () => {
    it('returns frozen object for ok verdict', () => {
      const res = checkStorageQuota({
        usage: { usedBytes: 0n, fileCount: 0 },
        plan: 'free',
      });
      expect(isOk(res)).toBe(true);
      if (!res.ok) throw new Error('expected ok');
      expect(Object.isFrozen(res.value)).toBe(true);
    });

    it('returns frozen object for warning verdict', () => {
      const quota = STORAGE_QUOTA_BYTES_BY_PLAN.free;
      const used = (quota * 950n) / 1000n;
      const res = checkStorageQuota({
        usage: { usedBytes: used, fileCount: 0 },
        plan: 'free',
      });
      expect(isOk(res)).toBe(true);
      if (!res.ok) throw new Error('expected ok');
      expect(Object.isFrozen(res.value)).toBe(true);
    });

    it('returns frozen object for exceeded verdict', () => {
      const res = checkStorageQuota({
        usage: { usedBytes: 2n * 1024n * 1024n * 1024n, fileCount: 0 },
        plan: 'free',
      });
      expect(isOk(res)).toBe(true);
      if (!res.ok) throw new Error('expected ok');
      expect(Object.isFrozen(res.value)).toBe(true);
    });
  });

  describe('remainingQuota: input validation (same as checkStorageQuota)', () => {
    const validUsage: StorageUsage = {
      usedBytes: 100n * 1024n * 1024n,
      fileCount: 100,
    };

    describe('1. usage must be object', () => {
      const invalidUsages: unknown[] = [null, undefined, 123, 'string', true, false, []];

      it.each(invalidUsages)('rejects invalid usage type: %s', (badUsage) => {
        // @ts-expect-error testing invalid input types
        const res = remainingQuota({ usage: badUsage, plan: 'free' });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'usage', reason: 'invalid_type' });
        }
      });
    });

    describe('2. usedBytes must be bigint and non-negative', () => {
      it('rejects non-bigint usedBytes', () => {
        const res = remainingQuota({
          usage: { usedBytes: 1024, fileCount: 10 } as unknown,
          plan: 'free',
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'usedBytes', reason: 'invalid_value' });
        }
      });

      it('rejects negative usedBytes', () => {
        const res = remainingQuota({
          usage: { usedBytes: -1n, fileCount: 10 },
          plan: 'free',
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'usedBytes', reason: 'invalid_value' });
        }
      });
    });

    describe('3. fileCount must be integer and non-negative', () => {
      it('rejects non-integer fileCount', () => {
        const res = remainingQuota({
          usage: { usedBytes: 100n, fileCount: 10.5 } as unknown,
          plan: 'free',
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'fileCount', reason: 'invalid_value' });
        }
      });

      it('rejects negative fileCount', () => {
        const res = remainingQuota({
          usage: { usedBytes: 100n, fileCount: -1 } as unknown,
          plan: 'free',
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'fileCount', reason: 'invalid_value' });
        }
      });
    });

    describe('4. plan must be valid TenantPlan', () => {
      it('rejects invalid plan', () => {
        const res = remainingQuota({
          usage: validUsage,
          plan: 'invalid' as unknown,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'plan', reason: 'invalid_value' });
        }
      });
    });
  });

  describe('remainingQuota: calculation', () => {
    describe('remainder when usage within quota', () => {
      it('returns exact remaining bytes for free plan', () => {
        const quota = STORAGE_QUOTA_BYTES_BY_PLAN.free;
        const used = quota / 2n;
        const res = remainingQuota({
          usage: { usedBytes: used, fileCount: 0 },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.bytes).toBe(quota - used);
      });

      it('returns exact remaining files for free plan', () => {
        const quota = STORAGE_QUOTA_FILES_BY_PLAN.free;
        const used = quota / 2;
        const res = remainingQuota({
          usage: { usedBytes: 0n, fileCount: used },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.files).toBe(quota - used);
      });

      it('returns exact remaining for max plan', () => {
        const quotaBytes = STORAGE_QUOTA_BYTES_BY_PLAN.max;
        const quotaFiles = STORAGE_QUOTA_FILES_BY_PLAN.max;
        const usedBytes = 100n * 1024n * 1024n * 1024n;
        const usedFiles = 10000;
        const res = remainingQuota({
          usage: { usedBytes: usedBytes, fileCount: usedFiles },
          plan: 'max',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.bytes).toBe(quotaBytes - usedBytes);
        expect(res.value.files).toBe(quotaFiles - usedFiles);
      });

      it('returns zero remainder when usage is zero', () => {
        const quotaBytes = STORAGE_QUOTA_BYTES_BY_PLAN.free;
        const quotaFiles = STORAGE_QUOTA_FILES_BY_PLAN.free;
        const res = remainingQuota({
          usage: { usedBytes: 0n, fileCount: 0 },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.bytes).toBe(quotaBytes);
        expect(res.value.files).toBe(quotaFiles);
      });
    });

    describe('remainder when quota exceeded: always zero, never negative', () => {
      it('returns zero bytes and files when bytes quota exceeded', () => {
        const res = remainingQuota({
          usage: {
            usedBytes: 2n * 1024n * 1024n * 1024n,
            fileCount: 5000,
          },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.bytes).toBe(0n);
        expect(res.value.files).toBe(0);
      });

      it('returns zero files when file quota exceeded', () => {
        const res = remainingQuota({
          usage: { usedBytes: 0n, fileCount: 2000 },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.files).toBe(0);
      });

      it('returns zero bytes when bytes exactly at limit', () => {
        const quota = STORAGE_QUOTA_BYTES_BY_PLAN.free;
        const res = remainingQuota({
          usage: { usedBytes: quota, fileCount: 0 },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.bytes).toBe(0n);
      });

      it('returns zero files when files exactly at limit', () => {
        const quota = STORAGE_QUOTA_FILES_BY_PLAN.free;
        const res = remainingQuota({
          usage: { usedBytes: 0n, fileCount: quota },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.files).toBe(0);
      });
    });
  });

  describe('remainingQuota: return value immutability', () => {
    it('returns frozen object', () => {
      const res = remainingQuota({
        usage: { usedBytes: 0n, fileCount: 0 },
        plan: 'free',
      });
      expect(isOk(res)).toBe(true);
      if (!res.ok) throw new Error('expected ok');
      expect(Object.isFrozen(res.value)).toBe(true);
    });

    it('returns frozen object even when quota exceeded', () => {
      const res = remainingQuota({
        usage: { usedBytes: 2n * 1024n * 1024n * 1024n, fileCount: 2000 },
        plan: 'free',
      });
      expect(isOk(res)).toBe(true);
      if (!res.ok) throw new Error('expected ok');
      expect(Object.isFrozen(res.value)).toBe(true);
    });
  });

  describe('checkStorageQuota and remainingQuota: boundary conditions with > operator', () => {
    describe('quota boundary enforcement: exactly at quota is not exceeded', () => {
      it('returns zero remaining bytes when usage equals free plan bytes quota', () => {
        const quota = STORAGE_QUOTA_BYTES_BY_PLAN.free;
        const res = remainingQuota({
          usage: { usedBytes: quota, fileCount: 0 },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.bytes).toBe(0n);
      });

      it('checkStorageQuota: usage exactly at free bytes quota is not exceeded', () => {
        const quota = STORAGE_QUOTA_BYTES_BY_PLAN.free;
        const res = checkStorageQuota({
          usage: { usedBytes: quota, fileCount: 0 },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.status).not.toBe('exceeded');
      });

      it('returns zero remaining files when count equals free plan file quota', () => {
        const quota = STORAGE_QUOTA_FILES_BY_PLAN.free;
        const res = remainingQuota({
          usage: { usedBytes: 0n, fileCount: quota },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.files).toBe(0);
      });

      it('checkStorageQuota: file count exactly at free quota is not exceeded', () => {
        const quota = STORAGE_QUOTA_FILES_BY_PLAN.free;
        const res = checkStorageQuota({
          usage: { usedBytes: 0n, fileCount: quota },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.status).not.toBe('exceeded');
      });

      it('checkStorageQuota: both at quota simultaneously → not exceeded', () => {
        const quotaBytes = STORAGE_QUOTA_BYTES_BY_PLAN.free;
        const quotaFiles = STORAGE_QUOTA_FILES_BY_PLAN.free;
        const res = checkStorageQuota({
          usage: { usedBytes: quotaBytes, fileCount: quotaFiles },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.status).not.toBe('exceeded');
      });
    });

    describe('one byte/one file over quota triggers exceeded', () => {
      it('checkStorageQuota: one byte over free bytes quota → exceeded with reason bytes', () => {
        const quota = STORAGE_QUOTA_BYTES_BY_PLAN.free;
        const res = checkStorageQuota({
          usage: { usedBytes: quota + 1n, fileCount: 0 },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value).toEqual({ status: 'exceeded', reason: 'bytes' });
      });

      it('remainingQuota: one byte over quota returns zero remaining', () => {
        const quota = STORAGE_QUOTA_BYTES_BY_PLAN.free;
        const res = remainingQuota({
          usage: { usedBytes: quota + 1n, fileCount: 0 },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.bytes).toBe(0n);
      });

      it('checkStorageQuota: one file over free quota → exceeded with reason files', () => {
        const quota = STORAGE_QUOTA_FILES_BY_PLAN.free;
        const res = checkStorageQuota({
          usage: { usedBytes: 0n, fileCount: quota + 1 },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value).toEqual({ status: 'exceeded', reason: 'files' });
      });

      it('remainingQuota: one file over quota returns zero remaining', () => {
        const quota = STORAGE_QUOTA_FILES_BY_PLAN.free;
        const res = remainingQuota({
          usage: { usedBytes: 0n, fileCount: quota + 1 },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value.files).toBe(0);
      });
    });

    describe('both quotas exceeded simultaneously: files takes priority', () => {
      it('returns exceeded with reason files when both bytes and files exceeded', () => {
        const quotaBytes = STORAGE_QUOTA_BYTES_BY_PLAN.free;
        const quotaFiles = STORAGE_QUOTA_FILES_BY_PLAN.free;
        const res = checkStorageQuota({
          usage: {
            usedBytes: quotaBytes + 1n,
            fileCount: quotaFiles + 1,
          },
          plan: 'free',
        });
        expect(isOk(res)).toBe(true);
        if (!res.ok) throw new Error('expected ok');
        expect(res.value).toEqual({ status: 'exceeded', reason: 'files' });
      });
    });
  });
});
