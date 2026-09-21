/**
 * FND-API-83: Куча А (заготовка вперёд задачи, удалять запрещено).
 * Разбор sparse fieldset (?fields=id,name) с валидацией по allowlist.
 * Задача плана: С-9 / С-10 / С-11 (Проекции полей в ответах списков сущностей).
 */
import { err, ok, type Result, ValidationError } from '@krona/core';

export function parseFields(
  raw: string | undefined,
  allowed: readonly string[],
): Result<string[], ValidationError> {
  if (!allowed || allowed.length === 0) {
    return err(new ValidationError({ field: 'fields', reason: 'empty_allowed' }));
  }

  if (typeof raw !== 'string' || raw.trim() === '') {
    return ok([]);
  }

  const allowedSet = new Set(allowed);
  const seen = new Set<string>();
  const fields: string[] = [];

  for (const part of raw.split(',')) {
    const field = part.trim();
    if (!field) {
      continue;
    }

    if (!allowedSet.has(field)) {
      return err(new ValidationError({ field: 'fields', reason: 'field_not_allowed' }));
    }

    if (!seen.has(field)) {
      seen.add(field);
      fields.push(field);
    }
  }

  return ok(fields);
}
