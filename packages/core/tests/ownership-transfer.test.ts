import { describe, expect, it } from 'vitest';
import {
  OWNERSHIP_TRANSFER_TTL_MS,
  ORGANIZATION_ROLES,
  type OrganizationMember,
  type OwnershipTransfer,
  requestOwnershipTransfer,
  resolveOwnershipTransferState,
  applyOwnershipTransfer,
  ValidationError,
  isOk,
  isErr,
} from '../src/index';

describe('packages/core ownership transfer rules (FND-CORE-41)', () => {
  const NOW = new Date('2026-09-16T12:00:00.000Z');

  const createMember = (overrides: Partial<OrganizationMember> = {}): OrganizationMember => ({
    userId: 'usr-owner-1',
    role: 'owner',
    active: true,
    mfaEnabled: true,
    ...overrides,
  });

  const createValidMembers = (): readonly OrganizationMember[] => [
    createMember({ userId: 'usr-owner-1', role: 'owner', active: true, mfaEnabled: true }),
    createMember({ userId: 'usr-admin-1', role: 'admin', active: true, mfaEnabled: true }),
    createMember({ userId: 'usr-member-1', role: 'member', active: true, mfaEnabled: true }),
    createMember({ userId: 'usr-guest-1', role: 'guest', active: true, mfaEnabled: true }),
  ];

  const createValidTransfer = (overrides: Partial<OwnershipTransfer> = {}): OwnershipTransfer => ({
    fromUserId: 'usr-owner-1',
    toUserId: 'usr-admin-1',
    requestedAt: NOW,
    confirmedAt: null,
    cancelledAt: null,
    ...overrides,
  });

  describe('1. Constants and exports surface', () => {
    it('exports OWNERSHIP_TRANSFER_TTL_MS as 72 hours in milliseconds (259200000)', () => {
      expect(OWNERSHIP_TRANSFER_TTL_MS).toBe(72 * 60 * 60 * 1000);
      expect(OWNERSHIP_TRANSFER_TTL_MS).toBe(259_200_000);
    });

    it('exports requestOwnershipTransfer as a function of arity 1', () => {
      expect(typeof requestOwnershipTransfer).toBe('function');
      expect(requestOwnershipTransfer.length).toBe(1);
    });

    it('exports resolveOwnershipTransferState as a function of arity 1', () => {
      expect(typeof resolveOwnershipTransferState).toBe('function');
      expect(resolveOwnershipTransferState.length).toBe(1);
    });

    it('exports applyOwnershipTransfer as a function of arity 1', () => {
      expect(typeof applyOwnershipTransfer).toBe('function');
      expect(applyOwnershipTransfer.length).toBe(1);
    });
  });

  describe('2. requestOwnershipTransfer: input validation and strict order', () => {
    describe('Step 1: members must be an array', () => {
      const nonArrayValues: unknown[] = [
        null,
        undefined,
        123,
        0,
        -1,
        NaN,
        true,
        false,
        'members',
        '',
        {},
        { length: 0 },
        Symbol('members'),
        BigInt(10),
      ];

      it.each(nonArrayValues)('rejects non-array members: %s with invalid_type', (val) => {
        const res = requestOwnershipTransfer({
          members: val,
          fromUserId: 'usr-owner-1',
          toUserId: 'usr-admin-1',
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'members', reason: 'invalid_type' });
        }
      });

      it('prioritizes non-array members over invalid fromUserId, toUserId, and now', () => {
        const res = requestOwnershipTransfer({
          members: 'not-an-array',
          fromUserId: null,
          toUserId: null,
          now: 'invalid-date',
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'members', reason: 'invalid_type' });
        }
      });
    });

    describe('Step 2: members items must have valid shape', () => {
      const invalidMemberItems: unknown[] = [
        null,
        undefined,
        'string',
        123,
        true,
        [],
        // missing userId
        { role: 'owner', active: true, mfaEnabled: true },
        // empty userId
        { userId: '', role: 'owner', active: true, mfaEnabled: true },
        // non-string userId
        { userId: 123, role: 'owner', active: true, mfaEnabled: true },
        // invalid role
        { userId: 'u1', role: 'superadmin', active: true, mfaEnabled: true },
        { userId: 'u1', role: 'user', active: true, mfaEnabled: true },
        { userId: 'u1', role: '', active: true, mfaEnabled: true },
        { userId: 'u1', role: null, active: true, mfaEnabled: true },
        // non-boolean active
        { userId: 'u1', role: 'owner', active: 'true', mfaEnabled: true },
        { userId: 'u1', role: 'owner', active: 1, mfaEnabled: true },
        { userId: 'u1', role: 'owner', active: null, mfaEnabled: true },
        // non-boolean mfaEnabled
        { userId: 'u1', role: 'owner', active: true, mfaEnabled: 'true' },
        { userId: 'u1', role: 'owner', active: true, mfaEnabled: 1 },
        { userId: 'u1', role: 'owner', active: true, mfaEnabled: null },
      ];

      it.each(invalidMemberItems)('rejects invalid member entry %s with invalid_type', (invalidItem) => {
        const res = requestOwnershipTransfer({
          members: [createMember(), invalidItem],
          fromUserId: 'usr-owner-1',
          toUserId: 'usr-admin-1',
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'members', reason: 'invalid_type' });
        }
      });

      it('prioritizes invalid member item over fromUserId, toUserId, and now', () => {
        const res = requestOwnershipTransfer({
          members: [{ userId: '', role: 'owner', active: true, mfaEnabled: true }],
          fromUserId: null,
          toUserId: null,
          now: 'invalid-date',
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'members', reason: 'invalid_type' });
        }
      });
    });

    describe('Step 3: fromUserId and toUserId must be non-empty strings', () => {
      const invalidStrings: unknown[] = [
        null,
        undefined,
        '',
        123,
        true,
        false,
        {},
        [],
        Symbol('id'),
        BigInt(10),
      ];

      it.each(invalidStrings)('rejects invalid fromUserId: %s with invalid_type', (val) => {
        const res = requestOwnershipTransfer({
          members: createValidMembers(),
          fromUserId: val,
          toUserId: 'usr-admin-1',
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'fromUserId', reason: 'invalid_type' });
        }
      });

      it('prioritizes fromUserId over toUserId when both are invalid', () => {
        const res = requestOwnershipTransfer({
          members: createValidMembers(),
          fromUserId: null,
          toUserId: null,
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'fromUserId', reason: 'invalid_type' });
        }
      });

      it.each(invalidStrings)('rejects invalid toUserId: %s with invalid_type when fromUserId is valid', (val) => {
        const res = requestOwnershipTransfer({
          members: createValidMembers(),
          fromUserId: 'usr-owner-1',
          toUserId: val,
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'toUserId', reason: 'invalid_type' });
        }
      });

      it('prioritizes toUserId over now when both are invalid', () => {
        const res = requestOwnershipTransfer({
          members: createValidMembers(),
          fromUserId: 'usr-owner-1',
          toUserId: null,
          now: 'invalid-date',
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'toUserId', reason: 'invalid_type' });
        }
      });
    });

    describe('Step 4: now must be a valid Date', () => {
      const invalidDates: unknown[] = [
        null,
        undefined,
        '2026-09-16T12:00:00.000Z',
        1789560000000,
        {},
        [],
        true,
        false,
        new Date(NaN),
      ];

      it.each(invalidDates)('rejects invalid now: %s with invalid_type', (val) => {
        const res = requestOwnershipTransfer({
          members: createValidMembers(),
          fromUserId: 'usr-owner-1',
          toUserId: 'usr-admin-1',
          now: val,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'now', reason: 'invalid_type' });
        }
      });

      it('prioritizes now validation over self-transfer check', () => {
        const res = requestOwnershipTransfer({
          members: createValidMembers(),
          fromUserId: 'usr-owner-1',
          toUserId: 'usr-owner-1',
          now: 'not-a-date',
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'now', reason: 'invalid_type' });
        }
      });
    });

    describe('Step 5: self-transfer check (same_as_current)', () => {
      it('rejects transfer when fromUserId === toUserId with same_as_current', () => {
        const res = requestOwnershipTransfer({
          members: createValidMembers(),
          fromUserId: 'usr-owner-1',
          toUserId: 'usr-owner-1',
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'toUserId', reason: 'same_as_current' });
        }
      });

      it('prioritizes self-transfer check over sender not owner check', () => {
        const res = requestOwnershipTransfer({
          members: createValidMembers(),
          fromUserId: 'non-existent-user',
          toUserId: 'non-existent-user',
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'toUserId', reason: 'same_as_current' });
        }
      });
    });

    describe('Step 6: sender must be an owner in members (not_owner)', () => {
      it('rejects when sender is not in members list at all', () => {
        const res = requestOwnershipTransfer({
          members: createValidMembers(),
          fromUserId: 'usr-unknown',
          toUserId: 'usr-admin-1',
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'fromUserId', reason: 'not_owner' });
        }
      });

      it('rejects when sender is in members but role is admin', () => {
        const res = requestOwnershipTransfer({
          members: createValidMembers(),
          fromUserId: 'usr-admin-1',
          toUserId: 'usr-member-1',
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'fromUserId', reason: 'not_owner' });
        }
      });

      it('rejects when sender is in members but role is member', () => {
        const res = requestOwnershipTransfer({
          members: createValidMembers(),
          fromUserId: 'usr-member-1',
          toUserId: 'usr-admin-1',
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'fromUserId', reason: 'not_owner' });
        }
      });

      it('rejects when sender is in members but role is guest', () => {
        const res = requestOwnershipTransfer({
          members: createValidMembers(),
          fromUserId: 'usr-guest-1',
          toUserId: 'usr-admin-1',
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'fromUserId', reason: 'not_owner' });
        }
      });

      it('prioritizes sender not_owner check over recipient not_found check', () => {
        const res = requestOwnershipTransfer({
          members: createValidMembers(),
          fromUserId: 'usr-unknown-sender',
          toUserId: 'usr-unknown-recipient',
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'fromUserId', reason: 'not_owner' });
        }
      });
    });

    describe('Step 7: recipient must exist in members (not_found)', () => {
      it('rejects when recipient is not in members list', () => {
        const res = requestOwnershipTransfer({
          members: createValidMembers(),
          fromUserId: 'usr-owner-1',
          toUserId: 'usr-does-not-exist',
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'toUserId', reason: 'not_found' });
        }
      });
    });

    describe('Step 8: recipient must be active (inactive)', () => {
      it('rejects when recipient has active: false', () => {
        const members: readonly OrganizationMember[] = [
          createMember({ userId: 'usr-owner-1', role: 'owner' }),
          createMember({ userId: 'usr-admin-1', role: 'admin', active: false, mfaEnabled: true }),
        ];
        const res = requestOwnershipTransfer({
          members,
          fromUserId: 'usr-owner-1',
          toUserId: 'usr-admin-1',
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'toUserId', reason: 'inactive' });
        }
      });

      it('prioritizes inactive check over role_not_allowed and mfa_required', () => {
        const members: readonly OrganizationMember[] = [
          createMember({ userId: 'usr-owner-1', role: 'owner' }),
          createMember({ userId: 'usr-guest-1', role: 'guest', active: false, mfaEnabled: false }),
        ];
        const res = requestOwnershipTransfer({
          members,
          fromUserId: 'usr-owner-1',
          toUserId: 'usr-guest-1',
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'toUserId', reason: 'inactive' });
        }
      });
    });

    describe('Step 9: recipient must not be a guest (role_not_allowed)', () => {
      it('rejects when recipient role is guest with role_not_allowed', () => {
        const res = requestOwnershipTransfer({
          members: createValidMembers(),
          fromUserId: 'usr-owner-1',
          toUserId: 'usr-guest-1',
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'toUserId', reason: 'role_not_allowed' });
        }
      });

      it('prioritizes role_not_allowed check over mfa_required', () => {
        const members: readonly OrganizationMember[] = [
          createMember({ userId: 'usr-owner-1', role: 'owner' }),
          createMember({ userId: 'usr-guest-1', role: 'guest', active: true, mfaEnabled: false }),
        ];
        const res = requestOwnershipTransfer({
          members,
          fromUserId: 'usr-owner-1',
          toUserId: 'usr-guest-1',
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'toUserId', reason: 'role_not_allowed' });
        }
      });
    });

    describe('Step 10: recipient must have MFA enabled (mfa_required)', () => {
      it('rejects when recipient has mfaEnabled: false with mfa_required', () => {
        const members: readonly OrganizationMember[] = [
          createMember({ userId: 'usr-owner-1', role: 'owner' }),
          createMember({ userId: 'usr-admin-1', role: 'admin', active: true, mfaEnabled: false }),
        ];
        const res = requestOwnershipTransfer({
          members,
          fromUserId: 'usr-owner-1',
          toUserId: 'usr-admin-1',
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'toUserId', reason: 'mfa_required' });
        }
      });

      it('rejects when recipient is member with mfaEnabled: false with mfa_required', () => {
        const members: readonly OrganizationMember[] = [
          createMember({ userId: 'usr-owner-1', role: 'owner' }),
          createMember({ userId: 'usr-member-1', role: 'member', active: true, mfaEnabled: false }),
        ];
        const res = requestOwnershipTransfer({
          members,
          fromUserId: 'usr-owner-1',
          toUserId: 'usr-member-1',
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'toUserId', reason: 'mfa_required' });
        }
      });
    });

    describe('Happy path', () => {
      it('successfully issues transfer to an admin', () => {
        const res = requestOwnershipTransfer({
          members: createValidMembers(),
          fromUserId: 'usr-owner-1',
          toUserId: 'usr-admin-1',
          now: NOW,
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toEqual({
            fromUserId: 'usr-owner-1',
            toUserId: 'usr-admin-1',
            requestedAt: NOW,
            confirmedAt: null,
            cancelledAt: null,
          });
          expect(Object.isFrozen(res.value)).toBe(true);
        }
      });

      it('successfully issues transfer to a regular member', () => {
        const res = requestOwnershipTransfer({
          members: createValidMembers(),
          fromUserId: 'usr-owner-1',
          toUserId: 'usr-member-1',
          now: NOW,
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toEqual({
            fromUserId: 'usr-owner-1',
            toUserId: 'usr-member-1',
            requestedAt: NOW,
            confirmedAt: null,
            cancelledAt: null,
          });
          expect(Object.isFrozen(res.value)).toBe(true);
        }
      });

      it('freezes the returned transfer object and preserves requestedAt timestamp', () => {
        const dateInput = new Date('2026-09-16T15:30:00.123Z');
        const res = requestOwnershipTransfer({
          members: createValidMembers(),
          fromUserId: 'usr-owner-1',
          toUserId: 'usr-admin-1',
          now: dateInput,
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(Object.isFrozen(res.value)).toBe(true);
          expect(res.value.requestedAt.getTime()).toBe(dateInput.getTime());
          expect(res.value.confirmedAt).toBeNull();
          expect(res.value.cancelledAt).toBeNull();
        }
      });
    });
  });

  describe('3. resolveOwnershipTransferState: input validation and priority', () => {
    describe('Input validation', () => {
      const invalidTransfers: unknown[] = [
        null,
        undefined,
        'not-transfer',
        123,
        true,
        [],
        {},
        // missing fromUserId
        { toUserId: 'u2', requestedAt: NOW, confirmedAt: null, cancelledAt: null },
        // empty fromUserId
        { fromUserId: '', toUserId: 'u2', requestedAt: NOW, confirmedAt: null, cancelledAt: null },
        // missing toUserId
        { fromUserId: 'u1', requestedAt: NOW, confirmedAt: null, cancelledAt: null },
        // invalid requestedAt
        { fromUserId: 'u1', toUserId: 'u2', requestedAt: 'not-date', confirmedAt: null, cancelledAt: null },
        { fromUserId: 'u1', toUserId: 'u2', requestedAt: new Date(NaN), confirmedAt: null, cancelledAt: null },
        // invalid confirmedAt
        { fromUserId: 'u1', toUserId: 'u2', requestedAt: NOW, confirmedAt: 'invalid', cancelledAt: null },
        // invalid cancelledAt
        { fromUserId: 'u1', toUserId: 'u2', requestedAt: NOW, confirmedAt: null, cancelledAt: 'invalid' },
      ];

      it.each(invalidTransfers)('rejects invalid transfer input %s with invalid_type', (t) => {
        const res = resolveOwnershipTransferState({
          transfer: t,
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'transfer', reason: 'invalid_type' });
        }
      });

      it('rejects invalid now with invalid_type', () => {
        const res = resolveOwnershipTransferState({
          transfer: createValidTransfer(),
          now: 'not-a-date',
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'now', reason: 'invalid_type' });
        }
      });

      it('prioritizes transfer validation over now validation', () => {
        const res = resolveOwnershipTransferState({
          transfer: null,
          now: null,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'transfer', reason: 'invalid_type' });
        }
      });
    });

    describe('State priority (strict: cancelled -> confirmed -> expired -> pending)', () => {
      it('returns cancelled when cancelledAt is not null, even if confirmedAt is set and TTL expired', () => {
        const cancelledTransfer = createValidTransfer({
          cancelledAt: new Date(NOW.getTime() + 1000),
          confirmedAt: new Date(NOW.getTime() + 2000),
        });
        const wayInFuture = new Date(NOW.getTime() + OWNERSHIP_TRANSFER_TTL_MS * 2);
        const res = resolveOwnershipTransferState({
          transfer: cancelledTransfer,
          now: wayInFuture,
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe('cancelled');
        }
      });

      it('returns confirmed when confirmedAt is not null and cancelledAt is null, even if TTL expired', () => {
        const confirmedTransfer = createValidTransfer({
          confirmedAt: new Date(NOW.getTime() + 1000),
          cancelledAt: null,
        });
        const wayInFuture = new Date(NOW.getTime() + OWNERSHIP_TRANSFER_TTL_MS * 2);
        const res = resolveOwnershipTransferState({
          transfer: confirmedTransfer,
          now: wayInFuture,
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe('confirmed');
        }
      });

      it('returns expired when now is EXACTLY requestedAt + OWNERSHIP_TRANSFER_TTL_MS (boundary "не раньше")', () => {
        const transfer = createValidTransfer({
          requestedAt: NOW,
          confirmedAt: null,
          cancelledAt: null,
        });
        const exactBoundary = new Date(NOW.getTime() + OWNERSHIP_TRANSFER_TTL_MS);
        const res = resolveOwnershipTransferState({
          transfer,
          now: exactBoundary,
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe('expired');
        }
      });

      it('returns expired when now is strictly after requestedAt + OWNERSHIP_TRANSFER_TTL_MS', () => {
        const transfer = createValidTransfer({
          requestedAt: NOW,
          confirmedAt: null,
          cancelledAt: null,
        });
        const afterBoundary = new Date(NOW.getTime() + OWNERSHIP_TRANSFER_TTL_MS + 1);
        const res = resolveOwnershipTransferState({
          transfer,
          now: afterBoundary,
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe('expired');
        }
      });

      it('returns pending when now is 1ms before requestedAt + OWNERSHIP_TRANSFER_TTL_MS', () => {
        const transfer = createValidTransfer({
          requestedAt: NOW,
          confirmedAt: null,
          cancelledAt: null,
        });
        const beforeBoundary = new Date(NOW.getTime() + OWNERSHIP_TRANSFER_TTL_MS - 1);
        const res = resolveOwnershipTransferState({
          transfer,
          now: beforeBoundary,
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe('pending');
        }
      });

      it('returns pending when now is equal to requestedAt', () => {
        const transfer = createValidTransfer({
          requestedAt: NOW,
          confirmedAt: null,
          cancelledAt: null,
        });
        const res = resolveOwnershipTransferState({
          transfer,
          now: NOW,
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe('pending');
        }
      });

      it('returns pending at 71 hours and 30 minutes after request (kills 1-hour TTL reduction mutation)', () => {
        const transfer = createValidTransfer({
          requestedAt: NOW,
          confirmedAt: null,
          cancelledAt: null,
        });
        const at71h30m = new Date(NOW.getTime() + (71 * 60 + 30) * 60 * 1000);
        const res = resolveOwnershipTransferState({
          transfer,
          now: at71h30m,
        });
        expect(isOk(res)).toBe(true);
        if (res.ok) {
          expect(res.value).toBe('pending');
        }
      });
    });
  });

  describe('4. applyOwnershipTransfer: state validation, invariant checks, and immutability', () => {
    describe('Input validation', () => {
      it('rejects non-array members with invalid_type', () => {
        const res = applyOwnershipTransfer({
          members: 'not-array',
          transfer: createValidTransfer(),
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'members', reason: 'invalid_type' });
        }
      });

      it('rejects invalid member records in members with invalid_type', () => {
        const res = applyOwnershipTransfer({
          members: [createMember(), { userId: '', role: 'admin', active: true, mfaEnabled: true }],
          transfer: createValidTransfer(),
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'members', reason: 'invalid_type' });
        }
      });

      it('rejects invalid transfer input with invalid_type', () => {
        const res = applyOwnershipTransfer({
          members: createValidMembers(),
          transfer: 'not-a-transfer',
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'transfer', reason: 'invalid_type' });
        }
      });

      it('rejects invalid now with invalid_type', () => {
        const res = applyOwnershipTransfer({
          members: createValidMembers(),
          transfer: createValidTransfer(),
          now: 'invalid-date',
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'now', reason: 'invalid_type' });
        }
      });
    });

    describe('Transfer state checks (must be pending)', () => {
      it('rejects cancelled transfer with { field: "transfer", reason: "cancelled" }', () => {
        const transfer = createValidTransfer({
          cancelledAt: new Date(NOW.getTime() + 1000),
        });
        const res = applyOwnershipTransfer({
          members: createValidMembers(),
          transfer,
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'transfer', reason: 'cancelled' });
        }
      });

      it('rejects confirmed transfer with { field: "transfer", reason: "confirmed" }', () => {
        const transfer = createValidTransfer({
          confirmedAt: new Date(NOW.getTime() + 1000),
        });
        const res = applyOwnershipTransfer({
          members: createValidMembers(),
          transfer,
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'transfer', reason: 'confirmed' });
        }
      });

      it('rejects expired transfer (at exact TTL boundary) with { field: "transfer", reason: "expired" }', () => {
        const transfer = createValidTransfer({
          requestedAt: NOW,
        });
        const exactBoundary = new Date(NOW.getTime() + OWNERSHIP_TRANSFER_TTL_MS);
        const res = applyOwnershipTransfer({
          members: createValidMembers(),
          transfer,
          now: exactBoundary,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'transfer', reason: 'expired' });
        }
      });

      it('rejects expired transfer (after TTL) with { field: "transfer", reason: "expired" }', () => {
        const transfer = createValidTransfer({
          requestedAt: NOW,
        });
        const expiredNow = new Date(NOW.getTime() + OWNERSHIP_TRANSFER_TTL_MS + 5000);
        const res = applyOwnershipTransfer({
          members: createValidMembers(),
          transfer,
          now: expiredNow,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'transfer', reason: 'expired' });
        }
      });
    });

    describe('Member conditions at application time', () => {
      it('rejects when original sender is no longer among members with { field: "transfer", reason: "not_owner" }', () => {
        const membersWithoutOwner: readonly OrganizationMember[] = [
          createMember({ userId: 'usr-admin-1', role: 'admin' }),
          createMember({ userId: 'usr-member-1', role: 'member' }),
        ];
        const res = applyOwnershipTransfer({
          members: membersWithoutOwner,
          transfer: createValidTransfer({ fromUserId: 'usr-owner-1', toUserId: 'usr-admin-1' }),
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'transfer', reason: 'not_owner' });
        }
      });

      it('rejects when original sender is demoted or no longer owner with { field: "transfer", reason: "not_owner" }', () => {
        const membersDemoted: readonly OrganizationMember[] = [
          createMember({ userId: 'usr-owner-1', role: 'admin' }),
          createMember({ userId: 'usr-admin-1', role: 'admin' }),
        ];
        const res = applyOwnershipTransfer({
          members: membersDemoted,
          transfer: createValidTransfer({ fromUserId: 'usr-owner-1', toUserId: 'usr-admin-1' }),
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'transfer', reason: 'not_owner' });
        }
      });

      it('rejects when recipient is no longer in members with { field: "toUserId", reason: "not_found" }', () => {
        const membersWithoutRecipient: readonly OrganizationMember[] = [
          createMember({ userId: 'usr-owner-1', role: 'owner' }),
        ];
        const res = applyOwnershipTransfer({
          members: membersWithoutRecipient,
          transfer: createValidTransfer({ fromUserId: 'usr-owner-1', toUserId: 'usr-admin-1' }),
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'toUserId', reason: 'not_found' });
        }
      });

      it('rejects when recipient has become inactive with { field: "toUserId", reason: "inactive" }', () => {
        const membersWithInactiveRecipient: readonly OrganizationMember[] = [
          createMember({ userId: 'usr-owner-1', role: 'owner' }),
          createMember({ userId: 'usr-admin-1', role: 'admin', active: false, mfaEnabled: true }),
        ];
        const res = applyOwnershipTransfer({
          members: membersWithInactiveRecipient,
          transfer: createValidTransfer({ fromUserId: 'usr-owner-1', toUserId: 'usr-admin-1' }),
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'toUserId', reason: 'inactive' });
        }
      });

      it('rejects when recipient has become guest with { field: "toUserId", reason: "role_not_allowed" }', () => {
        const membersWithGuestRecipient: readonly OrganizationMember[] = [
          createMember({ userId: 'usr-owner-1', role: 'owner' }),
          createMember({ userId: 'usr-admin-1', role: 'guest', active: true, mfaEnabled: true }),
        ];
        const res = applyOwnershipTransfer({
          members: membersWithGuestRecipient,
          transfer: createValidTransfer({ fromUserId: 'usr-owner-1', toUserId: 'usr-admin-1' }),
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'toUserId', reason: 'role_not_allowed' });
        }
      });

      it('rejects when recipient has disabled MFA with { field: "toUserId", reason: "mfa_required" }', () => {
        const membersWithoutMfaRecipient: readonly OrganizationMember[] = [
          createMember({ userId: 'usr-owner-1', role: 'owner' }),
          createMember({ userId: 'usr-admin-1', role: 'admin', active: true, mfaEnabled: false }),
        ];
        const res = applyOwnershipTransfer({
          members: membersWithoutMfaRecipient,
          transfer: createValidTransfer({ fromUserId: 'usr-owner-1', toUserId: 'usr-admin-1' }),
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'toUserId', reason: 'mfa_required' });
        }
      });
    });

    describe('Single owner invariant (more than one owner would exist)', () => {
      it('rejects with { field: "members", reason: "invalid_state" } if another owner exists in the organization', () => {
        // Suppose there are two owners in the organisation originally (an abnormal state):
        // usr-owner-1 and usr-owner-2.
        // usr-owner-1 transfers to usr-admin-1.
        // usr-owner-1 becomes admin, usr-admin-1 becomes owner, but usr-owner-2 is still owner!
        // So there would be 2 owners (usr-admin-1 and usr-owner-2).
        const dualOwnerMembers: readonly OrganizationMember[] = [
          createMember({ userId: 'usr-owner-1', role: 'owner' }),
          createMember({ userId: 'usr-owner-2', role: 'owner' }),
          createMember({ userId: 'usr-admin-1', role: 'admin' }),
        ];
        const res = applyOwnershipTransfer({
          members: dualOwnerMembers,
          transfer: createValidTransfer({ fromUserId: 'usr-owner-1', toUserId: 'usr-admin-1' }),
          now: NOW,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'members', reason: 'invalid_state' });
        }
      });
    });

    describe('Happy path and mutation coverage', () => {
      it('successfully applies transfer: recipient becomes owner, former owner becomes admin', () => {
        const initialMembers: readonly OrganizationMember[] = [
          createMember({ userId: 'usr-owner-1', role: 'owner', active: true, mfaEnabled: true }),
          createMember({ userId: 'usr-admin-1', role: 'admin', active: true, mfaEnabled: true }),
          createMember({ userId: 'usr-member-1', role: 'member', active: true, mfaEnabled: true }),
          createMember({ userId: 'usr-guest-1', role: 'guest', active: true, mfaEnabled: true }),
        ];
        const transfer = createValidTransfer({
          fromUserId: 'usr-owner-1',
          toUserId: 'usr-admin-1',
          requestedAt: NOW,
        });
        const applyTime = new Date(NOW.getTime() + 1000 * 60 * 60); // 1 hour later

        const res = applyOwnershipTransfer({
          members: initialMembers,
          transfer,
          now: applyTime,
        });

        expect(isOk(res)).toBe(true);
        if (res.ok) {
          const updated = res.value;

          // Length preserved
          expect(updated.length).toBe(initialMembers.length);

          // Order of userIds strictly preserved
          expect(updated.map((m) => m.userId)).toEqual([
            'usr-owner-1',
            'usr-admin-1',
            'usr-member-1',
            'usr-guest-1',
          ]);

          // Former owner is demoted to admin (kills mutation: former owner stays owner)
          const formerOwner = updated.find((m) => m.userId === 'usr-owner-1');
          expect(formerOwner).toBeDefined();
          expect(formerOwner?.role).toBe('admin');
          expect(formerOwner?.role).not.toBe('owner');

          // Recipient promoted to owner
          const newOwner = updated.find((m) => m.userId === 'usr-admin-1');
          expect(newOwner).toBeDefined();
          expect(newOwner?.role).toBe('owner');

          // Other members untouched
          const otherMember = updated.find((m) => m.userId === 'usr-member-1');
          expect(otherMember?.role).toBe('member');
          const guest = updated.find((m) => m.userId === 'usr-guest-1');
          expect(guest?.role).toBe('guest');

          // Exactly one owner in the organization
          const owners = updated.filter((m) => m.role === 'owner');
          expect(owners.length).toBe(1);
          expect(owners[0]?.userId).toBe('usr-admin-1');

          // Result and elements are frozen
          expect(Object.isFrozen(updated)).toBe(true);
          for (const item of updated) {
            expect(Object.isFrozen(item)).toBe(true);
          }

          // Initial members array was not mutated
          expect(initialMembers[0]?.role).toBe('owner');
          expect(initialMembers[1]?.role).toBe('admin');
        }
      });

      it('successfully applies transfer when recipient is member (promoted to owner)', () => {
        const initialMembers: readonly OrganizationMember[] = [
          createMember({ userId: 'usr-owner-1', role: 'owner' }),
          createMember({ userId: 'usr-member-1', role: 'member' }),
        ];
        const transfer = createValidTransfer({
          fromUserId: 'usr-owner-1',
          toUserId: 'usr-member-1',
          requestedAt: NOW,
        });

        const res = applyOwnershipTransfer({
          members: initialMembers,
          transfer,
          now: NOW,
        });

        expect(isOk(res)).toBe(true);
        if (res.ok) {
          const updated = res.value;
          expect(updated[0]?.role).toBe('admin');
          expect(updated[1]?.role).toBe('owner');
          expect(updated.filter((m) => m.role === 'owner').length).toBe(1);
        }
      });

      it('succeeds 1ms before TTL expiration', () => {
        const transfer = createValidTransfer({
          requestedAt: NOW,
        });
        const justBeforeTtl = new Date(NOW.getTime() + OWNERSHIP_TRANSFER_TTL_MS - 1);
        const res = applyOwnershipTransfer({
          members: createValidMembers(),
          transfer,
          now: justBeforeTtl,
        });
        expect(isOk(res)).toBe(true);
      });

      it('fails at exact TTL expiration with expired (kills strictly-after boundary mutation)', () => {
        const transfer = createValidTransfer({
          requestedAt: NOW,
        });
        const exactTtl = new Date(NOW.getTime() + OWNERSHIP_TRANSFER_TTL_MS);
        const res = applyOwnershipTransfer({
          members: createValidMembers(),
          transfer,
          now: exactTtl,
        });
        expect(isErr(res)).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'transfer', reason: 'expired' });
        }
      });
    });
  });

  describe('5. Acceptance criteria explicit mutation and edge case checks', () => {
    it('Mutation killer 1: TTL not reduced by 1 hour (71h30m remains pending)', () => {
      const transfer = createValidTransfer({ requestedAt: NOW });
      const at71h30m = new Date(NOW.getTime() + (71 * 60 + 30) * 60 * 1000);
      const stateRes = resolveOwnershipTransferState({ transfer, now: at71h30m });
      expect(isOk(stateRes)).toBe(true);
      if (stateRes.ok) {
        expect(stateRes.value).toBe('pending');
      }
      const applyRes = applyOwnershipTransfer({
        members: createValidMembers(),
        transfer,
        now: at71h30m,
      });
      expect(isOk(applyRes)).toBe(true);
    });

    it('Mutation killer 2: MFA requirement for recipient cannot be bypassed', () => {
      const membersNoMfa: readonly OrganizationMember[] = [
        createMember({ userId: 'usr-owner-1', role: 'owner' }),
        createMember({ userId: 'usr-admin-1', role: 'admin', mfaEnabled: false }),
      ];
      const reqRes = requestOwnershipTransfer({
        members: membersNoMfa,
        fromUserId: 'usr-owner-1',
        toUserId: 'usr-admin-1',
        now: NOW,
      });
      expect(isErr(reqRes)).toBe(true);
      if (!reqRes.ok) {
        expect(reqRes.error.details).toEqual({ field: 'toUserId', reason: 'mfa_required' });
      }

      const applyRes = applyOwnershipTransfer({
        members: membersNoMfa,
        transfer: createValidTransfer(),
        now: NOW,
      });
      expect(isErr(applyRes)).toBe(true);
      if (!applyRes.ok) {
        expect(applyRes.error.details).toEqual({ field: 'toUserId', reason: 'mfa_required' });
      }
    });

    it('Mutation killer 3: Guest cannot receive ownership', () => {
      const membersWithGuest: readonly OrganizationMember[] = [
        createMember({ userId: 'usr-owner-1', role: 'owner' }),
        createMember({ userId: 'usr-guest-1', role: 'guest', active: true, mfaEnabled: true }),
      ];
      const reqRes = requestOwnershipTransfer({
        members: membersWithGuest,
        fromUserId: 'usr-owner-1',
        toUserId: 'usr-guest-1',
        now: NOW,
      });
      expect(isErr(reqRes)).toBe(true);
      if (!reqRes.ok) {
        expect(reqRes.error.details).toEqual({ field: 'toUserId', reason: 'role_not_allowed' });
      }

      const applyRes = applyOwnershipTransfer({
        members: membersWithGuest,
        transfer: createValidTransfer({ toUserId: 'usr-guest-1' }),
        now: NOW,
      });
      expect(isErr(applyRes)).toBe(true);
      if (!applyRes.ok) {
        expect(applyRes.error.details).toEqual({ field: 'toUserId', reason: 'role_not_allowed' });
      }
    });

    it('Mutation killer 4: Inactive recipient cannot receive ownership', () => {
      const membersWithInactive: readonly OrganizationMember[] = [
        createMember({ userId: 'usr-owner-1', role: 'owner' }),
        createMember({ userId: 'usr-admin-1', role: 'admin', active: false, mfaEnabled: true }),
      ];
      const reqRes = requestOwnershipTransfer({
        members: membersWithInactive,
        fromUserId: 'usr-owner-1',
        toUserId: 'usr-admin-1',
        now: NOW,
      });
      expect(isErr(reqRes)).toBe(true);
      if (!reqRes.ok) {
        expect(reqRes.error.details).toEqual({ field: 'toUserId', reason: 'inactive' });
      }

      const applyRes = applyOwnershipTransfer({
        members: membersWithInactive,
        transfer: createValidTransfer({ toUserId: 'usr-admin-1' }),
        now: NOW,
      });
      expect(isErr(applyRes)).toBe(true);
      if (!applyRes.ok) {
        expect(applyRes.error.details).toEqual({ field: 'toUserId', reason: 'inactive' });
      }
    });

    it('Mutation killer 5: Boundary "не раньше" strictly expires at exact TTL timestamp', () => {
      const transfer = createValidTransfer({ requestedAt: NOW });
      const exactTtl = new Date(NOW.getTime() + OWNERSHIP_TRANSFER_TTL_MS);
      const stateRes = resolveOwnershipTransferState({ transfer, now: exactTtl });
      expect(isOk(stateRes)).toBe(true);
      if (stateRes.ok) {
        expect(stateRes.value).toBe('expired');
      }

      const applyRes = applyOwnershipTransfer({
        members: createValidMembers(),
        transfer,
        now: exactTtl,
      });
      expect(isErr(applyRes)).toBe(true);
      if (!applyRes.ok) {
        expect(applyRes.error.details).toEqual({ field: 'transfer', reason: 'expired' });
      }
    });

    it('Mutation killer 6: Former owner is demoted to admin and does not remain owner', () => {
      const initialMembers: readonly OrganizationMember[] = [
        createMember({ userId: 'usr-owner-1', role: 'owner' }),
        createMember({ userId: 'usr-admin-1', role: 'admin' }),
      ];
      const res = applyOwnershipTransfer({
        members: initialMembers,
        transfer: createValidTransfer({ fromUserId: 'usr-owner-1', toUserId: 'usr-admin-1' }),
        now: NOW,
      });
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        const formerOwner = res.value.find((m) => m.userId === 'usr-owner-1');
        expect(formerOwner?.role).toBe('admin');
        const owners = res.value.filter((m) => m.role === 'owner');
        expect(owners).toHaveLength(1);
        expect(owners[0]?.userId).toBe('usr-admin-1');
      }
    });

    it('Explicit case: Self-transfer rejected with { field: "toUserId", reason: "same_as_current" }', () => {
      const res = requestOwnershipTransfer({
        members: createValidMembers(),
        fromUserId: 'usr-owner-1',
        toUserId: 'usr-owner-1',
        now: NOW,
      });
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({ field: 'toUserId', reason: 'same_as_current' });
      }
    });

    it('Explicit case: Sender not owner rejected with { field: "fromUserId", reason: "not_owner" }', () => {
      const res = requestOwnershipTransfer({
        members: createValidMembers(),
        fromUserId: 'usr-admin-1',
        toUserId: 'usr-member-1',
        now: NOW,
      });
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'fromUserId', reason: 'not_owner' });
      }
    });

    it('Explicit case: Recipient not in list rejected with { field: "toUserId", reason: "not_found" }', () => {
      const res = requestOwnershipTransfer({
        members: createValidMembers(),
        fromUserId: 'usr-owner-1',
        toUserId: 'usr-missing',
        now: NOW,
      });
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'toUserId', reason: 'not_found' });
      }
    });

    it('Explicit case: Apply to already confirmed transfer rejected with { field: "transfer", reason: "confirmed" }', () => {
      const confirmedTransfer = createValidTransfer({
        confirmedAt: new Date(NOW.getTime() + 1000),
      });
      const res = applyOwnershipTransfer({
        members: createValidMembers(),
        transfer: confirmedTransfer,
        now: NOW,
      });
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'transfer', reason: 'confirmed' });
      }
    });
  });

  describe('FND-CORE-62 OrganizationMember role alignment with ORGANIZATION_ROLES', () => {
    it('allows all ORGANIZATION_ROLES as member role', () => {
      for (const role of ORGANIZATION_ROLES) {
        const member: OrganizationMember = {
          userId: 'usr-owner-1',
          role,
          active: true,
          mfaEnabled: true,
        };
        expect(member.role).toBe(role);
      }
    });
  });
});

