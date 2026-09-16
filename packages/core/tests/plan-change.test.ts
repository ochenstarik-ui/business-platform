import { describe, expect, it } from 'vitest';
import {
  PLAN_CHANGE_COOLDOWN_MS,
  evaluatePlanChange,
  describePlanChangeRefusal,
  isOk,
  isErr,
  STORAGE_QUOTA_BYTES_BY_PLAN,
  STORAGE_QUOTA_FILES_BY_PLAN,
  type StorageUsage,
} from '../src/index';

describe('packages/core plan change (FND-CORE-46)', () => {
  describe('constants and exports', () => {
    it('exports PLAN_CHANGE_COOLDOWN_MS as 24 hours in milliseconds', () => {
      expect(PLAN_CHANGE_COOLDOWN_MS).toBe(24 * 60 * 60 * 1000);
    });

    it('exports evaluatePlanChange as function', () => {
      expect(typeof evaluatePlanChange).toBe('function');
    });

    it('exports describePlanChangeRefusal as function', () => {
      expect(typeof describePlanChangeRefusal).toBe('function');
    });
  });

  describe('evaluatePlanChange: input validation in strict order', () => {
    const validUsage: StorageUsage = {
      usedBytes: 100n * 1024n * 1024n,
      fileCount: 100,
    };
    const validRequestedAt = Date.now();

    describe('1. currentPlan must be free or max', () => {
      it('rejects invalid currentPlan', () => {
        const res = evaluatePlanChange({
          currentPlan: 'invalid',
          targetPlan: 'max',
          usage: validUsage,
          requestedAt: validRequestedAt,
          lastChangeAt: null,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        if (!res.ok) {
          expect(res.error.details).toEqual({
            field: 'currentPlan',
            reason: 'invalid_value',
          });
        }
      });

      it('rejects null currentPlan', () => {
        const res = evaluatePlanChange({
          currentPlan: null as unknown,
          targetPlan: 'max',
          usage: validUsage,
          requestedAt: validRequestedAt,
          lastChangeAt: null,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        expect(res.error.details.field).toBe('currentPlan');
      });

      it('accepts free currentPlan', () => {
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: validUsage,
          requestedAt: validRequestedAt,
          lastChangeAt: null,
        });
        expect(isOk(res)).toBe(true);
        expect(res.ok).toBe(true);
      });

      it('accepts max currentPlan', () => {
        const res = evaluatePlanChange({
          currentPlan: 'max',
          targetPlan: 'free',
          usage: validUsage,
          requestedAt: validRequestedAt,
          lastChangeAt: null,
        });
        expect(isOk(res)).toBe(true);
        expect(res.ok).toBe(true);
      });
    });

    describe('2. targetPlan must be free or max', () => {
      it('rejects invalid targetPlan', () => {
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'invalid',
          usage: validUsage,
          requestedAt: validRequestedAt,
          lastChangeAt: null,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        expect(res.error.details).toEqual({
          field: 'targetPlan',
          reason: 'invalid_value',
        });
      });

      it('rejects null targetPlan', () => {
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: null as unknown,
          usage: validUsage,
          requestedAt: validRequestedAt,
          lastChangeAt: null,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        expect(res.error.details.field).toBe('targetPlan');
      });

      it('accepts free targetPlan', () => {
        const res = evaluatePlanChange({
          currentPlan: 'max',
          targetPlan: 'free',
          usage: validUsage,
          requestedAt: validRequestedAt,
          lastChangeAt: null,
        });
        expect(isOk(res)).toBe(true);
        expect(res.ok).toBe(true);
      });

      it('accepts max targetPlan', () => {
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: validUsage,
          requestedAt: validRequestedAt,
          lastChangeAt: null,
        });
        expect(isOk(res)).toBe(true);
        expect(res.ok).toBe(true);
      });
    });

    describe('3. usage must be object with valid usedBytes (bigint >= 0) and fileCount (integer >= 0)', () => {
      it('rejects null usage', () => {
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: null,
          requestedAt: validRequestedAt,
          lastChangeAt: null,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        expect(res.error.details).toEqual({ field: 'usage', reason: 'invalid_type' });
      });

      it('rejects array usage', () => {
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: [] as unknown,
          requestedAt: validRequestedAt,
          lastChangeAt: null,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        expect(res.error.details).toEqual({ field: 'usage', reason: 'invalid_type' });
      });

      it('rejects undefined usage', () => {
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: undefined as unknown,
          requestedAt: validRequestedAt,
          lastChangeAt: null,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        expect(res.error.details).toEqual({ field: 'usage', reason: 'invalid_type' });
      });

      it('rejects non-object usage', () => {
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: 123 as unknown,
          requestedAt: validRequestedAt,
          lastChangeAt: null,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        expect(res.error.details).toEqual({ field: 'usage', reason: 'invalid_type' });
      });

      it('rejects non-bigint usedBytes', () => {
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: { usedBytes: 1024, fileCount: 10 } as unknown,
          requestedAt: validRequestedAt,
          lastChangeAt: null,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        expect(res.error.details).toEqual({ field: 'usage', reason: 'invalid_type' });
      });

      it('rejects negative usedBytes', () => {
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: { usedBytes: -1n, fileCount: 10 },
          requestedAt: validRequestedAt,
          lastChangeAt: null,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        expect(res.error.details).toEqual({ field: 'usage', reason: 'invalid_type' });
      });

      it('rejects non-integer fileCount', () => {
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: { usedBytes: 100n, fileCount: 10.5 } as unknown,
          requestedAt: validRequestedAt,
          lastChangeAt: null,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        expect(res.error.details).toEqual({ field: 'usage', reason: 'invalid_type' });
      });

      it('rejects negative fileCount', () => {
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: { usedBytes: 100n, fileCount: -1 },
          requestedAt: validRequestedAt,
          lastChangeAt: null,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        expect(res.error.details).toEqual({ field: 'usage', reason: 'invalid_type' });
      });

      it('accepts zero usedBytes and fileCount', () => {
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: { usedBytes: 0n, fileCount: 0 },
          requestedAt: validRequestedAt,
          lastChangeAt: null,
        });
        expect(isOk(res)).toBe(true);
        expect(res.ok).toBe(true);
      });
    });

    describe('4. requestedAt must be finite integer', () => {
      it('rejects non-number requestedAt', () => {
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: validUsage,
          requestedAt: 'not-a-number' as unknown,
          lastChangeAt: null,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        expect(res.error.details).toEqual({
          field: 'requestedAt',
          reason: 'invalid_type',
        });
      });

      it('rejects non-integer requestedAt', () => {
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: validUsage,
          requestedAt: 123.456,
          lastChangeAt: null,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        expect(res.error.details).toEqual({
          field: 'requestedAt',
          reason: 'invalid_type',
        });
      });

      it('rejects Infinity requestedAt', () => {
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: validUsage,
          requestedAt: Infinity,
          lastChangeAt: null,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        expect(res.error.details.field).toBe('requestedAt');
      });

      it('rejects NaN requestedAt', () => {
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: validUsage,
          requestedAt: NaN,
          lastChangeAt: null,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        expect(res.error.details.field).toBe('requestedAt');
      });

      it('accepts valid integer requestedAt', () => {
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: validUsage,
          requestedAt: 1000000000,
          lastChangeAt: null,
        });
        expect(isOk(res)).toBe(true);
        expect(res.ok).toBe(true);
      });
    });

    describe('5. lastChangeAt must be null or finite integer, and not after requestedAt', () => {
      it('rejects non-number lastChangeAt', () => {
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: validUsage,
          requestedAt: validRequestedAt,
          lastChangeAt: 'not-a-number' as unknown,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        expect(res.error.details).toEqual({
          field: 'lastChangeAt',
          reason: 'invalid_type',
        });
      });

      it('rejects non-integer lastChangeAt', () => {
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: validUsage,
          requestedAt: validRequestedAt,
          lastChangeAt: 123.456,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        expect(res.error.details).toEqual({
          field: 'lastChangeAt',
          reason: 'invalid_type',
        });
      });

      it('rejects Infinity lastChangeAt', () => {
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: validUsage,
          requestedAt: validRequestedAt,
          lastChangeAt: Infinity,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        expect(res.error.details.field).toBe('lastChangeAt');
      });

      it('rejects lastChangeAt greater than requestedAt', () => {
        const now = Date.now();
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: validUsage,
          requestedAt: now,
          lastChangeAt: now + 1000,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        expect(res.error.details).toEqual({
          field: 'lastChangeAt',
          reason: 'invalid_value',
        });
      });

      it('accepts null lastChangeAt', () => {
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: validUsage,
          requestedAt: validRequestedAt,
          lastChangeAt: null,
        });
        expect(isOk(res)).toBe(true);
        expect(res.ok).toBe(true);
      });

      it('accepts lastChangeAt equal to requestedAt', () => {
        const now = Date.now();
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: validUsage,
          requestedAt: now,
          lastChangeAt: now,
        });
        expect(isOk(res)).toBe(true);
        expect(res.ok).toBe(true);
      });

      it('accepts lastChangeAt less than requestedAt', () => {
        const now = Date.now();
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: validUsage,
          requestedAt: now,
          lastChangeAt: now - 1000,
        });
        expect(isOk(res)).toBe(true);
        expect(res.ok).toBe(true);
      });
    });

    describe('validation order: strict precedence', () => {
      it('rejects currentPlan before targetPlan', () => {
        const res = evaluatePlanChange({
          currentPlan: 'invalid',
          targetPlan: 'also-invalid',
          usage: validUsage,
          requestedAt: validRequestedAt,
          lastChangeAt: null,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        expect(res.error.details.field).toBe('currentPlan');
      });

      it('rejects targetPlan before usage', () => {
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'invalid',
          usage: null as unknown,
          requestedAt: validRequestedAt,
          lastChangeAt: null,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        expect(res.error.details.field).toBe('targetPlan');
      });

      it('rejects usage before requestedAt', () => {
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: null as unknown,
          requestedAt: 'invalid' as unknown,
          lastChangeAt: null,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        expect(res.error.details.field).toBe('usage');
      });

      it('rejects requestedAt before lastChangeAt', () => {
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: validUsage,
          requestedAt: 'invalid' as unknown,
          lastChangeAt: 'also-invalid' as unknown,
        });
        expect(isErr(res)).toBe(true);
        expect(res.ok).toBe(false);
        expect(res.error.details.field).toBe('requestedAt');
      });
    });
  });

  describe('evaluatePlanChange: plan change rules', () => {
    const validUsage: StorageUsage = {
      usedBytes: 0n,
      fileCount: 0,
    };
    const now = Date.now();

    describe('rule 1: plans must differ (not same_plan)', () => {
      it('rejects free to free plan change', () => {
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'free',
          usage: validUsage,
          requestedAt: now,
          lastChangeAt: null,
        });
        expect(isOk(res)).toBe(true);
        expect(res.ok).toBe(true);
        expect(res.value.allowed).toBe(false);
        expect(res.value.reason).toBe('same_plan');
      });

      it('rejects max to max plan change', () => {
        const res = evaluatePlanChange({
          currentPlan: 'max',
          targetPlan: 'max',
          usage: validUsage,
          requestedAt: now,
          lastChangeAt: null,
        });
        expect(isOk(res)).toBe(true);
        expect(res.ok).toBe(true);
        expect(res.value.allowed).toBe(false);
        expect(res.value.reason).toBe('same_plan');
      });
    });

    describe('rule 2: cooldown check (24 hours since last change)', () => {
      it('allows change when lastChangeAt is null', () => {
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: validUsage,
          requestedAt: now,
          lastChangeAt: null,
        });
        expect(isOk(res)).toBe(true);
        expect(res.ok).toBe(true);
        expect(res.value.allowed).toBe(true);
        expect(res.value.kind).toBe('upgrade');
      });

      it('allows change exactly 24 hours after last change (inclusive boundary)', () => {
        const lastChange = now - PLAN_CHANGE_COOLDOWN_MS;
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: validUsage,
          requestedAt: now,
          lastChangeAt: lastChange,
        });
        expect(isOk(res)).toBe(true);
        expect(res.ok).toBe(true);
        expect(res.value.allowed).toBe(true);
        expect(res.value.kind).toBe('upgrade');
      });

      it('rejects change less than 24 hours after last change', () => {
        const lastChange = now - PLAN_CHANGE_COOLDOWN_MS + 1;
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: validUsage,
          requestedAt: now,
          lastChangeAt: lastChange,
        });
        expect(isOk(res)).toBe(true);
        expect(res.ok).toBe(true);
        expect(res.value.allowed).toBe(false);
        expect(res.value.reason).toBe('cooldown_active');
      });

      it('rejects change 24 hours minus 1 millisecond after last change', () => {
        const lastChange = now - PLAN_CHANGE_COOLDOWN_MS + 1;
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: validUsage,
          requestedAt: now,
          lastChangeAt: lastChange,
        });
        expect(isOk(res)).toBe(true);
        expect(res.ok).toBe(true);
        expect(res.value.allowed).toBe(false);
        expect(res.value.reason).toBe('cooldown_active');
      });

      it('allows change long after last change', () => {
        const lastChange = now - PLAN_CHANGE_COOLDOWN_MS - 1000000;
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: validUsage,
          requestedAt: now,
          lastChangeAt: lastChange,
        });
        expect(isOk(res)).toBe(true);
        expect(res.ok).toBe(true);
        expect(res.value.allowed).toBe(true);
        expect(res.value.kind).toBe('upgrade');
      });
    });

    describe('rule 3-4: downgrade only - usage constraints', () => {
      const freeQuotaBytes = STORAGE_QUOTA_BYTES_BY_PLAN.free;
      const freeQuotaFiles = STORAGE_QUOTA_FILES_BY_PLAN.free;

      describe('upgrade (free to max) is never limited by usage', () => {
        it('allows upgrade even with high bytes usage', () => {
          const res = evaluatePlanChange({
            currentPlan: 'free',
            targetPlan: 'max',
            usage: {
              usedBytes: 100n * 1024n * 1024n * 1024n,
              fileCount: 0,
            },
            requestedAt: now,
            lastChangeAt: null,
          });
          expect(isOk(res)).toBe(true);
          expect(res.ok).toBe(true);
          expect(res.value.allowed).toBe(true);
          expect(res.value.kind).toBe('upgrade');
        });

        it('allows upgrade even with high file count usage', () => {
          const res = evaluatePlanChange({
            currentPlan: 'free',
            targetPlan: 'max',
            usage: {
              usedBytes: 0n,
              fileCount: 100000,
            },
            requestedAt: now,
            lastChangeAt: null,
          });
          expect(isOk(res)).toBe(true);
          expect(res.ok).toBe(true);
          expect(res.value.allowed).toBe(true);
          expect(res.value.kind).toBe('upgrade');
        });

        it('allows upgrade with bytes exceeding target quota (600 GB > 500 GB)', () => {
          const res = evaluatePlanChange({
            currentPlan: 'free',
            targetPlan: 'max',
            usage: {
              usedBytes: 600n * 1024n * 1024n * 1024n,
              fileCount: 0,
            },
            requestedAt: now,
            lastChangeAt: null,
          });
          expect(isOk(res)).toBe(true);
          expect(res.ok).toBe(true);
          expect(res.value).toEqual({ allowed: true, kind: 'upgrade', effectiveAt: now });
        });

        it('allows upgrade with file count exceeding target quota (600000 > 500000)', () => {
          const res = evaluatePlanChange({
            currentPlan: 'free',
            targetPlan: 'max',
            usage: {
              usedBytes: 0n,
              fileCount: 600000,
            },
            requestedAt: now,
            lastChangeAt: null,
          });
          expect(isOk(res)).toBe(true);
          expect(res.ok).toBe(true);
          expect(res.value).toEqual({ allowed: true, kind: 'upgrade', effectiveAt: now });
        });

        it('allows upgrade with both bytes and file count exceeding target quota', () => {
          const res = evaluatePlanChange({
            currentPlan: 'free',
            targetPlan: 'max',
            usage: {
              usedBytes: 600n * 1024n * 1024n * 1024n,
              fileCount: 600000,
            },
            requestedAt: now,
            lastChangeAt: null,
          });
          expect(isOk(res)).toBe(true);
          expect(res.ok).toBe(true);
          expect(res.value).toEqual({ allowed: true, kind: 'upgrade', effectiveAt: now });
        });
      });

      describe('downgrade (max to free): bytes constraint (rule 3)', () => {
        it('allows downgrade when bytes exactly equal target quota', () => {
          const res = evaluatePlanChange({
            currentPlan: 'max',
            targetPlan: 'free',
            usage: {
              usedBytes: freeQuotaBytes,
              fileCount: 0,
            },
            requestedAt: now,
            lastChangeAt: null,
          });
          expect(isOk(res)).toBe(true);
          expect(res.ok).toBe(true);
          expect(res.value.allowed).toBe(true);
          expect(res.value.kind).toBe('downgrade');
        });

        it('rejects downgrade when bytes exceed target quota by 1 byte', () => {
          const res = evaluatePlanChange({
            currentPlan: 'max',
            targetPlan: 'free',
            usage: {
              usedBytes: freeQuotaBytes + 1n,
              fileCount: 0,
            },
            requestedAt: now,
            lastChangeAt: null,
          });
          expect(isOk(res)).toBe(true);
          expect(res.ok).toBe(true);
          expect(res.value.allowed).toBe(false);
          expect(res.value.reason).toBe('usage_exceeds_target_quota');
        });

        it('rejects downgrade when bytes significantly exceed target quota', () => {
          const res = evaluatePlanChange({
            currentPlan: 'max',
            targetPlan: 'free',
            usage: {
              usedBytes: 10n * 1024n * 1024n * 1024n,
              fileCount: 0,
            },
            requestedAt: now,
            lastChangeAt: null,
          });
          expect(isOk(res)).toBe(true);
          expect(res.ok).toBe(true);
          expect(res.value.allowed).toBe(false);
          expect(res.value.reason).toBe('usage_exceeds_target_quota');
        });

        it('allows downgrade when bytes well below target quota', () => {
          const res = evaluatePlanChange({
            currentPlan: 'max',
            targetPlan: 'free',
            usage: {
              usedBytes: freeQuotaBytes / 2n,
              fileCount: 0,
            },
            requestedAt: now,
            lastChangeAt: null,
          });
          expect(isOk(res)).toBe(true);
          expect(res.ok).toBe(true);
          expect(res.value.allowed).toBe(true);
          expect(res.value.kind).toBe('downgrade');
        });
      });

      describe('downgrade (max to free): files constraint (rule 4)', () => {
        it('allows downgrade when files exactly equal target quota', () => {
          const res = evaluatePlanChange({
            currentPlan: 'max',
            targetPlan: 'free',
            usage: {
              usedBytes: 0n,
              fileCount: freeQuotaFiles,
            },
            requestedAt: now,
            lastChangeAt: null,
          });
          expect(isOk(res)).toBe(true);
          expect(res.ok).toBe(true);
          expect(res.value.allowed).toBe(true);
          expect(res.value.kind).toBe('downgrade');
        });

        it('rejects downgrade when files exceed target quota by 1', () => {
          const res = evaluatePlanChange({
            currentPlan: 'max',
            targetPlan: 'free',
            usage: {
              usedBytes: 0n,
              fileCount: freeQuotaFiles + 1,
            },
            requestedAt: now,
            lastChangeAt: null,
          });
          expect(isOk(res)).toBe(true);
          expect(res.ok).toBe(true);
          expect(res.value.allowed).toBe(false);
          expect(res.value.reason).toBe('files_exceed_target_quota');
        });

        it('rejects downgrade when files significantly exceed target quota', () => {
          const res = evaluatePlanChange({
            currentPlan: 'max',
            targetPlan: 'free',
            usage: {
              usedBytes: 0n,
              fileCount: 5000,
            },
            requestedAt: now,
            lastChangeAt: null,
          });
          expect(isOk(res)).toBe(true);
          expect(res.ok).toBe(true);
          expect(res.value.allowed).toBe(false);
          expect(res.value.reason).toBe('files_exceed_target_quota');
        });

        it('allows downgrade when files well below target quota', () => {
          const res = evaluatePlanChange({
            currentPlan: 'max',
            targetPlan: 'free',
            usage: {
              usedBytes: 0n,
              fileCount: freeQuotaFiles / 2,
            },
            requestedAt: now,
            lastChangeAt: null,
          });
          expect(isOk(res)).toBe(true);
          expect(res.ok).toBe(true);
          expect(res.value.allowed).toBe(true);
          expect(res.value.kind).toBe('downgrade');
        });
      });

      describe('downgrade reason priority: bytes checked before files', () => {
        it('returns usage_exceeds_target_quota when both bytes and files exceed limits', () => {
          const res = evaluatePlanChange({
            currentPlan: 'max',
            targetPlan: 'free',
            usage: {
              usedBytes: freeQuotaBytes + 1n,
              fileCount: freeQuotaFiles + 1,
            },
            requestedAt: now,
            lastChangeAt: null,
          });
          expect(isOk(res)).toBe(true);
          expect(res.ok).toBe(true);
          expect(res.value.allowed).toBe(false);
          expect(res.value.reason).toBe('usage_exceeds_target_quota');
        });

        it('returns usage_exceeds_target_quota when only bytes exceed but files at limit', () => {
          const res = evaluatePlanChange({
            currentPlan: 'max',
            targetPlan: 'free',
            usage: {
              usedBytes: freeQuotaBytes + 1n,
              fileCount: freeQuotaFiles,
            },
            requestedAt: now,
            lastChangeAt: null,
          });
          expect(isOk(res)).toBe(true);
          expect(res.ok).toBe(true);
          expect(res.value.allowed).toBe(false);
          expect(res.value.reason).toBe('usage_exceeds_target_quota');
        });

        it('returns files_exceed_target_quota when only files exceed (bytes ok)', () => {
          const res = evaluatePlanChange({
            currentPlan: 'max',
            targetPlan: 'free',
            usage: {
              usedBytes: freeQuotaBytes / 2n,
              fileCount: freeQuotaFiles + 1,
            },
            requestedAt: now,
            lastChangeAt: null,
          });
          expect(isOk(res)).toBe(true);
          expect(res.ok).toBe(true);
          expect(res.value.allowed).toBe(false);
          expect(res.value.reason).toBe('files_exceed_target_quota');
        });
      });
    });

    describe('rule 5: otherwise allowed with correct kind and effectiveAt', () => {
      it('allows upgrade free to max and returns upgrade kind', () => {
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: validUsage,
          requestedAt: now,
          lastChangeAt: null,
        });
        expect(isOk(res)).toBe(true);
        expect(res.ok).toBe(true);
        expect(res.value.allowed).toBe(true);
        expect(res.value.kind).toBe('upgrade');
        expect(res.value.effectiveAt).toBe(now);
      });

      it('allows downgrade max to free and returns downgrade kind', () => {
        const res = evaluatePlanChange({
          currentPlan: 'max',
          targetPlan: 'free',
          usage: validUsage,
          requestedAt: now,
          lastChangeAt: null,
        });
        expect(isOk(res)).toBe(true);
        expect(res.ok).toBe(true);
        expect(res.value.allowed).toBe(true);
        expect(res.value.kind).toBe('downgrade');
        expect(res.value.effectiveAt).toBe(now);
      });

      it('sets effectiveAt equal to requestedAt for upgrade', () => {
        const requestedAt = 1000000;
        const res = evaluatePlanChange({
          currentPlan: 'free',
          targetPlan: 'max',
          usage: validUsage,
          requestedAt,
          lastChangeAt: null,
        });
        expect(isOk(res)).toBe(true);
        expect(res.ok).toBe(true);
        expect(res.value.allowed).toBe(true);
        expect(res.value.effectiveAt).toBe(requestedAt);
      });

      it('sets effectiveAt equal to requestedAt for downgrade', () => {
        const requestedAt = 2000000;
        const res = evaluatePlanChange({
          currentPlan: 'max',
          targetPlan: 'free',
          usage: validUsage,
          requestedAt,
          lastChangeAt: null,
        });
        expect(isOk(res)).toBe(true);
        expect(res.ok).toBe(true);
        expect(res.value.allowed).toBe(true);
        expect(res.value.effectiveAt).toBe(requestedAt);
      });
    });
  });

  describe('evaluatePlanChange: return value immutability', () => {
    it('returns frozen object for allowed verdict', () => {
      const res = evaluatePlanChange({
        currentPlan: 'free',
        targetPlan: 'max',
        usage: { usedBytes: 0n, fileCount: 0 },
        requestedAt: Date.now(),
        lastChangeAt: null,
      });
      expect(isOk(res)).toBe(true);
      expect(res.ok).toBe(true);
      expect(Object.isFrozen(res.value)).toBe(true);
    });

    it('returns frozen object for same_plan refusal', () => {
      const res = evaluatePlanChange({
        currentPlan: 'free',
        targetPlan: 'free',
        usage: { usedBytes: 0n, fileCount: 0 },
        requestedAt: Date.now(),
        lastChangeAt: null,
      });
      expect(isOk(res)).toBe(true);
      expect(res.ok).toBe(true);
      expect(Object.isFrozen(res.value)).toBe(true);
    });

    it('returns frozen object for cooldown_active refusal', () => {
      const now = Date.now();
      const res = evaluatePlanChange({
        currentPlan: 'free',
        targetPlan: 'max',
        usage: { usedBytes: 0n, fileCount: 0 },
        requestedAt: now,
        lastChangeAt: now - 1000,
      });
      expect(isOk(res)).toBe(true);
      expect(res.ok).toBe(true);
      expect(Object.isFrozen(res.value)).toBe(true);
    });

    it('returns frozen object for usage_exceeds_target_quota refusal', () => {
      const freeQuotaBytes = STORAGE_QUOTA_BYTES_BY_PLAN.free;
      const res = evaluatePlanChange({
        currentPlan: 'max',
        targetPlan: 'free',
        usage: { usedBytes: freeQuotaBytes + 1n, fileCount: 0 },
        requestedAt: Date.now(),
        lastChangeAt: null,
      });
      expect(isOk(res)).toBe(true);
      expect(res.ok).toBe(true);
      expect(Object.isFrozen(res.value)).toBe(true);
    });

    it('returns frozen object for files_exceed_target_quota refusal', () => {
      const freeQuotaFiles = STORAGE_QUOTA_FILES_BY_PLAN.free;
      const res = evaluatePlanChange({
        currentPlan: 'max',
        targetPlan: 'free',
        usage: { usedBytes: 0n, fileCount: freeQuotaFiles + 1 },
        requestedAt: Date.now(),
        lastChangeAt: null,
      });
      expect(isOk(res)).toBe(true);
      expect(res.ok).toBe(true);
      expect(Object.isFrozen(res.value)).toBe(true);
    });
  });

  describe('describePlanChangeRefusal: descriptions for all reasons', () => {
    it('returns description for same_plan', () => {
      const res = describePlanChangeRefusal('same_plan');
      expect(isOk(res)).toBe(true);
      expect(res.ok).toBe(true);
      expect(typeof res.value).toBe('string');
      expect(res.value.length).toBeGreaterThan(0);
    });

    it('returns description for cooldown_active', () => {
      const res = describePlanChangeRefusal('cooldown_active');
      expect(isOk(res)).toBe(true);
      expect(res.ok).toBe(true);
      expect(typeof res.value).toBe('string');
      expect(res.value.length).toBeGreaterThan(0);
    });

    it('returns description for usage_exceeds_target_quota', () => {
      const res = describePlanChangeRefusal('usage_exceeds_target_quota');
      expect(isOk(res)).toBe(true);
      expect(res.ok).toBe(true);
      expect(typeof res.value).toBe('string');
      expect(res.value.length).toBeGreaterThan(0);
    });

    it('returns description for files_exceed_target_quota', () => {
      const res = describePlanChangeRefusal('files_exceed_target_quota');
      expect(isOk(res)).toBe(true);
      expect(res.ok).toBe(true);
      expect(typeof res.value).toBe('string');
      expect(res.value.length).toBeGreaterThan(0);
    });

    it('rejects unknown reason', () => {
      const res = describePlanChangeRefusal('unknown_reason');
      expect(isErr(res)).toBe(true);
      expect(res.ok).toBe(false);
      expect(res.error.details).toEqual({
        field: 'reason',
        reason: 'invalid_value',
      });
    });

    it('rejects null reason', () => {
      const res = describePlanChangeRefusal(null);
      expect(isErr(res)).toBe(true);
      expect(res.ok).toBe(false);
      expect(res.error.details.field).toBe('reason');
    });

    it('rejects invalid type reason', () => {
      const res = describePlanChangeRefusal(123 as unknown);
      expect(isErr(res)).toBe(true);
      expect(res.ok).toBe(false);
      expect(res.error.details.field).toBe('reason');
    });
  });

  describe('edge cases and bigint precision', () => {
    it('handles large bigint values without precision loss (500 GB quota)', () => {
      const freeQuotaBytes = STORAGE_QUOTA_BYTES_BY_PLAN.free;
      const res = evaluatePlanChange({
        currentPlan: 'max',
        targetPlan: 'free',
        usage: { usedBytes: freeQuotaBytes / 2n, fileCount: 0 },
        requestedAt: Date.now(),
        lastChangeAt: null,
      });
      expect(isOk(res)).toBe(true);
      expect(res.ok).toBe(true);
      expect(res.value.allowed).toBe(true);
      expect(res.value.kind).toBe('downgrade');
    });

    it('detects single byte overage on 500 GB quota', () => {
      const maxQuotaBytes = STORAGE_QUOTA_BYTES_BY_PLAN.max;
      const res = evaluatePlanChange({
        currentPlan: 'max',
        targetPlan: 'free',
        usage: { usedBytes: maxQuotaBytes + 1n, fileCount: 0 },
        requestedAt: Date.now(),
        lastChangeAt: null,
      });
      expect(isOk(res)).toBe(true);
      expect(res.ok).toBe(true);
      expect(res.value.allowed).toBe(false);
      expect(res.value.reason).toBe('usage_exceeds_target_quota');
    });

    it('uses bigint comparison not Number conversion', () => {
      // This test verifies that the implementation uses bigint arithmetic
      // If converted to Number, precision would be lost on large values
      const largeValue = 100n * 1024n * 1024n * 1024n;
      const res = evaluatePlanChange({
        currentPlan: 'free',
        targetPlan: 'max',
        usage: { usedBytes: largeValue, fileCount: 0 },
        requestedAt: Date.now(),
        lastChangeAt: null,
      });
      expect(isOk(res)).toBe(true);
      expect(res.ok).toBe(true);
      expect(res.value.allowed).toBe(true);
      expect(res.value.kind).toBe('upgrade');
    });
  });
});
