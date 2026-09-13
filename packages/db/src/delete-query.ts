import { type Result, ValidationError } from '@krona/core';

export interface DeleteQuerySpec {
  readonly table: string; // 'schema.table' или 'table'
  readonly whereEquals: readonly string[]; // непустой!
  readonly allowedColumns: readonly string[];
  readonly returning?: readonly string[];
}

export interface BuiltDeleteQuery {
  readonly sql: string;
  readonly parameterOrder: readonly string[];
}

export function buildDeleteQuery(spec: unknown): Result<BuiltDeleteQuery, ValidationError> {
  void spec;
  throw new Error('не реализовано');
}
