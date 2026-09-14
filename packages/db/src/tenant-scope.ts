import { type Result, ok, err, ValidationError } from '@krona/core';
import { quoteIdentifier } from './quote-identifier.js';

export interface TenantScopeOptions {
  /** Имя колонки арендатора, обычно 'tenant_id'. */
  readonly column: string;
  readonly allowedColumns: readonly string[];
  /** Номер плейсхолдера для значения арендатора, ≥ 1. */
  readonly placeholderStart: number;
}

export interface TenantScope {
  /** Например: "tenant_id" = $1 */
  readonly clause: string;
  /** Всегда 1. */
  readonly parameterCount: number;
}

export function buildTenantScope(options: unknown): Result<TenantScope, ValidationError> {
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

  if (
    typeof opts.placeholderStart !== 'number' ||
    !Number.isSafeInteger(opts.placeholderStart) ||
    opts.placeholderStart < 1
  ) {
    return err(new ValidationError({ field: 'placeholderStart', reason: 'invalid_value' }));
  }

  const clause = `${quoteResult.value} = $${opts.placeholderStart}`;

  return ok(
    Object.freeze({
      clause,
      parameterCount: 1,
    }),
  );
}
