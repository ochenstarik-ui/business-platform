import { type Result, ok, err, ValidationError } from '@krona/core';
import { type SortSpec } from './order-by.js';
import { buildCustomFieldColumns } from './custom-field-columns.js';
import { buildJsonbFieldWhere } from './jsonb-field-where.js';
import { buildScopedSelectQuery } from './scoped-select.js';

export const ENTITY_RECORDS_SYSTEM_COLUMNS = Object.freeze([
  'id',
  'tenant_id',
  'entity_type_id',
  'fields',
  'owner_id',
  'created_at',
  'updated_at',
  'deleted_at',
] as const);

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

export const ENTITY_RECORD_OPERATORS: Readonly<Record<string, string>> = Object.freeze({
  eq: '=',
  '=': '=',
  neq: '!=',
  '!=': '!=',
  '<>': '!=',
  gt: '>',
  '>': '>',
  gte: '>=',
  '>=': '>=',
  lt: '<',
  '<': '<',
  lte: '<=',
  '<=': '<=',
});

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
  spec: unknown,
): Result<EntityRecordSelect, ValidationError> {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }

  const s = spec as Record<string, unknown>;

  const tenantId = Object.hasOwn(s, 'tenantId') ? s.tenantId : undefined;
  if (typeof tenantId !== 'string' || tenantId.length === 0 || tenantId !== tenantId.trim()) {
    return err(new ValidationError({ field: 'tenantId', reason: 'invalid_type' }));
  }

  const entityTypeId = Object.hasOwn(s, 'entityTypeId') ? s.entityTypeId : undefined;
  if (
    typeof entityTypeId !== 'string' ||
    entityTypeId.length === 0 ||
    entityTypeId !== entityTypeId.trim()
  ) {
    return err(new ValidationError({ field: 'entityTypeId', reason: 'invalid_type' }));
  }

  const rawSystemCols = Object.hasOwn(s, 'systemColumns')
    ? s.systemColumns
    : (Object.hasOwn(s, 'columns') ? s.columns : undefined);

  const rawFieldKeys = Object.hasOwn(s, 'customFieldKeys')
    ? s.customFieldKeys
    : (Object.hasOwn(s, 'fieldKeys') ? s.fieldKeys : undefined);

  const customColsRes = buildCustomFieldColumns(rawSystemCols, rawFieldKeys);
  if (!customColsRes.ok) {
    return customColsRes;
  }

  const allowedCustomFieldKeys = new Set(customColsRes.value.mapping.map((m) => m.key));

  type NormalizedFilter = {
    readonly key: string;
    readonly sqlOp: string;
    readonly value: unknown;
  };

  const normalizedFilters: NormalizedFilter[] = [];

  if (Object.hasOwn(s, 'filters') && s.filters !== undefined) {
    const rawFilters = s.filters;
    if (!Array.isArray(rawFilters)) {
      return err(new ValidationError({ field: 'filters', reason: 'invalid_type' }));
    }

    for (let i = 0; i < rawFilters.length; i++) {
      const f = rawFilters[i];
      if (!f || typeof f !== 'object' || Array.isArray(f)) {
        return err(new ValidationError({ field: 'filters', reason: 'invalid_type' }));
      }

      const fRecord = f as Record<string, unknown>;

      const rawKey = Object.hasOwn(fRecord, 'key')
        ? fRecord.key
        : (Object.hasOwn(fRecord, 'field')
            ? fRecord.field
            : (Object.hasOwn(fRecord, 'fieldKey') ? fRecord.fieldKey : undefined));

      if (typeof rawKey !== 'string' || !allowedCustomFieldKeys.has(rawKey)) {
        return err(new ValidationError({ field: 'filters', reason: 'field_not_allowed' }));
      }

      const rawOp = Object.hasOwn(fRecord, 'operator')
        ? fRecord.operator
        : (Object.hasOwn(fRecord, 'op')
            ? fRecord.op
            : (Object.hasOwn(fRecord, 'action') ? fRecord.action : undefined));

      if (typeof rawOp !== 'string') {
        return err(new ValidationError({ field: 'filters', reason: 'invalid_operator' }));
      }

      const trimmedOp = rawOp.trim();
      const lowerOp = trimmedOp.toLowerCase();
      let sqlOp: string | undefined;
      if (Object.hasOwn(ENTITY_RECORD_OPERATORS, trimmedOp)) {
        sqlOp = (ENTITY_RECORD_OPERATORS as Record<string, string>)[trimmedOp];
      } else if (Object.hasOwn(ENTITY_RECORD_OPERATORS, lowerOp)) {
        sqlOp = (ENTITY_RECORD_OPERATORS as Record<string, string>)[lowerOp];
      }

      if (!sqlOp) {
        return err(new ValidationError({ field: 'filters', reason: 'invalid_operator' }));
      }

      if (!Object.hasOwn(fRecord, 'value') || fRecord.value === undefined) {
        return err(new ValidationError({ field: 'filters', reason: 'invalid_type' }));
      }

      normalizedFilters.push({
        key: rawKey,
        sqlOp,
        value: fRecord.value,
      });
    }
  }

  const allowedColumns = (
    Object.hasOwn(s, 'allowedColumns')
      ? s.allowedColumns
      : (Object.hasOwn(s, 'allowedSystemColumns')
          ? s.allowedSystemColumns
          : ENTITY_RECORDS_SYSTEM_COLUMNS)
  ) as readonly string[];

  const scopedSelectResult = buildScopedSelectQuery({
    table: 'entity_records',
    columns: rawSystemCols as readonly string[],
    allowedColumns,
    tenantColumn: 'tenant_id',
    deletedAtColumn: 'deleted_at',
    includeDeleted: s.includeDeleted as boolean | undefined,
    whereEquals: ['entity_type_id'],
    orderBy: s.orderBy as readonly SortSpec[] | undefined,
    limit: s.limit as number | undefined,
    offset: s.offset as number | undefined,
    after: s.after as boolean | undefined,
    uniqueKey: s.uniqueKey as string | undefined,
    nonNullColumns: s.nonNullColumns as readonly string[] | undefined,
  });

  if (!scopedSelectResult.ok) {
    return scopedSelectResult;
  }

  const values: unknown[] = [tenantId, entityTypeId];
  const filterConditions: string[] = [];
  let currentParamIndex = 3;

  for (let i = 0; i < normalizedFilters.length; i++) {
    const nf = normalizedFilters[i]!;
    const jsonbRes = buildJsonbFieldWhere('fields', nf.key, currentParamIndex);
    if (!jsonbRes.ok) {
      return jsonbRes;
    }

    const valueParamPlaceholder = `$${currentParamIndex + 1}`;
    filterConditions.push(`${jsonbRes.value.sql} ${nf.sqlOp} ${valueParamPlaceholder}`);
    values.push(nf.key, nf.value);
    currentParamIndex += 2;
  }

  let sql = scopedSelectResult.value.sql;

  if (filterConditions.length > 0) {
    const target = '"entity_type_id" = $2';
    const idx = sql.indexOf(target);
    if (idx !== -1) {
      const before = sql.slice(0, idx + target.length);
      let after = sql.slice(idx + target.length);

      const shift = 2 * filterConditions.length;
      after = after.replace(/\$(\d+)/g, (_match, numStr) => {
        const n = +numStr;
        if (n >= 3) {
          return `$${n + shift}`;
        }
        return `$${n}`;
      });

      const filterSql = ' AND ' + filterConditions.join(' AND ');
      sql = before + filterSql + after;
    }
  }

  if (Object.hasOwn(s, 'cursorValues') && Array.isArray(s.cursorValues)) {
    values.push(...s.cursorValues);
  }

  return ok(
    Object.freeze({
      sql,
      values: Object.freeze(values),
    }),
  );
}
