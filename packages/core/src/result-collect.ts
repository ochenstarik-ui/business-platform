/**
 * Result collection and partitioning utilities.
 */

import { ok, type Result } from './result.js';

/**
 * Собирает массив Result в Result массива: первая ошибка — короткое замыкание.
 * Если все элементы ok, возвращает ok со значениями в исходном порядке.
 * Если встретился err, возвращает первый err без дальнейшей обработки.
 * Пустой массив возвращает ok([]).
 */
export function collectResults<T, E>(results: readonly Result<T, E>[]): Result<T[], E> {
  const values: T[] = [];
  for (const r of results) {
    if (!r.ok) {
      return r;
    }
    values.push(r.value);
  }
  return ok(values);
}

/**
 * Разделяет на успехи и ошибки (без короткого замыкания).
 * Сохраняет относительный порядок успешных значений и ошибок.
 * Пустой массив возвращает { values: [], errors: [] }.
 */
export function partitionResults<T, E>(
  results: readonly Result<T, E>[],
): { values: T[]; errors: E[] } {
  const values: T[] = [];
  const errors: E[] = [];
  for (const r of results) {
    if (r.ok) {
      values.push(r.value);
    } else {
      errors.push(r.error);
    }
  }
  return { values, errors };
}
