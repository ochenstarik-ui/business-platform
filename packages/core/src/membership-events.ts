/**
 * Membership audit log events and descriptions.
 * FND-CORE-45
 */

import { createDomainEvent, type DomainEvent } from './events.js';
import { ValidationError } from './errors.js';
import { maskLoginEmail } from './mask-login-email.js';
import { type RemovalCause } from './membership-removal.js';
import { type OrganizationMember } from './ownership-transfer.js';
import { err, ok, type Result } from './result.js';
import { ORGANIZATION_ROLES } from './role-assignment.js';

export const MEMBERSHIP_EVENT_TYPES = Object.freeze({
  invited: 'membership.invited',
  accepted: 'membership.accepted',
  left: 'membership.left',
  removed: 'membership.removed',
  ownershipTransferred: 'membership.ownership_transferred',
  roleChanged: 'membership.role_changed',
} as const);

export type MembershipEventKind = keyof typeof MEMBERSHIP_EVENT_TYPES;
export type MembershipEventType = (typeof MEMBERSHIP_EVENT_TYPES)[MembershipEventKind];

export type MembershipRole = OrganizationMember['role'];

export type MembershipInvitedPayload = Readonly<{
  email: string;
  role: MembershipRole;
  invitedBy: string;
}>;

export type MembershipAcceptedPayload = Readonly<{
  userId: string;
  role: MembershipRole;
  inviteId: string;
}>;

export type MembershipLeftPayload = Readonly<{
  userId: string;
  previousRole: MembershipRole;
}>;

export type MembershipRemovedPayload = Readonly<{
  userId: string;
  previousRole: MembershipRole;
  removedBy: string;
  cause: RemovalCause;
}>;

export type MembershipOwnershipTransferredPayload = Readonly<{
  fromUserId: string;
  toUserId: string;
}>;

export type MembershipRoleChangedPayload = Readonly<{
  userId: string;
  fromRole: MembershipRole;
  toRole: MembershipRole;
}>;

export type MembershipEventPayloadByKind = {
  invited: MembershipInvitedPayload;
  accepted: MembershipAcceptedPayload;
  left: MembershipLeftPayload;
  removed: MembershipRemovedPayload;
  ownershipTransferred: MembershipOwnershipTransferredPayload;
  roleChanged: MembershipRoleChangedPayload;
};

const VALID_KINDS: ReadonlySet<string> = new Set<string>([
  'invited',
  'accepted',
  'left',
  'removed',
  'ownershipTransferred',
  'roleChanged',
]);

const MEMBERSHIP_EVENT_TYPE_VALUES: ReadonlySet<string> = new Set<string>(
  Object.values(MEMBERSHIP_EVENT_TYPES),
);

const KIND_BY_EVENT_TYPE: Readonly<Record<string, MembershipEventKind>> = Object.freeze({
  [MEMBERSHIP_EVENT_TYPES.invited]: 'invited',
  [MEMBERSHIP_EVENT_TYPES.accepted]: 'accepted',
  [MEMBERSHIP_EVENT_TYPES.left]: 'left',
  [MEMBERSHIP_EVENT_TYPES.removed]: 'removed',
  [MEMBERSHIP_EVENT_TYPES.ownershipTransferred]: 'ownershipTransferred',
  [MEMBERSHIP_EVENT_TYPES.roleChanged]: 'roleChanged',
});

const VALID_ROLES: ReadonlySet<string> = new Set<string>(ORGANIZATION_ROLES);

const VALID_REMOVAL_CAUSES: ReadonlySet<string> = new Set<string>([
  'left',
  'removed_by_admin',
  'account_deleted',
]);

const EXPECTED_PAYLOAD_KEYS: Readonly<Record<MembershipEventKind, readonly string[]>> = Object.freeze({
  invited: Object.freeze(['email', 'role', 'invitedBy']),
  accepted: Object.freeze(['userId', 'role', 'inviteId']),
  left: Object.freeze(['userId', 'previousRole']),
  removed: Object.freeze(['userId', 'previousRole', 'removedBy', 'cause']),
  ownershipTransferred: Object.freeze(['fromUserId', 'toUserId']),
  roleChanged: Object.freeze(['userId', 'fromRole', 'toRole']),
});

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function validatePayload<K extends MembershipEventKind>(
  kind: K,
  payload: unknown,
): Result<MembershipEventPayloadByKind[K], ValidationError> {
  // 2. payload not object or is array: { field: 'payload', reason: 'invalid_type' }
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return err(new ValidationError({ field: 'payload', reason: 'invalid_type' }));
  }

  const record = payload as Record<string, unknown>;
  const keys = Object.keys(record);
  const expected = EXPECTED_PAYLOAD_KEYS[kind];

  // 3. Payload doesn't match event kind: missing required field or extra field
  if (keys.length !== expected.length) {
    return err(new ValidationError({ field: 'payload', reason: 'invalid_value' }));
  }

  for (const key of expected) {
    if (!Object.prototype.hasOwnProperty.call(record, key)) {
      return err(new ValidationError({ field: 'payload', reason: 'invalid_value' }));
    }
    const val = record[key];
    if (!isNonEmptyString(val)) {
      return err(new ValidationError({ field: 'payload', reason: 'invalid_value' }));
    }
  }

  // 4. Roles and removal cause outside allowed values
  switch (kind) {
    case 'invited':
    case 'accepted': {
      if (!VALID_ROLES.has(record.role as string)) {
        return err(new ValidationError({ field: 'payload', reason: 'invalid_value' }));
      }
      break;
    }
    case 'left': {
      if (!VALID_ROLES.has(record.previousRole as string)) {
        return err(new ValidationError({ field: 'payload', reason: 'invalid_value' }));
      }
      break;
    }
    case 'removed': {
      if (!VALID_ROLES.has(record.previousRole as string)) {
        return err(new ValidationError({ field: 'payload', reason: 'invalid_value' }));
      }
      if (!VALID_REMOVAL_CAUSES.has(record.cause as string)) {
        return err(new ValidationError({ field: 'payload', reason: 'invalid_value' }));
      }
      break;
    }
    case 'roleChanged': {
      if (
        !VALID_ROLES.has(record.fromRole as string) ||
        !VALID_ROLES.has(record.toRole as string)
      ) {
        return err(new ValidationError({ field: 'payload', reason: 'invalid_value' }));
      }
      break;
    }
    case 'ownershipTransferred': {
      break;
    }
  }

  const frozen = Object.freeze({ ...record }) as unknown as MembershipEventPayloadByKind[K];
  return ok(frozen);
}

type CreateInput = Parameters<typeof createDomainEvent>[0];

export function buildMembershipEvent(input: {
  readonly kind: unknown;
  readonly payload: unknown;
  readonly tenantId: unknown;
  readonly actorId: unknown;
  readonly eventId: unknown;
  readonly occurredAt: unknown;
  readonly requestId: unknown;
  readonly causedByEventId?: unknown;
}): Result<DomainEvent, ValidationError> {
  // 1. kind not one of the 6 kinds: { field: 'kind', reason: 'invalid_value' }
  if (
    input === null ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    typeof input.kind !== 'string' ||
    !VALID_KINDS.has(input.kind)
  ) {
    return err(new ValidationError({ field: 'kind', reason: 'invalid_value' }));
  }

  const kind = input.kind as MembershipEventKind;

  // 2, 3, 4. payload validation (type, structure, roles/cause)
  const payloadResult = validatePayload(kind, input.payload);
  if (!payloadResult.ok) {
    return payloadResult;
  }

  const domainEventResult = createDomainEvent({
    id: input.eventId as CreateInput['id'],
    type: MEMBERSHIP_EVENT_TYPES[kind],
    tenantId: input.tenantId as CreateInput['tenantId'],
    actorId: input.actorId as CreateInput['actorId'],
    occurredAt: input.occurredAt as CreateInput['occurredAt'],
    requestId: input.requestId as CreateInput['requestId'],
    schemaVersion: 1,
    payload: payloadResult.value,
    ...(input.causedByEventId !== undefined
      ? { causedByEventId: input.causedByEventId as NonNullable<CreateInput['causedByEventId']> }
      : {}),
  });

  if (!domainEventResult.ok) {
    return domainEventResult;
  }

  return ok(Object.freeze(domainEventResult.value));
}

export function isMembershipEvent(value: unknown): boolean {
  try {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      return false;
    }
    const candidate = value as Record<string, unknown>;
    return (
      typeof candidate.type === 'string' &&
      MEMBERSHIP_EVENT_TYPE_VALUES.has(candidate.type)
    );
  } catch {
    return false;
  }
}

export function describeMembershipEvent(event: unknown): Result<string, ValidationError> {
  if (event === null || typeof event !== 'object' || Array.isArray(event)) {
    return err(new ValidationError({ field: 'event', reason: 'invalid_type' }));
  }

  if (!isMembershipEvent(event)) {
    return err(new ValidationError({ field: 'event', reason: 'invalid_value' }));
  }

  const eventObj = event as Record<string, unknown>;
  const eventType = eventObj.type as string;
  const kind = KIND_BY_EVENT_TYPE[eventType];
  if (!kind) {
    return err(new ValidationError({ field: 'event', reason: 'invalid_value' }));
  }

  const payloadResult = validatePayload(kind, eventObj.payload);
  if (!payloadResult.ok) {
    return payloadResult;
  }

  switch (kind) {
    case 'invited': {
      const p = payloadResult.value as MembershipInvitedPayload;
      const maskedEmailResult = maskLoginEmail(p.email);
      if (!maskedEmailResult.ok) {
        return maskedEmailResult;
      }
      return ok(
        `Пользователь ${p.invitedBy.slice(0, 8)} пригласил ${maskedEmailResult.value} с ролью ${p.role}`,
      );
    }
    case 'accepted': {
      const p = payloadResult.value as MembershipAcceptedPayload;
      return ok(
        `Пользователь ${p.userId.slice(0, 8)} принял приглашение ${p.inviteId.slice(0, 8)} с ролью ${p.role}`,
      );
    }
    case 'left': {
      const p = payloadResult.value as MembershipLeftPayload;
      return ok(
        `Пользователь ${p.userId.slice(0, 8)} покинул организацию (роль: ${p.previousRole})`,
      );
    }
    case 'removed': {
      const p = payloadResult.value as MembershipRemovedPayload;
      return ok(
        `Пользователь ${p.removedBy.slice(0, 8)} исключил ${p.userId.slice(0, 8)} (причина: ${p.cause}, роль: ${p.previousRole})`,
      );
    }
    case 'ownershipTransferred': {
      const p = payloadResult.value as MembershipOwnershipTransferredPayload;
      return ok(
        `Владение передано от ${p.fromUserId.slice(0, 8)} к ${p.toUserId.slice(0, 8)}`,
      );
    }
    case 'roleChanged': {
      const p = payloadResult.value as MembershipRoleChangedPayload;
      return ok(
        `Роль пользователя ${p.userId.slice(0, 8)} изменена с ${p.fromRole} на ${p.toRole}`,
      );
    }
  }
}
