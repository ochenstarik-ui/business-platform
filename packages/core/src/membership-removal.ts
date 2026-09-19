/**
 * Organization membership removal lifecycle and rules.
 * FND-CORE-43
 */

import { ValidationError } from './errors.js';
import { type OrganizationMember } from './ownership-transfer.js';
import { err, ok, type Result } from './result.js';
import { roleRank } from './role-assignment.js';

export type RemovalCause = 'left' | 'removed_by_admin' | 'account_deleted';

export type MembershipRemoval = Readonly<{
  members: readonly OrganizationMember[];
  removedUserId: string;
  cause: RemovalCause;
  reassignedOwnerId: string | null;
}>;

function isObj(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidOrganizationMember(
  value: unknown,
  tenantRoleNames: readonly string[],
): value is OrganizationMember {
  if (!isObj(value)) return false;
  const { userId, role, active, mfaEnabled } = value;
  if (typeof userId !== 'string' || userId === '') return false;
  // The rung of the role is the single place that knows which names exist: the four built-in
  // ones and the positions the owner created for this tenant (FND-API-77). A member holding a
  // created position must not make the whole list unreadable.
  if (!roleRank(role, tenantRoleNames).ok) return false;
  if (typeof active !== 'boolean') return false;
  if (typeof mfaEnabled !== 'boolean') return false;
  return true;
}

type ValidatedInput = {
  validMembers: readonly OrganizationMember[];
  actorUserId: string;
  targetUserId: string;
  cause: RemovalCause;
  actor: OrganizationMember;
  target: OrganizationMember;
};

function validateInput(
  input: {
    readonly members: unknown;
    readonly actorUserId: unknown;
    readonly targetUserId: unknown;
    readonly cause: unknown;
  },
  tenantRoleNames: readonly string[],
): Result<ValidatedInput, ValidationError> {
  if (!isObj(input)) {
    return err(new ValidationError({ field: 'members', reason: 'invalid_type' }));
  }

  // 1. members не массив либо любая запись неверной формы — { field: 'members', reason: 'invalid_type' }
  if (!Array.isArray(input.members)) {
    return err(new ValidationError({ field: 'members', reason: 'invalid_type' }));
  }

  const validMembers: OrganizationMember[] = [];
  const seenUserIds = new Set<string>();
  for (const m of input.members) {
    if (!isValidOrganizationMember(m, tenantRoleNames) || seenUserIds.has(m.userId)) {
      return err(new ValidationError({ field: 'members', reason: 'invalid_type' }));
    }
    seenUserIds.add(m.userId);
    validMembers.push(m);
  }

  // 2. actorUserId не непустая строка — { field: 'actorUserId', reason: 'invalid_type' }; то же для targetUserId
  const { actorUserId, targetUserId, cause } = input;
  if (typeof actorUserId !== 'string' || actorUserId === '') {
    return err(new ValidationError({ field: 'actorUserId', reason: 'invalid_type' }));
  }
  if (typeof targetUserId !== 'string' || targetUserId === '') {
    return err(new ValidationError({ field: 'targetUserId', reason: 'invalid_type' }));
  }

  // 3. cause не одно из трёх значений — { field: 'cause', reason: 'invalid_value' }
  if (
    cause !== 'left' &&
    cause !== 'removed_by_admin' &&
    cause !== 'account_deleted'
  ) {
    return err(new ValidationError({ field: 'cause', reason: 'invalid_value' }));
  }

  // 4. Действующего нет среди участников — { field: 'actorUserId', reason: 'not_found' }
  const actor = validMembers.find((m) => m.userId === actorUserId);
  if (!actor) {
    return err(new ValidationError({ field: 'actorUserId', reason: 'not_found' }));
  }

  // 5. Исключаемого нет среди участников — { field: 'targetUserId', reason: 'not_found' }
  const target = validMembers.find((m) => m.userId === targetUserId);
  if (!target) {
    return err(new ValidationError({ field: 'targetUserId', reason: 'not_found' }));
  }

  return ok({
    validMembers: Object.freeze(validMembers),
    actorUserId,
    targetUserId,
    cause,
    actor,
    target,
  });
}

function checkRemovalRules(
  validated: ValidatedInput,
  tenantRoleNames: readonly string[],
): ValidationError | null {
  const { validMembers, actorUserId, targetUserId, cause, actor, target } = validated;

  // Причина left означает, что человек уходит сам: действующий и исключаемый обязаны совпадать, иначе { field: 'cause', reason: 'invalid_value' }.
  if (cause === 'left') {
    if (actorUserId !== targetUserId) {
      return new ValidationError({ field: 'cause', reason: 'invalid_value' });
    }
  }

  // Причина removed_by_admin означает исключение: действующий и исключаемый совпадать не должны, иначе та же ошибка.
  // Роль действующего обязана быть owner либо admin, иначе { field: 'actorUserId', reason: 'not_allowed' }.
  // Целевая роль должна иметь ранг ниже ранга действующего лица: если ранг исключаемого >= ранга действующего — { field: 'targetUserId', reason: 'not_allowed' }.
  if (cause === 'removed_by_admin') {
    if (actorUserId === targetUserId) {
      return new ValidationError({ field: 'cause', reason: 'invalid_value' });
    }
    if (actor.role !== 'owner' && actor.role !== 'admin') {
      return new ValidationError({ field: 'actorUserId', reason: 'not_allowed' });
    }
    const actorRankRes = roleRank(actor.role, tenantRoleNames);
    const targetRankRes = roleRank(target.role, tenantRoleNames);
    if (!actorRankRes.ok) {
      return actorRankRes.error;
    }
    if (!targetRankRes.ok) {
      return targetRankRes.error;
    }
    if (targetRankRes.value >= actorRankRes.value) {
      return new ValidationError({ field: 'targetUserId', reason: 'not_allowed' });
    }
  }

  // Последнего участника исключить нельзя: если в списке ровно один участник — { field: 'members', reason: 'last_member' }.
  if (validMembers.length === 1) {
    return new ValidationError({ field: 'members', reason: 'last_member' });
  }

  // Владелец не может уйти сам, пока владеет организацией: причина left при роли исключаемого owner — { field: 'targetUserId', reason: 'owner_must_transfer' }.
  // Причина account_deleted обходит проверку совпадения действующего и исключаемого и разрешена при любой роли действующего, но владельца всё равно исключить нельзя: при роли исключаемого owner — { field: 'targetUserId', reason: 'owner_must_transfer' }.
  if (cause === 'left' || cause === 'account_deleted') {
    if (target.role === 'owner') {
      return new ValidationError({ field: 'targetUserId', reason: 'owner_must_transfer' });
    }
  }

  return null;
}

/**
 * Plans a member removal from an organization according to FND-CORE-43.
 */
export function planMembershipRemoval(
  input: {
    readonly members: unknown;
    readonly actorUserId: unknown;
    readonly targetUserId: unknown;
    readonly cause: unknown;
  },
  tenantRoleNames: readonly string[] = [],
): Result<MembershipRemoval, ValidationError> {
  const validatedResult = validateInput(input, tenantRoleNames);
  if (!validatedResult.ok) {
    return validatedResult;
  }

  const validated = validatedResult.value;
  const ruleError = checkRemovalRules(validated, tenantRoleNames);
  if (ruleError !== null) {
    return err(ruleError);
  }

  const { validMembers, targetUserId, cause } = validated;
  const remainingMembers: OrganizationMember[] = [];
  for (const m of validMembers) {
    if (m.userId !== targetUserId) {
      remainingMembers.push(
        Object.freeze({
          userId: m.userId,
          role: m.role,
          active: m.active,
          mfaEnabled: m.mfaEnabled,
        }),
      );
    }
  }

  const removal: MembershipRemoval = Object.freeze({
    members: Object.freeze(remainingMembers),
    removedUserId: targetUserId,
    cause,
    reassignedOwnerId: null,
  });

  return ok(removal);
}

/**
 * Checks whether a member can be removed from an organization according to FND-CORE-43.
 */
export function canRemoveMember(
  input: {
    readonly members: unknown;
    readonly actorUserId: unknown;
    readonly targetUserId: unknown;
    readonly cause: unknown;
  },
  tenantRoleNames: readonly string[] = [],
): Result<boolean, ValidationError> {
  const validatedResult = validateInput(input, tenantRoleNames);
  if (!validatedResult.ok) {
    return validatedResult;
  }

  const ruleError = checkRemovalRules(validatedResult.value, tenantRoleNames);
  if (ruleError !== null) {
    return ok(false);
  }

  return ok(true);
}
