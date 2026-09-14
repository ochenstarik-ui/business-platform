import { type Result, ValidationError } from '@krona/core';

export interface CountQuerySpec {
  readonly table: string; // 'schema.table' или 'table'
  readonly allowedColumns: readonly string[];
  /** ОБЯЗАТЕЛЬНО. Колонка арендатора. */
  readonly tenantColumn: string;
  /** ОБЯЗАТЕЛЬНО. Колонка отметки удаления. */
  readonly deletedAtColumn: string;
  /** По умолчанию false. true — вернуть и помеченные удалёнными. */
  readonly includeDeleted?: boolean;
  readonly whereEquals?: readonly string[];
}

/**
 * Builds a safe dynamic SELECT COUNT(*) SQL query from an entity specification.
 * Validates table identifier and whereEquals conditions against allowedColumns.
 */
export function buildCountQuery(_spec: unknown): Result<string, ValidationError> {
  throw new Error('не реализовано');
}


