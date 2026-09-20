import { ValidationError, type Result } from '@krona/core';

/**
 * Разбор ответа базы данных: ожидается объект с полем `rows`, содержащим массив строк.
 * Любая другая форма (голый массив, отсутствие rows, null и т.п.) — отказ.
 */
export function parseQueryRows<Row extends Record<string, unknown> = Record<string, unknown>>(
  result: unknown,
): Result<readonly Row[], ValidationError> {
  void result;
  throw new Error('не реализовано');
}
