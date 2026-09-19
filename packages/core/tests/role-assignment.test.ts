import { describe, it, expect } from 'vitest';
import {
  ORGANIZATION_ROLES,
  type OrganizationRole,
  type Result,
  ValidationError,
  canAssignRole,
  isErr,
  isOk,
  isOrganizationRole,
  roleRank,
} from '../src/index';

function assertOk<T, E>(result: Result<T, E>): T {
  expect(isOk(result)).toBe(true);
  if (!result.ok) {
    throw new Error(`Expected ok result, got error: ${JSON.stringify(result.error)}`);
  }
  return result.value;
}

function assertErr<T, E>(result: Result<T, E>): E {
  expect(isErr(result)).toBe(true);
  if (result.ok) {
    throw new Error(`Expected err result, got ok value: ${JSON.stringify(result.value)}`);
  }
  return result.error;
}

function assertValidationError(
  result: Result<unknown, ValidationError>,
  expectedField: string,
  expectedReason: string,
): void {
  const error = assertErr(result);
  expect(error).toBeInstanceOf(ValidationError);
  expect(error.details).toEqual({
    field: expectedField,
    reason: expectedReason,
  });
}

describe('packages/core role assignment rules (FND-CORE-60)', () => {
  describe('surface and module exports', () => {
    it('exports roleRank and canAssignRole as functions', () => {
      expect(typeof roleRank).toBe('function');
      expect(typeof canAssignRole).toBe('function');
    });

    it('exports OrganizationRole type definition compatibility', () => {
      const sampleRoles: readonly OrganizationRole[] = ['owner', 'admin', 'member', 'guest'];
      expect(sampleRoles).toHaveLength(4);
    });
  });

  describe('roleRank: seniority as data', () => {
    it('returns a finite number rank for all valid organization roles', () => {
      const roles: readonly OrganizationRole[] = ['owner', 'admin', 'member', 'guest'];
      for (const role of roles) {
        const res = roleRank(role);
        const val = assertOk(res);
        expect(typeof val).toBe('number');
        expect(Number.isFinite(val)).toBe(true);
      }
    });

    it('enforces strict seniority order: owner > admin > member > guest', () => {
      const ownerRank = assertOk(roleRank('owner'));
      const adminRank = assertOk(roleRank('admin'));
      const memberRank = assertOk(roleRank('member'));
      const guestRank = assertOk(roleRank('guest'));

      expect(ownerRank).toBeGreaterThan(adminRank);
      expect(adminRank).toBeGreaterThan(memberRank);
      expect(memberRank).toBeGreaterThan(guestRank);

      // Transitive relations
      expect(ownerRank).toBeGreaterThan(memberRank);
      expect(ownerRank).toBeGreaterThan(guestRank);
      expect(adminRank).toBeGreaterThan(guestRank);

      // Distinct ranks
      const uniqueRanks = new Set([ownerRank, adminRank, memberRank, guestRank]);
      expect(uniqueRanks.size).toBe(4);
    });

    it('is deterministic and returns consistent rank on repeated invocations', () => {
      const first = assertOk(roleRank('admin'));
      const second = assertOk(roleRank('admin'));
      expect(first).toBe(second);
    });

    describe('roleRank error cases: invalid roles', () => {
      it('rejects unknown role strings without throwing', () => {
        const invalidRoles = [
          'superadmin',
          'root',
          'user',
          'viewer',
          'manager',
          'OWNER',
          'Admin',
          'Member',
          'Guest',
          '',
          ' ',
          'owner ',
          ' admin',
        ];

        for (const r of invalidRoles) {
          const res = roleRank(r);
          assertValidationError(res, 'role', 'invalid_role');
        }
      });

      it('rejects non-string values without throwing', () => {
        const nonStrings: readonly unknown[] = [
          null,
          undefined,
          0,
          1,
          -1,
          NaN,
          Infinity,
          true,
          false,
          {},
          { role: 'owner' },
          [],
          ['owner'],
          Symbol('owner'),
          () => 'owner',
          BigInt(10),
        ];

        for (const val of nonStrings) {
          const res = roleRank(val);
          assertValidationError(res, 'role', 'invalid_role');
        }
      });
    });
  });

  describe('canAssignRole: input validation (Rule 6)', () => {
    it('rejects invalid actorRole with invalid_role', () => {
      const badActors: readonly unknown[] = [
        'superadmin',
        'root',
        'user',
        '',
        ' ',
        null,
        undefined,
        123,
        true,
        {},
        [],
      ];

      for (const badActor of badActors) {
        const res = canAssignRole(badActor, 'member', 'admin');
        assertValidationError(res, 'actorRole', 'invalid_role');
      }
    });

    it('rejects invalid targetCurrentRole with invalid_role when actorRole is valid', () => {
      const badTargets: readonly unknown[] = [
        'superadmin',
        'operator',
        '',
        ' ',
        null,
        undefined,
        456,
        false,
        {},
        [],
      ];

      for (const badTarget of badTargets) {
        const resOwner = canAssignRole('owner', badTarget, 'member');
        assertValidationError(resOwner, 'targetCurrentRole', 'invalid_role');

        const resAdmin = canAssignRole('admin', badTarget, 'guest');
        assertValidationError(resAdmin, 'targetCurrentRole', 'invalid_role');
      }
    });

    it('rejects invalid targetNewRole with invalid_role when actor and current role are valid', () => {
      const badNewRoles: readonly unknown[] = [
        'superadmin',
        'auditor',
        '',
        ' ',
        null,
        undefined,
        789,
        true,
        {},
        [],
      ];

      for (const badNew of badNewRoles) {
        const resOwner = canAssignRole('owner', 'member', badNew);
        assertValidationError(resOwner, 'targetNewRole', 'invalid_role');

        const resAdmin = canAssignRole('admin', 'guest', badNew);
        assertValidationError(resAdmin, 'targetNewRole', 'invalid_role');
      }
    });

    it('maintains strict input check precedence: actorRole before targetCurrentRole before targetNewRole', () => {
      // Both actor and targetCurrent are invalid -> error reports actorRole
      const badBoth = canAssignRole('bad_actor', 'bad_current', 'member');
      assertValidationError(badBoth, 'actorRole', 'invalid_role');

      // Actor is valid, but both targetCurrent and targetNew are invalid -> error reports targetCurrentRole
      const badTargets = canAssignRole('owner', 'bad_current', 'bad_new');
      assertValidationError(badTargets, 'targetCurrentRole', 'invalid_role');
    });
  });

  describe('canAssignRole: authorization (Rule 1)', () => {
    it('rejects role assignment attempts by member', () => {
      const targets: readonly OrganizationRole[] = ['owner', 'admin', 'member', 'guest'];
      const newRoles: readonly OrganizationRole[] = ['owner', 'admin', 'member', 'guest'];

      for (const current of targets) {
        for (const next of newRoles) {
          const res = canAssignRole('member', current, next);
          assertValidationError(res, 'actorRole', 'not_allowed');
        }
      }
    });

    it('rejects role assignment attempts by guest', () => {
      const targets: readonly OrganizationRole[] = ['owner', 'admin', 'member', 'guest'];
      const newRoles: readonly OrganizationRole[] = ['owner', 'admin', 'member', 'guest'];

      for (const current of targets) {
        for (const next of newRoles) {
          const res = canAssignRole('guest', current, next);
          assertValidationError(res, 'actorRole', 'not_allowed');
        }
      }
    });
  });

  describe('canAssignRole: current role seniority protection (Rule 3)', () => {
    it('rejects admin trying to change another admin role', () => {
      const resMember = canAssignRole('admin', 'admin', 'member');
      assertValidationError(resMember, 'targetCurrentRole', 'not_allowed');

      const resGuest = canAssignRole('admin', 'admin', 'guest');
      assertValidationError(resGuest, 'targetCurrentRole', 'not_allowed');
    });

    it('rejects admin trying to change owner role', () => {
      const resAdmin = canAssignRole('admin', 'owner', 'admin');
      assertValidationError(resAdmin, 'targetCurrentRole', 'not_allowed');

      const resMember = canAssignRole('admin', 'owner', 'member');
      assertValidationError(resMember, 'targetCurrentRole', 'not_allowed');

      const resGuest = canAssignRole('admin', 'owner', 'guest');
      assertValidationError(resGuest, 'targetCurrentRole', 'not_allowed');
    });

    it('rejects owner trying to change self/owner role', () => {
      const resAdmin = canAssignRole('owner', 'owner', 'admin');
      assertValidationError(resAdmin, 'targetCurrentRole', 'not_allowed');

      const resMember = canAssignRole('owner', 'owner', 'member');
      assertValidationError(resMember, 'targetCurrentRole', 'not_allowed');

      const resGuest = canAssignRole('owner', 'owner', 'guest');
      assertValidationError(resGuest, 'targetCurrentRole', 'not_allowed');
    });
  });

  describe('canAssignRole: same role rejection (Rule 5)', () => {
    it('rejects assigning the identical role already held by target', () => {
      // Owner trying to assign the same role to admin, member, guest
      const ownerToAdminSame = canAssignRole('owner', 'admin', 'admin');
      assertValidationError(ownerToAdminSame, 'targetNewRole', 'same_role');

      const ownerToMemberSame = canAssignRole('owner', 'member', 'member');
      assertValidationError(ownerToMemberSame, 'targetNewRole', 'same_role');

      const ownerToGuestSame = canAssignRole('owner', 'guest', 'guest');
      assertValidationError(ownerToGuestSame, 'targetNewRole', 'same_role');

      // Admin trying to assign the same role to member, guest
      const adminToMemberSame = canAssignRole('admin', 'member', 'member');
      assertValidationError(adminToMemberSame, 'targetNewRole', 'same_role');

      const adminToGuestSame = canAssignRole('admin', 'guest', 'guest');
      assertValidationError(adminToGuestSame, 'targetNewRole', 'same_role');
    });
  });

  describe('canAssignRole: prohibition of assigning owner role (Rule 4)', () => {
    it('rejects owner assigning owner to any member with use_ownership_transfer', () => {
      const resAdmin = canAssignRole('owner', 'admin', 'owner');
      assertValidationError(resAdmin, 'targetNewRole', 'use_ownership_transfer');

      const resMember = canAssignRole('owner', 'member', 'owner');
      assertValidationError(resMember, 'targetNewRole', 'use_ownership_transfer');

      const resGuest = canAssignRole('owner', 'guest', 'owner');
      assertValidationError(resGuest, 'targetNewRole', 'use_ownership_transfer');
    });
  });

  describe('canAssignRole: cannot assign role senior to own (Rule 2)', () => {
    it('rejects admin assigning owner role with not_allowed', () => {
      const resMember = canAssignRole('admin', 'member', 'owner');
      assertValidationError(resMember, 'targetNewRole', 'not_allowed');

      const resGuest = canAssignRole('admin', 'guest', 'owner');
      assertValidationError(resGuest, 'targetNewRole', 'not_allowed');
    });
  });

  describe('canAssignRole: successful valid assignments (happy path)', () => {
    it('allows owner to change admin to member or guest', () => {
      const toMember = canAssignRole('owner', 'admin', 'member');
      expect(assertOk(toMember)).toBe(true);

      const toGuest = canAssignRole('owner', 'admin', 'guest');
      expect(assertOk(toGuest)).toBe(true);
    });

    it('allows owner to change member to admin or guest', () => {
      const toAdmin = canAssignRole('owner', 'member', 'admin');
      expect(assertOk(toAdmin)).toBe(true);

      const toGuest = canAssignRole('owner', 'member', 'guest');
      expect(assertOk(toGuest)).toBe(true);
    });

    it('allows owner to change guest to admin or member', () => {
      const toAdmin = canAssignRole('owner', 'guest', 'admin');
      expect(assertOk(toAdmin)).toBe(true);

      const toMember = canAssignRole('owner', 'guest', 'member');
      expect(assertOk(toMember)).toBe(true);
    });

    it('allows admin to change member to admin (promotion) or guest (demotion)', () => {
      const toAdmin = canAssignRole('admin', 'member', 'admin');
      expect(assertOk(toAdmin)).toBe(true);

      const toGuest = canAssignRole('admin', 'member', 'guest');
      expect(assertOk(toGuest)).toBe(true);
    });

    it('allows admin to change guest to admin or member', () => {
      const toAdmin = canAssignRole('admin', 'guest', 'admin');
      expect(assertOk(toAdmin)).toBe(true);

      const toMember = canAssignRole('admin', 'guest', 'member');
      expect(assertOk(toMember)).toBe(true);
    });
  });

  describe('comprehensive exhaustive matrix of all 64 role combinations', () => {
    const allRoles: readonly OrganizationRole[] = ['owner', 'admin', 'member', 'guest'];

    it('verifies exact expected outcome for each permutation of (actor, current, next)', () => {
      for (const actor of allRoles) {
        for (const current of allRoles) {
          for (const next of allRoles) {
            const result = canAssignRole(actor, current, next);

            if (actor === 'member' || actor === 'guest') {
              // Rule 1: actor must be owner or admin
              assertValidationError(result, 'actorRole', 'not_allowed');
            } else if (actor === 'admin' && (current === 'owner' || current === 'admin')) {
              // Rule 3: admin cannot modify owner or another admin
              assertValidationError(result, 'targetCurrentRole', 'not_allowed');
            } else if (actor === 'owner' && current === 'owner') {
              // Rule 3: owner cannot change own role
              assertValidationError(result, 'targetCurrentRole', 'not_allowed');
            } else if (current === next) {
              // Rule 5: cannot assign identical role
              assertValidationError(result, 'targetNewRole', 'same_role');
            } else if (actor === 'admin' && next === 'owner') {
              // Rule 2: admin cannot assign role senior to own
              assertValidationError(result, 'targetNewRole', 'not_allowed');
            } else if (actor === 'owner' && next === 'owner') {
              // Rule 4: owner role cannot be assigned via this function
              assertValidationError(result, 'targetNewRole', 'use_ownership_transfer');
            } else {
              // All 10 valid transitions
              expect(assertOk(result)).toBe(true);
            }
          }
        }
      }
    });
  });

  describe('FND-CORE-62 single role type (ORGANIZATION_ROLES and isOrganizationRole)', () => {
    describe('ORGANIZATION_ROLES constant', () => {
      it('exports ORGANIZATION_ROLES as a frozen array', () => {
        expect(Array.isArray(ORGANIZATION_ROLES)).toBe(true);
        expect(Object.isFrozen(ORGANIZATION_ROLES)).toBe(true);
      });

      it('contains exactly four roles in descending order of seniority: owner > admin > member > guest', () => {
        expect(ORGANIZATION_ROLES).toHaveLength(4);
        expect(ORGANIZATION_ROLES).toEqual(['owner', 'admin', 'member', 'guest']);
        expect(new Set(ORGANIZATION_ROLES).size).toBe(4);
      });

      it('strictly matches seniority order defined by roleRank', () => {
        for (let i = 0; i < ORGANIZATION_ROLES.length - 1; i++) {
          const currentRank = assertOk(roleRank(ORGANIZATION_ROLES[i]));
          const nextRank = assertOk(roleRank(ORGANIZATION_ROLES[i + 1]));
          expect(currentRank).toBeGreaterThan(nextRank);
        }
      });

      it('satisfies isOrganizationRole for every element in ORGANIZATION_ROLES', () => {
        for (const role of ORGANIZATION_ROLES) {
          expect(isOrganizationRole(role)).toBe(true);
        }
      });

      it('prevents runtime mutation because the array is frozen', () => {
        expect(() => {
          (ORGANIZATION_ROLES as unknown as string[])[0] = 'guest';
        }).toThrow();
        expect(() => {
          (ORGANIZATION_ROLES as unknown as string[]).push('superadmin');
        }).toThrow();
      });
    });

    describe('isOrganizationRole type guard', () => {
      it('exports isOrganizationRole as a function of arity 1', () => {
        expect(typeof isOrganizationRole).toBe('function');
        expect(isOrganizationRole.length).toBe(1);
      });

      it('returns true for all four valid organization roles', () => {
        expect(isOrganizationRole('owner')).toBe(true);
        expect(isOrganizationRole('admin')).toBe(true);
        expect(isOrganizationRole('member')).toBe(true);
        expect(isOrganizationRole('guest')).toBe(true);
      });

      it('acts as a type guard for OrganizationRole', () => {
        const val: unknown = 'admin';
        if (isOrganizationRole(val)) {
          const role: OrganizationRole = val;
          expect(role).toBe('admin');
        } else {
          throw new Error('Type guard check failed unexpectedly');
        }
      });

      it('returns false for unknown or invalid role strings', () => {
        const invalidRoles = [
          'superadmin',
          'root',
          'user',
          'viewer',
          'manager',
          'moderator',
          'auditor',
          'operator',
          'OWNER',
          'Admin',
          'Member',
          'Guest',
          '',
          ' ',
          '   ',
          'owner ',
          ' admin',
          'member\n',
          'guest\t',
          'random_string',
        ];

        for (const invalid of invalidRoles) {
          expect(isOrganizationRole(invalid)).toBe(false);
        }
      });

      it('returns false for non-string values without throwing', () => {
        const nonStrings: readonly unknown[] = [
          null,
          undefined,
          0,
          1,
          -1,
          NaN,
          Infinity,
          true,
          false,
          {},
          { role: 'owner' },
          [],
          ['owner'],
          Symbol('owner'),
          () => 'owner',
          BigInt(10),
        ];

        for (const val of nonStrings) {
          expect(isOrganizationRole(val)).toBe(false);
        }
      });
    });

    describe('cross-module consistency and integrity', () => {
      it('aligns isOrganizationRole with roleRank domain', () => {
        for (const role of ORGANIZATION_ROLES) {
          expect(isOrganizationRole(role)).toBe(true);
          const rankResult = roleRank(role);
          expect(isOk(rankResult)).toBe(true);
        }

        const candidateInvalid = ['superadmin', 'root', 'user', 'viewer', ''];
        for (const bad of candidateInvalid) {
          expect(isOrganizationRole(bad)).toBe(false);
          const rankResult = roleRank(bad);
          expect(isErr(rankResult)).toBe(true);
        }
      });
    });
  });

  describe('FND-API-77 roles the tenant owner created (tenantRoleNames)', () => {
    const tenantRoleNames: readonly string[] = ['owner', 'admin', 'member', 'guest', 'Кассир', 'Грузчик'];

    describe('roleRank with tenantRoleNames', () => {
      it('ranks a listed tenant role exactly as member', () => {
        expect(assertOk(roleRank('Кассир', tenantRoleNames))).toBe(assertOk(roleRank('member')));
        expect(assertOk(roleRank('Грузчик', tenantRoleNames))).toBe(assertOk(roleRank('member')));
      });

      it('keeps the built-in ranks untouched when a list is given', () => {
        for (const role of ORGANIZATION_ROLES) {
          expect(assertOk(roleRank(role, tenantRoleNames))).toBe(assertOk(roleRank(role)));
        }
      });

      it('rejects a tenant role that is not listed, and any tenant role without a list', () => {
        assertValidationError(roleRank('Сторож', tenantRoleNames), 'role', 'invalid_role');
        assertValidationError(roleRank('Кассир'), 'role', 'invalid_role');
        assertValidationError(roleRank('Кассир', []), 'role', 'invalid_role');
      });

      it('does not let a list make a non-string or a case variant valid', () => {
        assertValidationError(roleRank(null, tenantRoleNames), 'role', 'invalid_role');
        assertValidationError(roleRank(2, tenantRoleNames), 'role', 'invalid_role');
        assertValidationError(roleRank('кассир', tenantRoleNames), 'role', 'invalid_role');
      });
    });

    describe('canAssignRole: owner and admin may assign a tenant role', () => {
      it('allows owner to put member or guest onto a tenant role', () => {
        expect(assertOk(canAssignRole('owner', 'member', 'Кассир', tenantRoleNames))).toBe(true);
        expect(assertOk(canAssignRole('owner', 'guest', 'Кассир', tenantRoleNames))).toBe(true);
      });

      it('allows admin to put member or guest onto a tenant role, as admin may assign member', () => {
        expect(assertOk(canAssignRole('admin', 'member', 'Кассир', tenantRoleNames))).toBe(true);
        expect(assertOk(canAssignRole('admin', 'guest', 'Кассир', tenantRoleNames))).toBe(true);
      });

      it('allows owner and admin to move a tenant-role holder onto any assignable built-in role', () => {
        for (const actor of ['owner', 'admin'] as const) {
          expect(assertOk(canAssignRole(actor, 'Кассир', 'admin', tenantRoleNames))).toBe(true);
          expect(assertOk(canAssignRole(actor, 'Кассир', 'member', tenantRoleNames))).toBe(true);
          expect(assertOk(canAssignRole(actor, 'Кассир', 'guest', tenantRoleNames))).toBe(true);
        }
      });

      it('allows moving between two tenant roles: same rung, different role', () => {
        expect(assertOk(canAssignRole('owner', 'Кассир', 'Грузчик', tenantRoleNames))).toBe(true);
        expect(assertOk(canAssignRole('admin', 'Грузчик', 'Кассир', tenantRoleNames))).toBe(true);
      });

      it('allows owner to demote an admin onto a tenant role, but not admin to touch an admin', () => {
        expect(assertOk(canAssignRole('owner', 'admin', 'Кассир', tenantRoleNames))).toBe(true);
        assertValidationError(
          canAssignRole('admin', 'admin', 'Кассир', tenantRoleNames),
          'targetCurrentRole',
          'not_allowed',
        );
      });
    });

    describe('canAssignRole: a tenant-role holder assigns nobody', () => {
      it('rejects a tenant-role actor with not_allowed for every target and every new role', () => {
        const currents = [...ORGANIZATION_ROLES, 'Кассир', 'Грузчик'];
        const nexts = [...ORGANIZATION_ROLES, 'Кассир', 'Грузчик'];
        let checked = 0;
        for (const current of currents) {
          for (const next of nexts) {
            assertValidationError(
              canAssignRole('Кассир', current, next, tenantRoleNames),
              'actorRole',
              'not_allowed',
            );
            checked += 1;
          }
        }
        expect(checked).toBe(36);
      });

      it('answers not_allowed rather than invalid_role for a listed actor, and invalid_role for an unlisted one', () => {
        assertValidationError(
          canAssignRole('Кассир', 'member', 'guest', tenantRoleNames),
          'actorRole',
          'not_allowed',
        );
        assertValidationError(canAssignRole('Кассир', 'member', 'guest'), 'actorRole', 'invalid_role');
        assertValidationError(
          canAssignRole('Сторож', 'member', 'guest', tenantRoleNames),
          'actorRole',
          'invalid_role',
        );
      });
    });

    describe('canAssignRole: names outside the list stay invalid', () => {
      it('rejects an unlisted new role with invalid_role for owner and admin', () => {
        assertValidationError(
          canAssignRole('owner', 'member', 'Сторож', tenantRoleNames),
          'targetNewRole',
          'invalid_role',
        );
        assertValidationError(
          canAssignRole('admin', 'guest', 'Сторож', tenantRoleNames),
          'targetNewRole',
          'invalid_role',
        );
      });

      it('rejects an unlisted current role with invalid_role', () => {
        assertValidationError(
          canAssignRole('owner', 'Сторож', 'member', tenantRoleNames),
          'targetCurrentRole',
          'invalid_role',
        );
      });

      it('rejects a tenant role as new role when no list is given', () => {
        assertValidationError(canAssignRole('owner', 'member', 'Кассир'), 'targetNewRole', 'invalid_role');
        assertValidationError(canAssignRole('owner', 'member', 'Кассир', []), 'targetNewRole', 'invalid_role');
      });
    });

    describe('canAssignRole: the ladder itself does not move', () => {
      it('still refuses owner as new role with the list present', () => {
        assertValidationError(
          canAssignRole('owner', 'Кассир', 'owner', tenantRoleNames),
          'targetNewRole',
          'use_ownership_transfer',
        );
        assertValidationError(
          canAssignRole('owner', 'member', 'owner', tenantRoleNames),
          'targetNewRole',
          'use_ownership_transfer',
        );
        assertValidationError(
          canAssignRole('admin', 'Кассир', 'owner', tenantRoleNames),
          'targetNewRole',
          'not_allowed',
        );
      });

      it('still protects the owner as a target with the list present', () => {
        assertValidationError(
          canAssignRole('admin', 'owner', 'Кассир', tenantRoleNames),
          'targetCurrentRole',
          'not_allowed',
        );
        assertValidationError(
          canAssignRole('owner', 'owner', 'Кассир', tenantRoleNames),
          'targetCurrentRole',
          'not_allowed',
        );
      });

      it('still refuses the same tenant role the target already holds', () => {
        assertValidationError(
          canAssignRole('owner', 'Кассир', 'Кассир', tenantRoleNames),
          'targetNewRole',
          'same_role',
        );
      });

      it('reproduces the 64-combination matrix unchanged when the list is present', () => {
        for (const actor of ORGANIZATION_ROLES) {
          for (const current of ORGANIZATION_ROLES) {
            for (const next of ORGANIZATION_ROLES) {
              expect(canAssignRole(actor, current, next, tenantRoleNames)).toEqual(
                canAssignRole(actor, current, next),
              );
            }
          }
        }
      });
    });
  });
});

