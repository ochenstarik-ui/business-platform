/**
 * Organization membership invitation workflow.
 * FND-CORE-40
 */

import { Buffer } from 'node:buffer';
import { timingSafeEqual } from 'node:crypto';

import { ValidationError } from './errors.js';
import { normalizeLoginEmail } from './login-email.js';
import { err, isErr, isOk, ok, type Result } from './result.js';
import { type OrganizationRole, isOrganizationRole, roleRank } from './role-assignment.js';

export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const INVITE_MAX_PENDING_PER_EMAIL = 3;

export type InviteRole = OrganizationRole;

export type InviteRecord = Readonly<{
  id: string;
  email: string;
  role: InviteRole;
  secretHash: string;
  issuedAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
}>;

export type InviteState = 'pending' | 'accepted' | 'revoked' | 'expired';

const SECRET_HASH_REGEX = /^[0-9a-f]{64}$/;

function isValidDate(value: unknown): value is Date {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

function isValidInviteRecord(record: unknown): record is InviteRecord {
  if (record === null || typeof record !== 'object' || Array.isArray(record)) {
    return false;
  }

  const r = record as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    typeof r.email === 'string' &&
    isOrganizationRole(r.role) &&
    typeof r.secretHash === 'string' &&
    isValidDate(r.issuedAt) &&
    (r.acceptedAt === null || isValidDate(r.acceptedAt)) &&
    (r.revokedAt === null || isValidDate(r.revokedAt))
  );
}

/**
 * Issues a new organization membership invitation.
 * Validates email, role, secret hash, and checks pending invitation limits.
 */
export function issueInvite(input: {
  readonly email: unknown;
  readonly role: unknown;
  readonly secretHash: unknown;
  readonly now: unknown;
  readonly existing: unknown;
}): Result<InviteRecord, ValidationError> {
  // 1. email через normalizeLoginEmail
  const emailResult = normalizeLoginEmail(input.email);
  if (isErr(emailResult)) {
    return err(new ValidationError({ ...emailResult.error.details, field: 'email' }));
  }

  // 2. role одно из четырёх допустимых значений
  if (!isOrganizationRole(input.role)) {
    return err(new ValidationError({ field: 'role', reason: 'invalid_value' }));
  }

  // 3. role не должно быть 'owner'
  if (input.role === 'owner') {
    return err(new ValidationError({ field: 'role', reason: 'not_allowed' }));
  }

  // 4. secretHash - ровно 64 символа [0-9a-f]
  if (typeof input.secretHash !== 'string' || !SECRET_HASH_REGEX.test(input.secretHash)) {
    return err(new ValidationError({ field: 'secretHash', reason: 'invalid_type' }));
  }

  // 5. now - Date без NaN
  if (!isValidDate(input.now)) {
    return err(new ValidationError({ field: 'now', reason: 'invalid_type' }));
  }

  // 6. existing - массив записей
  if (!Array.isArray(input.existing)) {
    return err(new ValidationError({ field: 'existing', reason: 'invalid_type' }));
  }

  for (let i = 0; i < input.existing.length; i += 1) {
    if (!isValidInviteRecord(input.existing[i])) {
      return err(new ValidationError({ field: 'existing', reason: 'invalid_type' }));
    }
  }

  // 7. Проверяем количество pending приглашений на нормализованный адрес
  const normalizedEmail = emailResult.value;
  let pendingCount = 0;

  for (let i = 0; i < input.existing.length; i += 1) {
    const record = input.existing[i] as InviteRecord;
    if (record.email === normalizedEmail) {
      const state = resolveInviteState({ invite: record, now: input.now });
      if (!isErr(state) && state.value === 'pending') {
        pendingCount += 1;
      }
    }
  }

  if (pendingCount >= INVITE_MAX_PENDING_PER_EMAIL) {
    return err(new ValidationError({ field: 'email', reason: 'too_many_pending' }));
  }

  const invite: InviteRecord = Object.freeze({
    id: '',
    email: normalizedEmail,
    role: input.role as InviteRole,
    secretHash: input.secretHash,
    issuedAt: input.now,
    acceptedAt: null,
    revokedAt: null,
  });

  return ok(invite);
}

/**
 * Resolves the current state of an invitation: pending, accepted, revoked, or expired.
 * Checks in strict priority order: revoked -> accepted -> expired -> pending.
 */
export function resolveInviteState(input: {
  readonly invite: unknown;
  readonly now: unknown;
}): Result<InviteState, ValidationError> {
  // Валидируем invite
  if (!isValidInviteRecord(input.invite)) {
    return err(new ValidationError({ field: 'invite', reason: 'invalid_type' }));
  }

  // Валидируем now
  if (!isValidDate(input.now)) {
    return err(new ValidationError({ field: 'now', reason: 'invalid_type' }));
  }

  const invite = input.invite;

  // 1. revokedAt не null -> revoked
  if (invite.revokedAt !== null) {
    return ok('revoked');
  }

  // 2. acceptedAt не null -> accepted
  if (invite.acceptedAt !== null) {
    return ok('accepted');
  }

  // 3. Проверяем истечение срока
  const expiresAtMs = invite.issuedAt.getTime() + INVITE_TTL_MS;
  if (input.now.getTime() >= expiresAtMs) {
    return ok('expired');
  }

  // 4. иначе pending
  return ok('pending');
}

/**
 * Accepts an invitation after verification of secret and email match.
 * Performs constant-time comparison of secret hash to prevent timing attacks.
 */
export function acceptInvite(input: {
  readonly invite: unknown;
  readonly secretHash: unknown;
  readonly email: unknown;
  readonly now: unknown;
}): Result<InviteRecord, ValidationError> {
  // Валидируем invite
  if (!isValidInviteRecord(input.invite)) {
    return err(new ValidationError({ field: 'invite', reason: 'invalid_type' }));
  }

  // Валидируем now
  if (!isValidDate(input.now)) {
    return err(new ValidationError({ field: 'now', reason: 'invalid_type' }));
  }

  const invite = input.invite;

  // Получаем состояние
  const stateResult = resolveInviteState({ invite, now: input.now });
  if (isErr(stateResult)) {
    return stateResult;
  }

  // Проверяем состояние
  if (stateResult.value === 'revoked') {
    return err(new ValidationError({ field: 'invite', reason: 'revoked' }));
  }

  if (stateResult.value === 'accepted') {
    return err(new ValidationError({ field: 'invite', reason: 'already_accepted' }));
  }

  if (stateResult.value === 'expired') {
    return err(new ValidationError({ field: 'invite', reason: 'expired' }));
  }

  // Нормализуем переданный адрес
  const emailResult = normalizeLoginEmail(input.email);
  if (isErr(emailResult)) {
    return err(new ValidationError({ field: 'email', reason: 'mismatch' }));
  }

  // Проверяем совпадение адреса
  if (emailResult.value !== invite.email) {
    return err(new ValidationError({ field: 'email', reason: 'mismatch' }));
  }

  // Проверяем secretHash с постоянным сравнением по времени
  const isString = typeof input.secretHash === 'string';
  const presentedStr =
    isString && input.secretHash.length === 64 ? input.secretHash : '0'.repeat(64);
  const storedStr = invite.secretHash.length === 64 ? invite.secretHash : '1'.repeat(64);

  const presentedBuf = Buffer.from(presentedStr, 'utf8');
  const storedBuf = Buffer.from(storedStr, 'utf8');

  const match = timingSafeEqual(presentedBuf, storedBuf);

  if (!isString || input.secretHash.length !== 64 || !match) {
    return err(new ValidationError({ field: 'secretHash', reason: 'mismatch' }));
  }

  // Создаём новую запись с acceptedAt
  const acceptedInvite: InviteRecord = Object.freeze({
    id: invite.id,
    email: invite.email,
    role: invite.role,
    secretHash: invite.secretHash,
    issuedAt: invite.issuedAt,
    acceptedAt: input.now,
    revokedAt: invite.revokedAt,
  });

  return ok(acceptedInvite);
}

/**
 * Revokes an existing invitation.
 * FND-CORE-63
 */
export function revokeInvite(input: {
  readonly invite: unknown;
  readonly actorRole: unknown;
  readonly now: unknown;
}): Result<InviteRecord, ValidationError> {
  const stateResult = resolveInviteState({
    invite: input?.invite,
    now: input?.now,
  });
  if (isErr(stateResult)) {
    return stateResult;
  }

  if (!isOrganizationRole(input?.actorRole)) {
    return err(new ValidationError({ field: 'actorRole', reason: 'invalid_role' }));
  }

  const actorRank = roleRank(input.actorRole);
  const adminRank = roleRank('admin');
  if (isOk(actorRank) && isOk(adminRank) && actorRank.value < adminRank.value) {
    return err(new ValidationError({ field: 'actorRole', reason: 'not_allowed' }));
  }

  if (stateResult.value === 'accepted') {
    return err(new ValidationError({ field: 'invite', reason: 'already_accepted' }));
  }

  if (stateResult.value === 'revoked') {
    return err(new ValidationError({ field: 'invite', reason: 'already_revoked' }));
  }

  const invite = input.invite as InviteRecord;
  const now = input.now as Date;

  if (now.getTime() < invite.issuedAt.getTime()) {
    return err(new ValidationError({ field: 'now', reason: 'invalid_value' }));
  }

  const revokedInvite: InviteRecord = Object.freeze({
    id: invite.id,
    email: invite.email,
    role: invite.role,
    secretHash: invite.secretHash,
    issuedAt: invite.issuedAt,
    acceptedAt: invite.acceptedAt,
    revokedAt: now,
  });

  return ok(revokedInvite);
}


