import { type Result, ok, err, ValidationError } from '@krona/core';
import { buildCustomFieldColumns } from './custom-field-columns.js';
import { buildJsonbFieldWhere } from './jsonb-field-where.js';
import { buildScopedCountQuery } from './scoped-count.js';
import { buildSoftDeleteQuery } from './soft-delete.js';
import {
  ENTITY_RECORDS_SYSTEM_COLUMNS,
  ENTITY_RECORD_OPERATORS,
  type EntityRecordFilter,
} from './entity-record-select.js';
import {
  type EntityRecordWrite,
  validatePlaceholders,
} from './entity-record-write.js';

export { validatePlaceholders };

export interface EntityRecordCountSpec {
  readonly entityTypeId: string;
  readonly tenantId: string;
  readonly customFieldKeys?: readonly string[];
  readonly fieldKeys?: readonly string[];
  readonly filters?: readonly EntityRecordFilter[];
  readonly includeDeleted?: boolean;
  readonly allowedColumns?: readonly string[];
  readonly allowedSystemColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly columns?: readonly string[];
  readonly table?: string;
  readonly tenantColumn?: string;
  readonly deletedAtColumn?: string;
  readonly whereEquals?: readonly string[];
  readonly [key: string]: unknown;
}

export interface EntityRecordDeleteSpec {
  readonly entityTypeId: string;
  readonly tenantId: string;
  readonly id: string;
  readonly recordId?: string;
  readonly deletedAt?: unknown;
  readonly deleted_at?: unknown;
  readonly allowedColumns?: readonly string[];
  readonly allowedSystemColumns?: readonly string[];
  readonly returning?: readonly string[];
  readonly table?: string;
  readonly tenantColumn?: string;
  readonly deletedAtColumn?: string;
  readonly [key: string]: unknown;
}

export function buildEntityRecordCount(
  spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }

  const s = spec as Record<string, unknown>;

  const tenantId = Object.hasOwn(s, 'tenantId')
    ? s.tenantId
    : (Object.hasOwn(s, 'tenant_id') ? s.tenant_id : undefined);
  if (typeof tenantId !== 'string' || tenantId.length === 0 || tenantId !== tenantId.trim()) {
    return err(new ValidationError({ field: 'tenantId', reason: 'invalid_type' }));
  }

  const entityTypeId = Object.hasOwn(s, 'entityTypeId')
    ? s.entityTypeId
    : (Object.hasOwn(s, 'entity_type_id') ? s.entity_type_id : undefined);
  if (
    typeof entityTypeId !== 'string' ||
    entityTypeId.length === 0 ||
    entityTypeId !== entityTypeId.trim()
  ) {
    return err(new ValidationError({ field: 'entityTypeId', reason: 'invalid_type' }));
  }

  const rawSystemCols = Object.hasOwn(s, 'systemColumns') && s.systemColumns !== undefined
    ? s.systemColumns
    : (Object.hasOwn(s, 'columns') && s.columns !== undefined
        ? s.columns
        : ENTITY_RECORDS_SYSTEM_COLUMNS);

  const hasCustomFieldKeys = Object.hasOwn(s, 'customFieldKeys') || Object.hasOwn(s, 'fieldKeys');
  let allowedCustomFieldKeys: Set<string> | null = null;

  if (hasCustomFieldKeys) {
    const rawFieldKeys = Object.hasOwn(s, 'customFieldKeys') ? s.customFieldKeys : s.fieldKeys;
    const customColsRes = buildCustomFieldColumns(rawSystemCols, rawFieldKeys);
    if (!customColsRes.ok) {
      return customColsRes;
    }
    allowedCustomFieldKeys = new Set(customColsRes.value.mapping.map((m) => m.key));
  } else if (Object.hasOwn(s, 'systemColumns') || Object.hasOwn(s, 'columns')) {
    const customColsRes = buildCustomFieldColumns(rawSystemCols, []);
    if (!customColsRes.ok) {
      return customColsRes;
    }
  }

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

      if (typeof rawKey !== 'string') {
        return err(new ValidationError({ field: 'filters', reason: 'invalid_type' }));
      }

      if (allowedCustomFieldKeys !== null && !allowedCustomFieldKeys.has(rawKey)) {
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

  const table = Object.hasOwn(s, 'table') ? (s.table as string) : 'entity_records';
  const tenantColumn = Object.hasOwn(s, 'tenantColumn') ? (s.tenantColumn as string) : 'tenant_id';
  const deletedAtColumn = Object.hasOwn(s, 'deletedAtColumn') ? (s.deletedAtColumn as string) : 'deleted_at';
  const whereEquals = Object.hasOwn(s, 'whereEquals') ? (s.whereEquals as readonly string[]) : ['entity_type_id'];

  const scopedCountResult = buildScopedCountQuery({
    table,
    allowedColumns,
    tenantColumn,
    deletedAtColumn,
    includeDeleted: s.includeDeleted as boolean | undefined,
    whereEquals,
    ...(Object.hasOwn(s, 'after') && { after: s.after }),
  });

  if (!scopedCountResult.ok) {
    return scopedCountResult;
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

  let sql = scopedCountResult.value.sql;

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

  if (!validatePlaceholders(sql, values.length)) {
    return err(new ValidationError({ field: 'values', reason: 'placeholder_mismatch' }));
  }

  return ok(
    Object.freeze({
      sql,
      values: Object.freeze(values),
    }),
  );
}

export function buildEntityRecordDelete(
  spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }

  const s = spec as Record<string, unknown>;

  const tenantId = Object.hasOwn(s, 'tenantId')
    ? s.tenantId
    : (Object.hasOwn(s, 'tenant_id') ? s.tenant_id : undefined);
  if (typeof tenantId !== 'string' || tenantId.length === 0 || tenantId !== tenantId.trim()) {
    return err(new ValidationError({ field: 'tenantId', reason: 'invalid_type' }));
  }

  const entityTypeId = Object.hasOwn(s, 'entityTypeId')
    ? s.entityTypeId
    : (Object.hasOwn(s, 'entity_type_id') ? s.entity_type_id : undefined);
  if (
    typeof entityTypeId !== 'string' ||
    entityTypeId.length === 0 ||
    entityTypeId !== entityTypeId.trim()
  ) {
    return err(new ValidationError({ field: 'entityTypeId', reason: 'invalid_type' }));
  }

  const recordId = Object.hasOwn(s, 'id')
    ? s.id
    : (Object.hasOwn(s, 'recordId') ? s.recordId : undefined);
  if (typeof recordId !== 'string' || recordId.length === 0 || recordId !== recordId.trim()) {
    return err(new ValidationError({ field: 'id', reason: 'invalid_type' }));
  }

  const rawDeletedAt = Object.hasOwn(s, 'deletedAt')
    ? s.deletedAt
    : (Object.hasOwn(s, 'deleted_at') ? s.deleted_at : undefined);
  const deletedAt = rawDeletedAt !== undefined ? rawDeletedAt : new Date().toISOString();

  const allowedColumns = (
    Object.hasOwn(s, 'allowedColumns')
      ? s.allowedColumns
      : (Object.hasOwn(s, 'allowedSystemColumns')
          ? s.allowedSystemColumns
          : ENTITY_RECORDS_SYSTEM_COLUMNS)
  ) as readonly string[];

  const returning = Object.hasOwn(s, 'returning') ? (s.returning as readonly string[]) : undefined;

  const table = Object.hasOwn(s, 'table') ? (s.table as string) : 'entity_records';
  const tenantColumn = Object.hasOwn(s, 'tenantColumn') ? (s.tenantColumn as string) : 'tenant_id';
  const deletedAtColumn = Object.hasOwn(s, 'deletedAtColumn') ? (s.deletedAtColumn as string) : 'deleted_at';

  const softDeleteRes = buildSoftDeleteQuery({
    table,
    tenantColumn,
    deletedAtColumn,
    whereEquals: ['id', 'entity_type_id'],
    allowedColumns,
    ...(returning !== undefined && { returning }),
  });

  if (!softDeleteRes.ok) {
    return softDeleteRes;
  }

  const valuesMap: Record<string, unknown> = {
    [deletedAtColumn]: deletedAt,
    [tenantColumn]: tenantId,
    id: recordId,
    entity_type_id: entityTypeId,
  };

  const values: unknown[] = [];
  for (let i = 0; i < softDeleteRes.value.parameterOrder.length; i++) {
    const col = softDeleteRes.value.parameterOrder[i]!;
    values.push(valuesMap[col]);
  }

  if (!validatePlaceholders(softDeleteRes.value.sql, values.length)) {
    return err(new ValidationError({ field: 'values', reason: 'placeholder_mismatch' }));
  }

  return ok(
    Object.freeze({
      sql: softDeleteRes.value.sql,
      values: Object.freeze(values),
    }),
  );
}
