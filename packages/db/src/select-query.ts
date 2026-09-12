import { type Result, ValidationError } from '@krona/core';
import { quoteIdentifier as _quoteIdentifier } from './quote-identifier.js';
import { quoteQualifiedIdentifier as _quoteQualifiedIdentifier } from './quote-qualified.js';
import { buildWhereEquals as _buildWhereEquals } from './where-equals.js';
import { buildOrderByClause as _buildOrderByClause, type SortSpec } from './order-by.js';
import { buildLimitOffsetClause as _buildLimitOffsetClause } from './limit-offset.js';

export interface SelectQuerySpec {
  readonly table: string; // 'schema.table' или 'table'
  readonly columns: readonly string[]; // выбираемые поля (подмножество allowed)
  readonly allowedColumns: readonly string[];
  readonly whereEquals?: readonly string[];
  readonly orderBy?: readonly SortSpec[];
  readonly limit?: number;
  readonly offset?: number;
}

export function buildSelectQuery(_spec: SelectQuerySpec): Result<string, ValidationError> {
  throw new Error('не реализовано');
}
