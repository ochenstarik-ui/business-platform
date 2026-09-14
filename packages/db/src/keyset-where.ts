import { type Result, ValidationError } from '@krona/core';

export interface KeysetWhereOptions {
  /** Колонка ключа — обычно первичный ULID-ключ. */
  readonly column: string;
  /** 'after' — строки строго больше ключа; 'before' — строго меньше. */
  readonly direction: 'after' | 'before';
  readonly allowedColumns: readonly string[];
  /** Номер первого плейсхолдера, ≥ 1. */
  readonly placeholderStart: number;
}

export interface KeysetWhere {
  /** Например: "id" > $3 */
  readonly clause: string;
  /** Сколько плейсхолдеров занято (всегда 1). */
  readonly parameterCount: number;
}

export function buildKeysetWhere(_options: unknown): Result<KeysetWhere, ValidationError> {
  throw new Error('не реализовано');
}
