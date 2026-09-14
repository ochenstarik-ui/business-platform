import { type Result, ValidationError } from '@krona/core';

export interface CountQuerySpec {
  readonly table: string; // 'schema.table' или 'table'
  readonly allowedColumns: readonly string[];
  readonly whereEquals?: readonly string[];
}

export function buildCountQuery(_spec: unknown): Result<string, ValidationError> {
  throw new Error('не реализовано');
}
