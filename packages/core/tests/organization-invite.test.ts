import { describe, expect, it } from 'vitest';
import {
  INVITE_TTL_MS,
  INVITE_MAX_PENDING_PER_EMAIL,
  ORGANIZATION_ROLES,
  issueInvite,
  resolveInviteState,
  acceptInvite,
  revokeInvite,
  isOk,
  isErr,
  type InviteRecord,
  type InviteRole,
  type InviteState,
} from '../src/index';

describe('packages/core organization invite (FND-CORE-40)', () => {
  const MS_PER_DAY = 24 * 60 * 60 * 1000;

  // Опорное время для стабильных тестов: 2026-09-16T12:00:00.000Z
  const BASE_TIME = 1_799_041_200_000;

  // Валидные хеши для использования в тестах
  const VALID_HASH_1 = 'a'.repeat(64);
  const VALID_HASH_2 = 'b'.repeat(64);
  const VALID_HASH_MIXED = 'abcdef0123456789'.padEnd(64, '0');

  describe('constants and exports', () => {
    it('exports INVITE_TTL_MS exactly equal to 7 days in ms', () => {
      expect(INVITE_TTL_MS).toBe(7 * MS_PER_DAY);
      expect(INVITE_TTL_MS).toBe(604_800_000);
    });

    it('exports INVITE_MAX_PENDING_PER_EMAIL exactly equal to 3', () => {
      expect(INVITE_MAX_PENDING_PER_EMAIL).toBe(3);
    });

    it('exports issueInvite as a function', () => {
      expect(typeof issueInvite).toBe('function');
    });

    it('exports resolveInviteState as a function', () => {
      expect(typeof resolveInviteState).toBe('function');
    });

    it('exports acceptInvite as a function', () => {
      expect(typeof acceptInvite).toBe('function');
    });
  });

  describe('issueInvite: input validation in strict order', () => {
    describe('1. email validation through normalizeLoginEmail', () => {
      const nonStringEmails: unknown[] = [
        null,
        undefined,
        123,
        0,
        -1,
        true,
        false,
        {},
        [],
        Symbol('test'),
      ];

      it.each(nonStringEmails)('rejects non-string email: %s', (badEmail) => {
        // @ts-expect-error testing invalid input types
        const res = issueInvite({
          email: badEmail,
          role: 'member',
          secretHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
          existing: [],
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'email', reason: 'invalid_type' });
      });

      it('rejects empty email string', () => {
        const res = issueInvite({
          email: '',
          role: 'member',
          secretHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
          existing: [],
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'email', reason: 'required' });
      });

      it('rejects email without @', () => {
        const res = issueInvite({
          email: 'notanemail',
          role: 'member',
          secretHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
          existing: [],
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'email', reason: 'invalid_value' });
      });

      it('normalizes email with leading and trailing spaces', () => {
        const res = issueInvite({
          email: '  user@example.com  ',
          role: 'member',
          secretHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
          existing: [],
        });
        expect(isOk(res)).toBe(true);
        if (!isOk(res)) throw new Error('expected ok');
        expect(res.value.email).toBe('user@example.com');

      });

      it('normalizes email to lowercase', () => {
        const res = issueInvite({
          email: 'User@Example.COM',
          role: 'member',
          secretHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
          existing: [],
        });
        expect(isOk(res)).toBe(true);
        if (!isOk(res)) throw new Error('expected ok');
        expect(res.value.email).toBe('user@example.com');

      });
    });

    describe('2. role validation - must be one of four allowed values', () => {
      const invalidRoles: unknown[] = [
        null,
        undefined,
        'superadmin',
        'user',
        'root',
        123,
        true,
        {},
        [],
      ];

      it.each(invalidRoles)('rejects invalid role: %s', (badRole) => {
        const res = issueInvite({
          email: 'user@example.com',
          role: badRole,
          secretHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
          existing: [],
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'role', reason: 'invalid_value' });

      });

      it('accepts valid role: admin', () => {
        const res = issueInvite({
          email: 'user@example.com',
          role: 'admin',
          secretHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
          existing: [],
        });
        expect(isOk(res)).toBe(true);
        if (!isOk(res)) throw new Error('expected ok');
        expect(res.value.role).toBe('admin');

      });

      it('accepts valid role: member', () => {
        const res = issueInvite({
          email: 'user@example.com',
          role: 'member',
          secretHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
          existing: [],
        });
        expect(isOk(res)).toBe(true);
        if (!isOk(res)) throw new Error('expected ok');
        expect(res.value.role).toBe('member');

      });

      it('accepts valid role: guest', () => {
        const res = issueInvite({
          email: 'user@example.com',
          role: 'guest',
          secretHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
          existing: [],
        });
        expect(isOk(res)).toBe(true);
        if (!isOk(res)) throw new Error('expected ok');
        expect(res.value.role).toBe('guest');

      });
    });

    describe('3. role owner is forbidden through invitation', () => {
      it('rejects role owner with reason not_allowed', () => {
        const res = issueInvite({
          email: 'user@example.com',
          role: 'owner',
          secretHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
          existing: [],
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'role', reason: 'not_allowed' });

      });
    });

    describe('4. secretHash validation - exactly 64 hex chars', () => {
      it('rejects non-string secretHash', () => {
        const res = issueInvite({
          email: 'user@example.com',
          role: 'member',
          secretHash: 123 as unknown,
          now: new Date(BASE_TIME),
          existing: [],
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'secretHash', reason: 'invalid_type' });

      });

      it('rejects empty secretHash', () => {
        const res = issueInvite({
          email: 'user@example.com',
          role: 'member',
          secretHash: '',
          now: new Date(BASE_TIME),
          existing: [],
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'secretHash', reason: 'invalid_type' });

      });

      it('rejects secretHash shorter than 64 chars', () => {
        const res = issueInvite({
          email: 'user@example.com',
          role: 'member',
          secretHash: 'a'.repeat(63),
          now: new Date(BASE_TIME),
          existing: [],
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'secretHash', reason: 'invalid_type' });

      });

      it('rejects secretHash longer than 64 chars', () => {
        const res = issueInvite({
          email: 'user@example.com',
          role: 'member',
          secretHash: 'a'.repeat(65),
          now: new Date(BASE_TIME),
          existing: [],
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'secretHash', reason: 'invalid_type' });

      });

      it('rejects secretHash with non-hex characters', () => {
        const res = issueInvite({
          email: 'user@example.com',
          role: 'member',
          secretHash: 'g'.repeat(64),
          now: new Date(BASE_TIME),
          existing: [],
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'secretHash', reason: 'invalid_type' });

      });

      it('accepts exactly 64 valid hex chars', () => {
        const res = issueInvite({
          email: 'user@example.com',
          role: 'member',
          secretHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
          existing: [],
        });
        expect(isOk(res)).toBe(true);
      });

      it('accepts valid hex with mixed digits and letters', () => {
        const res = issueInvite({
          email: 'user@example.com',
          role: 'member',
          secretHash: VALID_HASH_MIXED,
          now: new Date(BASE_TIME),
          existing: [],
        });
        expect(isOk(res)).toBe(true);
      });
    });

    describe('5. now validation - must be valid Date without NaN', () => {
      const invalidDates: unknown[] = [
        null,
        undefined,
        123,
        'string',
        {},
        [],
        new Date(NaN),
      ];

      it.each(invalidDates)('rejects invalid now: %s', (badNow) => {
        const res = issueInvite({
          email: 'user@example.com',
          role: 'member',
          secretHash: VALID_HASH_1,
          now: badNow as unknown,
          existing: [],
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'now', reason: 'invalid_type' });

      });

      it('accepts valid Date instance', () => {
        const res = issueInvite({
          email: 'user@example.com',
          role: 'member',
          secretHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
          existing: [],
        });
        expect(isOk(res)).toBe(true);
      });
    });

    describe('6. existing validation - must be array of valid InviteRecords', () => {
      it('rejects non-array existing', () => {
        const res = issueInvite({
          email: 'user@example.com',
          role: 'member',
          secretHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
          existing: 'not-an-array' as unknown,
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'existing', reason: 'invalid_type' });

      });

      it('rejects null record in existing array', () => {
        const res = issueInvite({
          email: 'user@example.com',
          role: 'member',
          secretHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
          existing: [null] as unknown,
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'existing', reason: 'invalid_type' });

      });

      it('rejects record with missing id field', () => {
        const record = {
          email: 'other@example.com',
          role: 'member' as InviteRole,
          secretHash: VALID_HASH_1,
          issuedAt: new Date(BASE_TIME),
          acceptedAt: null,
          revokedAt: null,
        };
        const res = issueInvite({
          email: 'user@example.com',
          role: 'member',
          secretHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
          existing: [record] as unknown,
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'existing', reason: 'invalid_type' });

      });

      it('rejects record with non-string email', () => {
        const record = {
          id: 'inv-1',
          email: 123,
          role: 'member' as InviteRole,
          secretHash: VALID_HASH_1,
          issuedAt: new Date(BASE_TIME),
          acceptedAt: null,
          revokedAt: null,
        };
        const res = issueInvite({
          email: 'user@example.com',
          role: 'member',
          secretHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
          existing: [record] as unknown,
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'existing', reason: 'invalid_type' });

      });

      it('rejects record with invalid issuedAt Date', () => {
        const record = {
          id: 'inv-1',
          email: 'other@example.com',
          role: 'member' as InviteRole,
          secretHash: VALID_HASH_1,
          issuedAt: new Date(NaN),
          acceptedAt: null,
          revokedAt: null,
        };
        const res = issueInvite({
          email: 'user@example.com',
          role: 'member',
          secretHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
          existing: [record] as unknown,
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'existing', reason: 'invalid_type' });

      });

      it('accepts valid existing array with no records', () => {
        const res = issueInvite({
          email: 'user@example.com',
          role: 'member',
          secretHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
          existing: [],
        });
        expect(isOk(res)).toBe(true);
      });

      it('accepts valid existing array with valid records', () => {
        const record: InviteRecord = {
          id: 'inv-1',
          email: 'other@example.com',
          role: 'admin',
          secretHash: VALID_HASH_2,
          issuedAt: new Date(BASE_TIME),
          acceptedAt: null,
          revokedAt: null,
        };
        const res = issueInvite({
          email: 'user@example.com',
          role: 'member',
          secretHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
          existing: [record],
        });
        expect(isOk(res)).toBe(true);
      });
    });

    describe('validation order: strict precedence', () => {
      it('rejects email before role when both invalid', () => {
        const res = issueInvite({
          email: 'invalid-email',
          role: 'superadmin',
          secretHash: VALID_HASH_1,
          now: new Date(BASE_TIME),
          existing: [],
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details.field).toBe('email');

      });

      it('rejects role before secretHash when both invalid', () => {
        const res = issueInvite({
          email: 'user@example.com',
          role: 'superadmin',
          secretHash: 'invalid',
          now: new Date(BASE_TIME),
          existing: [],
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details.field).toBe('role');

      });
    });
  });

  describe('issueInvite: pending invitation limits', () => {
    const makeRecord = (email: string, state: InviteState, issuedAt: number): InviteRecord => ({
      id: `inv-${Math.random()}`,
      email,
      role: 'member',
      secretHash: VALID_HASH_1,
      issuedAt: new Date(issuedAt),
      acceptedAt: state === 'accepted' ? new Date(issuedAt + 1000) : null,
      revokedAt: state === 'revoked' ? new Date(issuedAt + 1000) : null,
    });

    it('allows issuance when no existing invites for email', () => {
      const res = issueInvite({
        email: 'user@example.com',
        role: 'member',
        secretHash: VALID_HASH_1,
        now: new Date(BASE_TIME),
        existing: [],
      });
      expect(isOk(res)).toBe(true);
    });

    it('allows issuance when exactly INVITE_MAX_PENDING_PER_EMAIL-1 pending invites for email', () => {
      const existing = [
        makeRecord('user@example.com', 'pending', BASE_TIME - 100000),
        makeRecord('user@example.com', 'pending', BASE_TIME - 50000),
      ];
      const res = issueInvite({
        email: 'user@example.com',
        role: 'member',
        secretHash: VALID_HASH_2,
        now: new Date(BASE_TIME),
        existing,
      });
      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.email).toBe('user@example.com');

    });

    it('allows issuance when INVITE_MAX_PENDING_PER_EMAIL pending invites exist for different email', () => {
      const existing = [
        makeRecord('other@example.com', 'pending', BASE_TIME - 100000),
        makeRecord('other@example.com', 'pending', BASE_TIME - 50000),
        makeRecord('other@example.com', 'pending', BASE_TIME - 25000),
      ];
      const res = issueInvite({
        email: 'user@example.com',
        role: 'member',
        secretHash: VALID_HASH_1,
        now: new Date(BASE_TIME),
        existing,
      });
      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.email).toBe('user@example.com');

    });

    it('rejects issuance when exactly INVITE_MAX_PENDING_PER_EMAIL pending invites already exist for email', () => {
      const existing = [
        makeRecord('user@example.com', 'pending', BASE_TIME - 100000),
        makeRecord('user@example.com', 'pending', BASE_TIME - 50000),
        makeRecord('user@example.com', 'pending', BASE_TIME - 25000),
      ];
      const res = issueInvite({
        email: 'user@example.com',
        role: 'member',
        secretHash: VALID_HASH_2,
        now: new Date(BASE_TIME),
        existing,
      });
      expect(isErr(res)).toBe(true);
      if (!isErr(res)) throw new Error('expected error');
      expect(res.error.details).toEqual({ field: 'email', reason: 'too_many_pending' });

    });

    it('does not count accepted invites toward pending limit', () => {
      const existing = [
        makeRecord('user@example.com', 'pending', BASE_TIME - 100000),
        makeRecord('user@example.com', 'accepted', BASE_TIME - 50000),
        makeRecord('user@example.com', 'accepted', BASE_TIME - 25000),
      ];
      const res = issueInvite({
        email: 'user@example.com',
        role: 'member',
        secretHash: VALID_HASH_2,
        now: new Date(BASE_TIME),
        existing,
      });
      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.email).toBe('user@example.com');

    });

    it('does not count revoked invites toward pending limit', () => {
      const existing = [
        makeRecord('user@example.com', 'pending', BASE_TIME - 100000),
        makeRecord('user@example.com', 'revoked', BASE_TIME - 50000),
        makeRecord('user@example.com', 'revoked', BASE_TIME - 25000),
      ];
      const res = issueInvite({
        email: 'user@example.com',
        role: 'member',
        secretHash: VALID_HASH_2,
        now: new Date(BASE_TIME),
        existing,
      });
      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.email).toBe('user@example.com');

    });

    it('does not count expired invites toward pending limit', () => {
      const expiredTime = BASE_TIME - INVITE_TTL_MS - 1000;
      const existing = [
        makeRecord('user@example.com', 'pending', expiredTime),
        makeRecord('user@example.com', 'pending', expiredTime),
        makeRecord('user@example.com', 'pending', expiredTime),
      ];
      const res = issueInvite({
        email: 'user@example.com',
        role: 'member',
        secretHash: VALID_HASH_2,
        now: new Date(BASE_TIME),
        existing,
      });
      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.email).toBe('user@example.com');

    });
  });

  describe('issueInvite: result immutability', () => {
    it('returns frozen invite record', () => {
      const res = issueInvite({
        email: 'user@example.com',
        role: 'member',
        secretHash: VALID_HASH_1,
        now: new Date(BASE_TIME),
        existing: [],
      });
      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(Object.isFrozen(res.value)).toBe(true);

    });

    it('sets id to empty string', () => {
      const res = issueInvite({
        email: 'user@example.com',
        role: 'member',
        secretHash: VALID_HASH_1,
        now: new Date(BASE_TIME),
        existing: [],
      });
      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.id).toBe('');

    });

    it('sets acceptedAt to null', () => {
      const res = issueInvite({
        email: 'user@example.com',
        role: 'member',
        secretHash: VALID_HASH_1,
        now: new Date(BASE_TIME),
        existing: [],
      });
      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.acceptedAt).toBeNull();

    });

    it('sets revokedAt to null', () => {
      const res = issueInvite({
        email: 'user@example.com',
        role: 'member',
        secretHash: VALID_HASH_1,
        now: new Date(BASE_TIME),
        existing: [],
      });
      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.revokedAt).toBeNull();

    });

    it('sets issuedAt to the provided now value', () => {
      const now = new Date(BASE_TIME);
      const res = issueInvite({
        email: 'user@example.com',
        role: 'member',
        secretHash: VALID_HASH_1,
        now,
        existing: [],
      });
      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.issuedAt.getTime()).toBe(BASE_TIME);

    });
  });

  describe('resolveInviteState: input validation', () => {
    describe('1. invite validation', () => {
      it('rejects null invite', () => {
        const res = resolveInviteState({
          invite: null,
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'invite', reason: 'invalid_type' });

      });

      it('rejects invalid invite record', () => {
        const res = resolveInviteState({
          invite: { id: 'inv-1' },
          now: new Date(BASE_TIME),
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'invite', reason: 'invalid_type' });

      });
    });

    describe('2. now validation', () => {
      const validInvite: InviteRecord = {
        id: 'inv-1',
        email: 'user@example.com',
        role: 'member',
        secretHash: VALID_HASH_1,
        issuedAt: new Date(BASE_TIME),
        acceptedAt: null,
        revokedAt: null,
      };

      const invalidDates: unknown[] = [
        null,
        undefined,
        123,
        'string',
        new Date(NaN),
      ];

      it.each(invalidDates)('rejects invalid now: %s', (badNow) => {
        const res = resolveInviteState({
          invite: validInvite,
          now: badNow as unknown,
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'now', reason: 'invalid_type' });

      });
    });
  });

  describe('resolveInviteState: state resolution with strict priority', () => {
    describe('revoked state takes priority over all others', () => {
      it('returns revoked when revokedAt is not null', () => {
        const invite: InviteRecord = {
          id: 'inv-1',
          email: 'user@example.com',
          role: 'member',
          secretHash: VALID_HASH_1,
          issuedAt: new Date(BASE_TIME),
          acceptedAt: null,
          revokedAt: new Date(BASE_TIME + 1000),
        };
        const res = resolveInviteState({
          invite,
          now: new Date(BASE_TIME + 2000),
        });
        expect(isOk(res)).toBe(true);
        if (!isOk(res)) throw new Error('expected ok');
        expect(res.value).toBe('revoked');

      });

      it('returns revoked even if simultaneously accepted and revoked', () => {
        const invite: InviteRecord = {
          id: 'inv-1',
          email: 'user@example.com',
          role: 'member',
          secretHash: VALID_HASH_1,
          issuedAt: new Date(BASE_TIME),
          acceptedAt: new Date(BASE_TIME + 1000),
          revokedAt: new Date(BASE_TIME + 1000),
        };
        const res = resolveInviteState({
          invite,
          now: new Date(BASE_TIME + 2000),
        });
        expect(isOk(res)).toBe(true);
        if (!isOk(res)) throw new Error('expected ok');
        expect(res.value).toBe('revoked');

      });

      it('returns revoked even if expired and revoked', () => {
        const revokedTime = BASE_TIME + 1000;
        const expiredTime = BASE_TIME - INVITE_TTL_MS - 1000;
        const invite: InviteRecord = {
          id: 'inv-1',
          email: 'user@example.com',
          role: 'member',
          secretHash: VALID_HASH_1,
          issuedAt: new Date(expiredTime),
          acceptedAt: null,
          revokedAt: new Date(revokedTime),
        };
        const res = resolveInviteState({
          invite,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (!isOk(res)) throw new Error('expected ok');
        expect(res.value).toBe('revoked');

      });
    });

    describe('accepted state takes priority over expired and pending', () => {
      it('returns accepted when acceptedAt is not null', () => {
        const invite: InviteRecord = {
          id: 'inv-1',
          email: 'user@example.com',
          role: 'member',
          secretHash: VALID_HASH_1,
          issuedAt: new Date(BASE_TIME),
          acceptedAt: new Date(BASE_TIME + 1000),
          revokedAt: null,
        };
        const res = resolveInviteState({
          invite,
          now: new Date(BASE_TIME + 2000),
        });
        expect(isOk(res)).toBe(true);
        if (!isOk(res)) throw new Error('expected ok');
        expect(res.value).toBe('accepted');

      });

      it('returns accepted even if also expired', () => {
        const invite: InviteRecord = {
          id: 'inv-1',
          email: 'user@example.com',
          role: 'member',
          secretHash: VALID_HASH_1,
          issuedAt: new Date(BASE_TIME),
          acceptedAt: new Date(BASE_TIME + 1000),
          revokedAt: null,
        };
        const res = resolveInviteState({
          invite,
          now: new Date(BASE_TIME + INVITE_TTL_MS + 100000),
        });
        expect(isOk(res)).toBe(true);
        if (!isOk(res)) throw new Error('expected ok');
        expect(res.value).toBe('accepted');

      });
    });

    describe('expired state boundary: ровно в момент истечения приглашение уже недействительно', () => {
      it('returns expired exactly at TTL boundary', () => {
        const invite: InviteRecord = {
          id: 'inv-1',
          email: 'user@example.com',
          role: 'member',
          secretHash: VALID_HASH_1,
          issuedAt: new Date(BASE_TIME),
          acceptedAt: null,
          revokedAt: null,
        };
        const expiresAt = BASE_TIME + INVITE_TTL_MS;
        const res = resolveInviteState({
          invite,
          now: new Date(expiresAt),
        });
        expect(isOk(res)).toBe(true);
        if (!isOk(res)) throw new Error('expected ok');
        expect(res.value).toBe('expired');

      });

      it('returns pending exactly 1 ms before TTL boundary', () => {
        const invite: InviteRecord = {
          id: 'inv-1',
          email: 'user@example.com',
          role: 'member',
          secretHash: VALID_HASH_1,
          issuedAt: new Date(BASE_TIME),
          acceptedAt: null,
          revokedAt: null,
        };
        const expiresAt = BASE_TIME + INVITE_TTL_MS;
        const res = resolveInviteState({
          invite,
          now: new Date(expiresAt - 1),
        });
        expect(isOk(res)).toBe(true);
        if (!isOk(res)) throw new Error('expected ok');
        expect(res.value).toBe('pending');

      });

      it('returns expired when now is far past TTL', () => {
        const invite: InviteRecord = {
          id: 'inv-1',
          email: 'user@example.com',
          role: 'member',
          secretHash: VALID_HASH_1,
          issuedAt: new Date(BASE_TIME),
          acceptedAt: null,
          revokedAt: null,
        };
        const res = resolveInviteState({
          invite,
          now: new Date(BASE_TIME + INVITE_TTL_MS + 10 * MS_PER_DAY),
        });
        expect(isOk(res)).toBe(true);
        if (!isOk(res)) throw new Error('expected ok');
        expect(res.value).toBe('expired');

      });
    });

    describe('pending is default state', () => {
      it('returns pending for fresh invite within TTL', () => {
        const invite: InviteRecord = {
          id: 'inv-1',
          email: 'user@example.com',
          role: 'member',
          secretHash: VALID_HASH_1,
          issuedAt: new Date(BASE_TIME),
          acceptedAt: null,
          revokedAt: null,
        };
        const res = resolveInviteState({
          invite,
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (!isOk(res)) throw new Error('expected ok');
        expect(res.value).toBe('pending');

      });

      it('returns pending at midpoint of TTL', () => {
        const invite: InviteRecord = {
          id: 'inv-1',
          email: 'user@example.com',
          role: 'member',
          secretHash: VALID_HASH_1,
          issuedAt: new Date(BASE_TIME),
          acceptedAt: null,
          revokedAt: null,
        };
        const res = resolveInviteState({
          invite,
          now: new Date(BASE_TIME + 3.5 * MS_PER_DAY),
        });
        expect(isOk(res)).toBe(true);
        if (!isOk(res)) throw new Error('expected ok');
        expect(res.value).toBe('pending');

      });
    });
  });

  describe('acceptInvite: input validation', () => {
    const validInvite: InviteRecord = {
      id: 'inv-1',
      email: 'user@example.com',
      role: 'member',
      secretHash: VALID_HASH_1,
      issuedAt: new Date(BASE_TIME),
      acceptedAt: null,
      revokedAt: null,
    };

    it('rejects invalid invite', () => {
      const res = acceptInvite({
        invite: null,
        secretHash: VALID_HASH_1,
        email: 'user@example.com',
        now: new Date(BASE_TIME),
      });
      expect(isErr(res)).toBe(true);
      if (!isErr(res)) throw new Error('expected error');
      expect(res.error.details).toEqual({ field: 'invite', reason: 'invalid_type' });

    });

    it('rejects invalid now', () => {
      const res = acceptInvite({
        invite: validInvite,
        secretHash: VALID_HASH_1,
        email: 'user@example.com',
        now: new Date(NaN),
      });
      expect(isErr(res)).toBe(true);
      if (!isErr(res)) throw new Error('expected error');
      expect(res.error.details).toEqual({ field: 'now', reason: 'invalid_type' });

    });
  });

  describe('acceptInvite: state validation', () => {
    describe('revoked state rejection', () => {
      it('rejects revoked invite with reason revoked', () => {
        const invite: InviteRecord = {
          id: 'inv-1',
          email: 'user@example.com',
          role: 'member',
          secretHash: VALID_HASH_1,
          issuedAt: new Date(BASE_TIME),
          acceptedAt: null,
          revokedAt: new Date(BASE_TIME + 1000),
        };
        const res = acceptInvite({
          invite,
          secretHash: VALID_HASH_1,
          email: 'user@example.com',
          now: new Date(BASE_TIME + 2000),
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'invite', reason: 'revoked' });

      });
    });

    describe('accepted state rejection', () => {
      it('rejects already accepted invite with reason already_accepted', () => {
        const invite: InviteRecord = {
          id: 'inv-1',
          email: 'user@example.com',
          role: 'member',
          secretHash: VALID_HASH_1,
          issuedAt: new Date(BASE_TIME),
          acceptedAt: new Date(BASE_TIME + 1000),
          revokedAt: null,
        };
        const res = acceptInvite({
          invite,
          secretHash: VALID_HASH_1,
          email: 'user@example.com',
          now: new Date(BASE_TIME + 2000),
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'invite', reason: 'already_accepted' });

      });
    });

    describe('expired state rejection', () => {
      it('rejects expired invite with reason expired', () => {
        const invite: InviteRecord = {
          id: 'inv-1',
          email: 'user@example.com',
          role: 'member',
          secretHash: VALID_HASH_1,
          issuedAt: new Date(BASE_TIME),
          acceptedAt: null,
          revokedAt: null,
        };
        const res = acceptInvite({
          invite,
          secretHash: VALID_HASH_1,
          email: 'user@example.com',
          now: new Date(BASE_TIME + INVITE_TTL_MS + 1000),
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'invite', reason: 'expired' });

      });
    });
  });

  describe('acceptInvite: email normalization and validation', () => {
    const validInvite: InviteRecord = {
      id: 'inv-1',
      email: 'user@example.com',
      role: 'member',
      secretHash: VALID_HASH_1,
      issuedAt: new Date(BASE_TIME),
      acceptedAt: null,
      revokedAt: null,
    };

    it('rejects non-string email', () => {
      const res = acceptInvite({
        invite: validInvite,
        secretHash: VALID_HASH_1,
        email: 123 as unknown,
        now: new Date(BASE_TIME),
      });
      expect(isErr(res)).toBe(true);
      if (!isErr(res)) throw new Error('expected error');
      expect(res.error.details).toEqual({ field: 'email', reason: 'mismatch' });

    });

    it('rejects mismatched email address', () => {
      const res = acceptInvite({
        invite: validInvite,
        secretHash: VALID_HASH_1,
        email: 'other@example.com',
        now: new Date(BASE_TIME),
      });
      expect(isErr(res)).toBe(true);
      if (!isErr(res)) throw new Error('expected error');
      expect(res.error.details).toEqual({ field: 'email', reason: 'mismatch' });

    });

    it('accepts email with leading and trailing spaces after normalization', () => {
      const res = acceptInvite({
        invite: validInvite,
        secretHash: VALID_HASH_1,
        email: '  user@example.com  ',
        now: new Date(BASE_TIME),
      });
      expect(isOk(res)).toBe(true);
    });

    it('accepts email with different case after normalization to lowercase', () => {
      const res = acceptInvite({
        invite: validInvite,
        secretHash: VALID_HASH_1,
        email: 'User@Example.COM',
        now: new Date(BASE_TIME),
      });
      expect(isOk(res)).toBe(true);
    });
  });

  describe('acceptInvite: secretHash validation with constant-time comparison', () => {
    const validInvite: InviteRecord = {
      id: 'inv-1',
      email: 'user@example.com',
      role: 'member',
      secretHash: VALID_HASH_1,
      issuedAt: new Date(BASE_TIME),
      acceptedAt: null,
      revokedAt: null,
    };

    it('rejects non-string secretHash', () => {
      const res = acceptInvite({
        invite: validInvite,
        secretHash: 123 as unknown,
        email: 'user@example.com',
        now: new Date(BASE_TIME),
      });
      expect(isErr(res)).toBe(true);
      if (!isErr(res)) throw new Error('expected error');
      expect(res.error.details).toEqual({ field: 'secretHash', reason: 'mismatch' });

    });

    it('rejects secretHash with wrong length', () => {
      const res = acceptInvite({
        invite: validInvite,
        secretHash: 'a'.repeat(63),
        email: 'user@example.com',
        now: new Date(BASE_TIME),
      });
      expect(isErr(res)).toBe(true);
      if (!isErr(res)) throw new Error('expected error');
      expect(res.error.details).toEqual({ field: 'secretHash', reason: 'mismatch' });

    });

    it('rejects mismatched secretHash', () => {
      const res = acceptInvite({
        invite: validInvite,
        secretHash: VALID_HASH_2,
        email: 'user@example.com',
        now: new Date(BASE_TIME),
      });
      expect(isErr(res)).toBe(true);
      if (!isErr(res)) throw new Error('expected error');
      expect(res.error.details).toEqual({ field: 'secretHash', reason: 'mismatch' });

    });

    it('accepts matching secretHash', () => {
      const res = acceptInvite({
        invite: validInvite,
        secretHash: VALID_HASH_1,
        email: 'user@example.com',
        now: new Date(BASE_TIME),
      });
      expect(isOk(res)).toBe(true);
    });
  });

  describe('acceptInvite: no secrets in error messages', () => {
    const validInvite: InviteRecord = {
      id: 'inv-1',
      email: 'user@example.com',
      role: 'member',
      secretHash: VALID_HASH_1,
      issuedAt: new Date(BASE_TIME),
      acceptedAt: null,
      revokedAt: null,
    };

    it('error message for secretHash mismatch contains no secretHash value', () => {
      const res = acceptInvite({
        invite: validInvite,
        secretHash: VALID_HASH_2,
        email: 'user@example.com',
        now: new Date(BASE_TIME),
      });
      expect(isErr(res)).toBe(true);
      if (!isErr(res)) throw new Error('expected error');
      const details = JSON.stringify(res.error.details);
      expect(details).not.toContain(VALID_HASH_1);
      expect(details).not.toContain(VALID_HASH_2);
    });

    it('error message for email mismatch contains no email value', () => {
      const res = acceptInvite({
        invite: validInvite,
        secretHash: VALID_HASH_1,
        email: 'attacker@evil.com',
        now: new Date(BASE_TIME),
      });
      expect(isErr(res)).toBe(true);
      if (!isErr(res)) throw new Error('expected error');
      const details = JSON.stringify(res.error.details);
      expect(details).not.toContain('attacker@evil.com');
      expect(details).not.toContain('user@example.com');
    });
  });

  describe('acceptInvite: immutability and result creation', () => {
    const validInvite: InviteRecord = {
      id: 'inv-1',
      email: 'user@example.com',
      role: 'member',
      secretHash: VALID_HASH_1,
      issuedAt: new Date(BASE_TIME),
      acceptedAt: null,
      revokedAt: null,
    };

    it('returns frozen invite record', () => {
      const res = acceptInvite({
        invite: validInvite,
        secretHash: VALID_HASH_1,
        email: 'user@example.com',
        now: new Date(BASE_TIME + 1000),
      });
      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(Object.isFrozen(res.value)).toBe(true);

    });

    it('does not mutate original invite record', () => {
      const original = { ...validInvite };
      acceptInvite({
        invite: validInvite,
        secretHash: VALID_HASH_1,
        email: 'user@example.com',
        now: new Date(BASE_TIME + 1000),
      });
      expect(validInvite).toEqual(original);
      expect(validInvite.acceptedAt).toBeNull();
    });

    it('preserves all fields from original invite', () => {
      const res = acceptInvite({
        invite: validInvite,
        secretHash: VALID_HASH_1,
        email: 'user@example.com',
        now: new Date(BASE_TIME + 1000),
      });
      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.id).toBe('inv-1');
      expect(res.value.email).toBe('user@example.com');
      expect(res.value.role).toBe('member');
      expect(res.value.secretHash).toBe(VALID_HASH_1);
      expect(res.value.issuedAt.getTime()).toBe(BASE_TIME);
      expect(res.value.revokedAt).toBeNull();
    });

    it('sets acceptedAt to the provided now value', () => {
      const now = new Date(BASE_TIME + 5000);
      const res = acceptInvite({
        invite: validInvite,
        secretHash: VALID_HASH_1,
        email: 'user@example.com',
        now,
      });
      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.acceptedAt).not.toBeNull();
      if (res.value.acceptedAt === null) throw new Error('expected acceptedAt not null');
      expect(res.value.acceptedAt.getTime()).toBe(BASE_TIME + 5000);
    });

    it('returns result with acceptedAt having correct time value', () => {
      const now = new Date(BASE_TIME + 5000);
      const res = acceptInvite({
        invite: validInvite,
        secretHash: VALID_HASH_1,
        email: 'user@example.com',
        now,
      });
      expect(isOk(res)).toBe(true);
      if (!isOk(res)) throw new Error('expected ok');
      expect(res.value.acceptedAt).not.toBeNull();
      if (res.value.acceptedAt === null) throw new Error('expected acceptedAt not null');
      expect(res.value.acceptedAt.getTime()).toBe(now.getTime());
    });
  });

  describe('FND-CORE-62 InviteRole alignment with OrganizationRole and ORGANIZATION_ROLES', () => {
    it('aligns InviteRole with ORGANIZATION_ROLES values', () => {
      const roles: readonly InviteRole[] = ORGANIZATION_ROLES;
      expect(roles).toEqual(['owner', 'admin', 'member', 'guest']);
    });
  });

  describe('FND-CORE-63 revokeInvite', () => {
    const validInvite: InviteRecord = {
      id: 'inv-1',
      email: 'user@example.com',
      role: 'member',
      secretHash: VALID_HASH_1,
      issuedAt: new Date(BASE_TIME),
      acceptedAt: null,
      revokedAt: null,
    };

    describe('constants and exports', () => {
      it('exports revokeInvite as a function', () => {
        expect(typeof revokeInvite).toBe('function');
      });
    });

    describe('input validation', () => {
      describe('1. invite validation', () => {
        it('rejects null invite', () => {
          const res = revokeInvite({
            invite: null,
            actorRole: 'owner',
            now: new Date(BASE_TIME + 1000),
          });
          expect(isErr(res)).toBe(true);
          if (!isErr(res)) throw new Error('expected error');
          expect(res.error.details).toEqual({ field: 'invite', reason: 'invalid_type' });
        });

        it('rejects undefined invite', () => {
          const res = revokeInvite({
            invite: undefined,
            actorRole: 'owner',
            now: new Date(BASE_TIME + 1000),
          });
          expect(isErr(res)).toBe(true);
          if (!isErr(res)) throw new Error('expected error');
          expect(res.error.details).toEqual({ field: 'invite', reason: 'invalid_type' });
        });

        const nonObjectInvites: unknown[] = [123, 'inv-1', true, false, Symbol('test')];
        it.each(nonObjectInvites)('rejects non-object invite: %s', (badInvite) => {
          const res = revokeInvite({
            invite: badInvite,
            actorRole: 'owner',
            now: new Date(BASE_TIME + 1000),
          });
          expect(isErr(res)).toBe(true);
          if (!isErr(res)) throw new Error('expected error');
          expect(res.error.details).toEqual({ field: 'invite', reason: 'invalid_type' });
        });

        it('rejects empty object invite', () => {
          const res = revokeInvite({
            invite: {},
            actorRole: 'owner',
            now: new Date(BASE_TIME + 1000),
          });
          expect(isErr(res)).toBe(true);
          if (!isErr(res)) throw new Error('expected error');
          expect(res.error.details).toEqual({ field: 'invite', reason: 'invalid_type' });
        });

        it('rejects invite missing id', () => {
          const res = revokeInvite({
            invite: {
              email: 'user@example.com',
              role: 'member',
              secretHash: VALID_HASH_1,
              issuedAt: new Date(BASE_TIME),
              acceptedAt: null,
              revokedAt: null,
            },
            actorRole: 'owner',
            now: new Date(BASE_TIME + 1000),
          });
          expect(isErr(res)).toBe(true);
          if (!isErr(res)) throw new Error('expected error');
          expect(res.error.details).toEqual({ field: 'invite', reason: 'invalid_type' });
        });

        it('rejects invite missing email', () => {
          const res = revokeInvite({
            invite: {
              id: 'inv-1',
              role: 'member',
              secretHash: VALID_HASH_1,
              issuedAt: new Date(BASE_TIME),
              acceptedAt: null,
              revokedAt: null,
            },
            actorRole: 'owner',
            now: new Date(BASE_TIME + 1000),
          });
          expect(isErr(res)).toBe(true);
          if (!isErr(res)) throw new Error('expected error');
          expect(res.error.details).toEqual({ field: 'invite', reason: 'invalid_type' });
        });

        it('rejects invite with invalid role', () => {
          const res = revokeInvite({
            invite: {
              ...validInvite,
              role: 'invalid_role',
            },
            actorRole: 'owner',
            now: new Date(BASE_TIME + 1000),
          });
          expect(isErr(res)).toBe(true);
          if (!isErr(res)) throw new Error('expected error');
          expect(res.error.details).toEqual({ field: 'invite', reason: 'invalid_type' });
        });

        it('rejects invite with invalid secretHash length', () => {
          const res = revokeInvite({
            invite: {
              ...validInvite,
              secretHash: 'tooshort',
            },
            actorRole: 'owner',
            now: new Date(BASE_TIME + 1000),
          });
          expect(isErr(res)).toBe(true);
          if (!isErr(res)) throw new Error('expected error');
          expect(res.error.details).toEqual({ field: 'invite', reason: 'invalid_type' });
        });

        it('rejects invite with invalid issuedAt Date', () => {
          const res = revokeInvite({
            invite: {
              ...validInvite,
              issuedAt: new Date(NaN),
            },
            actorRole: 'owner',
            now: new Date(BASE_TIME + 1000),
          });
          expect(isErr(res)).toBe(true);
          if (!isErr(res)) throw new Error('expected error');
          expect(res.error.details).toEqual({ field: 'invite', reason: 'invalid_type' });
        });
      });

      describe('2. now validation', () => {
        const invalidNowValues: unknown[] = [
          null,
          undefined,
          123,
          0,
          '2026-09-16T12:00:00.000Z',
          true,
          false,
          new Date(NaN),
          {},
          [],
        ];

        it.each(invalidNowValues)('rejects invalid now: %s', (badNow) => {
          const res = revokeInvite({
            invite: validInvite,
            actorRole: 'owner',
            now: badNow,
          });
          expect(isErr(res)).toBe(true);
          if (!isErr(res)) throw new Error('expected error');
          expect(res.error.details).toEqual({ field: 'now', reason: 'invalid_type' });
        });
      });

      describe('3. actorRole validation', () => {
        const invalidRoles: unknown[] = [
          null,
          undefined,
          '',
          '   ',
          'superadmin',
          'root',
          'manager',
          'user',
          'OWNER',
          'ADMIN',
          'MEMBER',
          'GUEST',
          123,
          true,
          false,
          {},
          [],
        ];

        it.each(invalidRoles)('rejects invalid actorRole: %s', (badRole) => {
          const res = revokeInvite({
            invite: validInvite,
            actorRole: badRole,
            now: new Date(BASE_TIME + 1000),
          });
          expect(isErr(res)).toBe(true);
          if (!isErr(res)) throw new Error('expected error');
          expect(res.error.details).toEqual({ field: 'actorRole', reason: 'invalid_role' });
        });
      });
    });

    describe('authorization (actorRole rank)', () => {
      it('allows owner to revoke invite', () => {
        const res = revokeInvite({
          invite: validInvite,
          actorRole: 'owner',
          now: new Date(BASE_TIME + 1000),
        });
        expect(isOk(res)).toBe(true);
        if (!isOk(res)) throw new Error('expected ok');
        expect(res.value.revokedAt).not.toBeNull();
      });

      it('allows admin to revoke invite', () => {
        const res = revokeInvite({
          invite: validInvite,
          actorRole: 'admin',
          now: new Date(BASE_TIME + 1000),
        });
        expect(isOk(res)).toBe(true);
        if (!isOk(res)) throw new Error('expected ok');
        expect(res.value.revokedAt).not.toBeNull();
      });

      it('rejects member role with not_allowed', () => {
        const res = revokeInvite({
          invite: validInvite,
          actorRole: 'member',
          now: new Date(BASE_TIME + 1000),
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'actorRole', reason: 'not_allowed' });
      });

      it('rejects guest role with not_allowed', () => {
        const res = revokeInvite({
          invite: validInvite,
          actorRole: 'guest',
          now: new Date(BASE_TIME + 1000),
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'actorRole', reason: 'not_allowed' });
      });
    });

    describe('time validation: now vs issuedAt', () => {
      it('rejects now earlier than issuedAt by 1 ms', () => {
        const res = revokeInvite({
          invite: validInvite,
          actorRole: 'owner',
          now: new Date(BASE_TIME - 1),
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'now', reason: 'invalid_value' });
      });

      it('rejects now significantly earlier than issuedAt', () => {
        const res = revokeInvite({
          invite: validInvite,
          actorRole: 'owner',
          now: new Date(BASE_TIME - 100_000),
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'now', reason: 'invalid_value' });
      });

      it('allows now exactly equal to issuedAt', () => {
        const res = revokeInvite({
          invite: validInvite,
          actorRole: 'owner',
          now: new Date(BASE_TIME),
        });
        expect(isOk(res)).toBe(true);
        if (!isOk(res)) throw new Error('expected ok');
        expect(res.value.revokedAt).not.toBeNull();
        if (res.value.revokedAt === null) throw new Error('expected revokedAt not null');
        expect(res.value.revokedAt.getTime()).toBe(BASE_TIME);
      });

      it('allows now later than issuedAt', () => {
        const res = revokeInvite({
          invite: validInvite,
          actorRole: 'admin',
          now: new Date(BASE_TIME + 5000),
        });
        expect(isOk(res)).toBe(true);
        if (!isOk(res)) throw new Error('expected ok');
        expect(res.value.revokedAt).not.toBeNull();
        if (res.value.revokedAt === null) throw new Error('expected revokedAt not null');
        expect(res.value.revokedAt.getTime()).toBe(BASE_TIME + 5000);
      });
    });

    describe('state validation via resolveInviteState', () => {
      it('allows revoking pending invite', () => {
        const res = revokeInvite({
          invite: validInvite,
          actorRole: 'owner',
          now: new Date(BASE_TIME + 1000),
        });
        expect(isOk(res)).toBe(true);
        if (!isOk(res)) throw new Error('expected ok');
        expect(res.value.revokedAt).not.toBeNull();
      });

      it('allows revoking expired invite past TTL', () => {
        const expiredNow = new Date(BASE_TIME + INVITE_TTL_MS + 10_000);
        const res = revokeInvite({
          invite: validInvite,
          actorRole: 'owner',
          now: expiredNow,
        });
        expect(isOk(res)).toBe(true);
        if (!isOk(res)) throw new Error('expected ok');
        expect(res.value.revokedAt).not.toBeNull();
        if (res.value.revokedAt === null) throw new Error('expected revokedAt not null');
        expect(res.value.revokedAt.getTime()).toBe(expiredNow.getTime());
      });

      it('allows revoking expired invite exactly at TTL boundary', () => {
        const boundaryNow = new Date(BASE_TIME + INVITE_TTL_MS);
        const res = revokeInvite({
          invite: validInvite,
          actorRole: 'admin',
          now: boundaryNow,
        });
        expect(isOk(res)).toBe(true);
        if (!isOk(res)) throw new Error('expected ok');
        expect(res.value.revokedAt).not.toBeNull();
        if (res.value.revokedAt === null) throw new Error('expected revokedAt not null');
        expect(res.value.revokedAt.getTime()).toBe(boundaryNow.getTime());
      });

      it('rejects already accepted invite with already_accepted', () => {
        const acceptedInvite: InviteRecord = {
          ...validInvite,
          acceptedAt: new Date(BASE_TIME + 1000),
          revokedAt: null,
        };
        const res = revokeInvite({
          invite: acceptedInvite,
          actorRole: 'owner',
          now: new Date(BASE_TIME + 2000),
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'invite', reason: 'already_accepted' });
      });

      it('rejects already accepted invite even if also past TTL', () => {
        const acceptedInvite: InviteRecord = {
          ...validInvite,
          acceptedAt: new Date(BASE_TIME + 1000),
          revokedAt: null,
        };
        const res = revokeInvite({
          invite: acceptedInvite,
          actorRole: 'admin',
          now: new Date(BASE_TIME + INVITE_TTL_MS + 5000),
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'invite', reason: 'already_accepted' });
      });

      it('rejects already revoked invite with already_revoked', () => {
        const revokedInvite: InviteRecord = {
          ...validInvite,
          revokedAt: new Date(BASE_TIME + 1000),
        };
        const res = revokeInvite({
          invite: revokedInvite,
          actorRole: 'owner',
          now: new Date(BASE_TIME + 2000),
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'invite', reason: 'already_revoked' });
      });

      it('rejects already revoked invite even if also accepted and past TTL', () => {
        const multiInvite: InviteRecord = {
          ...validInvite,
          acceptedAt: new Date(BASE_TIME + 1000),
          revokedAt: new Date(BASE_TIME + 2000),
        };
        const res = revokeInvite({
          invite: multiInvite,
          actorRole: 'owner',
          now: new Date(BASE_TIME + INVITE_TTL_MS + 5000),
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'invite', reason: 'already_revoked' });
      });

      it('propagates resolveInviteState error unchanged when invite structure is invalid', () => {
        const malformedInvite = {
          id: 'inv-bad',
        };
        const res = revokeInvite({
          invite: malformedInvite,
          actorRole: 'owner',
          now: new Date(BASE_TIME + 1000),
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'invite', reason: 'invalid_type' });
      });

      it('propagates resolveInviteState error unchanged when now is invalid date', () => {
        const res = revokeInvite({
          invite: validInvite,
          actorRole: 'owner',
          now: new Date(NaN),
        });
        expect(isErr(res)).toBe(true);
        if (!isErr(res)) throw new Error('expected error');
        expect(res.error.details).toEqual({ field: 'now', reason: 'invalid_type' });
      });
    });

    describe('immutability and result creation', () => {
      it('returns a frozen invite record', () => {
        const res = revokeInvite({
          invite: validInvite,
          actorRole: 'owner',
          now: new Date(BASE_TIME + 1000),
        });
        expect(isOk(res)).toBe(true);
        if (!isOk(res)) throw new Error('expected ok');
        expect(Object.isFrozen(res.value)).toBe(true);
      });

      it('does not mutate original invite record', () => {
        const originalInvite: InviteRecord = {
          id: 'inv-orig',
          email: 'orig@example.com',
          role: 'member',
          secretHash: VALID_HASH_2,
          issuedAt: new Date(BASE_TIME),
          acceptedAt: null,
          revokedAt: null,
        };
        const res = revokeInvite({
          invite: originalInvite,
          actorRole: 'owner',
          now: new Date(BASE_TIME + 1000),
        });
        expect(isOk(res)).toBe(true);
        expect(originalInvite.revokedAt).toBeNull();
        expect(originalInvite.acceptedAt).toBeNull();
      });

      it('returns a new object reference', () => {
        const originalInvite: InviteRecord = {
          id: 'inv-orig-2',
          email: 'orig2@example.com',
          role: 'member',
          secretHash: VALID_HASH_2,
          issuedAt: new Date(BASE_TIME),
          acceptedAt: null,
          revokedAt: null,
        };
        const res = revokeInvite({
          invite: originalInvite,
          actorRole: 'admin',
          now: new Date(BASE_TIME + 1000),
        });
        expect(isOk(res)).toBe(true);
        if (!isOk(res)) throw new Error('expected ok');
        expect(res.value).not.toBe(originalInvite);
      });

      it('preserves all fields from original invite except revokedAt', () => {
        const originalInvite: InviteRecord = {
          id: 'inv-custom',
          email: 'specific@example.com',
          role: 'guest',
          secretHash: VALID_HASH_MIXED,
          issuedAt: new Date(BASE_TIME),
          acceptedAt: null,
          revokedAt: null,
        };
        const revokeTime = new Date(BASE_TIME + 2500);
        const res = revokeInvite({
          invite: originalInvite,
          actorRole: 'owner',
          now: revokeTime,
        });
        expect(isOk(res)).toBe(true);
        if (!isOk(res)) throw new Error('expected ok');
        expect(res.value.id).toBe('inv-custom');
        expect(res.value.email).toBe('specific@example.com');
        expect(res.value.role).toBe('guest');
        expect(res.value.secretHash).toBe(VALID_HASH_MIXED);
        expect(res.value.issuedAt.getTime()).toBe(BASE_TIME);
        expect(res.value.acceptedAt).toBeNull();
      });

      it('sets revokedAt to exactly the provided now time', () => {
        const revokeTime = new Date(BASE_TIME + 7777);
        const res = revokeInvite({
          invite: validInvite,
          actorRole: 'admin',
          now: revokeTime,
        });
        expect(isOk(res)).toBe(true);
        if (!isOk(res)) throw new Error('expected ok');
        expect(res.value.revokedAt).not.toBeNull();
        if (res.value.revokedAt === null) throw new Error('expected revokedAt not null');
        expect(res.value.revokedAt.getTime()).toBe(revokeTime.getTime());
      });

      it('works properly when input invite object is already frozen', () => {
        const frozenInvite: InviteRecord = Object.freeze({
          id: 'inv-frozen',
          email: 'frozen@example.com',
          role: 'member',
          secretHash: VALID_HASH_1,
          issuedAt: new Date(BASE_TIME),
          acceptedAt: null,
          revokedAt: null,
        });
        const res = revokeInvite({
          invite: frozenInvite,
          actorRole: 'owner',
          now: new Date(BASE_TIME + 3000),
        });
        expect(isOk(res)).toBe(true);
        if (!isOk(res)) throw new Error('expected ok');
        expect(res.value.revokedAt).not.toBeNull();
        if (res.value.revokedAt === null) throw new Error('expected revokedAt not null');
        expect(res.value.revokedAt.getTime()).toBe(BASE_TIME + 3000);
      });
    });
  });
});

