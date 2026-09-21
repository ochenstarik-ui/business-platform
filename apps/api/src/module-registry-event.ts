/**
 * FND-API-83: Куча А (заготовка вперёд задачи, удалять запрещено).
 * Формирование outbox-событий реестра модулей (module.state_changed.v1) с ключом идемпотентности.
 * Задача плана: С-4 / С-7 / С-13 / Раздел 5 (Жизненный цикл и доставка событий модулей).
 */
import { createHash } from 'node:crypto';
import { err, ok, type Result, ValidationError } from '@krona/core';
import { type ModuleState } from './module-lifecycle.js';
import { MODULE_ID_RE } from './module-permissions.js';

export interface ModuleRegistryEvent {
  /** 'module.state_changed.v1' */
  readonly type: string;
  readonly moduleId: string;
  readonly from: ModuleState;
  readonly to: ModuleState;
  /** Момент перехода, передаётся вызывающим. */
  readonly occurredAt: string;
  /** Детерминированный ключ идемпотентности для потребителя. */
  readonly idempotencyKey: string;
}

export interface ModuleRegistryEventInput {
  readonly moduleId: string;
  readonly from: ModuleState;
  readonly to: ModuleState;
  readonly occurredAt: string;
}


const ISO_UTC_DATETIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{3}))?Z$/;

const VALID_STATES: ReadonlySet<string> = new Set<ModuleState>([
  'installed',
  'enabled',
  'disabled',
  'failed',
]);

function isValidUtcDateTime(isoString: string): boolean {
  const match = ISO_UTC_DATETIME_RE.exec(isoString);
  if (!match) {
    return false;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);

  if (year < 1 || year > 9999) {
    return false;
  }
  if (month < 1 || month > 12) {
    return false;
  }
  if (hour < 0 || hour > 23) {
    return false;
  }
  if (minute < 0 || minute > 59) {
    return false;
  }
  if (second < 0 || second > 59) {
    return false;
  }

  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const daysInMonth = [31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const maxDays = daysInMonth[month - 1];
  if (maxDays === undefined || day < 1 || day > maxDays) {
    return false;
  }

  return true;
}

function computeIdempotencyKey(
  moduleId: string,
  from: ModuleState,
  to: ModuleState,
  occurredAt: string,
): string {
  return createHash('sha256')
    .update(`${moduleId}:${from}:${to}:${occurredAt}`, 'utf8')
    .digest('hex');
}

function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}

export function buildModuleRegistryEvent(
  input: unknown,
): Result<ModuleRegistryEvent, ValidationError> {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return err(new ValidationError(Object.freeze({ field: 'input', reason: 'invalid_type' })));
  }

  const candidate = input as Record<string, unknown>;

  if (!hasOwn(candidate, 'moduleId')) {
    return err(new ValidationError(Object.freeze({ field: 'moduleId', reason: 'invalid_id' })));
  }
  const rawModuleId = candidate.moduleId;
  if (typeof rawModuleId !== 'string' || !MODULE_ID_RE.test(rawModuleId)) {
    return err(new ValidationError(Object.freeze({ field: 'moduleId', reason: 'invalid_id' })));
  }

  if (!hasOwn(candidate, 'from')) {
    return err(new ValidationError(Object.freeze({ field: 'from', reason: 'invalid_state' })));
  }
  const rawFrom = candidate.from;
  if (typeof rawFrom !== 'string' || !VALID_STATES.has(rawFrom)) {
    return err(new ValidationError(Object.freeze({ field: 'from', reason: 'invalid_state' })));
  }

  if (!hasOwn(candidate, 'to')) {
    return err(new ValidationError(Object.freeze({ field: 'to', reason: 'invalid_state' })));
  }
  const rawTo = candidate.to;
  if (typeof rawTo !== 'string' || !VALID_STATES.has(rawTo)) {
    return err(new ValidationError(Object.freeze({ field: 'to', reason: 'invalid_state' })));
  }

  if (rawFrom === rawTo) {
    return err(new ValidationError(Object.freeze({ field: 'to', reason: 'no_transition' })));
  }

  if (!hasOwn(candidate, 'occurredAt')) {
    return err(new ValidationError(Object.freeze({ field: 'occurredAt', reason: 'invalid_datetime' })));
  }
  const rawOccurredAt = candidate.occurredAt;
  if (typeof rawOccurredAt !== 'string' || !isValidUtcDateTime(rawOccurredAt)) {
    return err(new ValidationError(Object.freeze({ field: 'occurredAt', reason: 'invalid_datetime' })));
  }

  const fromState = rawFrom as ModuleState;
  const toState = rawTo as ModuleState;
  const idempotencyKey = computeIdempotencyKey(rawModuleId, fromState, toState, rawOccurredAt);

  return ok(
    Object.freeze({
      type: 'module.state_changed.v1',
      moduleId: rawModuleId,
      from: fromState,
      to: toState,
      occurredAt: rawOccurredAt,
      idempotencyKey,
    }),
  );
}
