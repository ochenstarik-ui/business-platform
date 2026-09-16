/**
 * Membership audit log events and descriptions.
 * FND-CORE-45
 */

import { type DomainEvent } from './events.js';
import { type ValidationError } from './errors.js';
import { type RemovalCause } from './membership-removal.js';
import { type OrganizationMember } from './ownership-transfer.js';
import { type Result } from './result.js';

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
  void input;
  throw new Error('не реализовано');
}

export function isMembershipEvent(value: unknown): boolean {
  void value;
  throw new Error('не реализовано');
}

export function describeMembershipEvent(event: unknown): Result<string, ValidationError> {
  void event;
  throw new Error('не реализовано');
}
