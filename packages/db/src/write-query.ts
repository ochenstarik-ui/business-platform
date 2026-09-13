import { type Result, ValidationError } from '@krona/core';

export interface InsertQuerySpec {
  readonly table: string; // 'schema.table' или 'table'
  readonly columns: readonly string[]; // куда пишем
  readonly allowedColumns: readonly string[]; // белый список
  readonly returning?: readonly string[]; // что вернуть (тоже из белого списка)
}

export interface UpdateQuerySpec {
  readonly table: string;
  readonly columns: readonly string[]; // что обновляем
  readonly whereEquals: readonly string[]; // по каким полям ищем (непустой!)
  readonly allowedColumns: readonly string[];
  readonly returning?: readonly string[];
}

export interface BuiltQuery {
  readonly sql: string;
  /** порядок параметров: имена колонок в том порядке, в каком вызывающий должен передать значения */
  readonly parameterOrder: readonly string[];
}

export function buildInsertQuery(_spec: unknown): Result<BuiltQuery, ValidationError> {
  throw new Error('не реализовано');
}

export function buildUpdateQuery(_spec: unknown): Result<BuiltQuery, ValidationError> {
  throw new Error('не реализовано');
}
