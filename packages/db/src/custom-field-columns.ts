import { type Result, ok, err, ValidationError } from '@krona/core';
import { quoteIdentifier } from './quote-identifier.js';

export interface CustomFieldColumns {
  /** соответствие ключ поля -> имя колонки, по возрастанию ключа */
  readonly mapping: readonly { readonly key: string; readonly column: string }[];
  /** готовый белый список для build*Query: системные + кастом-колонки */
  readonly allowedColumns: readonly string[];
}

export const FIELD_KEY_REGEX = /^[a-z][a-z0-9_]{0,59}$/;

export function isValidFieldKey(key: unknown): key is string {
  return typeof key === 'string' && FIELD_KEY_REGEX.test(key);
}

export function buildCustomFieldColumns(
  systemColumns: unknown,
  fieldKeys: unknown,
): Result<CustomFieldColumns, ValidationError> {
  if (!Array.isArray(systemColumns)) {
    return err(new ValidationError({ field: 'systemColumns', reason: 'invalid_type' }));
  }

  if (!Array.isArray(fieldKeys)) {
    return err(new ValidationError({ field: 'fieldKeys', reason: 'invalid_type' }));
  }

  const systemSet = new Set<string>();
  const validatedSystemColumns: string[] = [];

  for (let i = 0; i < systemColumns.length; i++) {
    const col = systemColumns[i];
    const quoteRes = quoteIdentifier(col as string);
    if (!quoteRes.ok) {
      return quoteRes;
    }

    if (systemSet.has(col)) {
      return err(new ValidationError({ field: 'systemColumns', reason: 'duplicate_column' }));
    }

    systemSet.add(col);
    validatedSystemColumns.push(col);
  }

  const seenKeys = new Set<string>();
  const validKeys: string[] = [];

  for (let i = 0; i < fieldKeys.length; i++) {
    const rawKey = fieldKeys[i];
    if (!isValidFieldKey(rawKey)) {
      return err(new ValidationError({ field: 'fieldKeys', reason: 'invalid_key' }));
    }

    if (seenKeys.has(rawKey)) {
      return err(new ValidationError({ field: 'fieldKeys', reason: 'duplicate_key' }));
    }

    const colName = `cf_${rawKey}`;
    const quoteRes = quoteIdentifier(colName);
    if (!quoteRes.ok) {
      return quoteRes;
    }

    if (systemSet.has(colName)) {
      return err(new ValidationError({ field: 'fieldKeys', reason: 'column_conflict' }));
    }

    seenKeys.add(rawKey);
    validKeys.push(rawKey);
  }

  const sortedKeys = [...validKeys].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  const mapping = Object.freeze(
    sortedKeys.map((key) =>
      Object.freeze({
        key,
        column: `cf_${key}`,
      }),
    ),
  );

  const customColumns = sortedKeys.map((key) => `cf_${key}`);
  const allowedColumns = Object.freeze([...validatedSystemColumns, ...customColumns]);

  return ok(
    Object.freeze({
      mapping,
      allowedColumns,
    }),
  );
}
