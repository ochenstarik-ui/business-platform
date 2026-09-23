import {
  type Result,
  ok,
  err,
  ValidationError,
  validateFieldDefinition,
} from '@krona/core';
import { isValidFieldKey, buildCustomFieldColumns } from './custom-field-columns.js';
import { buildScopedSelectQuery } from './scoped-select.js';
import {
  buildScopedInsertQuery,
  buildScopedUpdateQuery,
  buildScopedDeleteQuery,
} from './scoped-write.js';
import { type EntityRecordWrite, validatePlaceholders } from './entity-record-write.js';
import { type SortSpec } from './order-by.js';

export const ENTITY_TYPES_SYSTEM_COLUMNS = Object.freeze([
  'id',
  'tenant_id',
  'slug',
  'name',
  'is_system',
  'created_at',
  'updated_at',
] as const);

export const FIELD_DEFINITIONS_SYSTEM_COLUMNS = Object.freeze([
  'id',
  'tenant_id',
  'entity_type_id',
  'key',
  'field_type',
  'is_required',
  'validation_rules',
  'label',
  'created_at',
  'updated_at',
] as const);

const RESERVED_FIELD_KEYS = new Set([
  'id',
  'tenant_id',
  'created_at',
  'updated_at',
  'deleted_at',
  'version',
]);

export interface EntityTypeSelectSpec {
  readonly tenantId: string;
  readonly id?: string;
  readonly slug?: string;
  readonly isSystem?: boolean;
  readonly is_system?: boolean;
  readonly columns?: readonly string[];
  readonly allowedColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly customFieldKeys?: readonly string[];
  readonly fieldKeys?: readonly string[];
  readonly whereEquals?: readonly string[];
  readonly orderBy?: readonly SortSpec[];
  readonly limit?: number;
  readonly offset?: number;
  readonly values?: readonly unknown[];
  readonly table?: string;
  readonly [key: string]: unknown;
}

export interface FieldDefinitionSelectSpec {
  readonly tenantId: string;
  readonly entityTypeId: string;
  readonly id?: string;
  readonly key?: string;
  readonly columns?: readonly string[];
  readonly allowedColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly customFieldKeys?: readonly string[];
  readonly fieldKeys?: readonly string[];
  readonly whereEquals?: readonly string[];
  readonly orderBy?: readonly SortSpec[];
  readonly limit?: number;
  readonly offset?: number;
  readonly values?: readonly unknown[];
  readonly table?: string;
  readonly [key: string]: unknown;
}

export interface FieldDefinitionInsertSpec {
  readonly tenantId: string;
  readonly entityTypeId: string;
  readonly key: string;
  readonly fieldType: string;
  readonly isRequired?: boolean;
  readonly validationRules?: Readonly<Record<string, unknown>>;
  readonly id?: string;
  readonly label?: string;
  readonly allowedColumns?: readonly string[];
  readonly allowedSystemColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly columns?: readonly string[];
  readonly returning?: readonly string[];
  readonly [key: string]: unknown;
}

const ENTITY_TYPE_SLUG_REGEX = /^[a-z][a-z0-9_]{0,62}$/;

export interface EntityTypeInsertSpec {
  readonly tenantId: string;
  readonly slug: string;
  readonly name: string;
  readonly id?: string;
  readonly isSystem?: boolean;
  readonly returning?: readonly string[];
}

export interface EntityTypeUpdateSpec {
  readonly tenantId: string;
  readonly id: string;
  readonly name?: string;
  readonly slug?: string;
  readonly returning?: readonly string[];
}

export interface EntityTypeDeleteSpec {
  readonly tenantId: string;
  readonly id: string;
  readonly returning?: readonly string[];
}

const ENTITY_TYPE_UPDATE_SPEC_KEYS = new Set(['tenantId', 'id', 'name', 'slug', 'returning']);

export interface FieldDefinitionUpdateSpec {
  readonly tenantId: string;
  readonly entityTypeId: string;
  readonly id?: string;
  readonly key?: string;
  readonly fieldType?: string;
  readonly isRequired?: boolean;
  readonly validationRules?: Readonly<Record<string, unknown>>;
  readonly label?: string;
  readonly whereEquals?: readonly string[];
  readonly setColumns?: readonly string[];
  readonly allowedColumns?: readonly string[];
  readonly allowedSystemColumns?: readonly string[];
  readonly returning?: readonly string[];
  readonly [key: string]: unknown;
}

function isValidCoreFieldType(type: unknown): boolean {
  if (typeof type !== 'string') {
    return false;
  }
  return validateFieldDefinition({ key: 'dummy', type, label: 'dummy' }).ok;
}

function snakeToCamel(str: string): string {
  return str.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
}

function camelToSnake(str: string): string {
  return str.replace(/([A-Z])/g, '_$1').toLowerCase();
}

const SPEC_CONTROL_FIELDS = new Set([
  'tenantId',
  'tenant_id',
  'entityTypeId',
  'entity_type_id',
  'key',
  'fieldType',
  'field_type',
  'type',
  'isRequired',
  'is_required',
  'required',
  'validationRules',
  'validation_rules',
  'id',
  'fieldDefinitionId',
  'label',
  'created_at',
  'createdAt',
  'updated_at',
  'updatedAt',
  'allowedColumns',
  'allowedSystemColumns',
  'systemColumns',
  'customFieldKeys',
  'fieldKeys',
  'columns',
  'setColumns',
  'whereEquals',
  'returning',
  'orderBy',
  'limit',
  'offset',
  'values',
  'table',
  'tenantColumn',
  'data',
  'fields',
]);

export function buildEntityTypeSelect(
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

  const rawSystemCols = Object.hasOwn(s, 'systemColumns') && s.systemColumns !== undefined
    ? s.systemColumns
    : (Object.hasOwn(s, 'allowedColumns') && s.allowedColumns !== undefined
        ? s.allowedColumns
        : (Object.hasOwn(s, 'allowedSystemColumns') && s.allowedSystemColumns !== undefined
            ? s.allowedSystemColumns
            : ENTITY_TYPES_SYSTEM_COLUMNS));

  const rawFieldKeys = Object.hasOwn(s, 'customFieldKeys') && s.customFieldKeys !== undefined
    ? s.customFieldKeys
    : (Object.hasOwn(s, 'fieldKeys') && s.fieldKeys !== undefined ? s.fieldKeys : []);

  const customColsRes = buildCustomFieldColumns(rawSystemCols, rawFieldKeys);
  if (!customColsRes.ok) {
    return customColsRes;
  }

  const allowedColumns = customColsRes.value.allowedColumns;

  let selectColumns: readonly string[];
  if (Object.hasOwn(s, 'columns') && s.columns !== undefined) {
    if (!Array.isArray(s.columns)) {
      return err(new ValidationError({ field: 'columns', reason: 'invalid_type' }));
    }
    for (const col of s.columns) {
      if (typeof col !== 'string' || !allowedColumns.includes(col)) {
        return err(new ValidationError({ field: 'columns', reason: 'column_not_allowed' }));
      }
    }
    selectColumns = s.columns as readonly string[];
  } else {
    selectColumns = allowedColumns;
  }

  const whereColumns: string[] = ['tenant_id'];
  const values: unknown[] = [tenantId];

  if (Object.hasOwn(s, 'whereEquals') && s.whereEquals !== undefined) {
    if (!Array.isArray(s.whereEquals)) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'invalid_type' }));
    }
    for (let i = 0; i < s.whereEquals.length; i++) {
      const col = s.whereEquals[i];
      if (typeof col !== 'string') {
        return err(new ValidationError({ field: 'whereEquals', reason: 'invalid_type' }));
      }
      if (col !== 'tenant_id' && !whereColumns.includes(col)) {
        whereColumns.push(col);
        const val = Object.hasOwn(s, col)
          ? s[col]
          : (Object.hasOwn(s, snakeToCamel(col)) ? s[snakeToCamel(col)] : undefined);
        values.push(val);
      }
    }
  } else {
    if (Object.hasOwn(s, 'id') && s.id !== undefined) {
      if (typeof s.id !== 'string' || s.id.length === 0 || s.id !== s.id.trim()) {
        return err(new ValidationError({ field: 'id', reason: 'invalid_type' }));
      }
      whereColumns.push('id');
      values.push(s.id);
    }
    if (Object.hasOwn(s, 'slug') && s.slug !== undefined) {
      if (typeof s.slug !== 'string' || s.slug.length === 0 || s.slug !== s.slug.trim()) {
        return err(new ValidationError({ field: 'slug', reason: 'invalid_type' }));
      }
      whereColumns.push('slug');
      values.push(s.slug);
    }
    if (Object.hasOwn(s, 'is_system') && s.is_system !== undefined) {
      if (typeof s.is_system !== 'boolean') {
        return err(new ValidationError({ field: 'is_system', reason: 'invalid_type' }));
      }
      whereColumns.push('is_system');
      values.push(s.is_system);
    } else if (Object.hasOwn(s, 'isSystem') && s.isSystem !== undefined) {
      if (typeof s.isSystem !== 'boolean') {
        return err(new ValidationError({ field: 'is_system', reason: 'invalid_type' }));
      }
      whereColumns.push('is_system');
      values.push(s.isSystem);
    }

    const propKeys = Object.keys(s);
    for (let i = 0; i < propKeys.length; i++) {
      const prop = propKeys[i]!;
      if (!SPEC_CONTROL_FIELDS.has(prop) && s[prop] !== undefined) {
        const col = camelToSnake(prop);
        if (!whereColumns.includes(col) && !whereColumns.includes(prop)) {
          whereColumns.push(col);
          values.push(s[prop]);
        }
      }
    }
  }

  const table = Object.hasOwn(s, 'table') && typeof s.table === 'string' ? s.table : 'entity_types';
  const whereEqualsForScoped = whereColumns.filter((c) => c !== 'tenant_id');
  const allowedColumnsForScoped = [
    ...allowedColumns,
    ...(allowedColumns.includes('tenant_id') ? [] : ['tenant_id']),
    'deleted_at',
  ];

  const scopedSelectResult = buildScopedSelectQuery({
    table,
    columns: selectColumns,
    allowedColumns: allowedColumnsForScoped,
    tenantColumn: 'tenant_id',
    deletedAtColumn: 'deleted_at',
    includeDeleted: true,
    ...(whereEqualsForScoped.length > 0 && { whereEquals: whereEqualsForScoped }),
    ...(Object.hasOwn(s, 'orderBy') && s.orderBy !== undefined && { orderBy: s.orderBy as readonly SortSpec[] }),
    ...(Object.hasOwn(s, 'limit') && s.limit !== undefined && { limit: s.limit as number }),
    ...(Object.hasOwn(s, 'offset') && s.offset !== undefined && { offset: s.offset as number }),
  });

  if (!scopedSelectResult.ok) {
    return scopedSelectResult;
  }

  if (!validatePlaceholders(scopedSelectResult.value.sql, values.length)) {
    return err(new ValidationError({ field: 'values', reason: 'placeholder_mismatch' }));
  }

  return ok(
    Object.freeze({
      sql: scopedSelectResult.value.sql,
      values: Object.freeze(values),
    }),
  );
}

export function buildFieldDefinitionSelect(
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
    : (Object.hasOwn(s, 'allowedColumns') && s.allowedColumns !== undefined
        ? s.allowedColumns
        : (Object.hasOwn(s, 'allowedSystemColumns') && s.allowedSystemColumns !== undefined
            ? s.allowedSystemColumns
            : FIELD_DEFINITIONS_SYSTEM_COLUMNS));

  const rawFieldKeys = Object.hasOwn(s, 'customFieldKeys') && s.customFieldKeys !== undefined
    ? s.customFieldKeys
    : (Object.hasOwn(s, 'fieldKeys') && s.fieldKeys !== undefined ? s.fieldKeys : []);

  const customColsRes = buildCustomFieldColumns(rawSystemCols, rawFieldKeys);
  if (!customColsRes.ok) {
    return customColsRes;
  }

  const allowedColumns = customColsRes.value.allowedColumns;

  let selectColumns: readonly string[];
  if (Object.hasOwn(s, 'columns') && s.columns !== undefined) {
    if (!Array.isArray(s.columns)) {
      return err(new ValidationError({ field: 'columns', reason: 'invalid_type' }));
    }
    for (const col of s.columns) {
      if (typeof col !== 'string' || !allowedColumns.includes(col)) {
        return err(new ValidationError({ field: 'columns', reason: 'column_not_allowed' }));
      }
    }
    selectColumns = s.columns as readonly string[];
  } else {
    selectColumns = allowedColumns;
  }

  const whereColumns: string[] = ['tenant_id', 'entity_type_id'];
  const values: unknown[] = [tenantId, entityTypeId];

  if (Object.hasOwn(s, 'whereEquals') && s.whereEquals !== undefined) {
    if (!Array.isArray(s.whereEquals)) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'invalid_type' }));
    }
    for (let i = 0; i < s.whereEquals.length; i++) {
      const col = s.whereEquals[i];
      if (typeof col !== 'string') {
        return err(new ValidationError({ field: 'whereEquals', reason: 'invalid_type' }));
      }
      if (col !== 'tenant_id' && col !== 'entity_type_id' && !whereColumns.includes(col)) {
        whereColumns.push(col);
        const val = Object.hasOwn(s, col)
          ? s[col]
          : (Object.hasOwn(s, snakeToCamel(col)) ? s[snakeToCamel(col)] : undefined);
        values.push(val);
      }
    }
  } else {
    if (Object.hasOwn(s, 'key') && s.key !== undefined) {
      if (!isValidFieldKey(s.key)) {
        return err(new ValidationError({ field: 'key', reason: 'invalid_key' }));
      }
      if (RESERVED_FIELD_KEYS.has(s.key)) {
        return err(new ValidationError({ field: 'key', reason: 'reserved_key' }));
      }
      whereColumns.push('key');
      values.push(s.key);
    }
    if (Object.hasOwn(s, 'id') && s.id !== undefined) {
      if (typeof s.id !== 'string' || s.id.length === 0 || s.id !== s.id.trim()) {
        return err(new ValidationError({ field: 'id', reason: 'invalid_type' }));
      }
      whereColumns.push('id');
      values.push(s.id);
    }
    if (Object.hasOwn(s, 'field_type') && s.field_type !== undefined) {
      if (!isValidCoreFieldType(s.field_type)) {
        return err(new ValidationError({ field: 'field_type', reason: 'unknown_type' }));
      }
      whereColumns.push('field_type');
      values.push(s.field_type);
    } else if (Object.hasOwn(s, 'fieldType') && s.fieldType !== undefined) {
      if (!isValidCoreFieldType(s.fieldType)) {
        return err(new ValidationError({ field: 'field_type', reason: 'unknown_type' }));
      }
      whereColumns.push('field_type');
      values.push(s.fieldType);
    }

    const propKeys = Object.keys(s);
    for (let i = 0; i < propKeys.length; i++) {
      const prop = propKeys[i]!;
      if (!SPEC_CONTROL_FIELDS.has(prop) && s[prop] !== undefined) {
        const col = camelToSnake(prop);
        if (!whereColumns.includes(col) && !whereColumns.includes(prop)) {
          whereColumns.push(col);
          values.push(s[prop]);
        }
      }
    }
  }

  const table = Object.hasOwn(s, 'table') && typeof s.table === 'string' ? s.table : 'field_definitions';
  const whereEqualsForScoped = whereColumns.filter((c) => c !== 'tenant_id');
  const allowedColumnsForScoped = [
    ...allowedColumns,
    ...(allowedColumns.includes('tenant_id') ? [] : ['tenant_id']),
    'deleted_at',
  ];

  const scopedSelectResult = buildScopedSelectQuery({
    table,
    columns: selectColumns,
    allowedColumns: allowedColumnsForScoped,
    tenantColumn: 'tenant_id',
    deletedAtColumn: 'deleted_at',
    includeDeleted: true,
    ...(whereEqualsForScoped.length > 0 && { whereEquals: whereEqualsForScoped }),
    ...(Object.hasOwn(s, 'orderBy') && s.orderBy !== undefined && { orderBy: s.orderBy as readonly SortSpec[] }),
    ...(Object.hasOwn(s, 'limit') && s.limit !== undefined && { limit: s.limit as number }),
    ...(Object.hasOwn(s, 'offset') && s.offset !== undefined && { offset: s.offset as number }),
  });

  if (!scopedSelectResult.ok) {
    return scopedSelectResult;
  }

  if (!validatePlaceholders(scopedSelectResult.value.sql, values.length)) {
    return err(new ValidationError({ field: 'values', reason: 'placeholder_mismatch' }));
  }

  return ok(
    Object.freeze({
      sql: scopedSelectResult.value.sql,
      values: Object.freeze(values),
    }),
  );
}

export function buildFieldDefinitionInsert(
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

  const rawKey = Object.hasOwn(s, 'key') ? s.key : undefined;
  if (!isValidFieldKey(rawKey)) {
    return err(new ValidationError({ field: 'key', reason: 'invalid_key' }));
  }
  if (RESERVED_FIELD_KEYS.has(rawKey)) {
    return err(new ValidationError({ field: 'key', reason: 'reserved_key' }));
  }

  const rawFieldType = Object.hasOwn(s, 'fieldType')
    ? s.fieldType
    : (Object.hasOwn(s, 'field_type') ? s.field_type : (Object.hasOwn(s, 'type') ? s.type : undefined));

  if (!isValidCoreFieldType(rawFieldType)) {
    return err(new ValidationError({ field: 'field_type', reason: 'unknown_type' }));
  }

  const rawRequired = Object.hasOwn(s, 'isRequired')
    ? s.isRequired
    : (Object.hasOwn(s, 'is_required') ? s.is_required : (Object.hasOwn(s, 'required') ? s.required : undefined));

  if (rawRequired !== undefined && typeof rawRequired !== 'boolean') {
    return err(new ValidationError({ field: 'is_required', reason: 'invalid_type' }));
  }
  const isRequired = rawRequired ?? false;

  const rawRules = Object.hasOwn(s, 'validationRules')
    ? s.validationRules
    : (Object.hasOwn(s, 'validation_rules') ? s.validation_rules : undefined);

  if (
    rawRules !== undefined &&
    (typeof rawRules !== 'object' || rawRules === null || Array.isArray(rawRules))
  ) {
    return err(new ValidationError({ field: 'validation_rules', reason: 'invalid_type' }));
  }
  const validationRules = rawRules !== undefined ? Object.freeze(rawRules) : Object.freeze({});

  const rawId = Object.hasOwn(s, 'id')
    ? s.id
    : (Object.hasOwn(s, 'fieldDefinitionId') ? s.fieldDefinitionId : undefined);

  if (rawId !== undefined && (typeof rawId !== 'string' || rawId.length === 0 || rawId !== rawId.trim())) {
    return err(new ValidationError({ field: 'id', reason: 'invalid_type' }));
  }

  const rawLabel = Object.hasOwn(s, 'label') ? s.label : undefined;
  if (rawLabel !== undefined && typeof rawLabel !== 'string') {
    return err(new ValidationError({ field: 'label', reason: 'invalid_type' }));
  }

  const rawCreatedAt = Object.hasOwn(s, 'created_at')
    ? s.created_at
    : (Object.hasOwn(s, 'createdAt') ? s.createdAt : undefined);

  const rawUpdatedAt = Object.hasOwn(s, 'updated_at')
    ? s.updated_at
    : (Object.hasOwn(s, 'updatedAt') ? s.updatedAt : undefined);

  const rawSystemCols = Object.hasOwn(s, 'systemColumns') && s.systemColumns !== undefined
    ? s.systemColumns
    : (Object.hasOwn(s, 'allowedColumns') && s.allowedColumns !== undefined
        ? s.allowedColumns
        : (Object.hasOwn(s, 'allowedSystemColumns') && s.allowedSystemColumns !== undefined
            ? s.allowedSystemColumns
            : FIELD_DEFINITIONS_SYSTEM_COLUMNS));

  const rawFieldKeys = Object.hasOwn(s, 'customFieldKeys') && s.customFieldKeys !== undefined
    ? s.customFieldKeys
    : (Object.hasOwn(s, 'fieldKeys') && s.fieldKeys !== undefined ? s.fieldKeys : []);

  const customColsRes = buildCustomFieldColumns(rawSystemCols, rawFieldKeys);
  if (!customColsRes.ok) {
    return customColsRes;
  }

  const allowedColumns = customColsRes.value.allowedColumns;

  const valuesMap: Record<string, unknown> = {
    tenant_id: tenantId,
    entity_type_id: entityTypeId,
    key: rawKey,
    field_type: rawFieldType,
    is_required: isRequired,
    validation_rules: validationRules,
  };
  if (rawId !== undefined) valuesMap.id = rawId;
  if (rawLabel !== undefined) valuesMap.label = rawLabel;
  if (rawCreatedAt !== undefined) valuesMap.created_at = rawCreatedAt;
  if (rawUpdatedAt !== undefined) valuesMap.updated_at = rawUpdatedAt;

  let columnsList: string[];
  if (Object.hasOwn(s, 'columns') && s.columns !== undefined) {
    if (!Array.isArray(s.columns)) {
      return err(new ValidationError({ field: 'columns', reason: 'invalid_type' }));
    }
    for (const col of s.columns) {
      if (typeof col !== 'string' || (!allowedColumns.includes(col) && col !== 'tenant_id')) {
        return err(new ValidationError({ field: 'columns', reason: 'column_not_allowed' }));
      }
    }
    columnsList = (s.columns as readonly string[]).filter((c) => c !== 'tenant_id');
  } else {
    columnsList = ['entity_type_id', 'key', 'field_type', 'is_required', 'validation_rules'];
    if (rawId !== undefined && !columnsList.includes('id')) {
      columnsList.push('id');
    }
    if (rawLabel !== undefined && !columnsList.includes('label')) {
      columnsList.push('label');
    }
    if (rawCreatedAt !== undefined && !columnsList.includes('created_at')) {
      columnsList.push('created_at');
    }
    if (rawUpdatedAt !== undefined && !columnsList.includes('updated_at')) {
      columnsList.push('updated_at');
    }

    const propKeys = Object.keys(s);
    for (let i = 0; i < propKeys.length; i++) {
      const prop = propKeys[i]!;
      if (!SPEC_CONTROL_FIELDS.has(prop) && s[prop] !== undefined) {
        const col = camelToSnake(prop);
        if (!columnsList.includes(col) && !columnsList.includes(prop)) {
          columnsList.push(col);
          valuesMap[col] = s[prop];
        }
      }
    }
  }

  for (const col of columnsList) {
    if (!allowedColumns.includes(col)) {
      return err(new ValidationError({ field: 'columns', reason: 'column_not_allowed' }));
    }
  }

  const table = Object.hasOwn(s, 'table') && typeof s.table === 'string' ? s.table : 'field_definitions';
  const returning = Object.hasOwn(s, 'returning') ? (s.returning as readonly string[]) : undefined;

  const allowedColumnsForScoped = allowedColumns.includes('tenant_id')
    ? allowedColumns
    : ['tenant_id', ...allowedColumns];

  const scopedInsertRes = buildScopedInsertQuery({
    table,
    tenantColumn: 'tenant_id',
    columns: columnsList,
    allowedColumns: allowedColumnsForScoped,
    ...(returning !== undefined && { returning }),
  });

  if (!scopedInsertRes.ok) {
    return scopedInsertRes;
  }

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

export function buildEntityTypeInsert(
  spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }

  const s = spec as Record<string, unknown>;

  const tenantId = Object.hasOwn(s, 'tenantId') ? s.tenantId : undefined;
  if (typeof tenantId !== 'string' || tenantId.length === 0 || tenantId !== tenantId.trim()) {
    return err(new ValidationError({ field: 'tenantId', reason: 'invalid_type' }));
  }

  const rawSlug = Object.hasOwn(s, 'slug') ? s.slug : undefined;
  if (typeof rawSlug !== 'string' || !ENTITY_TYPE_SLUG_REGEX.test(rawSlug)) {
    return err(new ValidationError({ field: 'slug', reason: 'invalid_slug' }));
  }

  const rawName = Object.hasOwn(s, 'name') ? s.name : undefined;
  if (typeof rawName !== 'string' || rawName.trim().length === 0) {
    return err(new ValidationError({ field: 'name', reason: 'invalid_type' }));
  }

  const rawIsSystem = Object.hasOwn(s, 'isSystem') ? s.isSystem : undefined;
  if (rawIsSystem !== undefined && typeof rawIsSystem !== 'boolean') {
    return err(new ValidationError({ field: 'is_system', reason: 'invalid_type' }));
  }
  const isSystem = rawIsSystem ?? false;

  const rawId = Object.hasOwn(s, 'id') ? s.id : undefined;
  if (rawId !== undefined && (typeof rawId !== 'string' || rawId.length === 0 || rawId !== rawId.trim())) {
    return err(new ValidationError({ field: 'id', reason: 'invalid_type' }));
  }

  const allowedColumns: readonly string[] = ENTITY_TYPES_SYSTEM_COLUMNS;

  const rawReturning = Object.hasOwn(s, 'returning') ? s.returning : undefined;
  if (rawReturning !== undefined) {
    if (!Array.isArray(rawReturning)) {
      return err(new ValidationError({ field: 'returning', reason: 'invalid_type' }));
    }
    for (const col of rawReturning) {
      if (typeof col !== 'string' || !allowedColumns.includes(col)) {
        return err(new ValidationError({ field: 'returning', reason: 'column_not_allowed' }));
      }
    }
  }
  const returning = rawReturning as readonly string[] | undefined;

  const valuesMap: Record<string, unknown> = {
    tenant_id: tenantId,
    slug: rawSlug,
    name: rawName,
    is_system: isSystem,
  };
  const columnsList: string[] = ['slug', 'name', 'is_system'];
  if (rawId !== undefined) {
    valuesMap.id = rawId;
    columnsList.push('id');
  }

  for (const col of columnsList) {
    if (!allowedColumns.includes(col)) {
      return err(new ValidationError({ field: 'columns', reason: 'column_not_allowed' }));
    }
  }

  const scopedInsertRes = buildScopedInsertQuery({
    table: 'entity_types',
    tenantColumn: 'tenant_id',
    columns: columnsList,
    allowedColumns,
    ...(returning !== undefined && { returning }),
  });

  if (!scopedInsertRes.ok) {
    return scopedInsertRes;
  }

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

export function buildFieldDefinitionUpdate(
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
    : (Object.hasOwn(s, 'allowedColumns') && s.allowedColumns !== undefined
        ? s.allowedColumns
        : (Object.hasOwn(s, 'allowedSystemColumns') && s.allowedSystemColumns !== undefined
            ? s.allowedSystemColumns
            : FIELD_DEFINITIONS_SYSTEM_COLUMNS));

  const rawFieldKeys = Object.hasOwn(s, 'customFieldKeys') && s.customFieldKeys !== undefined
    ? s.customFieldKeys
    : (Object.hasOwn(s, 'fieldKeys') && s.fieldKeys !== undefined ? s.fieldKeys : []);

  const customColsRes = buildCustomFieldColumns(rawSystemCols, rawFieldKeys);
  if (!customColsRes.ok) {
    return customColsRes;
  }

  const allowedColumns = customColsRes.value.allowedColumns;

  const rawId = Object.hasOwn(s, 'id')
    ? s.id
    : (Object.hasOwn(s, 'fieldDefinitionId') ? s.fieldDefinitionId : undefined);

  if (rawId !== undefined && (typeof rawId !== 'string' || rawId.length === 0 || rawId !== rawId.trim())) {
    return err(new ValidationError({ field: 'id', reason: 'invalid_type' }));
  }

  const rawKey = Object.hasOwn(s, 'key') ? s.key : undefined;
  if (rawKey !== undefined && !isValidFieldKey(rawKey)) {
    return err(new ValidationError({ field: 'key', reason: 'invalid_key' }));
  }
  if (rawKey !== undefined && RESERVED_FIELD_KEYS.has(rawKey)) {
    return err(new ValidationError({ field: 'key', reason: 'reserved_key' }));
  }

  const hasWhereEquals = Object.hasOwn(s, 'whereEquals') && s.whereEquals !== undefined;
  if (!hasWhereEquals && rawId === undefined && rawKey === undefined) {
    return err(new ValidationError({ field: 'id', reason: 'invalid_type' }));
  }

  const whereColumns: string[] = ['entity_type_id'];
  const valuesMap: Record<string, unknown> = {
    tenant_id: tenantId,
    entity_type_id: entityTypeId,
  };

  if (hasWhereEquals) {
    if (!Array.isArray(s.whereEquals)) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'invalid_type' }));
    }
    for (let i = 0; i < s.whereEquals.length; i++) {
      const col = s.whereEquals[i];
      if (typeof col !== 'string') {
        return err(new ValidationError({ field: 'whereEquals', reason: 'invalid_type' }));
      }
      if (col !== 'tenant_id' && col !== 'entity_type_id' && !whereColumns.includes(col)) {
        whereColumns.push(col);
        const val = Object.hasOwn(s, col)
          ? s[col]
          : (Object.hasOwn(s, snakeToCamel(col)) ? s[snakeToCamel(col)] : undefined);
        valuesMap[col] = val;
      }
    }
  } else if (rawId !== undefined) {
    whereColumns.push('id');
    valuesMap.id = rawId;
  } else if (rawKey !== undefined && !Object.hasOwn(s, 'setColumns')) {
    whereColumns.push('key');
    valuesMap.key = rawKey;
  }

  const setColumns: string[] = [];

  const rawFieldType = Object.hasOwn(s, 'fieldType')
    ? s.fieldType
    : (Object.hasOwn(s, 'field_type') ? s.field_type : (Object.hasOwn(s, 'type') ? s.type : undefined));

  if (rawFieldType !== undefined) {
    if (!isValidCoreFieldType(rawFieldType)) {
      return err(new ValidationError({ field: 'field_type', reason: 'unknown_type' }));
    }
    setColumns.push('field_type');
    valuesMap.field_type = rawFieldType;
  }

  const rawRequired = Object.hasOwn(s, 'isRequired')
    ? s.isRequired
    : (Object.hasOwn(s, 'is_required') ? s.is_required : (Object.hasOwn(s, 'required') ? s.required : undefined));

  if (rawRequired !== undefined) {
    if (typeof rawRequired !== 'boolean') {
      return err(new ValidationError({ field: 'is_required', reason: 'invalid_type' }));
    }
    setColumns.push('is_required');
    valuesMap.is_required = rawRequired;
  }

  const rawRules = Object.hasOwn(s, 'validationRules')
    ? s.validationRules
    : (Object.hasOwn(s, 'validation_rules') ? s.validation_rules : undefined);

  if (rawRules !== undefined) {
    if (typeof rawRules !== 'object' || rawRules === null || Array.isArray(rawRules)) {
      return err(new ValidationError({ field: 'validation_rules', reason: 'invalid_type' }));
    }
    setColumns.push('validation_rules');
    valuesMap.validation_rules = Object.freeze(rawRules);
  }

  const rawLabel = Object.hasOwn(s, 'label') ? s.label : undefined;
  if (rawLabel !== undefined) {
    if (typeof rawLabel !== 'string') {
      return err(new ValidationError({ field: 'label', reason: 'invalid_type' }));
    }
    setColumns.push('label');
    valuesMap.label = rawLabel;
  }

  const rawUpdatedAt = Object.hasOwn(s, 'updated_at')
    ? s.updated_at
    : (Object.hasOwn(s, 'updatedAt') ? s.updatedAt : undefined);
  if (rawUpdatedAt !== undefined) {
    setColumns.push('updated_at');
    valuesMap.updated_at = rawUpdatedAt;
  }

  if (rawKey !== undefined && whereColumns.includes('id') && !whereColumns.includes('key')) {
    setColumns.push('key');
    valuesMap.key = rawKey;
  }

  if (Object.hasOwn(s, 'setColumns') && s.setColumns !== undefined) {
    if (!Array.isArray(s.setColumns)) {
      return err(new ValidationError({ field: 'setColumns', reason: 'invalid_type' }));
    }
    for (let i = 0; i < s.setColumns.length; i++) {
      const col = s.setColumns[i];
      if (typeof col !== 'string') {
        return err(new ValidationError({ field: 'setColumns', reason: 'invalid_type' }));
      }
      if (!setColumns.includes(col)) {
        setColumns.push(col);
      }
      if (Object.hasOwn(s, col)) {
        valuesMap[col] = s[col];
      } else if (Object.hasOwn(s, snakeToCamel(col))) {
        valuesMap[col] = s[snakeToCamel(col)];
      }
    }
  }

  if (Object.hasOwn(s, 'columns') && s.columns !== undefined && Array.isArray(s.columns)) {
    for (const col of s.columns) {
      if (typeof col === 'string') {
        if (!setColumns.includes(col) && !whereColumns.includes(col) && col !== 'tenant_id') {
          setColumns.push(col);
        }
      }
    }
  }

  const propKeys = Object.keys(s);
  for (let i = 0; i < propKeys.length; i++) {
    const prop = propKeys[i]!;
    if (!SPEC_CONTROL_FIELDS.has(prop) && s[prop] !== undefined) {
      const col = camelToSnake(prop);
      if (!setColumns.includes(col) && !setColumns.includes(prop)) {
        setColumns.push(col);
        valuesMap[col] = s[prop];
      }
    }
  }

  if (setColumns.length === 0) {
    return err(new ValidationError({ field: 'setColumns', reason: 'empty_columns' }));
  }

  for (const col of setColumns) {
    if (!allowedColumns.includes(col)) {
      return err(new ValidationError({ field: 'columns', reason: 'column_not_allowed' }));
    }
  }

  const table = Object.hasOwn(s, 'table') && typeof s.table === 'string' ? s.table : 'field_definitions';
  const returning = Object.hasOwn(s, 'returning') ? (s.returning as readonly string[]) : undefined;

  const allowedColumnsForScoped = allowedColumns.includes('tenant_id')
    ? allowedColumns
    : ['tenant_id', ...allowedColumns];

  const scopedUpdateRes = buildScopedUpdateQuery({
    table,
    tenantColumn: 'tenant_id',
    setColumns,
    allowedColumns: allowedColumnsForScoped,
    whereEquals: whereColumns,
    ...(returning !== undefined && { returning }),
  });

  if (!scopedUpdateRes.ok) {
    return scopedUpdateRes;
  }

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
function validateEntityTypeReturning(
  rawReturning: unknown,
): Result<readonly string[] | undefined, ValidationError> {
  if (rawReturning === undefined) {
    return ok(undefined);
  }
  if (!Array.isArray(rawReturning)) {
    return err(new ValidationError({ field: 'returning', reason: 'invalid_type' }));
  }
  const allowedColumns: readonly string[] = ENTITY_TYPES_SYSTEM_COLUMNS;
  for (const col of rawReturning) {
    if (typeof col !== 'string' || !allowedColumns.includes(col)) {
      return err(new ValidationError({ field: 'returning', reason: 'column_not_allowed' }));
    }
  }
  return ok(rawReturning as readonly string[]);
}

export function buildEntityTypeUpdate(
  spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }

  const s = spec as Record<string, unknown>;

  const tenantId = Object.hasOwn(s, 'tenantId') ? s.tenantId : undefined;
  if (typeof tenantId !== 'string' || tenantId.length === 0 || tenantId !== tenantId.trim()) {
    return err(new ValidationError({ field: 'tenantId', reason: 'invalid_type' }));
  }

  const rawId = Object.hasOwn(s, 'id') ? s.id : undefined;
  if (typeof rawId !== 'string' || rawId.length === 0 || rawId !== rawId.trim()) {
    return err(new ValidationError({ field: 'id', reason: 'invalid_type' }));
  }

  // Менять можно только name и slug: любой посторонний ключ довода
  // (is_system, tenant_id, updated_at и прочее) — отказ, а не молчаливый пропуск.
  for (const key of Object.keys(s)) {
    if (!ENTITY_TYPE_UPDATE_SPEC_KEYS.has(key)) {
      return err(new ValidationError({ field: 'setColumns', reason: 'column_not_allowed' }));
    }
  }

  const rawName = Object.hasOwn(s, 'name') ? s.name : undefined;
  if (rawName !== undefined && (typeof rawName !== 'string' || rawName.trim().length === 0)) {
    return err(new ValidationError({ field: 'name', reason: 'invalid_type' }));
  }

  const rawSlug = Object.hasOwn(s, 'slug') ? s.slug : undefined;
  if (rawSlug !== undefined && (typeof rawSlug !== 'string' || !ENTITY_TYPE_SLUG_REGEX.test(rawSlug))) {
    return err(new ValidationError({ field: 'slug', reason: 'invalid_slug' }));
  }

  if (rawName === undefined && rawSlug === undefined) {
    return err(new ValidationError({ field: 'setColumns', reason: 'empty_columns' }));
  }

  const returningRes = validateEntityTypeReturning(Object.hasOwn(s, 'returning') ? s.returning : undefined);
  if (!returningRes.ok) {
    return returningRes;
  }
  const returning = returningRes.value;

  const allowedColumns: readonly string[] = ENTITY_TYPES_SYSTEM_COLUMNS;

  const valuesMap: Record<string, unknown> = {
    tenant_id: tenantId,
    id: rawId,
  };
  const setColumns: string[] = [];
  if (rawName !== undefined) {
    setColumns.push('name');
    valuesMap.name = rawName;
  }
  if (rawSlug !== undefined) {
    setColumns.push('slug');
    valuesMap.slug = rawSlug;
  }

  const scopedUpdateRes = buildScopedUpdateQuery({
    table: 'entity_types',
    tenantColumn: 'tenant_id',
    setColumns,
    allowedColumns,
    whereEquals: ['id'],
    ...(returning !== undefined && { returning }),
  });

  if (!scopedUpdateRes.ok) {
    return scopedUpdateRes;
  }

  // updated_at — текущее время базы, не значение из довода.
  const baseSql = scopedUpdateRes.value.sql;
  const whereIdx = baseSql.indexOf(' WHERE ');
  if (whereIdx < 0) {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }
  const sql = `${baseSql.slice(0, whereIdx)}, "updated_at" = now()${baseSql.slice(whereIdx)}`;

  const values: unknown[] = [];
  for (let i = 0; i < scopedUpdateRes.value.parameterOrder.length; i++) {
    const col = scopedUpdateRes.value.parameterOrder[i]!;
    values.push(valuesMap[col]);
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

export function buildEntityTypeDelete(
  spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }

  const s = spec as Record<string, unknown>;

  const tenantId = Object.hasOwn(s, 'tenantId') ? s.tenantId : undefined;
  if (typeof tenantId !== 'string' || tenantId.length === 0 || tenantId !== tenantId.trim()) {
    return err(new ValidationError({ field: 'tenantId', reason: 'invalid_type' }));
  }

  const rawId = Object.hasOwn(s, 'id') ? s.id : undefined;
  if (typeof rawId !== 'string' || rawId.length === 0 || rawId !== rawId.trim()) {
    return err(new ValidationError({ field: 'id', reason: 'invalid_type' }));
  }

  const returningRes = validateEntityTypeReturning(Object.hasOwn(s, 'returning') ? s.returning : undefined);
  if (!returningRes.ok) {
    return returningRes;
  }
  const returning = returningRes.value;

  const allowedColumns: readonly string[] = ENTITY_TYPES_SYSTEM_COLUMNS;

  const scopedDeleteRes = buildScopedDeleteQuery({
    table: 'entity_types',
    tenantColumn: 'tenant_id',
    allowedColumns,
    whereEquals: ['id'],
    ...(returning !== undefined && { returning }),
  });

  if (!scopedDeleteRes.ok) {
    return scopedDeleteRes;
  }

  // Служебный вид снять нельзя: условие is_system = false входит в сам запрос.
  const baseSql = scopedDeleteRes.value.sql;
  const guard = ' AND "is_system" = false';
  const returningIdx = baseSql.indexOf(' RETURNING ');
  const sql = returningIdx < 0
    ? `${baseSql}${guard}`
    : `${baseSql.slice(0, returningIdx)}${guard}${baseSql.slice(returningIdx)}`;

  const valuesMap: Record<string, unknown> = {
    tenant_id: tenantId,
    id: rawId,
  };
  const values: unknown[] = [];
  for (let i = 0; i < scopedDeleteRes.value.parameterOrder.length; i++) {
    const col = scopedDeleteRes.value.parameterOrder[i]!;
    values.push(valuesMap[col]);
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
