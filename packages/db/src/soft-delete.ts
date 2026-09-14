import { type Result, ValidationError } from '@krona/core';

export interface SoftDeleteSpec {
  readonly table: string;
  readonly allowedColumns: readonly string[];
  /** ОБЯЗАТЕЛЬНО. */
  readonly tenantColumn: string;
  /** Колонка отметки удаления, обычно 'deleted_at'. ОБЯЗАТЕЛЬНО. */
  readonly deletedAtColumn: string;
  /** ОБЯЗАТЕЛЬНО и непусто — как у жёсткого удаления. */
  readonly whereEquals: readonly string[];
  readonly returning?: readonly string[];
}

export interface SoftDelete {
  readonly sql: string;
  /** Порядок: отметка времени, затем арендатор, затем условия. */
  readonly parameterOrder: readonly string[];
}

export function buildSoftDeleteQuery(_spec: unknown): Result<SoftDelete, ValidationError> {
  throw new Error('не реализовано');
}
