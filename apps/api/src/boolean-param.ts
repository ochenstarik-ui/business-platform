/**
 * FND-API-83: Куча А (заготовка вперёд задачи, удалять запрещено).
 * Разбор булева query-параметра (?active=true, ?includeArchived=0) с валидацией.
 * Задача плана: С-10 (Справочники и фильтрация по булевым полям), У-3/У-9 (Единый разбор параметров).
 */
import { err, ok, type Result, ValidationError } from '@krona/core';

export interface ParseBooleanParamOptions {
  readonly field?: string;
  readonly default?: boolean;
}

const TRUE_VALUES = new Set(['true', '1', 'yes', 'on']);
const FALSE_VALUES = new Set(['false', '0', 'no', 'off']);

export function parseBooleanParam(
  raw: string | string[] | undefined,
  opts?: ParseBooleanParamOptions,
): Result<boolean, ValidationError> {
  const field = opts?.field ?? 'param';

  let candidate: string | undefined;
  if (Array.isArray(raw)) {
    candidate = raw[0];
  } else if (typeof raw === 'string') {
    candidate = raw;
  } else {
    candidate = undefined;
  }

  if (candidate === undefined || candidate.trim() === '') {
    if (opts?.default !== undefined) {
      return ok(opts.default);
    }
    return err(new ValidationError({ field, reason: 'missing' }));
  }

  const normalized = candidate.trim().toLowerCase();

  if (TRUE_VALUES.has(normalized)) {
    return ok(true);
  }

  if (FALSE_VALUES.has(normalized)) {
    return ok(false);
  }

  return err(new ValidationError({ field, reason: 'invalid_boolean' }));
}
