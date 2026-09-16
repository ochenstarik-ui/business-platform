import { ValidationError } from './errors.js';
import type { Result } from './result.js';

export const OWNERSHIP_TRANSFER_TTL_MS = 72 * 60 * 60 * 1000;

export type OrganizationMember = Readonly<{
  userId: string;
  role: 'owner' | 'admin' | 'member' | 'guest';
  active: boolean;
  mfaEnabled: boolean;
}>;

export type OwnershipTransfer = Readonly<{
  fromUserId: string;
  toUserId: string;
  requestedAt: Date;
  confirmedAt: Date | null;
  cancelledAt: Date | null;
}>;

export type OwnershipTransferState = 'pending' | 'confirmed' | 'cancelled' | 'expired';

export function requestOwnershipTransfer(_input: {
  readonly members: unknown;
  readonly fromUserId: unknown;
  readonly toUserId: unknown;
  readonly now: unknown;
}): Result<OwnershipTransfer, ValidationError> {
  throw new Error('не реализовано');
}

export function resolveOwnershipTransferState(_input: {
  readonly transfer: unknown;
  readonly now: unknown;
}): Result<OwnershipTransferState, ValidationError> {
  throw new Error('не реализовано');
}

export function applyOwnershipTransfer(_input: {
  readonly members: unknown;
  readonly transfer: unknown;
  readonly now: unknown;
}): Result<readonly OrganizationMember[], ValidationError> {
  throw new Error('не реализовано');
}
