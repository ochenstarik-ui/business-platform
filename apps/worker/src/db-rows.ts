import { ValidationError, err, ok, type Result } from '@krona/core';

/**
 * Разбор ответа базы данных: ожидается объект с полем `rows`, содержащим массив строк.
 * Любая другая форма (голый массив, отсутствие rows, null и т.п.) — отказ.
 */
export function parseQueryRows<Row extends Record<string, unknown> = Record<string, unknown>>(
  result: unknown,
): Result<readonly Row[], ValidationError> {
  if (
    result === null ||
    typeof result !== 'object' ||
    Array.isArray(result) ||
    !('rows' in result) ||
    !Array.isArray((result as { rows?: unknown }).rows)
  ) {
    return err(new ValidationError({ field: 'rows', reason: 'invalid_query_result' }));
  }

  return ok((result as { rows: readonly Row[] }).rows);
}
