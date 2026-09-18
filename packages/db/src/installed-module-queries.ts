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

export const INSTALLED_MODULES_SYSTEM_COLUMNS = Object.freeze([
  'id',
  'tenant_id',
  'module_id',
  'installed_version',
  'service_url',
  'api_prefix',
  'state',
  'manifest',
  'created_at',
  'updated_at',
] as const);

export type InstalledModuleSystemColumn = typeof INSTALLED_MODULES_SYSTEM_COLUMNS[number];

export const INSTALLED_MODULE_STATES = Object.freeze([
  'installed',
  'enabled',
  'disabled',
] as const);

export type InstalledModuleState = typeof INSTALLED_MODULE_STATES[number];

export interface InstalledModuleSelectSpec {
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

export interface InstalledModulesSelectSpec {
  readonly tenantId: string;
  readonly state?: InstalledModuleState | string;
  readonly table?: string;
  readonly columns?: readonly string[];
  readonly allowedColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly customFieldKeys?: readonly string[];
  readonly fieldKeys?: readonly string[];
  readonly whereEquals?: readonly string[];
  readonly limit?: number;
  readonly offset?: number;
  readonly [key: string]: unknown;
}

export interface InstalledModuleUpsertSpec {
  readonly tenantId: string;
  readonly moduleId: string;
  readonly serviceUrl: string;
  readonly installedVersion?: string;
  readonly version?: string;
  readonly serviceAddress?: string;
  readonly apiPrefix?: string | null;
  readonly pathPrefix?: string | null;
  readonly state?: InstalledModuleState | string;
  readonly manifest?: Readonly<Record<string, unknown>>;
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

export interface InstalledModuleDeleteSpec {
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

export type ModuleRegistrySelectSpec = InstalledModuleSelectSpec;
export type ModuleRegistrySelectAllSpec = InstalledModulesSelectSpec;
export type ModuleRegistryUpsertSpec = InstalledModuleUpsertSpec;
export type ModuleRegistryDeleteSpec = InstalledModuleDeleteSpec;

function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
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
  'serviceUrl',
  'service_url',
  'serviceAddress',
  'service_address',
  'installedVersion',
  'installed_version',
  'version',
  'apiPrefix',
  'api_prefix',
  'pathPrefix',
  'path_prefix',
  'state',
  'status',
  'manifest',
  'manifestSnapshot',
  'manifest_snapshot',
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
  'offset',
]);

function extractTenantId(s: Record<string, unknown>): Result<string, ValidationError> {
  const tenantId = hasOwn(s, 'tenantId')
    ? s.tenantId
    : (hasOwn(s, 'tenant_id') ? s.tenant_id : undefined);

  if (
    tenantId === undefined ||
    tenantId === null ||
    (typeof tenantId === 'string' && tenantId.trim() === '')
  ) {
    return err(new ValidationError({ field: 'tenantId', reason: 'required' }));
  }

  if (typeof tenantId !== 'string' || tenantId !== tenantId.trim()) {
    return err(new ValidationError({ field: 'tenantId', reason: 'invalid_type' }));
  }

  return ok(tenantId);
}

function extractModuleId(s: Record<string, unknown>): Result<string, ValidationError> {
  const rawModuleId = hasOwn(s, 'moduleId')
    ? s.moduleId
    : hasOwn(s, 'module_id')
      ? s.module_id
      : hasOwn(s, 'module')
        ? s.module
        : hasOwn(s, 'moduleName')
          ? s.moduleName
          : hasOwn(s, 'module_name')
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

function extractServiceUrl(s: Record<string, unknown>): Result<string, ValidationError> {
  const rawServiceUrl = hasOwn(s, 'serviceUrl')
    ? s.serviceUrl
    : hasOwn(s, 'service_url')
      ? s.service_url
      : hasOwn(s, 'serviceAddress')
        ? s.serviceAddress
        : hasOwn(s, 'service_address')
          ? s.service_address
          : undefined;

  if (
    rawServiceUrl === undefined ||
    rawServiceUrl === null ||
    (typeof rawServiceUrl === 'string' && rawServiceUrl.trim() === '')
  ) {
    return err(new ValidationError({ field: 'serviceUrl', reason: 'required' }));
  }

  if (typeof rawServiceUrl !== 'string' || rawServiceUrl !== rawServiceUrl.trim()) {
    return err(new ValidationError({ field: 'serviceUrl', reason: 'invalid_type' }));
  }

  return ok(rawServiceUrl);
}

function extractState(s: Record<string, unknown>): Result<InstalledModuleState, ValidationError> {
  const rawState = hasOwn(s, 'state')
    ? s.state
    : (hasOwn(s, 'status') ? s.status : undefined);

  if (rawState === undefined || rawState === null) {
    return ok('installed');
  }

  if (typeof rawState !== 'string') {
    return err(new ValidationError({ field: 'state', reason: 'invalid_type' }));
  }

  if (!INSTALLED_MODULE_STATES.includes(rawState as InstalledModuleState)) {
    return err(new ValidationError({ field: 'state', reason: 'invalid_state' }));
  }

  return ok(rawState as InstalledModuleState);
}

function extractVersion(s: Record<string, unknown>): Result<string, ValidationError> {
  const rawVersion = hasOwn(s, 'installedVersion')
    ? s.installedVersion
    : hasOwn(s, 'installed_version')
      ? s.installed_version
      : hasOwn(s, 'version')
        ? s.version
        : undefined;

  if (rawVersion === undefined || rawVersion === null) {
    return ok('');
  }

  if (typeof rawVersion !== 'string' || rawVersion !== rawVersion.trim()) {
    return err(new ValidationError({ field: 'installedVersion', reason: 'invalid_type' }));
  }

  return ok(rawVersion);
}

function extractApiPrefix(s: Record<string, unknown>): Result<string | null, ValidationError> {
  const rawPrefix = hasOwn(s, 'apiPrefix')
    ? s.apiPrefix
    : hasOwn(s, 'api_prefix')
      ? s.api_prefix
      : hasOwn(s, 'pathPrefix')
        ? s.pathPrefix
        : hasOwn(s, 'path_prefix')
          ? s.path_prefix
          : undefined;

  if (rawPrefix === undefined || rawPrefix === null) {
    return ok(null);
  }

  if (typeof rawPrefix !== 'string' || rawPrefix !== rawPrefix.trim()) {
    return err(new ValidationError({ field: 'apiPrefix', reason: 'invalid_type' }));
  }

  return ok(rawPrefix);
}

function extractManifest(
  s: Record<string, unknown>,
): Result<Readonly<Record<string, unknown>>, ValidationError> {
  const rawManifest = hasOwn(s, 'manifest')
    ? s.manifest
    : hasOwn(s, 'manifestSnapshot')
      ? s.manifestSnapshot
      : hasOwn(s, 'manifest_snapshot')
        ? s.manifest_snapshot
        : undefined;

  if (rawManifest === undefined || rawManifest === null) {
    return ok(Object.freeze(Object.create(null)));
  }

  if (typeof rawManifest !== 'object' || Array.isArray(rawManifest)) {
    return err(new ValidationError({ field: 'manifest', reason: 'invalid_type' }));
  }

  const cleanValues: Record<string, unknown> = Object.create(null);
  const keys = Object.keys(rawManifest as Record<string, unknown>);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i]!;
    if (k !== '__proto__' && k !== 'constructor' && k !== 'prototype') {
      cleanValues[k] = (rawManifest as Record<string, unknown>)[k];
    }
  }
  return ok(Object.freeze(cleanValues));
}

function resolveAllowedColumns(
  s: Record<string, unknown>,
): Result<readonly string[], ValidationError> {
  if (hasOwn(s, 'allowedColumns') && s.allowedColumns !== undefined && !Array.isArray(s.allowedColumns)) {
    return err(new ValidationError({ field: 'allowedColumns', reason: 'invalid_type' }));
  }
  if (hasOwn(s, 'systemColumns') && s.systemColumns !== undefined && !Array.isArray(s.systemColumns)) {
    return err(new ValidationError({ field: 'systemColumns', reason: 'invalid_type' }));
  }
  if (hasOwn(s, 'customFieldKeys') && s.customFieldKeys !== undefined && !Array.isArray(s.customFieldKeys)) {
    return err(new ValidationError({ field: 'customFieldKeys', reason: 'invalid_type' }));
  }
  if (hasOwn(s, 'fieldKeys') && s.fieldKeys !== undefined && !Array.isArray(s.fieldKeys)) {
    return err(new ValidationError({ field: 'fieldKeys', reason: 'invalid_type' }));
  }

  const rawSystemCols = hasOwn(s, 'systemColumns') && s.systemColumns !== undefined
    ? s.systemColumns
    : (hasOwn(s, 'allowedColumns') && s.allowedColumns !== undefined
        ? s.allowedColumns
        : (hasOwn(s, 'allowedSystemColumns') && s.allowedSystemColumns !== undefined
            ? s.allowedSystemColumns
            : INSTALLED_MODULES_SYSTEM_COLUMNS));

  const rawFieldKeys = hasOwn(s, 'customFieldKeys') && s.customFieldKeys !== undefined
    ? s.customFieldKeys
    : (hasOwn(s, 'fieldKeys') && s.fieldKeys !== undefined ? s.fieldKeys : []);

  const customColsRes = buildCustomFieldColumns(rawSystemCols, rawFieldKeys);
  if (!customColsRes.ok) {
    return customColsRes;
  }

  return ok(customColsRes.value.allowedColumns);
}

export function buildInstalledModuleSelect(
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

  if (hasOwn(s, 'table') && s.table !== undefined && typeof s.table !== 'string') {
    return err(new ValidationError({ field: 'table', reason: 'invalid_type' }));
  }
  const table = typeof s.table === 'string' ? s.table : 'installed_modules';

  const allowedColsRes = resolveAllowedColumns(s);
  if (!allowedColsRes.ok) {
    return allowedColsRes;
  }
  const allowedColumns = allowedColsRes.value;

  let selectColumns: readonly string[];
  if (hasOwn(s, 'columns') && s.columns !== undefined) {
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
  if (hasOwn(s, 'whereEquals') && s.whereEquals !== undefined) {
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
        const val = hasOwn(s, col)
          ? s[col]
          : (hasOwn(s, snakeToCamel(col)) ? s[snakeToCamel(col)] : undefined);
        values.push(val);
      }
    }
  }

  let limit: number | undefined;
  if (hasOwn(s, 'limit') && s.limit !== undefined) {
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

export function buildInstalledModulesSelect(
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

  if (hasOwn(s, 'table') && s.table !== undefined && typeof s.table !== 'string') {
    return err(new ValidationError({ field: 'table', reason: 'invalid_type' }));
  }
  const table = typeof s.table === 'string' ? s.table : 'installed_modules';

  const allowedColsRes = resolveAllowedColumns(s);
  if (!allowedColsRes.ok) {
    return allowedColsRes;
  }
  const allowedColumns = allowedColsRes.value;

  let selectColumns: readonly string[];
  if (hasOwn(s, 'columns') && s.columns !== undefined) {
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

  const whereCols: string[] = ['tenant_id'];
  const values: unknown[] = [tenantId];

  const rawState = hasOwn(s, 'state')
    ? s.state
    : (hasOwn(s, 'status') ? s.status : undefined);

  if (rawState !== undefined && rawState !== null) {
    if (typeof rawState !== 'string') {
      return err(new ValidationError({ field: 'state', reason: 'invalid_type' }));
    }
    if (!INSTALLED_MODULE_STATES.includes(rawState as InstalledModuleState)) {
      return err(new ValidationError({ field: 'state', reason: 'invalid_state' }));
    }
    whereCols.push('state');
    values.push(rawState);
  }

  const seenWhere = new Set<string>();
  if (hasOwn(s, 'whereEquals') && s.whereEquals !== undefined) {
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
        const val = hasOwn(s, col)
          ? s[col]
          : (hasOwn(s, snakeToCamel(col)) ? s[snakeToCamel(col)] : undefined);
        values.push(val);
      }
    }
  }

  let limit: number | undefined;
  if (hasOwn(s, 'limit') && s.limit !== undefined) {
    if (typeof s.limit !== 'number' || !Number.isSafeInteger(s.limit) || s.limit < 0) {
      return err(new ValidationError({ field: 'limit', reason: 'invalid_limit' }));
    }
    limit = s.limit;
  }

  let offset: number | undefined;
  if (hasOwn(s, 'offset') && s.offset !== undefined) {
    if (typeof s.offset !== 'number' || !Number.isSafeInteger(s.offset) || s.offset < 0) {
      return err(new ValidationError({ field: 'offset', reason: 'invalid_offset' }));
    }
    offset = s.offset;
  }

  const selectRes = buildSelectQuery({
    table,
    columns: selectColumns,
    allowedColumns,
    whereEquals: whereCols,
    ...(limit !== undefined ? { limit } : {}),
    ...(offset !== undefined ? { offset } : {}),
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

export function buildInstalledModuleUpsert(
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

  const serviceRes = extractServiceUrl(s);
  if (!serviceRes.ok) {
    return serviceRes;
  }
  const serviceUrl = serviceRes.value;

  const stateRes = extractState(s);
  if (!stateRes.ok) {
    return stateRes;
  }
  const state = stateRes.value;

  const versionRes = extractVersion(s);
  if (!versionRes.ok) {
    return versionRes;
  }
  const installedVersion = versionRes.value;

  const apiPrefixRes = extractApiPrefix(s);
  if (!apiPrefixRes.ok) {
    return apiPrefixRes;
  }
  const apiPrefix = apiPrefixRes.value;

  const manifestRes = extractManifest(s);
  if (!manifestRes.ok) {
    return manifestRes;
  }
  const manifest = manifestRes.value;

  if (hasOwn(s, 'table') && s.table !== undefined && typeof s.table !== 'string') {
    return err(new ValidationError({ field: 'table', reason: 'invalid_type' }));
  }
  const table = typeof s.table === 'string' ? s.table : 'installed_modules';

  const allowedColsRes = resolveAllowedColumns(s);
  if (!allowedColsRes.ok) {
    return allowedColsRes;
  }
  const allowedColumns = allowedColsRes.value;

  const rawId = hasOwn(s, 'id')
    ? s.id
    : (hasOwn(s, 'recordId') ? s.recordId : undefined);

  if (rawId !== undefined) {
    if (typeof rawId !== 'string' || rawId.length === 0 || rawId !== rawId.trim()) {
      return err(new ValidationError({ field: 'id', reason: 'invalid_type' }));
    }
  }

  const rawCreatedAt = hasOwn(s, 'createdAt')
    ? s.createdAt
    : (hasOwn(s, 'created_at') ? s.created_at : undefined);

  const rawUpdatedAt = hasOwn(s, 'updatedAt')
    ? s.updatedAt
    : (hasOwn(s, 'updated_at') ? s.updated_at : undefined);

  const valuesMap: Record<string, unknown> = {
    tenant_id: tenantId,
    module_id: moduleId,
    service_url: serviceUrl,
    installed_version: installedVersion,
    api_prefix: apiPrefix,
    state,
    manifest,
  };

  const columnsList: string[] = [
    'module_id',
    'service_url',
    'installed_version',
    'api_prefix',
    'state',
    'manifest',
  ];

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
  if (hasOwn(s, 'columns') && s.columns !== undefined) {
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
    if (!hasOwn(valuesMap, col)) {
      const val = hasOwn(s, col)
        ? s[col]
        : (hasOwn(s, snakeToCamel(col)) ? s[snakeToCamel(col)] : undefined);
      valuesMap[col] = val;
    }
  }

  let conflictColumns: readonly string[];
  if (hasOwn(s, 'conflictColumns') && s.conflictColumns !== undefined) {
    if (!Array.isArray(s.conflictColumns)) {
      return err(new ValidationError({ field: 'conflictColumns', reason: 'invalid_type' }));
    }
    conflictColumns = s.conflictColumns as readonly string[];
  } else {
    conflictColumns = ['tenant_id', 'module_id'];
  }

  let updateColumns: readonly string[];
  if (hasOwn(s, 'updateColumns') && s.updateColumns !== undefined) {
    if (!Array.isArray(s.updateColumns)) {
      return err(new ValidationError({ field: 'updateColumns', reason: 'invalid_type' }));
    }
    updateColumns = s.updateColumns as readonly string[];
  } else {
    const defaultUpdateCols = finalColumnsList.filter(
      (c) => c !== 'tenant_id' && c !== 'module_id' && c !== 'id' && c !== 'created_at',
    );
    updateColumns = defaultUpdateCols.length > 0 ? defaultUpdateCols : ['service_url'];
  }

  let returning: readonly string[] | undefined;
  if (hasOwn(s, 'returning') && s.returning !== undefined) {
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

export function buildInstalledModuleDelete(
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

  if (hasOwn(s, 'table') && s.table !== undefined && typeof s.table !== 'string') {
    return err(new ValidationError({ field: 'table', reason: 'invalid_type' }));
  }
  const table = typeof s.table === 'string' ? s.table : 'installed_modules';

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
  if (hasOwn(s, 'whereEquals') && s.whereEquals !== undefined) {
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
        const val = hasOwn(s, col)
          ? s[col]
          : (hasOwn(s, snakeToCamel(col)) ? s[snakeToCamel(col)] : undefined);
        valuesMap[col] = val;
      }
    }
  }

  let returning: readonly string[] | undefined;
  if (hasOwn(s, 'returning') && s.returning !== undefined) {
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

export const buildInstalledModuleSelectAll = buildInstalledModulesSelect;
export const buildModuleRegistrySelect = buildInstalledModuleSelect;
export const buildModuleRegistrySelectAll = buildInstalledModulesSelect;
export const buildModuleRegistryUpsert = buildInstalledModuleUpsert;
export const buildModuleRegistryDelete = buildInstalledModuleDelete;
