import { type Result, ok, err, ValidationError } from '@krona/core';
import { quoteIdentifier } from './quote-identifier.js';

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

export function buildKeysetWhere(options: unknown): Result<KeysetWhere, ValidationError> {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    return err(new ValidationError({ field: 'options', reason: 'invalid_type' }));
  }

  const opts = options as Record<string, unknown>;

  if (!Array.isArray(opts.allowedColumns) || opts.allowedColumns.length === 0) {
    return err(new ValidationError({ field: 'allowedColumns', reason: 'invalid_type' }));
  }

  for (let i = 0; i < opts.allowedColumns.length; i++) {
    if (typeof opts.allowedColumns[i] !== 'string') {
      return err(new ValidationError({ field: 'allowedColumns', reason: 'invalid_type' }));
    }
  }

  if (typeof opts.column !== 'string' || !opts.allowedColumns.includes(opts.column)) {
    return err(new ValidationError({ field: 'column', reason: 'column_not_allowed' }));
  }

  const quoteResult = quoteIdentifier(opts.column);
  if (!quoteResult.ok) {
    return quoteResult;
  }

  if (opts.direction !== 'after' && opts.direction !== 'before') {
    return err(new ValidationError({ field: 'direction', reason: 'invalid_value' }));
  }

  if (
    typeof opts.placeholderStart !== 'number' ||
    !Number.isSafeInteger(opts.placeholderStart) ||
    opts.placeholderStart < 1
  ) {
    return err(new ValidationError({ field: 'placeholderStart', reason: 'invalid_value' }));
  }

  const operator = opts.direction === 'after' ? '>' : '<';
  const clause = `${quoteResult.value} ${operator} $${opts.placeholderStart}`;

  return ok(
    Object.freeze({
      clause,
      parameterCount: 1,
    }),
  );
}
