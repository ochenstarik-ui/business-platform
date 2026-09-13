import { type Result, ValidationError } from '@krona/core';

export interface CustomFieldColumns {
  /** соответствие ключ поля -> имя колонки, по возрастанию ключа */
  readonly mapping: readonly { readonly key: string; readonly column: string }[];
  /** готовый белый список для build*Query: системные + кастом-колонки */
  readonly allowedColumns: readonly string[];
}

export function buildCustomFieldColumns(
  systemColumns: unknown,
  fieldKeys: unknown,
): Result<CustomFieldColumns, ValidationError> {
  void systemColumns;
  void fieldKeys;
  throw new Error('не реализовано');
}
