/**
 * Organization ownership transfer lifecycle and rules.
 * FND-CORE-41
 */

import { ValidationError } from './errors.js';
import { err, ok, type Result } from './result.js';
import { type OrganizationRole, isOrganizationRole } from './role-assignment.js';

export const OWNERSHIP_TRANSFER_TTL_MS = 72 * 60 * 60 * 1000;

export type OrganizationMember = Readonly<{
  userId: string;
  role: OrganizationRole;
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

function isObj(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidOrganizationMember(value: unknown): value is OrganizationMember {
  if (!isObj(value)) return false;
  const { userId, role, active, mfaEnabled } = value;
  if (typeof userId !== 'string' || userId === '') return false;
  if (!isOrganizationRole(role)) return false;
  if (typeof active !== 'boolean') return false;
  if (typeof mfaEnabled !== 'boolean') return false;
  return true;
}

function isValidDate(value: unknown): value is Date {
  return (
    (value instanceof Date || Object.prototype.toString.call(value) === '[object Date]') &&
    !Number.isNaN((value as Date).getTime())
  );
}

function isValidOwnershipTransfer(value: unknown): value is OwnershipTransfer {
  if (!isObj(value)) return false;
  const { fromUserId, toUserId, requestedAt, confirmedAt, cancelledAt } = value;
  if (typeof fromUserId !== 'string' || fromUserId === '') return false;
  if (typeof toUserId !== 'string' || toUserId === '') return false;
  if (!isValidDate(requestedAt)) return false;
  if (confirmedAt !== null && !isValidDate(confirmedAt)) return false;
  if (cancelledAt !== null && !isValidDate(cancelledAt)) return false;
  return true;
}

/**
 * Creates an ownership transfer request according to FND-CORE-41.
 */
export function requestOwnershipTransfer(input: {
  readonly members: unknown;
  readonly fromUserId: unknown;
  readonly toUserId: unknown;
  readonly now: unknown;
}): Result<OwnershipTransfer, ValidationError> {
  if (!isObj(input)) {
    return err(new ValidationError({ field: 'members', reason: 'invalid_type' }));
  }

  // 1. members не массив — { field: 'members', reason: 'invalid_type' }
  if (!Array.isArray(input.members)) {
    return err(new ValidationError({ field: 'members', reason: 'invalid_type' }));
  }

  // 2. Любая запись неверной формы (нет непустого userId, роль вне четырёх значений, active или mfaEnabled не булевы) — { field: 'members', reason: 'invalid_type' }
  const validMembers: OrganizationMember[] = [];
  for (const m of input.members) {
    if (!isValidOrganizationMember(m)) {
      return err(new ValidationError({ field: 'members', reason: 'invalid_type' }));
    }
    validMembers.push(m);
  }

  const { fromUserId, toUserId, now } = input;

  // 3. fromUserId не непустая строка — { field: 'fromUserId', reason: 'invalid_type' }; то же для toUserId
  if (typeof fromUserId !== 'string' || fromUserId === '') {
    return err(new ValidationError({ field: 'fromUserId', reason: 'invalid_type' }));
  }
  if (typeof toUserId !== 'string' || toUserId === '') {
    return err(new ValidationError({ field: 'toUserId', reason: 'invalid_type' }));
  }

  // 4. now не Date либо Date с NaN — { field: 'now', reason: 'invalid_type' }
  if (!isValidDate(now)) {
    return err(new ValidationError({ field: 'now', reason: 'invalid_type' }));
  }

  // 5. Передача самому себе — { field: 'toUserId', reason: 'same_as_current' }
  if (fromUserId === toUserId) {
    return err(new ValidationError({ field: 'toUserId', reason: 'same_as_current' }));
  }

  // 6. Отправителя нет среди участников либо его роль не owner — { field: 'fromUserId', reason: 'not_owner' }
  const fromMember = validMembers.find((m) => m.userId === fromUserId);
  if (!fromMember || fromMember.role !== 'owner') {
    return err(new ValidationError({ field: 'fromUserId', reason: 'not_owner' }));
  }

  // 7. Получателя нет среди участников — { field: 'toUserId', reason: 'not_found' }
  const toMember = validMembers.find((m) => m.userId === toUserId);
  if (!toMember) {
    return err(new ValidationError({ field: 'toUserId', reason: 'not_found' }));
  }

  // 8. Получатель не активен — { field: 'toUserId', reason: 'inactive' }
  if (!toMember.active) {
    return err(new ValidationError({ field: 'toUserId', reason: 'inactive' }));
  }

  // 9. Роль получателя guest — { field: 'toUserId', reason: 'role_not_allowed' }
  if (toMember.role === 'guest') {
    return err(new ValidationError({ field: 'toUserId', reason: 'role_not_allowed' }));
  }

  // 10. У получателя не включён второй фактор — { field: 'toUserId', reason: 'mfa_required' }
  if (!toMember.mfaEnabled) {
    return err(new ValidationError({ field: 'toUserId', reason: 'mfa_required' }));
  }

  // Результат заморожен, confirmedAt и cancelledAt равны null, requestedAt равен now.
  const transfer: OwnershipTransfer = Object.freeze({
    fromUserId,
    toUserId,
    requestedAt: now,
    confirmedAt: null,
    cancelledAt: null,
  });

  return ok(transfer);
}

/**
 * Resolves state of an ownership transfer according to FND-CORE-41.
 */
export function resolveOwnershipTransferState(input: {
  readonly transfer: unknown;
  readonly now: unknown;
}): Result<OwnershipTransferState, ValidationError> {
  if (!isObj(input)) {
    return err(new ValidationError({ field: 'transfer', reason: 'invalid_type' }));
  }

  if (!isValidOwnershipTransfer(input.transfer)) {
    return err(new ValidationError({ field: 'transfer', reason: 'invalid_type' }));
  }

  if (!isValidDate(input.now)) {
    return err(new ValidationError({ field: 'now', reason: 'invalid_type' }));
  }

  const transfer = input.transfer;
  const now = input.now;

  // Приоритет строгий: cancelledAt не null — cancelled; иначе confirmedAt не null — confirmed;
  // иначе now не раньше requestedAt + OWNERSHIP_TRANSFER_TTL_MS — expired; иначе pending. Граница «не раньше».
  if (transfer.cancelledAt !== null) {
    return ok('cancelled');
  }

  if (transfer.confirmedAt !== null) {
    return ok('confirmed');
  }

  const expiresAtMs = transfer.requestedAt.getTime() + OWNERSHIP_TRANSFER_TTL_MS;
  if (now.getTime() >= expiresAtMs) {
    return ok('expired');
  }

  return ok('pending');
}

/**
 * Applies an ownership transfer to organization members according to FND-CORE-41.
 */
export function applyOwnershipTransfer(input: {
  readonly members: unknown;
  readonly transfer: unknown;
  readonly now: unknown;
}): Result<readonly OrganizationMember[], ValidationError> {
  if (!isObj(input)) {
    return err(new ValidationError({ field: 'members', reason: 'invalid_type' }));
  }

  // 1. members не массив — { field: 'members', reason: 'invalid_type' }
  if (!Array.isArray(input.members)) {
    return err(new ValidationError({ field: 'members', reason: 'invalid_type' }));
  }

  // 2. Любая запись неверной формы — { field: 'members', reason: 'invalid_type' }
  const validMembers: OrganizationMember[] = [];
  for (const m of input.members) {
    if (!isValidOrganizationMember(m)) {
      return err(new ValidationError({ field: 'members', reason: 'invalid_type' }));
    }
    validMembers.push(m);
  }

  if (!isValidOwnershipTransfer(input.transfer)) {
    return err(new ValidationError({ field: 'transfer', reason: 'invalid_type' }));
  }

  if (!isValidDate(input.now)) {
    return err(new ValidationError({ field: 'now', reason: 'invalid_type' }));
  }

  const transfer = input.transfer;
  const now = input.now;

  // Состояние не pending — ошибка с полем transfer и причиной, совпадающей с состоянием: cancelled, confirmed либо expired.
  const stateResult = resolveOwnershipTransferState({ transfer, now });
  if (!stateResult.ok) {
    return stateResult;
  }
  if (stateResult.value !== 'pending') {
    return err(new ValidationError({ field: 'transfer', reason: stateResult.value }));
  }

  // Проверки участников те же, что при выпуске; отправитель обязан по-прежнему быть владельцем, иначе { field: 'transfer', reason: 'not_owner' }.
  if (transfer.fromUserId === transfer.toUserId) {
    return err(new ValidationError({ field: 'toUserId', reason: 'same_as_current' }));
  }

  const fromMember = validMembers.find((m) => m.userId === transfer.fromUserId);
  if (!fromMember || fromMember.role !== 'owner') {
    return err(new ValidationError({ field: 'transfer', reason: 'not_owner' }));
  }

  const toMember = validMembers.find((m) => m.userId === transfer.toUserId);
  if (!toMember) {
    return err(new ValidationError({ field: 'toUserId', reason: 'not_found' }));
  }

  if (!toMember.active) {
    return err(new ValidationError({ field: 'toUserId', reason: 'inactive' }));
  }

  if (toMember.role === 'guest') {
    return err(new ValidationError({ field: 'toUserId', reason: 'role_not_allowed' }));
  }

  if (!toMember.mfaEnabled) {
    return err(new ValidationError({ field: 'toUserId', reason: 'mfa_required' }));
  }

  // Результат: новый замороженный список, где получатель стал owner, а прежний владелец — admin.
  // Остальные записи не меняются. Порядок записей сохраняется, исходный массив не изменяется.
  const updatedMembers: OrganizationMember[] = [];
  for (const m of validMembers) {
    if (m.userId === transfer.toUserId) {
      updatedMembers.push(
        Object.freeze({
          userId: m.userId,
          role: 'owner' as const,
          active: m.active,
          mfaEnabled: m.mfaEnabled,
        }),
      );
    } else if (m.userId === transfer.fromUserId) {
      updatedMembers.push(
        Object.freeze({
          userId: m.userId,
          role: 'admin' as const,
          active: m.active,
          mfaEnabled: m.mfaEnabled,
        }),
      );
    } else {
      updatedMembers.push(
        Object.freeze({
          userId: m.userId,
          role: m.role,
          active: m.active,
          mfaEnabled: m.mfaEnabled,
        }),
      );
    }
  }

  // Владелец в организации ровно один: если после применения владельцев оказалось бы больше одного,
  // это ошибка построения — проверь это явно и верни { field: 'members', reason: 'invalid_state' }.
  const ownerCount = updatedMembers.filter((m) => m.role === 'owner').length;
  if (ownerCount !== 1) {
    return err(new ValidationError({ field: 'members', reason: 'invalid_state' }));
  }

  return ok(Object.freeze(updatedMembers));
}
