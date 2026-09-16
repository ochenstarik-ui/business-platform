import { ValidationError } from './errors.js';
import { type OrganizationMember } from './ownership-transfer.js';
import type { Result } from './result.js';

export type RemovalCause = 'left' | 'removed_by_admin' | 'account_deleted';

export type MembershipRemoval = Readonly<{
  members: readonly OrganizationMember[];
  removedUserId: string;
  cause: RemovalCause;
  reassignedOwnerId: string | null;
}>;

export function planMembershipRemoval(_input: {
  readonly members: unknown;
  readonly actorUserId: unknown;
  readonly targetUserId: unknown;
  readonly cause: unknown;
}): Result<MembershipRemoval, ValidationError> {
  throw new Error('не реализовано');
}

export function canRemoveMember(_input: {
  readonly members: unknown;
  readonly actorUserId: unknown;
  readonly targetUserId: unknown;
  readonly cause: unknown;
}): Result<boolean, ValidationError> {
  throw new Error('не реализовано');
}
