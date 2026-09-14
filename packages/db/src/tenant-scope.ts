import { type Result, ValidationError } from '@krona/core';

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

export function buildTenantScope(_options: unknown): Result<TenantScope, ValidationError> {
  throw new Error('не реализовано');
}
