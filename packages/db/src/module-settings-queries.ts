import {
  type Result,
  ok,
  err,
  ValidationError,
} from '@krona/core';
import { type EntityRecordWrite, validatePlaceholders } from './entity-record-write.js';
import { buildCustomFieldColumns } from './custom-field-columns.js';
import { buildSelectQuery } from './select-query.js';
import { buildScopedUpsertQuery, buildScopedDeleteQuery } from './scoped-write.js';

export const MODULE_SETTINGS_SYSTEM_COLUMNS = Object.freeze([
  'id',
  'tenant_id',
  'module_id',
  'values',
  'created_at',
  'updated_at',
] as const);

export interface ModuleSettingsSelectSpec {
  readonly tenantId: string;
  readonly moduleId: string;
  readonly table?: string;
  readonly columns?: readonly string[];
  readonly allowedColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly customFieldKeys?: readonly string[];
  readonly fieldKeys?: readonly string[];
  readonly whereEquals?: readonly string[];
  readonly limit?: number;
  readonly [key: string]: unknown;
}

export interface ModuleSettingsUpsertSpec {
  readonly tenantId: string;
  readonly moduleId: string;
  readonly values: Readonly<Record<string, unknown>>;
  readonly id?: string;
  readonly createdAt?: string | Date | number;
  readonly updatedAt?: string | Date | number;
  readonly table?: string;
  readonly columns?: readonly string[];
  readonly allowedColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly customFieldKeys?: readonly string[];
  readonly fieldKeys?: readonly string[];
  readonly conflictColumns?: readonly string[];
  readonly updateColumns?: readonly string[];
  readonly returning?: readonly string[];
  readonly [key: string]: unknown;
}

export interface ModuleSettingsDeleteSpec {
  readonly tenantId: string;
  readonly moduleId: string;
  readonly table?: string;
  readonly allowedColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly customFieldKeys?: readonly string[];
  readonly fieldKeys?: readonly string[];
  readonly whereEquals?: readonly string[];
  readonly returning?: readonly string[];
  readonly [key: string]: unknown;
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
  'moduleId',
  'module_id',
  'module',
  'moduleName',
  'module_name',
  'values',
  'settings',
  'settingsValues',
  'settings_values',
  'id',
  'recordId',
  'createdAt',
  'created_at',
  'updatedAt',
  'updated_at',
  'table',
  'columns',
  'allowedColumns',
  'allowedSystemColumns',
  'systemColumns',
  'customFieldKeys',
  'fieldKeys',
  'conflictColumns',
  'updateColumns',
  'whereEquals',
  'returning',
  'limit',
]);

function extractTenantId(s: Record<string, unknown>): Result<string, ValidationError> {
  const tenantId = Object.hasOwn(s, 'tenantId')
    ? s.tenantId
    : (Object.hasOwn(s, 'tenant_id') ? s.tenant_id : undefined);

  if (typeof tenantId !== 'string' || tenantId.length === 0 || tenantId !== tenantId.trim()) {
    return err(new ValidationError({ field: 'tenantId', reason: 'invalid_type' }));
  }

  return ok(tenantId);
}

function extractModuleId(s: Record<string, unknown>): Result<string, ValidationError> {
  const rawModuleId = Object.hasOwn(s, 'moduleId')
    ? s.moduleId
    : Object.hasOwn(s, 'module_id')
      ? s.module_id
      : Object.hasOwn(s, 'module')
        ? s.module
        : Object.hasOwn(s, 'moduleName')
          ? s.moduleName
          : Object.hasOwn(s, 'module_name')
            ? s.module_name
            : undefined;

  if (
    rawModuleId === undefined ||
    rawModuleId === null ||
    (typeof rawModuleId === 'string' && rawModuleId.trim() === '')
  ) {
    return err(new ValidationError({ field: 'moduleId', reason: 'required' }));
  }

  if (typeof rawModuleId !== 'string' || rawModuleId !== rawModuleId.trim()) {
    return err(new ValidationError({ field: 'moduleId', reason: 'invalid_type' }));
  }

  return ok(rawModuleId);
}

function resolveAllowedColumns(
  s: Record<string, unknown>,
): Result<readonly string[], ValidationError> {
  if (Object.hasOwn(s, 'allowedColumns') && s.allowedColumns !== undefined && !Array.isArray(s.allowedColumns)) {
    return err(new ValidationError({ field: 'allowedColumns', reason: 'invalid_type' }));
  }
  if (Object.hasOwn(s, 'systemColumns') && s.systemColumns !== undefined && !Array.isArray(s.systemColumns)) {
    return err(new ValidationError({ field: 'systemColumns', reason: 'invalid_type' }));
  }
  if (Object.hasOwn(s, 'customFieldKeys') && s.customFieldKeys !== undefined && !Array.isArray(s.customFieldKeys)) {
    return err(new ValidationError({ field: 'customFieldKeys', reason: 'invalid_type' }));
  }
  if (Object.hasOwn(s, 'fieldKeys') && s.fieldKeys !== undefined && !Array.isArray(s.fieldKeys)) {
    return err(new ValidationError({ field: 'fieldKeys', reason: 'invalid_type' }));
  }

  const rawSystemCols = Object.hasOwn(s, 'systemColumns') && s.systemColumns !== undefined
    ? s.systemColumns
    : (Object.hasOwn(s, 'allowedColumns') && s.allowedColumns !== undefined
        ? s.allowedColumns
        : (Object.hasOwn(s, 'allowedSystemColumns') && s.allowedSystemColumns !== undefined
            ? s.allowedSystemColumns
            : MODULE_SETTINGS_SYSTEM_COLUMNS));

  const rawFieldKeys = Object.hasOwn(s, 'customFieldKeys') && s.customFieldKeys !== undefined
    ? s.customFieldKeys
    : (Object.hasOwn(s, 'fieldKeys') && s.fieldKeys !== undefined ? s.fieldKeys : []);

  const customColsRes = buildCustomFieldColumns(rawSystemCols, rawFieldKeys);
  if (!customColsRes.ok) {
    return customColsRes;
  }

  return ok(customColsRes.value.allowedColumns);
}

export function buildModuleSettingsSelect(
  spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }

  const s = spec as Record<string, unknown>;

  const tenantRes = extractTenantId(s);
  if (!tenantRes.ok) {
    return tenantRes;
  }
  const tenantId = tenantRes.value;

  const moduleRes = extractModuleId(s);
  if (!moduleRes.ok) {
    return moduleRes;
  }
  const moduleId = moduleRes.value;

  if (Object.hasOwn(s, 'table') && s.table !== undefined && typeof s.table !== 'string') {
    return err(new ValidationError({ field: 'table', reason: 'invalid_type' }));
  }
  const table = typeof s.table === 'string' ? s.table : 'module_settings';

  const allowedColsRes = resolveAllowedColumns(s);
  if (!allowedColsRes.ok) {
    return allowedColsRes;
  }
  const allowedColumns = allowedColsRes.value;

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

  const whereCols: string[] = ['tenant_id', 'module_id'];
  const values: unknown[] = [tenantId, moduleId];

  const seenWhere = new Set<string>();
  if (Object.hasOwn(s, 'whereEquals') && s.whereEquals !== undefined) {
    if (!Array.isArray(s.whereEquals)) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'invalid_type' }));
    }
    for (let i = 0; i < s.whereEquals.length; i++) {
      const col = s.whereEquals[i];
      if (typeof col !== 'string' || !allowedColumns.includes(col)) {
        return err(new ValidationError({ field: 'whereEquals', reason: 'column_not_allowed' }));
      }
      if (seenWhere.has(col)) {
        return err(new ValidationError({ field: 'whereEquals', reason: 'duplicate_column' }));
      }
      seenWhere.add(col);
      if (!whereCols.includes(col)) {
        whereCols.push(col);
        const val = Object.hasOwn(s, col)
          ? s[col]
          : (Object.hasOwn(s, snakeToCamel(col)) ? s[snakeToCamel(col)] : undefined);
        values.push(val);
      }
    }
  }

  let limit: number | undefined;
  if (Object.hasOwn(s, 'limit') && s.limit !== undefined) {
    if (typeof s.limit !== 'number' || !Number.isSafeInteger(s.limit) || s.limit < 0) {
      return err(new ValidationError({ field: 'limit', reason: 'invalid_limit' }));
    }
    limit = s.limit;
  }

  const selectRes = buildSelectQuery({
    table,
    columns: selectColumns,
    allowedColumns,
    whereEquals: whereCols,
    ...(limit !== undefined ? { limit } : {}),
  });

  if (!selectRes.ok) {
    return selectRes;
  }

  if (!validatePlaceholders(selectRes.value, values.length)) {
    return err(new ValidationError({ field: 'values', reason: 'placeholder_mismatch' }));
  }

  return ok(
    Object.freeze({
      sql: selectRes.value,
      values: Object.freeze(values),
    }),
  );
}

export function buildModuleSettingsUpsert(
  spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }

  const s = spec as Record<string, unknown>;

  const tenantRes = extractTenantId(s);
  if (!tenantRes.ok) {
    return tenantRes;
  }
  const tenantId = tenantRes.value;

  const moduleRes = extractModuleId(s);
  if (!moduleRes.ok) {
    return moduleRes;
  }
  const moduleId = moduleRes.value;

  const rawValues = Object.hasOwn(s, 'values')
    ? s.values
    : Object.hasOwn(s, 'settings')
      ? s.settings
      : Object.hasOwn(s, 'settingsValues')
        ? s.settingsValues
        : Object.hasOwn(s, 'settings_values')
          ? s.settings_values
          : undefined;

  if (rawValues === undefined) {
    return err(new ValidationError({ field: 'values', reason: 'required' }));
  }

  if (rawValues === null || typeof rawValues !== 'object' || Array.isArray(rawValues)) {
    return err(new ValidationError({ field: 'values', reason: 'invalid_type' }));
  }

  const cleanValues: Record<string, unknown> = Object.create(null);
  const keys = Object.keys(rawValues as Record<string, unknown>);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i]!;
    if (k !== '__proto__' && k !== 'constructor' && k !== 'prototype') {
      cleanValues[k] = (rawValues as Record<string, unknown>)[k];
    }
  }
  const frozenValues = Object.freeze({ ...cleanValues });

  if (Object.hasOwn(s, 'table') && s.table !== undefined && typeof s.table !== 'string') {
    return err(new ValidationError({ field: 'table', reason: 'invalid_type' }));
  }
  const table = typeof s.table === 'string' ? s.table : 'module_settings';

  const allowedColsRes = resolveAllowedColumns(s);
  if (!allowedColsRes.ok) {
    return allowedColsRes;
  }
  const allowedColumns = allowedColsRes.value;

  const rawId = Object.hasOwn(s, 'id')
    ? s.id
    : Object.hasOwn(s, 'recordId')
      ? s.recordId
      : undefined;

  if (rawId !== undefined) {
    if (typeof rawId !== 'string' || rawId.length === 0 || rawId !== rawId.trim()) {
      return err(new ValidationError({ field: 'id', reason: 'invalid_type' }));
    }
  }

  const rawCreatedAt = Object.hasOwn(s, 'createdAt')
    ? s.createdAt
    : Object.hasOwn(s, 'created_at')
      ? s.created_at
      : undefined;

  const rawUpdatedAt = Object.hasOwn(s, 'updatedAt')
    ? s.updatedAt
    : Object.hasOwn(s, 'updated_at')
      ? s.updated_at
      : undefined;

  const valuesMap: Record<string, unknown> = {
    tenant_id: tenantId,
    module_id: moduleId,
    values: frozenValues,
  };

  const columnsList: string[] = ['module_id', 'values'];

  if (rawId !== undefined) {
    columnsList.push('id');
    valuesMap.id = rawId;
  }

  if (rawCreatedAt !== undefined) {
    columnsList.push('created_at');
    valuesMap.created_at = rawCreatedAt;
  }

  if (rawUpdatedAt !== undefined) {
    columnsList.push('updated_at');
    valuesMap.updated_at = rawUpdatedAt;
  }

  const propKeys = Object.keys(s);
  for (let i = 0; i < propKeys.length; i++) {
    const prop = propKeys[i]!;
    if (!SPEC_CONTROL_FIELDS.has(prop) && s[prop] !== undefined) {
      const col = camelToSnake(prop);
      if (!columnsList.includes(col) && allowedColumns.includes(col) && col !== 'tenant_id') {
        columnsList.push(col);
        valuesMap[col] = s[prop];
      }
    }
  }

  let finalColumnsList: string[];
  if (Object.hasOwn(s, 'columns') && s.columns !== undefined) {
    if (!Array.isArray(s.columns)) {
      return err(new ValidationError({ field: 'columns', reason: 'invalid_type' }));
    }
    for (const col of s.columns) {
      if (typeof col !== 'string' || (!allowedColumns.includes(col) && col !== 'tenant_id')) {
        return err(new ValidationError({ field: 'columns', reason: 'column_not_allowed' }));
      }
    }
    finalColumnsList = (s.columns as readonly string[]).filter((c) => c !== 'tenant_id');
  } else {
    finalColumnsList = columnsList;
  }

  for (const col of finalColumnsList) {
    if (!Object.hasOwn(valuesMap, col)) {
      const val = Object.hasOwn(s, col)
        ? s[col]
        : (Object.hasOwn(s, snakeToCamel(col)) ? s[snakeToCamel(col)] : undefined);
      valuesMap[col] = val;
    }
  }

  let conflictColumns: readonly string[];
  if (Object.hasOwn(s, 'conflictColumns') && s.conflictColumns !== undefined) {
    if (!Array.isArray(s.conflictColumns)) {
      return err(new ValidationError({ field: 'conflictColumns', reason: 'invalid_type' }));
    }
    conflictColumns = s.conflictColumns as readonly string[];
  } else {
    conflictColumns = ['tenant_id', 'module_id'];
  }

  let updateColumns: readonly string[];
  if (Object.hasOwn(s, 'updateColumns') && s.updateColumns !== undefined) {
    if (!Array.isArray(s.updateColumns)) {
      return err(new ValidationError({ field: 'updateColumns', reason: 'invalid_type' }));
    }
    updateColumns = s.updateColumns as readonly string[];
  } else {
    const defaultUpdateCols = finalColumnsList.filter(
      (c) => c !== 'tenant_id' && c !== 'module_id' && c !== 'id' && c !== 'created_at',
    );
    updateColumns = defaultUpdateCols.length > 0 ? defaultUpdateCols : ['values'];
  }

  let returning: readonly string[] | undefined;
  if (Object.hasOwn(s, 'returning') && s.returning !== undefined) {
    if (!Array.isArray(s.returning)) {
      return err(new ValidationError({ field: 'returning', reason: 'invalid_type' }));
    }
    returning = s.returning as readonly string[];
  }

  const scopedUpsertRes = buildScopedUpsertQuery({
    table,
    tenantColumn: 'tenant_id',
    columns: finalColumnsList,
    conflictColumns,
    updateColumns,
    allowedColumns,
    ...(returning !== undefined && { returning }),
  });

  if (!scopedUpsertRes.ok) {
    return scopedUpsertRes;
  }

  const values: unknown[] = [];
  for (let i = 0; i < scopedUpsertRes.value.parameterOrder.length; i++) {
    const col = scopedUpsertRes.value.parameterOrder[i]!;
    values.push(valuesMap[col]);
  }

  if (!validatePlaceholders(scopedUpsertRes.value.sql, values.length)) {
    return err(new ValidationError({ field: 'values', reason: 'placeholder_mismatch' }));
  }

  return ok(
    Object.freeze({
      sql: scopedUpsertRes.value.sql,
      values: Object.freeze(values),
    }),
  );
}

export function buildModuleSettingsDelete(
  spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }

  const s = spec as Record<string, unknown>;

  const tenantRes = extractTenantId(s);
  if (!tenantRes.ok) {
    return tenantRes;
  }
  const tenantId = tenantRes.value;

  const moduleRes = extractModuleId(s);
  if (!moduleRes.ok) {
    return moduleRes;
  }
  const moduleId = moduleRes.value;

  if (Object.hasOwn(s, 'table') && s.table !== undefined && typeof s.table !== 'string') {
    return err(new ValidationError({ field: 'table', reason: 'invalid_type' }));
  }
  const table = typeof s.table === 'string' ? s.table : 'module_settings';

  const allowedColsRes = resolveAllowedColumns(s);
  if (!allowedColsRes.ok) {
    return allowedColsRes;
  }
  const allowedColumns = allowedColsRes.value;

  const deleteWhereEquals: string[] = ['module_id'];
  const valuesMap: Record<string, unknown> = {
    tenant_id: tenantId,
    module_id: moduleId,
  };

  const seenWhere = new Set<string>();
  if (Object.hasOwn(s, 'whereEquals') && s.whereEquals !== undefined) {
    if (!Array.isArray(s.whereEquals)) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'invalid_type' }));
    }
    for (let i = 0; i < s.whereEquals.length; i++) {
      const col = s.whereEquals[i];
      if (typeof col !== 'string' || !allowedColumns.includes(col)) {
        return err(new ValidationError({ field: 'whereEquals', reason: 'column_not_allowed' }));
      }
      if (seenWhere.has(col)) {
        return err(new ValidationError({ field: 'whereEquals', reason: 'duplicate_column' }));
      }
      seenWhere.add(col);
      if (col !== 'tenant_id' && !deleteWhereEquals.includes(col)) {
        deleteWhereEquals.push(col);
        const val = Object.hasOwn(s, col)
          ? s[col]
          : (Object.hasOwn(s, snakeToCamel(col)) ? s[snakeToCamel(col)] : undefined);
        valuesMap[col] = val;
      }
    }
  }

  let returning: readonly string[] | undefined;
  if (Object.hasOwn(s, 'returning') && s.returning !== undefined) {
    if (!Array.isArray(s.returning)) {
      return err(new ValidationError({ field: 'returning', reason: 'invalid_type' }));
    }
    returning = s.returning as readonly string[];
  }

  const scopedDeleteRes = buildScopedDeleteQuery({
    table,
    tenantColumn: 'tenant_id',
    whereEquals: deleteWhereEquals,
    allowedColumns,
    ...(returning !== undefined && { returning }),
  });

  if (!scopedDeleteRes.ok) {
    return scopedDeleteRes;
  }

  const values: unknown[] = [];
  for (let i = 0; i < scopedDeleteRes.value.parameterOrder.length; i++) {
    const col = scopedDeleteRes.value.parameterOrder[i]!;
    values.push(valuesMap[col]);
  }

  if (!validatePlaceholders(scopedDeleteRes.value.sql, values.length)) {
    return err(new ValidationError({ field: 'values', reason: 'placeholder_mismatch' }));
  }

  return ok(
    Object.freeze({
      sql: scopedDeleteRes.value.sql,
      values: Object.freeze(values),
    }),
  );
}

