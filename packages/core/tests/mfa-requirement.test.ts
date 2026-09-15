import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  MFA_GRACE_PERIOD_MS,
  resolveMfaRequirement,
  type MfaRequirement,
  ValidationError,
  isOk,
  isErr,
} from '../src/index';

describe('packages/core MFA requirement (FND-CORE-29)', () => {
  const BASE_NOW = new Date('2026-09-16T12:00:00.000Z');
  const BASE_SINCE = new Date(BASE_NOW.getTime() - 2 * 24 * 60 * 60 * 1000); // 2 days ago

  describe('constants and exports', () => {
    it('MFA_GRACE_PERIOD_MS is exactly 7 * 24 * 60 * 60 * 1000 = 604800000', () => {
      expect(MFA_GRACE_PERIOD_MS).toBe(7 * 24 * 60 * 60 * 1000);
      expect(MFA_GRACE_PERIOD_MS).toBe(604800000);
      expect(typeof MFA_GRACE_PERIOD_MS).toBe('number');
    });

    it('exports resolveMfaRequirement as a function', () => {
      expect(typeof resolveMfaRequirement).toBe('function');
    });
  });

  describe('input validation and error precedence', () => {
    describe('check 1: input must be an object', () => {
      const nonObjects: unknown[] = [
        null,
        undefined,
        'string',
        '',
        12345,
        0,
        NaN,
        Infinity,
        true,
        false,
        Symbol('mfa'),
        () => {},
      ];

      it.each(nonObjects)('rejects non-object input: %s', (badInput) => {
        const res = resolveMfaRequirement(badInput as unknown as Parameters<typeof resolveMfaRequirement>[0]);
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'input',
            reason: 'invalid_type',
          });
        }
      });
    });

    describe('check 2: tenantMfaRequired must be boolean', () => {
      const badBooleans: unknown[] = [
        undefined,
        null,
        'true',
        'false',
        '1',
        '0',
        1,
        0,
        NaN,
        {},
        [],
        Symbol('bool'),
      ];

      it.each(badBooleans)('rejects invalid tenantMfaRequired: %s', (badVal) => {
        const res = resolveMfaRequirement({
          tenantMfaRequired: badVal,
          tenantMfaRequiredSince: BASE_SINCE,
          userMfaEnabled: false,
          now: BASE_NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'tenantMfaRequired',
            reason: 'invalid_type',
          });
        }
      });

      it('takes precedence over invalid userMfaEnabled', () => {
        const res = resolveMfaRequirement({
          tenantMfaRequired: 'not-a-bool',
          tenantMfaRequiredSince: 'not-a-date',
          userMfaEnabled: 'not-a-bool',
          now: 'not-a-date',
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'tenantMfaRequired',
            reason: 'invalid_type',
          });
        }
      });
    });

    describe('check 3: userMfaEnabled must be boolean', () => {
      const badBooleans: unknown[] = [
        undefined,
        null,
        'true',
        'false',
        '1',
        '0',
        1,
        0,
        NaN,
        {},
        [],
        Symbol('bool'),
      ];

      it.each(badBooleans)('rejects invalid userMfaEnabled: %s', (badVal) => {
        const res = resolveMfaRequirement({
          tenantMfaRequired: true,
          tenantMfaRequiredSince: BASE_SINCE,
          userMfaEnabled: badVal,
          now: BASE_NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'userMfaEnabled',
            reason: 'invalid_type',
          });
        }
      });

      it('takes precedence over invalid now and tenantMfaRequiredSince', () => {
        const res = resolveMfaRequirement({
          tenantMfaRequired: true,
          tenantMfaRequiredSince: 'not-a-date',
          userMfaEnabled: 'not-a-bool',
          now: 'not-a-date',
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'userMfaEnabled',
            reason: 'invalid_type',
          });
        }
      });
    });

    describe('check 4: now must be a valid Date', () => {
      const badDates: unknown[] = [
        undefined,
        null,
        '2026-09-16T12:00:00.000Z',
        1726488000000,
        new Date(NaN),
        new Date('invalid date string'),
        {},
        [],
        true,
        false,
        Symbol('now'),
      ];

      it.each(badDates)('rejects invalid now: %s', (badNow) => {
        const res = resolveMfaRequirement({
          tenantMfaRequired: true,
          tenantMfaRequiredSince: BASE_SINCE,
          userMfaEnabled: false,
          now: badNow,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'now',
            reason: 'invalid_type',
          });
        }
      });

      it('takes precedence over invalid tenantMfaRequiredSince', () => {
        const res = resolveMfaRequirement({
          tenantMfaRequired: true,
          tenantMfaRequiredSince: 'not-a-date',
          userMfaEnabled: false,
          now: new Date(NaN),
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'now',
            reason: 'invalid_type',
          });
        }
      });
    });

    describe('check 5: tenantMfaRequiredSince must be null or a valid Date', () => {
      const badSinceValues: unknown[] = [
        undefined,
        '2026-09-16T12:00:00.000Z',
        1726488000000,
        new Date(NaN),
        new Date('invalid date string'),
        {},
        [],
        true,
        false,
        Symbol('since'),
      ];

      it.each(badSinceValues)('rejects invalid tenantMfaRequiredSince when tenantMfaRequired is true: %s', (badSince) => {
        const res = resolveMfaRequirement({
          tenantMfaRequired: true,
          tenantMfaRequiredSince: badSince,
          userMfaEnabled: false,
          now: BASE_NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'tenantMfaRequiredSince',
            reason: 'invalid_type',
          });
        }
      });

      it.each(badSinceValues)('rejects invalid tenantMfaRequiredSince when tenantMfaRequired is false: %s', (badSince) => {
        const res = resolveMfaRequirement({
          tenantMfaRequired: false,
          tenantMfaRequiredSince: badSince,
          userMfaEnabled: false,
          now: BASE_NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'tenantMfaRequiredSince',
            reason: 'invalid_type',
          });
        }
      });

      it('accepts null when tenantMfaRequired is false (does not fail check 5)', () => {
        const res = resolveMfaRequirement({
          tenantMfaRequired: false,
          tenantMfaRequiredSince: null,
          userMfaEnabled: false,
          now: BASE_NOW,
        });
        expect(isOk(res)).toBe(true);
      });

      it('accepts valid Date when tenantMfaRequired is false (does not fail check 5)', () => {
        const res = resolveMfaRequirement({
          tenantMfaRequired: false,
          tenantMfaRequiredSince: BASE_SINCE,
          userMfaEnabled: false,
          now: BASE_NOW,
        });
        expect(isOk(res)).toBe(true);
      });
    });

    describe('check 6: tenantMfaRequired is true and tenantMfaRequiredSince is null', () => {
      it('returns required error for tenantMfaRequiredSince', () => {
        const res = resolveMfaRequirement({
          tenantMfaRequired: true,
          tenantMfaRequiredSince: null,
          userMfaEnabled: false,
          now: BASE_NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'tenantMfaRequiredSince',
            reason: 'required',
          });
        }
      });

      it('returns required error even if userMfaEnabled is true (validation runs before resolution)', () => {
        const res = resolveMfaRequirement({
          tenantMfaRequired: true,
          tenantMfaRequiredSince: null,
          userMfaEnabled: true,
          now: BASE_NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'tenantMfaRequiredSince',
            reason: 'required',
          });
        }
      });

      it('invalid_type in check 5 precedes required in check 6 when tenantMfaRequired is true', () => {
        const res = resolveMfaRequirement({
          tenantMfaRequired: true,
          tenantMfaRequiredSince: new Date(NaN),
          userMfaEnabled: false,
          now: BASE_NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'tenantMfaRequiredSince',
            reason: 'invalid_type',
          });
        }
      });
    });
  });

  describe('resolution logic and priority', () => {
    describe('rule 1: userMfaEnabled is true -> status "enabled"', () => {
      it('returns enabled when tenant does not require MFA and tenantMfaRequiredSince is null', () => {
        const res = resolveMfaRequirement({
          tenantMfaRequired: false,
          tenantMfaRequiredSince: null,
          userMfaEnabled: true,
          now: BASE_NOW,
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toEqual<MfaRequirement>({ status: 'enabled' });
        }
      });

      it('returns enabled when tenant does not require MFA and tenantMfaRequiredSince has a date', () => {
        const res = resolveMfaRequirement({
          tenantMfaRequired: false,
          tenantMfaRequiredSince: BASE_SINCE,
          userMfaEnabled: true,
          now: BASE_NOW,
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toEqual<MfaRequirement>({ status: 'enabled' });
        }
      });

      it('returns enabled when tenant requires MFA and within grace period', () => {
        const res = resolveMfaRequirement({
          tenantMfaRequired: true,
          tenantMfaRequiredSince: BASE_SINCE,
          userMfaEnabled: true,
          now: BASE_NOW,
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toEqual<MfaRequirement>({ status: 'enabled' });
        }
      });

      it('returns enabled when tenant requires MFA and grace period is expired', () => {
        const expiredSince = new Date(BASE_NOW.getTime() - (MFA_GRACE_PERIOD_MS + 1000));
        const res = resolveMfaRequirement({
          tenantMfaRequired: true,
          tenantMfaRequiredSince: expiredSince,
          userMfaEnabled: true,
          now: BASE_NOW,
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toEqual<MfaRequirement>({ status: 'enabled' });
        }
      });
    });

    describe('rule 2: tenantMfaRequired is false -> status "optional"', () => {
      it('returns optional when tenant does not require MFA and tenantMfaRequiredSince is null', () => {
        const res = resolveMfaRequirement({
          tenantMfaRequired: false,
          tenantMfaRequiredSince: null,
          userMfaEnabled: false,
          now: BASE_NOW,
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toEqual<MfaRequirement>({ status: 'optional' });
        }
      });

      it('returns optional when tenant does not require MFA even if tenantMfaRequiredSince is preserved in DB', () => {
        const res = resolveMfaRequirement({
          tenantMfaRequired: false,
          tenantMfaRequiredSince: BASE_SINCE,
          userMfaEnabled: false,
          now: BASE_NOW,
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toEqual<MfaRequirement>({ status: 'optional' });
        }
      });

      it('returns optional regardless of whether now is before or after since + 7 days when tenantMfaRequired is false', () => {
        const pastSince = new Date(BASE_NOW.getTime() - (MFA_GRACE_PERIOD_MS * 2));
        const res = resolveMfaRequirement({
          tenantMfaRequired: false,
          tenantMfaRequiredSince: pastSince,
          userMfaEnabled: false,
          now: BASE_NOW,
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toEqual<MfaRequirement>({ status: 'optional' });
        }
      });
    });

    describe('rule 3: tenant requires MFA and user does not have it enabled', () => {
      const sinceTime = new Date('2026-09-01T00:00:00.000Z').getTime();
      const since = new Date(sinceTime);
      const expectedDeadlineTime = sinceTime + MFA_GRACE_PERIOD_MS;
      // expected deadline timestamp: expectedDeadlineTime

      describe('grace status (now strictly before deadline)', () => {
        it('returns grace with remainingMs = 1 when now is 1 ms before deadline', () => {
          const now = new Date(expectedDeadlineTime - 1);
          const res = resolveMfaRequirement({
            tenantMfaRequired: true,
            tenantMfaRequiredSince: since,
            userMfaEnabled: false,
            now,
          });
          expect(isOk(res)).toBe(true);
          if (res.ok) {
            expect(res.value.status).toBe('grace');
            if (res.value.status === 'grace') {
              expect(res.value.deadline.getTime()).toBe(expectedDeadlineTime);
              expect(res.value.remainingMs).toBe(1);
            }
          }
        });

        it('returns grace with remainingMs = 2 when now is 2 ms before deadline', () => {
          const now = new Date(expectedDeadlineTime - 2);
          const res = resolveMfaRequirement({
            tenantMfaRequired: true,
            tenantMfaRequiredSince: since,
            userMfaEnabled: false,
            now,
          });
          expect(isOk(res)).toBe(true);
          if (res.ok) {
            expect(res.value.status).toBe('grace');
            if (res.value.status === 'grace') {
              expect(res.value.deadline.getTime()).toBe(expectedDeadlineTime);
              expect(res.value.remainingMs).toBe(2);
            }
          }
        });

        it('returns grace with remainingMs = MFA_GRACE_PERIOD_MS when now equals since', () => {
          const now = new Date(sinceTime);
          const res = resolveMfaRequirement({
            tenantMfaRequired: true,
            tenantMfaRequiredSince: since,
            userMfaEnabled: false,
            now,
          });
          expect(isOk(res)).toBe(true);
          if (res.ok) {
            expect(res.value.status).toBe('grace');
            if (res.value.status === 'grace') {
              expect(res.value.deadline.getTime()).toBe(expectedDeadlineTime);
              expect(res.value.remainingMs).toBe(MFA_GRACE_PERIOD_MS);
            }
          }
        });

        it('returns grace midway through the period with accurate remainingMs', () => {
          const elapsed = 3 * 24 * 60 * 60 * 1000 + 500;
          const now = new Date(sinceTime + elapsed);
          const res = resolveMfaRequirement({
            tenantMfaRequired: true,
            tenantMfaRequiredSince: since,
            userMfaEnabled: false,
            now,
          });
          expect(isOk(res)).toBe(true);
          if (res.ok) {
            expect(res.value.status).toBe('grace');
            if (res.value.status === 'grace') {
              expect(res.value.deadline.getTime()).toBe(expectedDeadlineTime);
              expect(res.value.remainingMs).toBe(MFA_GRACE_PERIOD_MS - elapsed);
            }
          }
        });

        it('returns grace with remainingMs > MFA_GRACE_PERIOD_MS when since is in the future relative to now', () => {
          const futureSinceTime = BASE_NOW.getTime() + 2 * 24 * 60 * 60 * 1000;
          const futureSince = new Date(futureSinceTime);
          const deadlineTime = futureSinceTime + MFA_GRACE_PERIOD_MS;
          const res = resolveMfaRequirement({
            tenantMfaRequired: true,
            tenantMfaRequiredSince: futureSince,
            userMfaEnabled: false,
            now: BASE_NOW,
          });
          expect(isOk(res)).toBe(true);
          if (res.ok) {
            expect(res.value.status).toBe('grace');
            if (res.value.status === 'grace') {
              expect(res.value.deadline.getTime()).toBe(deadlineTime);
              expect(res.value.remainingMs).toBe(deadlineTime - BASE_NOW.getTime());
              expect(res.value.remainingMs).toBeGreaterThan(MFA_GRACE_PERIOD_MS);
            }
          }
        });
      });

      describe('enrollment_required status (now on or after deadline)', () => {
        it('returns enrollment_required when now exactly equals deadline (now === deadline)', () => {
          const now = new Date(expectedDeadlineTime);
          const res = resolveMfaRequirement({
            tenantMfaRequired: true,
            tenantMfaRequiredSince: since,
            userMfaEnabled: false,
            now,
          });
          expect(isOk(res)).toBe(true);
          if (res.ok) {
            expect(res.value.status).toBe('enrollment_required');
            if (res.value.status === 'enrollment_required') {
              expect(res.value.deadline.getTime()).toBe(expectedDeadlineTime);
              expect('remainingMs' in res.value).toBe(false);
            }
          }
        });

        it('returns enrollment_required when now is 1 ms after deadline', () => {
          const now = new Date(expectedDeadlineTime + 1);
          const res = resolveMfaRequirement({
            tenantMfaRequired: true,
            tenantMfaRequiredSince: since,
            userMfaEnabled: false,
            now,
          });
          expect(isOk(res)).toBe(true);
          if (res.ok) {
            expect(res.value.status).toBe('enrollment_required');
            if (res.value.status === 'enrollment_required') {
              expect(res.value.deadline.getTime()).toBe(expectedDeadlineTime);
              expect('remainingMs' in res.value).toBe(false);
            }
          }
        });

        it('returns enrollment_required when now is far past deadline (e.g. 1 year)', () => {
          const now = new Date(expectedDeadlineTime + 365 * 24 * 60 * 60 * 1000);
          const res = resolveMfaRequirement({
            tenantMfaRequired: true,
            tenantMfaRequiredSince: since,
            userMfaEnabled: false,
            now,
          });
          expect(isOk(res)).toBe(true);
          if (res.ok) {
            expect(res.value.status).toBe('enrollment_required');
            if (res.value.status === 'enrollment_required') {
              expect(res.value.deadline.getTime()).toBe(expectedDeadlineTime);
              expect('remainingMs' in res.value).toBe(false);
            }
          }
        });
      });
    });
  });

  describe('immutability, object safety, and purity', () => {
    it('freezes the returned result value for all four status outcomes', () => {
      const inputs = [
        // enabled
        {
          tenantMfaRequired: false,
          tenantMfaRequiredSince: null,
          userMfaEnabled: true,
          now: BASE_NOW,
        },
        // optional
        {
          tenantMfaRequired: false,
          tenantMfaRequiredSince: null,
          userMfaEnabled: false,
          now: BASE_NOW,
        },
        // grace
        {
          tenantMfaRequired: true,
          tenantMfaRequiredSince: BASE_SINCE,
          userMfaEnabled: false,
          now: BASE_NOW,
        },
        // enrollment_required
        {
          tenantMfaRequired: true,
          tenantMfaRequiredSince: new Date(BASE_NOW.getTime() - MFA_GRACE_PERIOD_MS * 2),
          userMfaEnabled: false,
          now: BASE_NOW,
        },
      ];

      for (const input of inputs) {
        const res = resolveMfaRequirement(input);
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(Object.isFrozen(res.value)).toBe(true);
          expect(() => {
            // @ts-expect-error verifying runtime immutability
            (res.value as unknown as Record<string, unknown>).status = 'tampered';
          }).toThrow();
        }
      }
    });

    it('returns deadline as a new Date object, not reusing input date reference', () => {
      const since = new Date('2026-09-01T00:00:00.000Z');
      const now = new Date('2026-09-02T00:00:00.000Z');
      const res = resolveMfaRequirement({
        tenantMfaRequired: true,
        tenantMfaRequiredSince: since,
        userMfaEnabled: false,
        now,
      });

      expect(isOk(res)).toBe(true);
      if (res.ok && res.value.status === 'grace') {
        expect(res.value.deadline).not.toBe(since);
        expect(res.value.deadline).not.toBe(now);
        expect(res.value.deadline).toBeInstanceOf(Date);
      }
    });

    it('does not mutate input Date objects (since and now)', () => {
      const sinceTime = new Date('2026-09-01T10:20:30.400Z').getTime();
      const nowTime = new Date('2026-09-03T11:22:33.444Z').getTime();
      const since = new Date(sinceTime);
      const now = new Date(nowTime);

      resolveMfaRequirement({
        tenantMfaRequired: true,
        tenantMfaRequiredSince: since,
        userMfaEnabled: false,
        now,
      });

      expect(since.getTime()).toBe(sinceTime);
      expect(now.getTime()).toBe(nowTime);
    });

    it('mutating input Date after call does not affect returned deadline', () => {
      const sinceTime = new Date('2026-09-01T00:00:00.000Z').getTime();
      const since = new Date(sinceTime);
      const now = new Date('2026-09-02T00:00:00.000Z');

      const res = resolveMfaRequirement({
        tenantMfaRequired: true,
        tenantMfaRequiredSince: since,
        userMfaEnabled: false,
        now,
      });

      expect(isOk(res)).toBe(true);
      if (res.ok && 'deadline' in res.value) {
        const expectedDeadlineTime = sinceTime + MFA_GRACE_PERIOD_MS;
        since.setFullYear(2099);
        expect(res.value.deadline.getTime()).toBe(expectedDeadlineTime);
      }
    });

    it('mutating returned deadline Date does not affect subsequent resolution calls', () => {
      const sinceTime = new Date('2026-09-01T00:00:00.000Z').getTime();
      const since = new Date(sinceTime);
      const now = new Date('2026-09-02T00:00:00.000Z');

      const input = {
        tenantMfaRequired: true,
        tenantMfaRequiredSince: since,
        userMfaEnabled: false,
        now,
      };

      const res1 = resolveMfaRequirement(input);
      expect(isOk(res1)).toBe(true);
      if (res1.ok && 'deadline' in res1.value) {
        res1.value.deadline.setFullYear(1990);
      }

      const res2 = resolveMfaRequirement(input);
      expect(isOk(res2)).toBe(true);
      if (res2.ok && 'deadline' in res2.value) {
        expect(res2.value.deadline.getTime()).toBe(sinceTime + MFA_GRACE_PERIOD_MS);
      }
    });

    it('returns independent Date instances on consecutive calls with identical inputs', () => {
      const input = {
        tenantMfaRequired: true,
        tenantMfaRequiredSince: BASE_SINCE,
        userMfaEnabled: false,
        now: BASE_NOW,
      };

      const res1 = resolveMfaRequirement(input);
      const res2 = resolveMfaRequirement(input);

      expect(isOk(res1)).toBe(true);
      expect(isOk(res2)).toBe(true);
      if (res1.ok && res2.ok && 'deadline' in res1.value && 'deadline' in res2.value) {
        expect(res1.value.deadline).not.toBe(res2.value.deadline);
        expect(res1.value.deadline.getTime()).toBe(res2.value.deadline.getTime());
      }
    });
  });

  describe('source code hygiene and JSDoc requirements', () => {
    const sourceFilePath = resolve(__dirname, '../src/mfa-requirement.ts');
    const sourceContent = readFileSync(sourceFilePath, 'utf8');

    it('does not contain Date.now() function calls in executable code', () => {
      const strippedComments = sourceContent
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*/g, '');

      expect(strippedComments).not.toMatch(/\bDate\.now\s*\(/);
    });

    it('does not contain Math.random in executable code', () => {
      const strippedComments = sourceContent
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*/g, '');

      expect(strippedComments).not.toMatch(/\bMath\.random\s*\(/);
    });

    it('mentions enrollment_required purpose in JSDoc', () => {
      expect(sourceContent).toMatch(/enrollment_required/);
    });

    it('mentions administrator reset / userMfaEnabled in JSDoc', () => {
      expect(sourceContent).toMatch(/userMfaEnabled/);
    });
  });
});
