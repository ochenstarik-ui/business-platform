import { type Result, ok, err, ValidationError } from '@krona/core';
import { isValidFieldKey } from './custom-field-columns.js';
import { ENTITY_RECORDS_SYSTEM_COLUMNS } from './entity-record-select.js';
import { buildScopedInsertQuery, buildScopedUpdateQuery } from './scoped-write.js';

export interface EntityRecordWrite {
  readonly sql: string;
  readonly values: readonly unknown[];
}

export interface EntityRecordInsertSpec {
  readonly tenantId: string;
  readonly entityTypeId: string;
  readonly id?: string;
  readonly fields?: Readonly<Record<string, unknown>>;
  readonly customFields?: Readonly<Record<string, unknown>>;
  readonly systemColumns?: Readonly<Record<string, unknown>>;
  readonly columns?: Readonly<Record<string, unknown>>;
  readonly allowedColumns?: readonly string[];
  readonly allowedSystemColumns?: readonly string[];
  readonly returning?: readonly string[];
  readonly [key: string]: unknown;
}

export interface EntityRecordUpdateSpec {
  readonly tenantId: string;
  readonly entityTypeId: string;
  readonly id: string;
  readonly recordId?: string;
  readonly fields?: Readonly<Record<string, unknown>>;
  readonly customFields?: Readonly<Record<string, unknown>>;
  readonly systemColumns?: Readonly<Record<string, unknown>>;
  readonly columns?: Readonly<Record<string, unknown>>;
  readonly whereEquals?: readonly string[];
  readonly allowedColumns?: readonly string[];
  readonly allowedSystemColumns?: readonly string[];
  readonly returning?: readonly string[];
  readonly [key: string]: unknown;
}

const CAMEL_TO_SNAKE_SYSTEM_COLUMNS: Readonly<Record<string, string>> = Object.freeze({
  ownerId: 'owner_id',
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  deletedAt: 'deleted_at',
  recordId: 'id',
});

export function validatePlaceholders(sql: string, valuesLength: number): boolean {
  if (!Number.isInteger(valuesLength) || valuesLength < 0) {
    return false;
  }
  const matches = sql.match(/\$(\d+)/g);
  if (!matches) {
    return valuesLength === 0;
  }
  if (matches.length !== valuesLength) {
    return false;
  }
  const seenIndices = new Set<number>();
  for (let i = 0; i < matches.length; i++) {
    const idx = parseInt(matches[i]!.slice(1), 10);
    seenIndices.add(idx);
  }
  if (seenIndices.size !== valuesLength) {
    return false;
  }
  for (let i = 1; i <= valuesLength; i++) {
    if (!seenIndices.has(i)) {
      return false;
    }
  }
  return true;
}

export function buildEntityRecordInsert(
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

  const rawFields = Object.hasOwn(s, 'fields')
    ? s.fields
    : (Object.hasOwn(s, 'customFields') ? s.customFields : undefined);

  let fieldsObject: Record<string, unknown> = {};

  if (rawFields !== undefined) {
    if (typeof rawFields !== 'object' || rawFields === null || Array.isArray(rawFields)) {
      return err(new ValidationError({ field: 'fields', reason: 'invalid_type' }));
    }
    const keys = Object.keys(rawFields);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i]!;
      if (!isValidFieldKey(k)) {
        return err(new ValidationError({ field: 'fields', reason: 'invalid_key' }));
      }
    }
    const cleanFields: Record<string, unknown> = {};
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i]!;
      cleanFields[k] = (rawFields as Record<string, unknown>)[k];
    }
    fieldsObject = cleanFields;
  }

  const systemValuesMap: Record<string, unknown> = {};
  const columnsList: string[] = ['entity_type_id', 'fields'];

  const rawSystemColumns = Object.hasOwn(s, 'systemColumns')
    ? s.systemColumns
    : (Object.hasOwn(s, 'columns') ? s.columns : undefined);

  if (rawSystemColumns !== undefined) {
    if (
      typeof rawSystemColumns !== 'object' ||
      rawSystemColumns === null ||
      Array.isArray(rawSystemColumns)
    ) {
      return err(new ValidationError({ field: 'systemColumns', reason: 'invalid_type' }));
    }
    const sysKeys = Object.keys(rawSystemColumns);
    for (let i = 0; i < sysKeys.length; i++) {
      const key = sysKeys[i]!;
      const normalizedKey = Object.hasOwn(CAMEL_TO_SNAKE_SYSTEM_COLUMNS, key)
        ? CAMEL_TO_SNAKE_SYSTEM_COLUMNS[key]!
        : key;
      if (
        normalizedKey !== 'tenant_id' &&
        normalizedKey !== 'entity_type_id' &&
        normalizedKey !== 'fields'
      ) {
        if (!columnsList.includes(normalizedKey)) {
          columnsList.push(normalizedKey);
        }
      } else if (normalizedKey === 'tenant_id') {
        columnsList.push('tenant_id');
      }
      systemValuesMap[normalizedKey] = (rawSystemColumns as Record<string, unknown>)[key];
    }
  }

  const candidateCols = [
    'id',
    'recordId',
    'owner_id',
    'ownerId',
    'created_at',
    'createdAt',
    'updated_at',
    'updatedAt',
    'deleted_at',
    'deletedAt',
  ];
  for (let i = 0; i < candidateCols.length; i++) {
    const key = candidateCols[i]!;
    if (Object.hasOwn(s, key) && s[key] !== undefined) {
      const normalizedKey = Object.hasOwn(CAMEL_TO_SNAKE_SYSTEM_COLUMNS, key)
        ? CAMEL_TO_SNAKE_SYSTEM_COLUMNS[key]!
        : key;
      if (!Object.hasOwn(systemValuesMap, normalizedKey)) {
        systemValuesMap[normalizedKey] = s[key];
        if (!columnsList.includes(normalizedKey)) {
          columnsList.push(normalizedKey);
        }
      }
    }
  }

  const allowedColumns = (
    Object.hasOwn(s, 'allowedColumns')
      ? s.allowedColumns
      : (Object.hasOwn(s, 'allowedSystemColumns')
          ? s.allowedSystemColumns
          : ENTITY_RECORDS_SYSTEM_COLUMNS)
  ) as readonly string[];

  const returning = Object.hasOwn(s, 'returning') ? (s.returning as readonly string[]) : undefined;

  const scopedInsertRes = buildScopedInsertQuery({
    table: 'entity_records',
    tenantColumn: 'tenant_id',
    columns: columnsList,
    allowedColumns,
    ...(returning !== undefined && { returning }),
  });

  if (!scopedInsertRes.ok) {
    return scopedInsertRes;
  }

  const valuesMap: Record<string, unknown> = {
    tenant_id: tenantId,
    entity_type_id: entityTypeId,
    fields: Object.freeze(fieldsObject),
    ...systemValuesMap,
  };

  const values: unknown[] = [];
  for (let i = 0; i < scopedInsertRes.value.parameterOrder.length; i++) {
    const col = scopedInsertRes.value.parameterOrder[i]!;
    values.push(valuesMap[col]);
  }

  if (!validatePlaceholders(scopedInsertRes.value.sql, values.length)) {
    return err(new ValidationError({ field: 'values', reason: 'placeholder_mismatch' }));
  }

  return ok(
    Object.freeze({
      sql: scopedInsertRes.value.sql,
      values: Object.freeze(values),
    }),
  );
}

export function buildEntityRecordUpdate(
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

  const recordId = Object.hasOwn(s, 'id')
    ? s.id
    : (Object.hasOwn(s, 'recordId') ? s.recordId : undefined);
  if (typeof recordId !== 'string' || recordId.length === 0 || recordId !== recordId.trim()) {
    return err(new ValidationError({ field: 'id', reason: 'invalid_type' }));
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

  const rawFields = Object.hasOwn(s, 'fields')
    ? s.fields
    : (Object.hasOwn(s, 'customFields') ? s.customFields : undefined);

  let fieldsObject: Record<string, unknown> | undefined;

  if (rawFields !== undefined) {
    if (typeof rawFields !== 'object' || rawFields === null || Array.isArray(rawFields)) {
      return err(new ValidationError({ field: 'fields', reason: 'invalid_type' }));
    }
    const keys = Object.keys(rawFields);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i]!;
      if (!isValidFieldKey(k)) {
        return err(new ValidationError({ field: 'fields', reason: 'invalid_key' }));
      }
    }
    const cleanFields: Record<string, unknown> = {};
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i]!;
      cleanFields[k] = (rawFields as Record<string, unknown>)[k];
    }
    fieldsObject = cleanFields;
  }

  const systemValuesMap: Record<string, unknown> = {};
  const setColumns: string[] = [];

  if (fieldsObject !== undefined) {
    setColumns.push('fields');
  }

  const rawSystemColumns = Object.hasOwn(s, 'systemColumns')
    ? s.systemColumns
    : (Object.hasOwn(s, 'columns') ? s.columns : undefined);

  if (rawSystemColumns !== undefined) {
    if (
      typeof rawSystemColumns !== 'object' ||
      rawSystemColumns === null ||
      Array.isArray(rawSystemColumns)
    ) {
      return err(new ValidationError({ field: 'systemColumns', reason: 'invalid_type' }));
    }
    const sysKeys = Object.keys(rawSystemColumns);
    for (let i = 0; i < sysKeys.length; i++) {
      const key = sysKeys[i]!;
      const normalizedKey = Object.hasOwn(CAMEL_TO_SNAKE_SYSTEM_COLUMNS, key)
        ? CAMEL_TO_SNAKE_SYSTEM_COLUMNS[key]!
        : key;
      if (normalizedKey !== 'fields') {
        if (!setColumns.includes(normalizedKey)) {
          setColumns.push(normalizedKey);
        }
      }
      systemValuesMap[normalizedKey] = (rawSystemColumns as Record<string, unknown>)[key];
    }
  }

  const candidateCols = [
    'owner_id',
    'ownerId',
    'created_at',
    'createdAt',
    'updated_at',
    'updatedAt',
    'deleted_at',
    'deletedAt',
  ];
  for (let i = 0; i < candidateCols.length; i++) {
    const key = candidateCols[i]!;
    if (Object.hasOwn(s, key) && s[key] !== undefined) {
      const normalizedKey = Object.hasOwn(CAMEL_TO_SNAKE_SYSTEM_COLUMNS, key)
        ? CAMEL_TO_SNAKE_SYSTEM_COLUMNS[key]!
        : key;
      if (!Object.hasOwn(systemValuesMap, normalizedKey)) {
        systemValuesMap[normalizedKey] = s[key];
        if (!setColumns.includes(normalizedKey)) {
          setColumns.push(normalizedKey);
        }
      }
    }
  }

  const allowedColumns = (
    Object.hasOwn(s, 'allowedColumns')
      ? s.allowedColumns
      : (Object.hasOwn(s, 'allowedSystemColumns')
          ? s.allowedSystemColumns
          : ENTITY_RECORDS_SYSTEM_COLUMNS)
  ) as readonly string[];

  const whereEquals =
    Object.hasOwn(s, 'whereEquals') && Array.isArray(s.whereEquals)
      ? (s.whereEquals as readonly string[])
      : ['id'];

  const returning = Object.hasOwn(s, 'returning') ? (s.returning as readonly string[]) : undefined;

  const scopedUpdateRes = buildScopedUpdateQuery({
    table: 'entity_records',
    tenantColumn: 'tenant_id',
    setColumns,
    allowedColumns,
    whereEquals,
    ...(returning !== undefined && { returning }),
  });

  if (!scopedUpdateRes.ok) {
    return scopedUpdateRes;
  }

  const valuesMap: Record<string, unknown> = {
    tenant_id: tenantId,
    entity_type_id: entityTypeId,
    id: recordId,
    ...(fieldsObject !== undefined ? { fields: Object.freeze(fieldsObject) } : {}),
    ...systemValuesMap,
  };

  const values: unknown[] = [];
  for (let i = 0; i < scopedUpdateRes.value.parameterOrder.length; i++) {
    const col = scopedUpdateRes.value.parameterOrder[i]!;
    values.push(valuesMap[col]);
  }

  if (!validatePlaceholders(scopedUpdateRes.value.sql, values.length)) {
    return err(new ValidationError({ field: 'values', reason: 'placeholder_mismatch' }));
  }

  return ok(
    Object.freeze({
      sql: scopedUpdateRes.value.sql,
      values: Object.freeze(values),
    }),
  );
}
