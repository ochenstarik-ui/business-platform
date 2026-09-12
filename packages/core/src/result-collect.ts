/**
 * Result collection and partitioning utilities.
 */

import { type Result } from './result.js';

/**
 * Собирает массив Result в Result массива: первая ошибка — короткое замыкание.
 */
export function collectResults<T, E>(_results: readonly Result<T, E>[]): Result<T[], E> {
  throw new Error('не реализовано');
}

/**
 * Разделяет на успехи и ошибки (без короткого замыкания).
 */
export function partitionResults<T, E>(
  _results: readonly Result<T, E>[],
): { values: T[]; errors: E[] } {
  throw new Error('не реализовано');
}
