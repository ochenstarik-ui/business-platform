import {
  type Result,
  ok,
  err,
  ValidationError,
} from '@krona/core';
import { type EntityRecordWrite, validatePlaceholders } from './entity-record-write.js';
import { buildCustomFieldColumns } from './custom-field-columns.js';
import { buildScopedUpsertQuery } from './scoped-write.js';
import { buildSelectQuery } from './select-query.js';

export const INBOX_SYSTEM_COLUMNS = Object.freeze([
  'id',
  'tenant_id',
  'consumer',
  'idempotency_key',
  'event_type',
  'content_fingerprint',
  'processed_at',
] as const);

export interface InboxClaimSpec {
  readonly tenantId: string;
  readonly consumer: string;
  readonly idempotencyKey: string;
  readonly contentFingerprint?: string;
  readonly eventType?: string;
  readonly id?: string;
  readonly processedAt?: string | Date | number;
  readonly table?: string;
  readonly columns?: readonly string[];
  readonly allowedColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly customFieldKeys?: readonly string[];
  readonly fieldKeys?: readonly string[];
  readonly returning?: readonly string[];
  readonly [key: string]: unknown;
}

export interface InboxLookupSpec {
  readonly tenantId: string;
  readonly consumer: string;
  readonly idempotencyKey: string;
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
  'consumer',
  'consumer_name',
  'consumerName',
  'idempotencyKey',
  'idempotency_key',
  'key',
  'eventType',
  'event_type',
  'type',
  'contentFingerprint',
  'content_fingerprint',
  'fingerprint',
  'id',
  'recordId',
  'inboxId',
  'processedAt',
  'processed_at',
  'createdAt',
  'created_at',
  'table',
  'columns',
  'allowedColumns',
  'allowedSystemColumns',
  'systemColumns',
  'customFieldKeys',
  'fieldKeys',
  'whereEquals',
  'returning',
  'limit',
]);

export function buildInboxClaim(
  spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }

  const s = spec as Record<string, unknown>;

  const tenantId = hasOwn(s, 'tenantId')
    ? s.tenantId
    : (hasOwn(s, 'tenant_id') ? s.tenant_id : undefined);

  if (typeof tenantId !== 'string' || tenantId.length === 0 || tenantId !== tenantId.trim()) {
    return err(new ValidationError({ field: 'tenantId', reason: 'invalid_type' }));
  }

  const rawConsumer = hasOwn(s, 'consumer')
    ? s.consumer
    : (hasOwn(s, 'consumer_name')
        ? s.consumer_name
        : (hasOwn(s, 'consumerName') ? s.consumerName : undefined));

  if (rawConsumer === undefined || rawConsumer === null) {
    return err(new ValidationError({ field: 'consumer', reason: 'required' }));
  }

  if (typeof rawConsumer !== 'string') {
    return err(new ValidationError({ field: 'consumer', reason: 'invalid_type' }));
  }

  if (
    rawConsumer.length === 0 ||
    rawConsumer.trim().length === 0 ||
    rawConsumer !== rawConsumer.trim()
  ) {
    return err(new ValidationError({ field: 'consumer', reason: 'required' }));
  }

  const consumer = rawConsumer;

  const rawIdempotencyKey = hasOwn(s, 'idempotencyKey')
    ? s.idempotencyKey
    : (hasOwn(s, 'idempotency_key')
        ? s.idempotency_key
        : (hasOwn(s, 'key') ? s.key : undefined));

  if (rawIdempotencyKey === undefined || rawIdempotencyKey === null) {
    return err(new ValidationError({ field: 'idempotencyKey', reason: 'required' }));
  }

  if (typeof rawIdempotencyKey !== 'string') {
    return err(new ValidationError({ field: 'idempotencyKey', reason: 'invalid_type' }));
  }

  if (
    rawIdempotencyKey.length === 0 ||
    rawIdempotencyKey.trim().length === 0 ||
    rawIdempotencyKey !== rawIdempotencyKey.trim()
  ) {
    return err(new ValidationError({ field: 'idempotencyKey', reason: 'required' }));
  }

  const idempotencyKey = rawIdempotencyKey;

  const rawContentFingerprint = hasOwn(s, 'contentFingerprint')
    ? s.contentFingerprint
    : (hasOwn(s, 'content_fingerprint')
        ? s.content_fingerprint
        : (hasOwn(s, 'fingerprint') ? s.fingerprint : undefined));

  if (rawContentFingerprint !== undefined) {
    if (
      typeof rawContentFingerprint !== 'string' ||
      rawContentFingerprint.length === 0 ||
      rawContentFingerprint !== rawContentFingerprint.trim()
    ) {
      return err(new ValidationError({ field: 'contentFingerprint', reason: 'invalid_type' }));
    }
  }

  const rawEventType = hasOwn(s, 'eventType')
    ? s.eventType
    : (hasOwn(s, 'event_type') ? s.event_type : (hasOwn(s, 'type') ? s.type : undefined));

  if (rawEventType !== undefined) {
    if (
      typeof rawEventType !== 'string' ||
      rawEventType.length === 0 ||
      rawEventType !== rawEventType.trim()
    ) {
      return err(new ValidationError({ field: 'eventType', reason: 'invalid_type' }));
    }
  }

  const rawId = hasOwn(s, 'id')
    ? s.id
    : (hasOwn(s, 'recordId') ? s.recordId : (hasOwn(s, 'inboxId') ? s.inboxId : undefined));

  if (rawId !== undefined) {
    if (typeof rawId !== 'string' || rawId.length === 0 || rawId !== rawId.trim()) {
      return err(new ValidationError({ field: 'id', reason: 'invalid_type' }));
    }
  }

  const rawProcessedAt = hasOwn(s, 'processedAt')
    ? s.processedAt
    : (hasOwn(s, 'processed_at')
        ? s.processed_at
        : (hasOwn(s, 'createdAt') ? s.createdAt : (hasOwn(s, 'created_at') ? s.created_at : undefined)));

  const rawSystemCols = hasOwn(s, 'systemColumns') && s.systemColumns !== undefined
    ? s.systemColumns
    : (hasOwn(s, 'allowedColumns') && s.allowedColumns !== undefined
        ? s.allowedColumns
        : (hasOwn(s, 'allowedSystemColumns') && s.allowedSystemColumns !== undefined
            ? s.allowedSystemColumns
            : INBOX_SYSTEM_COLUMNS));

  const rawFieldKeys = hasOwn(s, 'customFieldKeys') && s.customFieldKeys !== undefined
    ? s.customFieldKeys
    : (hasOwn(s, 'fieldKeys') && s.fieldKeys !== undefined ? s.fieldKeys : []);

  const customColsRes = buildCustomFieldColumns(rawSystemCols, rawFieldKeys);
  if (!customColsRes.ok) {
    return customColsRes;
  }

  const allowedColumns = customColsRes.value.allowedColumns;

  const valuesMap: Record<string, unknown> = {
    tenant_id: tenantId,
    consumer,
    idempotency_key: idempotencyKey,
  };

  const columnsList: string[] = ['consumer', 'idempotency_key'];

  if (rawContentFingerprint !== undefined) {
    columnsList.push('content_fingerprint');
    valuesMap.content_fingerprint = rawContentFingerprint;
  }

  if (rawEventType !== undefined) {
    columnsList.push('event_type');
    valuesMap.event_type = rawEventType;
  }

  if (rawId !== undefined) {
    columnsList.push('id');
    valuesMap.id = rawId;
  }

  if (rawProcessedAt !== undefined) {
    columnsList.push('processed_at');
    valuesMap.processed_at = rawProcessedAt;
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

  let returningList: readonly string[] | undefined;
  if (hasOwn(s, 'returning') && s.returning !== undefined) {
    if (!Array.isArray(s.returning)) {
      return err(new ValidationError({ field: 'returning', reason: 'invalid_type' }));
    }
    for (const col of s.returning) {
      if (typeof col !== 'string' || !allowedColumns.includes(col)) {
        return err(new ValidationError({ field: 'returning', reason: 'column_not_allowed' }));
      }
    }
    returningList = s.returning as readonly string[];
  } else {
    returningList = allowedColumns;
  }

  const table = hasOwn(s, 'table') && typeof s.table === 'string' ? s.table : 'inbox';

  const scopedUpsertRes = buildScopedUpsertQuery({
    table,
    tenantColumn: 'tenant_id',
    columns: finalColumnsList,
    conflictColumns: ['tenant_id', 'consumer', 'idempotency_key'],
    updateColumns: [],
    allowedColumns,
    ...(returningList !== undefined && { returning: returningList }),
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

export function buildInboxLookup(
  spec: unknown,
): Result<EntityRecordWrite, ValidationError> {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }

  const s = spec as Record<string, unknown>;

  const tenantId = hasOwn(s, 'tenantId')
    ? s.tenantId
    : (hasOwn(s, 'tenant_id') ? s.tenant_id : undefined);

  if (typeof tenantId !== 'string' || tenantId.length === 0 || tenantId !== tenantId.trim()) {
    return err(new ValidationError({ field: 'tenantId', reason: 'invalid_type' }));
  }

  const rawConsumer = hasOwn(s, 'consumer')
    ? s.consumer
    : (hasOwn(s, 'consumer_name')
        ? s.consumer_name
        : (hasOwn(s, 'consumerName') ? s.consumerName : undefined));

  if (rawConsumer === undefined || rawConsumer === null) {
    return err(new ValidationError({ field: 'consumer', reason: 'required' }));
  }

  if (typeof rawConsumer !== 'string') {
    return err(new ValidationError({ field: 'consumer', reason: 'invalid_type' }));
  }

  if (
    rawConsumer.length === 0 ||
    rawConsumer.trim().length === 0 ||
    rawConsumer !== rawConsumer.trim()
  ) {
    return err(new ValidationError({ field: 'consumer', reason: 'required' }));
  }

  const consumer = rawConsumer;

  const rawIdempotencyKey = hasOwn(s, 'idempotencyKey')
    ? s.idempotencyKey
    : (hasOwn(s, 'idempotency_key')
        ? s.idempotency_key
        : (hasOwn(s, 'key') ? s.key : undefined));

  if (rawIdempotencyKey === undefined || rawIdempotencyKey === null) {
    return err(new ValidationError({ field: 'idempotencyKey', reason: 'required' }));
  }

  if (typeof rawIdempotencyKey !== 'string') {
    return err(new ValidationError({ field: 'idempotencyKey', reason: 'invalid_type' }));
  }

  if (
    rawIdempotencyKey.length === 0 ||
    rawIdempotencyKey.trim().length === 0 ||
    rawIdempotencyKey !== rawIdempotencyKey.trim()
  ) {
    return err(new ValidationError({ field: 'idempotencyKey', reason: 'required' }));
  }

  const idempotencyKey = rawIdempotencyKey;

  const rawSystemCols = hasOwn(s, 'systemColumns') && s.systemColumns !== undefined
    ? s.systemColumns
    : (hasOwn(s, 'allowedColumns') && s.allowedColumns !== undefined
        ? s.allowedColumns
        : (hasOwn(s, 'allowedSystemColumns') && s.allowedSystemColumns !== undefined
            ? s.allowedSystemColumns
            : INBOX_SYSTEM_COLUMNS));

  const rawFieldKeys = hasOwn(s, 'customFieldKeys') && s.customFieldKeys !== undefined
    ? s.customFieldKeys
    : (hasOwn(s, 'fieldKeys') && s.fieldKeys !== undefined ? s.fieldKeys : []);

  const customColsRes = buildCustomFieldColumns(rawSystemCols, rawFieldKeys);
  if (!customColsRes.ok) {
    return customColsRes;
  }

  const allowedColumns = customColsRes.value.allowedColumns;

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

  const table = hasOwn(s, 'table') && typeof s.table === 'string' ? s.table : 'inbox';

  const whereCols: string[] = ['tenant_id', 'consumer', 'idempotency_key'];
  const values: unknown[] = [tenantId, consumer, idempotencyKey];

  if (hasOwn(s, 'whereEquals') && s.whereEquals !== undefined) {
    if (!Array.isArray(s.whereEquals)) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'invalid_type' }));
    }
    for (let i = 0; i < s.whereEquals.length; i++) {
      const col = s.whereEquals[i];
      if (typeof col !== 'string' || !allowedColumns.includes(col)) {
        return err(new ValidationError({ field: 'whereEquals', reason: 'column_not_allowed' }));
      }
      if (!whereCols.includes(col)) {
        whereCols.push(col);
        const val = hasOwn(s, col)
          ? s[col]
          : (hasOwn(s, snakeToCamel(col)) ? s[snakeToCamel(col)] : undefined);
        values.push(val);
      }
    }
  }

  const selectRes = buildSelectQuery({
    table,
    columns: selectColumns,
    allowedColumns,
    whereEquals: whereCols,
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
