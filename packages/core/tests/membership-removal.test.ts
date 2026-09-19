import { describe, expect, it } from 'vitest';
import {
  type OrganizationMember,
  type MembershipRemoval,
  type RemovalCause,
  planMembershipRemoval,
  canRemoveMember,
  ValidationError,
  isOk,
  isErr,
} from '../src/index';

describe('packages/core membership removal rules (FND-CORE-43)', () => {
  const createMember = (overrides: Partial<OrganizationMember> = {}): OrganizationMember => ({
    userId: 'usr-owner-1',
    role: 'owner',
    active: true,
    mfaEnabled: true,
    ...overrides,
  });

  const createValidMembers = (): readonly OrganizationMember[] => [
    createMember({ userId: 'usr-owner-1', role: 'owner' }),
    createMember({ userId: 'usr-admin-1', role: 'admin' }),
    createMember({ userId: 'usr-admin-2', role: 'admin' }),
    createMember({ userId: 'usr-member-1', role: 'member' }),
    createMember({ userId: 'usr-guest-1', role: 'guest' }),
  ];

  describe('surface and export types', () => {
    it('exports planMembershipRemoval and canRemoveMember as functions', () => {
      expect(typeof planMembershipRemoval).toBe('function');
      expect(typeof canRemoveMember).toBe('function');
    });

    it('exports types correctly', () => {
      const sampleCause: RemovalCause = 'left';
      const checkType = (r: MembershipRemoval): RemovalCause => r.cause;
      expect(typeof checkType).toBe('function');
      expect(sampleCause).toBe('left');
    });
  });

  describe('strict input validation order (checks 1..5)', () => {
    // Check 1: members is not an array or has invalid member record shape / duplicate userId
    describe('check 1: members validation', () => {
      it('rejects null members', () => {
        const result = planMembershipRemoval({
          members: null,
          actorUserId: 'usr-owner-1',
          targetUserId: 'usr-member-1',
          cause: 'removed_by_admin',
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({ field: 'members', reason: 'invalid_type' });
        }
      });

      it('rejects non-array members (string, number, boolean, object, undefined)', () => {
        const invalids = ['not-an-array', 123, true, {}, undefined];
        for (const badMembers of invalids) {
          const result = planMembershipRemoval({
            members: badMembers,
            actorUserId: 'usr-owner-1',
            targetUserId: 'usr-member-1',
            cause: 'removed_by_admin',
          });
          expect(isErr(result)).toBe(true);
          if (!result.ok) {
            expect(result.error.details).toEqual({ field: 'members', reason: 'invalid_type' });
          }
        }
      });

      it('rejects members array containing null or non-object items', () => {
        const badArrays = [
          [null],
          [undefined],
          ['string-item'],
          [123],
          [createMember(), null],
        ];
        for (const badList of badArrays) {
          const result = planMembershipRemoval({
            members: badList,
            actorUserId: 'usr-owner-1',
            targetUserId: 'usr-member-1',
            cause: 'removed_by_admin',
          });
          expect(isErr(result)).toBe(true);
          if (!result.ok) {
            expect(result.error.details).toEqual({ field: 'members', reason: 'invalid_type' });
          }
        }
      });

      it('rejects member with missing or invalid userId (empty, number, null)', () => {
        const badMembers = [
          createMember({ userId: '' }),
          { ...createMember(), userId: 123 as unknown as string },
          { ...createMember(), userId: null as unknown as string },
          { role: 'owner', active: true, mfaEnabled: true },
        ];
        for (const item of badMembers) {
          const result = planMembershipRemoval({
            members: [item as OrganizationMember],
            actorUserId: 'usr-owner-1',
            targetUserId: 'usr-member-1',
            cause: 'removed_by_admin',
          });
          expect(isErr(result)).toBe(true);
          if (!result.ok) {
            expect(result.error.details).toEqual({ field: 'members', reason: 'invalid_type' });
          }
        }
      });

      it('rejects member with invalid role (not owner/admin/member/guest)', () => {
        const badRoles = ['superuser', 'manager', 'root', '', null, 123];
        for (const role of badRoles) {
          const result = planMembershipRemoval({
            members: [{ ...createMember(), role: role as unknown as OrganizationMember['role'] }],
            actorUserId: 'usr-owner-1',
            targetUserId: 'usr-member-1',
            cause: 'removed_by_admin',
          });
          expect(isErr(result)).toBe(true);
          if (!result.ok) {
            expect(result.error.details).toEqual({ field: 'members', reason: 'invalid_type' });
          }
        }
      });

      it('rejects member with non-boolean active or mfaEnabled', () => {
        const badActive = [{ ...createMember(), active: 'true' as unknown as boolean }];
        const badMfa = [{ ...createMember(), mfaEnabled: 1 as unknown as boolean }];

        for (const list of [badActive, badMfa]) {
          const result = planMembershipRemoval({
            members: list,
            actorUserId: 'usr-owner-1',
            targetUserId: 'usr-member-1',
            cause: 'removed_by_admin',
          });
          expect(isErr(result)).toBe(true);
          if (!result.ok) {
            expect(result.error.details).toEqual({ field: 'members', reason: 'invalid_type' });
          }
        }
      });

      it('rejects duplicate userId in members array', () => {
        const membersWithDuplicate = [
          createMember({ userId: 'usr-owner-1', role: 'owner' }),
          createMember({ userId: 'usr-admin-1', role: 'admin' }),
          createMember({ userId: 'usr-owner-1', role: 'admin' }),
        ];
        const result = planMembershipRemoval({
          members: membersWithDuplicate,
          actorUserId: 'usr-owner-1',
          targetUserId: 'usr-admin-1',
          cause: 'removed_by_admin',
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({ field: 'members', reason: 'invalid_type' });
        }
      });
    });

    // Check 2: actorUserId and targetUserId must be non-empty strings
    describe('check 2: actorUserId and targetUserId validation', () => {
      const validMembers = createValidMembers();

      it('rejects invalid actorUserId with field actorUserId and reason invalid_type', () => {
        for (const badActor of ['', null, undefined, 123, true, {}, []]) {
          const result = planMembershipRemoval({
            members: validMembers,
            actorUserId: badActor,
            targetUserId: 'usr-member-1',
            cause: 'removed_by_admin',
          });
          expect(isErr(result)).toBe(true);
          if (!result.ok) {
            expect(result.error.details).toEqual({ field: 'actorUserId', reason: 'invalid_type' });
          }
        }
      });

      it('rejects invalid targetUserId with field targetUserId and reason invalid_type', () => {
        for (const badTarget of ['', null, undefined, 123, true, {}, []]) {
          const result = planMembershipRemoval({
            members: validMembers,
            actorUserId: 'usr-owner-1',
            targetUserId: badTarget,
            cause: 'removed_by_admin',
          });
          expect(isErr(result)).toBe(true);
          if (!result.ok) {
            expect(result.error.details).toEqual({ field: 'targetUserId', reason: 'invalid_type' });
          }
        }
      });

      it('prioritizes members invalid_type over actorUserId invalid_type', () => {
        const result = planMembershipRemoval({
          members: 'not-an-array',
          actorUserId: '',
          targetUserId: '',
          cause: 'invalid-cause',
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({ field: 'members', reason: 'invalid_type' });
        }
      });

      it('prioritizes actorUserId invalid_type over targetUserId invalid_type', () => {
        const result = planMembershipRemoval({
          members: validMembers,
          actorUserId: '',
          targetUserId: '',
          cause: 'invalid-cause',
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({ field: 'actorUserId', reason: 'invalid_type' });
        }
      });
    });

    // Check 3: cause must be one of 'left' | 'removed_by_admin' | 'account_deleted'
    describe('check 3: cause validation', () => {
      const validMembers = createValidMembers();

      it('rejects invalid cause with field cause and reason invalid_value', () => {
        const badCauses = ['foo', 'resigned', 'fired', 'kicked', '', null, undefined, 123, true, {}];
        for (const badCause of badCauses) {
          const result = planMembershipRemoval({
            members: validMembers,
            actorUserId: 'usr-owner-1',
            targetUserId: 'usr-member-1',
            cause: badCause,
          });
          expect(isErr(result)).toBe(true);
          if (!result.ok) {
            expect(result.error.details).toEqual({ field: 'cause', reason: 'invalid_value' });
          }
        }
      });

      it('prioritizes targetUserId invalid_type over cause invalid_value', () => {
        const result = planMembershipRemoval({
          members: validMembers,
          actorUserId: 'usr-owner-1',
          targetUserId: '',
          cause: 'unknown-cause',
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({ field: 'targetUserId', reason: 'invalid_type' });
        }
      });
    });

    // Check 4: actorUserId not found among members
    describe('check 4: actorUserId not_found', () => {
      const validMembers = createValidMembers();

      it('returns actorUserId not_found when actor is not in members list', () => {
        const result = planMembershipRemoval({
          members: validMembers,
          actorUserId: 'usr-nonexistent-999',
          targetUserId: 'usr-member-1',
          cause: 'removed_by_admin',
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({ field: 'actorUserId', reason: 'not_found' });
        }
      });

      it('prioritizes cause invalid_value over actorUserId not_found', () => {
        const result = planMembershipRemoval({
          members: validMembers,
          actorUserId: 'usr-nonexistent-999',
          targetUserId: 'usr-member-1',
          cause: 'invalid-cause',
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({ field: 'cause', reason: 'invalid_value' });
        }
      });
    });

    // Check 5: targetUserId not found among members
    describe('check 5: targetUserId not_found', () => {
      const validMembers = createValidMembers();

      it('returns targetUserId not_found when target is not in members list', () => {
        const result = planMembershipRemoval({
          members: validMembers,
          actorUserId: 'usr-owner-1',
          targetUserId: 'usr-nonexistent-999',
          cause: 'removed_by_admin',
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({ field: 'targetUserId', reason: 'not_found' });
        }
      });

      it('prioritizes actorUserId not_found over targetUserId not_found', () => {
        const result = planMembershipRemoval({
          members: validMembers,
          actorUserId: 'usr-nonexistent-1',
          targetUserId: 'usr-nonexistent-2',
          cause: 'removed_by_admin',
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({ field: 'actorUserId', reason: 'not_found' });
        }
      });
    });
  });

  describe('business rules', () => {
    describe('last_member protection', () => {
      it('rejects removal when organization has exactly 1 member', () => {
        const singleOwner = [createMember({ userId: 'usr-owner-1', role: 'owner' })];
        const singleAdmin = [createMember({ userId: 'usr-admin-1', role: 'admin' })];

        for (const cause of ['left', 'removed_by_admin', 'account_deleted'] as const) {
          const result = planMembershipRemoval({
            members: singleOwner,
            actorUserId: 'usr-owner-1',
            targetUserId: 'usr-owner-1',
            cause,
          });
          expect(isErr(result)).toBe(true);
          if (!result.ok) {
            expect(['members', 'cause', 'targetUserId']).toContain(result.error.details.field);
          }
        }

        const resAdminLeft = planMembershipRemoval({
          members: singleAdmin,
          actorUserId: 'usr-admin-1',
          targetUserId: 'usr-admin-1',
          cause: 'left',
        });
        expect(isErr(resAdminLeft)).toBe(true);
        if (!resAdminLeft.ok) {
          expect(resAdminLeft.error.details).toEqual({ field: 'members', reason: 'last_member' });
        }

        const resAdminDeleted = planMembershipRemoval({
          members: singleAdmin,
          actorUserId: 'usr-admin-1',
          targetUserId: 'usr-admin-1',
          cause: 'account_deleted',
        });
        expect(isErr(resAdminDeleted)).toBe(true);
        if (!resAdminDeleted.ok) {
          expect(resAdminDeleted.error.details).toEqual({ field: 'members', reason: 'last_member' });
        }
      });
    });

    describe('cause: left (self-leave)', () => {
      const validMembers = createValidMembers();

      it('fails with cause: invalid_value if actorUserId !== targetUserId', () => {
        const result = planMembershipRemoval({
          members: validMembers,
          actorUserId: 'usr-owner-1',
          targetUserId: 'usr-member-1',
          cause: 'left',
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({ field: 'cause', reason: 'invalid_value' });
        }
      });

      it('fails with targetUserId: owner_must_transfer if owner tries to leave', () => {
        const result = planMembershipRemoval({
          members: validMembers,
          actorUserId: 'usr-owner-1',
          targetUserId: 'usr-owner-1',
          cause: 'left',
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({ field: 'targetUserId', reason: 'owner_must_transfer' });
        }
      });

      it('allows admin to leave when actor === target', () => {
        const result = planMembershipRemoval({
          members: validMembers,
          actorUserId: 'usr-admin-1',
          targetUserId: 'usr-admin-1',
          cause: 'left',
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) {
          expect(result.value.removedUserId).toBe('usr-admin-1');
          expect(result.value.cause).toBe('left');
          expect(result.value.reassignedOwnerId).toBeNull();
          expect(result.value.members.map((m) => m.userId)).toEqual([
            'usr-owner-1',
            'usr-admin-2',
            'usr-member-1',
            'usr-guest-1',
          ]);
        }
      });

      it('allows member to leave when actor === target', () => {
        const result = planMembershipRemoval({
          members: validMembers,
          actorUserId: 'usr-member-1',
          targetUserId: 'usr-member-1',
          cause: 'left',
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) {
          expect(result.value.removedUserId).toBe('usr-member-1');
          expect(result.value.cause).toBe('left');
          expect(result.value.reassignedOwnerId).toBeNull();
          expect(result.value.members.some((m) => m.userId === 'usr-member-1')).toBe(false);
        }
      });

      it('allows guest to leave when actor === target', () => {
        const result = planMembershipRemoval({
          members: validMembers,
          actorUserId: 'usr-guest-1',
          targetUserId: 'usr-guest-1',
          cause: 'left',
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) {
          expect(result.value.removedUserId).toBe('usr-guest-1');
          expect(result.value.cause).toBe('left');
          expect(result.value.reassignedOwnerId).toBeNull();
          expect(result.value.members.some((m) => m.userId === 'usr-guest-1')).toBe(false);
        }
      });
    });

    describe('cause: removed_by_admin (exclusion)', () => {
      const validMembers = createValidMembers();

      it('fails with cause: invalid_value if actorUserId === targetUserId', () => {
        const result = planMembershipRemoval({
          members: validMembers,
          actorUserId: 'usr-admin-1',
          targetUserId: 'usr-admin-1',
          cause: 'removed_by_admin',
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({ field: 'cause', reason: 'invalid_value' });
        }
      });

      it('fails with actorUserId: not_allowed if actor role is member or guest', () => {
        const memberActorResult = planMembershipRemoval({
          members: validMembers,
          actorUserId: 'usr-member-1',
          targetUserId: 'usr-guest-1',
          cause: 'removed_by_admin',
        });
        expect(isErr(memberActorResult)).toBe(true);
        if (!memberActorResult.ok) {
          expect(memberActorResult.error.details).toEqual({ field: 'actorUserId', reason: 'not_allowed' });
        }

        const guestActorResult = planMembershipRemoval({
          members: validMembers,
          actorUserId: 'usr-guest-1',
          targetUserId: 'usr-member-1',
          cause: 'removed_by_admin',
        });
        expect(isErr(guestActorResult)).toBe(true);
        if (!guestActorResult.ok) {
          expect(guestActorResult.error.details).toEqual({ field: 'actorUserId', reason: 'not_allowed' });
        }
      });

      it('fails with targetUserId: not_allowed if admin tries to remove owner', () => {
        const result = planMembershipRemoval({
          members: validMembers,
          actorUserId: 'usr-admin-1',
          targetUserId: 'usr-owner-1',
          cause: 'removed_by_admin',
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({ field: 'targetUserId', reason: 'not_allowed' });
        }
      });

      it('allows owner to remove admin', () => {
        const result = planMembershipRemoval({
          members: validMembers,
          actorUserId: 'usr-owner-1',
          targetUserId: 'usr-admin-1',
          cause: 'removed_by_admin',
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) {
          expect(result.value.removedUserId).toBe('usr-admin-1');
          expect(result.value.cause).toBe('removed_by_admin');
          expect(result.value.reassignedOwnerId).toBeNull();
          expect(result.value.members.some((m) => m.userId === 'usr-admin-1')).toBe(false);
        }
      });

      it('allows owner to remove member and guest', () => {
        const resMem = planMembershipRemoval({
          members: validMembers,
          actorUserId: 'usr-owner-1',
          targetUserId: 'usr-member-1',
          cause: 'removed_by_admin',
        });
        expect(isOk(resMem)).toBe(true);

        const resGuest = planMembershipRemoval({
          members: validMembers,
          actorUserId: 'usr-owner-1',
          targetUserId: 'usr-guest-1',
          cause: 'removed_by_admin',
        });
        expect(isOk(resGuest)).toBe(true);
      });

      it('forbids admin to remove another admin (equal seniority: not_allowed)', () => {
        const result = planMembershipRemoval({
          members: validMembers,
          actorUserId: 'usr-admin-1',
          targetUserId: 'usr-admin-2',
          cause: 'removed_by_admin',
        });
        expect(isErr(result)).toBe(true);
        if (result.ok) {
          throw new Error('Expected planMembershipRemoval to fail when admin removes another admin');
        }
        expect(result.error.details).toEqual({ field: 'targetUserId', reason: 'not_allowed' });
      });

      it('allows admin to remove member or guest', () => {
        const resMem = planMembershipRemoval({
          members: validMembers,
          actorUserId: 'usr-admin-1',
          targetUserId: 'usr-member-1',
          cause: 'removed_by_admin',
        });
        expect(isOk(resMem)).toBe(true);

        const resGuest = planMembershipRemoval({
          members: validMembers,
          actorUserId: 'usr-admin-1',
          targetUserId: 'usr-guest-1',
          cause: 'removed_by_admin',
        });
        expect(isOk(resGuest)).toBe(true);
      });
    });

    describe('cause: account_deleted', () => {
      const validMembers = createValidMembers();

      it('allows account_deleted when actorUserId === targetUserId (for non-owner)', () => {
        const result = planMembershipRemoval({
          members: validMembers,
          actorUserId: 'usr-member-1',
          targetUserId: 'usr-member-1',
          cause: 'account_deleted',
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) {
          expect(result.value.removedUserId).toBe('usr-member-1');
          expect(result.value.cause).toBe('account_deleted');
          expect(result.value.reassignedOwnerId).toBeNull();
          expect(result.value.members.some((m) => m.userId === 'usr-member-1')).toBe(false);
        }
      });

      it('allows account_deleted when actorUserId !== targetUserId (for non-owner)', () => {
        const result = planMembershipRemoval({
          members: validMembers,
          actorUserId: 'usr-guest-1',
          targetUserId: 'usr-member-1',
          cause: 'account_deleted',
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) {
          expect(result.value.removedUserId).toBe('usr-member-1');
          expect(result.value.cause).toBe('account_deleted');
        }
      });

      it('fails with targetUserId: owner_must_transfer if target is owner, even with account_deleted', () => {
        const selfResult = planMembershipRemoval({
          members: validMembers,
          actorUserId: 'usr-owner-1',
          targetUserId: 'usr-owner-1',
          cause: 'account_deleted',
        });
        expect(isErr(selfResult)).toBe(true);
        if (!selfResult.ok) {
          expect(selfResult.error.details).toEqual({ field: 'targetUserId', reason: 'owner_must_transfer' });
        }

        const otherResult = planMembershipRemoval({
          members: validMembers,
          actorUserId: 'usr-admin-1',
          targetUserId: 'usr-owner-1',
          cause: 'account_deleted',
        });
        expect(isErr(otherResult)).toBe(true);
        if (!otherResult.ok) {
          expect(otherResult.error.details).toEqual({ field: 'targetUserId', reason: 'owner_must_transfer' });
        }
      });

      it('allows account_deleted when actor has role guest or member', () => {
        const result = planMembershipRemoval({
          members: validMembers,
          actorUserId: 'usr-guest-1',
          targetUserId: 'usr-admin-1',
          cause: 'account_deleted',
        });
        expect(isOk(result)).toBe(true);
      });
    });
  });

  describe('result immutability and shape', () => {
    it('returns frozen MembershipRemoval object and frozen members array', () => {
      const originalMembers = createValidMembers();
      const inputMembers = [...originalMembers];

      const result = planMembershipRemoval({
        members: inputMembers,
        actorUserId: 'usr-owner-1',
        targetUserId: 'usr-member-1',
        cause: 'removed_by_admin',
      });

      expect(isOk(result)).toBe(true);
      if (result.ok) {
        const removal = result.value;
        expect(Object.isFrozen(removal)).toBe(true);
        expect(Object.isFrozen(removal.members)).toBe(true);
        for (const m of removal.members) {
          expect(Object.isFrozen(m)).toBe(true);
        }

        expect(removal.reassignedOwnerId).toBeNull();
        expect(removal.removedUserId).toBe('usr-member-1');
        expect(removal.cause).toBe('removed_by_admin');

        expect(inputMembers.length).toBe(originalMembers.length);
        expect(inputMembers.map((m) => m.userId)).toEqual(originalMembers.map((m) => m.userId));

        expect(removal.members.map((m) => m.userId)).toEqual([
          'usr-owner-1',
          'usr-admin-1',
          'usr-admin-2',
          'usr-guest-1',
        ]);
      }
    });
  });

  describe('canRemoveMember predicate', () => {
    const validMembers = createValidMembers();

    describe('returns ValidationError on invalid input', () => {
      it('returns error when members is invalid', () => {
        const result = canRemoveMember({
          members: 'not-array',
          actorUserId: 'usr-owner-1',
          targetUserId: 'usr-member-1',
          cause: 'removed_by_admin',
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({ field: 'members', reason: 'invalid_type' });
        }
      });

      it('returns error when actorUserId is invalid', () => {
        const result = canRemoveMember({
          members: validMembers,
          actorUserId: '',
          targetUserId: 'usr-member-1',
          cause: 'removed_by_admin',
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({ field: 'actorUserId', reason: 'invalid_type' });
        }
      });

      it('returns error when targetUserId is invalid', () => {
        const result = canRemoveMember({
          members: validMembers,
          actorUserId: 'usr-owner-1',
          targetUserId: null,
          cause: 'removed_by_admin',
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({ field: 'targetUserId', reason: 'invalid_type' });
        }
      });

      it('returns error when cause is invalid', () => {
        const result = canRemoveMember({
          members: validMembers,
          actorUserId: 'usr-owner-1',
          targetUserId: 'usr-member-1',
          cause: 'invalid_cause',
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({ field: 'cause', reason: 'invalid_value' });
        }
      });

      it('returns error when actorUserId is not found in members', () => {
        const result = canRemoveMember({
          members: validMembers,
          actorUserId: 'usr-not-in-list',
          targetUserId: 'usr-member-1',
          cause: 'removed_by_admin',
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({ field: 'actorUserId', reason: 'not_found' });
        }
      });

      it('returns error when targetUserId is not found in members', () => {
        const result = canRemoveMember({
          members: validMembers,
          actorUserId: 'usr-owner-1',
          targetUserId: 'usr-not-in-list',
          cause: 'removed_by_admin',
        });
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({ field: 'targetUserId', reason: 'not_found' });
        }
      });
    });

    describe('returns ok(false) on business rule rejections', () => {
      it('returns ok(false) when only one member exists in organization', () => {
        const single = [createMember({ userId: 'usr-admin-1', role: 'admin' })];
        const result = canRemoveMember({
          members: single,
          actorUserId: 'usr-admin-1',
          targetUserId: 'usr-admin-1',
          cause: 'left',
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) {
          expect(result.value).toBe(false);
        }
      });

      it('returns ok(false) when owner tries to leave (left)', () => {
        const result = canRemoveMember({
          members: validMembers,
          actorUserId: 'usr-owner-1',
          targetUserId: 'usr-owner-1',
          cause: 'left',
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) {
          expect(result.value).toBe(false);
        }
      });

      it('returns ok(false) when cause is left but actor !== target', () => {
        const result = canRemoveMember({
          members: validMembers,
          actorUserId: 'usr-admin-1',
          targetUserId: 'usr-member-1',
          cause: 'left',
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) {
          expect(result.value).toBe(false);
        }
      });

      it('returns ok(false) when cause is removed_by_admin but actor === target', () => {
        const result = canRemoveMember({
          members: validMembers,
          actorUserId: 'usr-admin-1',
          targetUserId: 'usr-admin-1',
          cause: 'removed_by_admin',
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) {
          expect(result.value).toBe(false);
        }
      });

      it('returns ok(false) when actor role is member or guest for removed_by_admin', () => {
        const resMem = canRemoveMember({
          members: validMembers,
          actorUserId: 'usr-member-1',
          targetUserId: 'usr-guest-1',
          cause: 'removed_by_admin',
        });
        expect(isOk(resMem)).toBe(true);
        if (resMem.ok) {
          expect(resMem.value).toBe(false);
        }

        const resGuest = canRemoveMember({
          members: validMembers,
          actorUserId: 'usr-guest-1',
          targetUserId: 'usr-member-1',
          cause: 'removed_by_admin',
        });
        expect(isOk(resGuest)).toBe(true);
        if (resGuest.ok) {
          expect(resGuest.value).toBe(false);
        }
      });

      it('returns ok(false) when admin tries to remove owner', () => {
        const result = canRemoveMember({
          members: validMembers,
          actorUserId: 'usr-admin-1',
          targetUserId: 'usr-owner-1',
          cause: 'removed_by_admin',
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) {
          expect(result.value).toBe(false);
        }
      });

      it('returns ok(false) when admin tries to remove another admin (equal seniority)', () => {
        const result = canRemoveMember({
          members: validMembers,
          actorUserId: 'usr-admin-1',
          targetUserId: 'usr-admin-2',
          cause: 'removed_by_admin',
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) {
          expect(result.value).toBe(false);
        }
      });

      it('returns ok(false) when target is owner for account_deleted', () => {
        const result = canRemoveMember({
          members: validMembers,
          actorUserId: 'usr-owner-1',
          targetUserId: 'usr-owner-1',
          cause: 'account_deleted',
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) {
          expect(result.value).toBe(false);
        }
      });
    });

    describe('returns ok(true) when removal is allowed', () => {
      it('returns ok(true) when admin or member or guest leaves themselves', () => {
        const resAdmin = canRemoveMember({
          members: validMembers,
          actorUserId: 'usr-admin-1',
          targetUserId: 'usr-admin-1',
          cause: 'left',
        });
        expect(isOk(resAdmin)).toBe(true);
        if (resAdmin.ok) expect(resAdmin.value).toBe(true);

        const resMem = canRemoveMember({
          members: validMembers,
          actorUserId: 'usr-member-1',
          targetUserId: 'usr-member-1',
          cause: 'left',
        });
        expect(isOk(resMem)).toBe(true);
        if (resMem.ok) expect(resMem.value).toBe(true);
      });

      it('returns ok(true) when owner removes admin, member, or guest', () => {
        const result = canRemoveMember({
          members: validMembers,
          actorUserId: 'usr-owner-1',
          targetUserId: 'usr-admin-1',
          cause: 'removed_by_admin',
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) expect(result.value).toBe(true);
      });

      it('returns ok(true) when admin removes member or guest', () => {
        const resMem = canRemoveMember({
          members: validMembers,
          actorUserId: 'usr-admin-1',
          targetUserId: 'usr-member-1',
          cause: 'removed_by_admin',
        });
        expect(isOk(resMem)).toBe(true);
        if (resMem.ok) expect(resMem.value).toBe(true);

        const resGuest = canRemoveMember({
          members: validMembers,
          actorUserId: 'usr-admin-1',
          targetUserId: 'usr-guest-1',
          cause: 'removed_by_admin',
        });
        expect(isOk(resGuest)).toBe(true);
        if (resGuest.ok) expect(resGuest.value).toBe(true);
      });

      it('returns ok(true) for account_deleted of a non-owner target', () => {
        const result = canRemoveMember({
          members: validMembers,
          actorUserId: 'usr-guest-1',
          targetUserId: 'usr-admin-1',
          cause: 'account_deleted',
        });
        expect(isOk(result)).toBe(true);
        if (result.ok) expect(result.value).toBe(true);
      });
    });
  });

  describe('explicit mutation coverage and edge cases', () => {
    const validMembers = createValidMembers();

    // Mutation 1: запрет на выход владельца снят
    it('mutation 1: owner is strictly forbidden from leaving (owner_must_transfer)', () => {
      const planRes = planMembershipRemoval({
        members: validMembers,
        actorUserId: 'usr-owner-1',
        targetUserId: 'usr-owner-1',
        cause: 'left',
      });
      expect(isErr(planRes)).toBe(true);
      if (!planRes.ok) {
        expect(planRes.error.details).toEqual({ field: 'targetUserId', reason: 'owner_must_transfer' });
      }

      const canRes = canRemoveMember({
        members: validMembers,
        actorUserId: 'usr-owner-1',
        targetUserId: 'usr-owner-1',
        cause: 'left',
      });
      expect(isOk(canRes)).toBe(true);
      if (canRes.ok) {
        expect(canRes.value).toBe(false);
      }
    });

    // Mutation 2: управляющему разрешено исключать владельца
    it('mutation 2: admin cannot remove owner under removed_by_admin (targetUserId: not_allowed)', () => {
      const planRes = planMembershipRemoval({
        members: validMembers,
        actorUserId: 'usr-admin-1',
        targetUserId: 'usr-owner-1',
        cause: 'removed_by_admin',
      });
      expect(isErr(planRes)).toBe(true);
      if (!planRes.ok) {
        expect(planRes.error.details).toEqual({ field: 'targetUserId', reason: 'not_allowed' });
      }

      const canRes = canRemoveMember({
        members: validMembers,
        actorUserId: 'usr-admin-1',
        targetUserId: 'usr-owner-1',
        cause: 'removed_by_admin',
      });
      expect(isOk(canRes)).toBe(true);
      if (canRes.ok) {
        expect(canRes.value).toBe(false);
      }
    });

    // Mutation 3: проверка роли действующего при исключении снята
    it('mutation 3: actor must be owner or admin for removed_by_admin (actorUserId: not_allowed)', () => {
      for (const badRoleActor of ['usr-member-1', 'usr-guest-1']) {
        const planRes = planMembershipRemoval({
          members: validMembers,
          actorUserId: badRoleActor,
          targetUserId: 'usr-admin-1',
          cause: 'removed_by_admin',
        });
        expect(isErr(planRes)).toBe(true);
        if (!planRes.ok) {
          expect(planRes.error.details).toEqual({ field: 'actorUserId', reason: 'not_allowed' });
        }

        const canRes = canRemoveMember({
          members: validMembers,
          actorUserId: badRoleActor,
          targetUserId: 'usr-admin-1',
          cause: 'removed_by_admin',
        });
        expect(isOk(canRes)).toBe(true);
        if (canRes.ok) {
          expect(canRes.value).toBe(false);
        }
      }
    });

    // Mutation 4: защита последнего участника снята
    it('mutation 4: last member of organization cannot be removed (members: last_member)', () => {
      const singleMemberOrg = [
        createMember({ userId: 'usr-admin-only', role: 'admin' }),
      ];
      const planRes = planMembershipRemoval({
        members: singleMemberOrg,
        actorUserId: 'usr-admin-only',
        targetUserId: 'usr-admin-only',
        cause: 'left',
      });
      expect(isErr(planRes)).toBe(true);
      if (!planRes.ok) {
        expect(planRes.error.details).toEqual({ field: 'members', reason: 'last_member' });
      }

      const canRes = canRemoveMember({
        members: singleMemberOrg,
        actorUserId: 'usr-admin-only',
        targetUserId: 'usr-admin-only',
        cause: 'left',
      });
      expect(isOk(canRes)).toBe(true);
      if (canRes.ok) {
        expect(canRes.value).toBe(false);
      }
    });

    // Mutation 5: причина left перестала требовать совпадения действующего и исключаемого
    it('mutation 5: cause left requires actorUserId === targetUserId (cause: invalid_value)', () => {
      const planRes = planMembershipRemoval({
        members: validMembers,
        actorUserId: 'usr-admin-1',
        targetUserId: 'usr-admin-2',
        cause: 'left',
      });
      expect(isErr(planRes)).toBe(true);
      if (!planRes.ok) {
        expect(planRes.error.details).toEqual({ field: 'cause', reason: 'invalid_value' });
      }

      const canRes = canRemoveMember({
        members: validMembers,
        actorUserId: 'usr-admin-1',
        targetUserId: 'usr-admin-2',
        cause: 'left',
      });
      expect(isOk(canRes)).toBe(true);
      if (canRes.ok) {
        expect(canRes.value).toBe(false);
      }
    });

    // Mutation 6: причина account_deleted начала позволять исключение владельца
    it('mutation 6: cause account_deleted still forbids removing owner (targetUserId: owner_must_transfer)', () => {
      const planRes = planMembershipRemoval({
        members: validMembers,
        actorUserId: 'usr-admin-1',
        targetUserId: 'usr-owner-1',
        cause: 'account_deleted',
      });
      expect(isErr(planRes)).toBe(true);
      if (!planRes.ok) {
        expect(planRes.error.details).toEqual({ field: 'targetUserId', reason: 'owner_must_transfer' });
      }

      const canRes = canRemoveMember({
        members: validMembers,
        actorUserId: 'usr-admin-1',
        targetUserId: 'usr-owner-1',
        cause: 'account_deleted',
      });
      expect(isOk(canRes)).toBe(true);
      if (canRes.ok) {
        expect(canRes.value).toBe(false);
      }
    });

    // FND-CORE-61: мутационные проверки правила старшинства при removed_by_admin
    // Порча 1: запрет на равного снят (управляющий снова исключает управляющего)
    it('mutation 7 (FND-CORE-61): admin cannot remove another admin (equal rank rejected with targetUserId: not_allowed)', () => {
      const planRes = planMembershipRemoval({
        members: validMembers,
        actorUserId: 'usr-admin-1',
        targetUserId: 'usr-admin-2',
        cause: 'removed_by_admin',
      });
      expect(isErr(planRes)).toBe(true);
      if (planRes.ok) {
        throw new Error('Expected planMembershipRemoval to fail when admin removes admin');
      }
      expect(planRes.error.details).toEqual({ field: 'targetUserId', reason: 'not_allowed' });

      const canRes = canRemoveMember({
        members: validMembers,
        actorUserId: 'usr-admin-1',
        targetUserId: 'usr-admin-2',
        cause: 'removed_by_admin',
      });
      expect(isOk(canRes)).toBe(true);
      if (canRes.ok) {
        expect(canRes.value).toBe(false);
      }
    });

    // Порча 2: нестрогое сравнение вместо строгого (> вместо >=) — равный проезжает, старший отвергается
    it('mutation 8 (FND-CORE-61): comparison must be non-strict (>=) so equal rank is rejected, not just senior', () => {
      // 1. Равный ранг (admin -> admin) обязан отклоняться
      const equalPlan = planMembershipRemoval({
        members: validMembers,
        actorUserId: 'usr-admin-1',
        targetUserId: 'usr-admin-2',
        cause: 'removed_by_admin',
      });
      expect(isErr(equalPlan)).toBe(true);
      if (equalPlan.ok) throw new Error('Expected equal rank removal to fail');
      expect(equalPlan.error.details).toEqual({ field: 'targetUserId', reason: 'not_allowed' });

      const equalCan = canRemoveMember({
        members: validMembers,
        actorUserId: 'usr-admin-1',
        targetUserId: 'usr-admin-2',
        cause: 'removed_by_admin',
      });
      expect(isOk(equalCan)).toBe(true);
      if (equalCan.ok) expect(equalCan.value).toBe(false);

      // 2. Старший ранг (admin -> owner) обязан отклоняться
      const seniorPlan = planMembershipRemoval({
        members: validMembers,
        actorUserId: 'usr-admin-1',
        targetUserId: 'usr-owner-1',
        cause: 'removed_by_admin',
      });
      expect(isErr(seniorPlan)).toBe(true);
      if (seniorPlan.ok) throw new Error('Expected senior rank removal to fail');
      expect(seniorPlan.error.details).toEqual({ field: 'targetUserId', reason: 'not_allowed' });

      const seniorCan = canRemoveMember({
        members: validMembers,
        actorUserId: 'usr-admin-1',
        targetUserId: 'usr-owner-1',
        cause: 'removed_by_admin',
      });
      expect(isOk(seniorCan)).toBe(true);
      if (seniorCan.ok) expect(seniorCan.value).toBe(false);

      // 3. Младший ранг (admin -> member, admin -> guest) разрешён
      const juniorMemPlan = planMembershipRemoval({
        members: validMembers,
        actorUserId: 'usr-admin-1',
        targetUserId: 'usr-member-1',
        cause: 'removed_by_admin',
      });
      expect(isOk(juniorMemPlan)).toBe(true);

      const juniorGuestPlan = planMembershipRemoval({
        members: validMembers,
        actorUserId: 'usr-admin-1',
        targetUserId: 'usr-guest-1',
        cause: 'removed_by_admin',
      });
      expect(isOk(juniorGuestPlan)).toBe(true);
    });

    // Порча 3: старшинство перевёрнуто (owner < admin < member < guest)
    it('mutation 9 (FND-CORE-61): seniority order is owner > admin > member > guest (natural rank)', () => {
      // Владелец вправе исключить любого (admin, member, guest)
      for (const targetId of ['usr-admin-1', 'usr-member-1', 'usr-guest-1']) {
        const plan = planMembershipRemoval({
          members: validMembers,
          actorUserId: 'usr-owner-1',
          targetUserId: targetId,
          cause: 'removed_by_admin',
        });
        expect(isOk(plan)).toBe(true);

        const can = canRemoveMember({
          members: validMembers,
          actorUserId: 'usr-owner-1',
          targetUserId: targetId,
          cause: 'removed_by_admin',
        });
        expect(isOk(can)).toBe(true);
        if (can.ok) expect(can.value).toBe(true);
      }

      // Управляющий вправе исключить младших (member, guest)
      for (const targetId of ['usr-member-1', 'usr-guest-1']) {
        const plan = planMembershipRemoval({
          members: validMembers,
          actorUserId: 'usr-admin-1',
          targetUserId: targetId,
          cause: 'removed_by_admin',
        });
        expect(isOk(plan)).toBe(true);

        const can = canRemoveMember({
          members: validMembers,
          actorUserId: 'usr-admin-1',
          targetUserId: targetId,
          cause: 'removed_by_admin',
        });
        expect(isOk(can)).toBe(true);
        if (can.ok) expect(can.value).toBe(true);
      }
    });

    // Порча 4: запрет распространён на причину left (уход по собственной воле сломан)
    it('mutation 10 (FND-CORE-61): seniority rule does not apply to cause left', () => {
      for (const userId of ['usr-admin-1', 'usr-member-1', 'usr-guest-1']) {
        const plan = planMembershipRemoval({
          members: validMembers,
          actorUserId: userId,
          targetUserId: userId,
          cause: 'left',
        });
        expect(isOk(plan)).toBe(true);

        const can = canRemoveMember({
          members: validMembers,
          actorUserId: userId,
          targetUserId: userId,
          cause: 'left',
        });
        expect(isOk(can)).toBe(true);
        if (can.ok) expect(can.value).toBe(true);
      }
    });

    // Порча 5: запрет распространён на account_deleted
    it('mutation 11 (FND-CORE-61): seniority rule does not apply to cause account_deleted', () => {
      // Инициатор с меньшим рангом (guest) удаляет учётную запись старшего (admin)
      const planGuestOnAdmin = planMembershipRemoval({
        members: validMembers,
        actorUserId: 'usr-guest-1',
        targetUserId: 'usr-admin-1',
        cause: 'account_deleted',
      });
      expect(isOk(planGuestOnAdmin)).toBe(true);

      const canGuestOnAdmin = canRemoveMember({
        members: validMembers,
        actorUserId: 'usr-guest-1',
        targetUserId: 'usr-admin-1',
        cause: 'account_deleted',
      });
      expect(isOk(canGuestOnAdmin)).toBe(true);
      if (canGuestOnAdmin.ok) expect(canGuestOnAdmin.value).toBe(true);

      // Равный ранг (admin удаляет учётную запись admin)
      const planAdminOnAdmin = planMembershipRemoval({
        members: validMembers,
        actorUserId: 'usr-admin-1',
        targetUserId: 'usr-admin-2',
        cause: 'account_deleted',
      });
      expect(isOk(planAdminOnAdmin)).toBe(true);

      const canAdminOnAdmin = canRemoveMember({
        members: validMembers,
        actorUserId: 'usr-admin-1',
        targetUserId: 'usr-admin-2',
        cause: 'account_deleted',
      });
      expect(isOk(canAdminOnAdmin)).toBe(true);
      if (canAdminOnAdmin.ok) expect(canAdminOnAdmin.value).toBe(true);
    });

    // Case 1: организация ровно из одного участника
    it('case 1: organization with exactly 1 member returns last_member error', () => {
      const singleOrg = [createMember({ userId: 'usr-solo', role: 'member' })];
      const planRes = planMembershipRemoval({
        members: singleOrg,
        actorUserId: 'usr-solo',
        targetUserId: 'usr-solo',
        cause: 'left',
      });
      expect(isErr(planRes)).toBe(true);
      if (!planRes.ok) {
        expect(planRes.error.details).toEqual({ field: 'members', reason: 'last_member' });
      }
    });

    // Case 2: попытка исключить самого себя с причиной исключения
    it('case 2: attempt to exclude self with removed_by_admin fails with cause: invalid_value', () => {
      const planOwner = planMembershipRemoval({
        members: validMembers,
        actorUserId: 'usr-owner-1',
        targetUserId: 'usr-owner-1',
        cause: 'removed_by_admin',
      });
      expect(isErr(planOwner)).toBe(true);
      if (!planOwner.ok) {
        expect(planOwner.error.details).toEqual({ field: 'cause', reason: 'invalid_value' });
      }

      const planAdmin = planMembershipRemoval({
        members: validMembers,
        actorUserId: 'usr-admin-1',
        targetUserId: 'usr-admin-1',
        cause: 'removed_by_admin',
      });
      expect(isErr(planAdmin)).toBe(true);
      if (!planAdmin.ok) {
        expect(planAdmin.error.details).toEqual({ field: 'cause', reason: 'invalid_value' });
      }
    });

    // Case 3: попытка уйти с причиной исключения
    it('case 3: attempt to leave with cause left requires same actor and target, cannot leave for someone else', () => {
      const planRes = planMembershipRemoval({
        members: validMembers,
        actorUserId: 'usr-admin-1',
        targetUserId: 'usr-member-1',
        cause: 'left',
      });
      expect(isErr(planRes)).toBe(true);
      if (!planRes.ok) {
        expect(planRes.error.details).toEqual({ field: 'cause', reason: 'invalid_value' });
      }
    });

    // Case 4: участник в списке дважды не встречается
    it('case 4: rejects duplicate userId entries in members list', () => {
      const duplicated = [
        createMember({ userId: 'usr-1', role: 'owner' }),
        createMember({ userId: 'usr-2', role: 'admin' }),
        createMember({ userId: 'usr-1', role: 'member' }),
      ];
      const planRes = planMembershipRemoval({
        members: duplicated,
        actorUserId: 'usr-1',
        targetUserId: 'usr-2',
        cause: 'removed_by_admin',
      });
      expect(isErr(planRes)).toBe(true);
      if (!planRes.ok) {
        expect(planRes.error.details).toEqual({ field: 'members', reason: 'invalid_type' });
      }

      const canRes = canRemoveMember({
        members: duplicated,
        actorUserId: 'usr-1',
        targetUserId: 'usr-2',
        cause: 'removed_by_admin',
      });
      expect(isErr(canRes)).toBe(true);
      if (!canRes.ok) {
        expect(canRes.error.details).toEqual({ field: 'members', reason: 'invalid_type' });
      }
    });
  });

  describe('positions the owner created (FND-API-77)', () => {
    const withCashier = (): readonly OrganizationMember[] => [
      createMember({ userId: 'usr-owner-1', role: 'owner' }),
      createMember({ userId: 'usr-cashier-1', role: 'Кассир' as OrganizationMember['role'] }),
      createMember({ userId: 'usr-member-1', role: 'member' }),
    ];

    it('one holder of a created position does not make the whole list unreadable', () => {
      const res = planMembershipRemoval(
        {
          members: withCashier(),
          actorUserId: 'usr-owner-1',
          targetUserId: 'usr-member-1',
          cause: 'removed_by_admin',
        },
        ['owner', 'admin', 'member', 'guest', 'Кассир'],
      );

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.members.map((m) => m.userId)).toEqual(['usr-owner-1', 'usr-cashier-1']);
      }
    });

    it('a holder of a created position can be removed by the owner: the position ranks as member', () => {
      const res = planMembershipRemoval(
        {
          members: withCashier(),
          actorUserId: 'usr-owner-1',
          targetUserId: 'usr-cashier-1',
          cause: 'removed_by_admin',
        },
        ['owner', 'admin', 'member', 'guest', 'Кассир'],
      );

      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.removedUserId).toBe('usr-cashier-1');
      }
    });

    it('a name that is not a position of this tenant is still refused', () => {
      const res = planMembershipRemoval(
        {
          members: withCashier(),
          actorUserId: 'usr-owner-1',
          targetUserId: 'usr-member-1',
          cause: 'removed_by_admin',
        },
        ['owner', 'admin', 'member', 'guest'],
      );

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({ field: 'members', reason: 'invalid_type' });
      }
    });

    it('a holder of a created position may not remove anyone: the rung is member', () => {
      const res = planMembershipRemoval(
        {
          members: withCashier(),
          actorUserId: 'usr-cashier-1',
          targetUserId: 'usr-member-1',
          cause: 'removed_by_admin',
        },
        ['owner', 'admin', 'member', 'guest', 'Кассир'],
      );

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error.details).toEqual({ field: 'actorUserId', reason: 'not_allowed' });
      }
    });
  });
});
