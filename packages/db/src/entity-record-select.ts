import { type Result, type ValidationError } from '@krona/core';
import { type SortSpec } from './order-by.js';

export type EntityRecordComparisonOperator =
  | 'eq'
  | 'neq'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | '='
  | '!='
  | '<>'
  | '>'
  | '>='
  | '<'
  | '<=';

export interface EntityRecordFilter {
  readonly key?: string;
  readonly field?: string;
  readonly fieldKey?: string;
  readonly op?: EntityRecordComparisonOperator | string;
  readonly operator?: EntityRecordComparisonOperator | string;
  readonly action?: EntityRecordComparisonOperator | string;
  readonly value?: unknown;
}

export interface EntityRecordSelectSpec {
  readonly entityTypeId: string;
  readonly tenantId: string;
  readonly systemColumns: readonly string[];
  readonly customFieldKeys: readonly string[];
  readonly filters?: readonly EntityRecordFilter[];
  readonly limit?: number;
  readonly offset?: number;
  readonly after?: boolean;
  readonly orderBy?: readonly SortSpec[];
  readonly uniqueKey?: string;
  readonly nonNullColumns?: readonly string[];
  readonly includeDeleted?: boolean;
  readonly allowedColumns?: readonly string[];
  readonly allowedSystemColumns?: readonly string[];
  readonly cursorValues?: readonly unknown[];
}

export interface EntityRecordSelect {
  readonly sql: string;
  readonly values: readonly unknown[];
}

export function buildEntityRecordSelect(
  _spec: unknown,
): Result<EntityRecordSelect, ValidationError> {
  throw new Error('не реализовано');
}
