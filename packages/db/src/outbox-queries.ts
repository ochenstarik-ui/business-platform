import {
  type Result,
  ok,
  err,
  ValidationError,
  type DeliveryState,
} from '@krona/core';
import { type EntityRecordWrite, validatePlaceholders } from './entity-record-write.js';
import { buildCustomFieldColumns } from './custom-field-columns.js';
import { buildScopedInsertQuery, buildScopedUpdateQuery } from './scoped-write.js';
import { quoteIdentifier } from './quote-identifier.js';
import { quoteQualifiedIdentifier } from './quote-qualified.js';
import { buildOrderByClause, type SortSpec } from './order-by.js';

export const OUTBOX_SYSTEM_COLUMNS = Object.freeze([
  'id',
  'tenant_id',
  'event_type',
  'payload',
  'idempotency_key',
  'partition_key',
  'state',
  'attempt_count',
  'next_attempt_at',
  'last_error_kind',
  'created_at',
  'updated_at',
] as const);

export interface OutboxInsertSpec {
  readonly tenantId: string;
  readonly idempotencyKey: string;
  readonly eventType?: string;
  readonly payload?: Readonly<Record<string, unknown>>;
  readonly partitionKey?: string;
  readonly state?: DeliveryState | string;
  readonly attemptCount?: number;
  readonly nextAttemptAt?: string | Date | number | null;
  readonly lastErrorKind?: string | null;
  readonly id?: string;
  readonly createdAt?: string | Date | number;
  readonly updatedAt?: string | Date | number;
  readonly table?: string;
  readonly columns?: readonly string[];
  readonly allowedColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly customFieldKeys?: readonly string[];
  readonly fieldKeys?: readonly string[];
  readonly returning?: readonly string[];
  readonly [key: string]: unknown;
}

export interface OutboxClaimSpec {
  readonly tenantId: string;
  readonly limit?: number;
  readonly batchSize?: number;
  readonly now?: string | Date | number;
  readonly nowMs?: number;
  readonly currentTime?: string | Date | number;
  readonly state?: DeliveryState | string;
  readonly table?: string;
  readonly columns?: readonly string[];
  readonly allowedColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly customFieldKeys?: readonly string[];
  readonly fieldKeys?: readonly string[];
  readonly whereEquals?: readonly string[];
  readonly orderBy?: readonly SortSpec[];
  readonly forUpdate?: boolean;
  readonly skipLocked?: boolean;
  readonly [key: string]: unknown;
}

export interface OutboxUpdateSpec {
  readonly tenantId: string;
  readonly id?: string;
  readonly recordId?: string;
  readonly outboxId?: string;
  readonly state?: DeliveryState | string;
  readonly attemptCount?: number;
  readonly nextAttemptAt?: string | Date | number | null;
  readonly lastErrorKind?: string | null;
  readonly updatedAt?: string | Date | number;
  readonly table?: string;
  readonly whereEquals?: readonly string[];
  readonly setColumns?: readonly string[];
  readonly columns?: readonly string[];
  readonly allowedColumns?: readonly string[];
  readonly allowedSystemColumns?: readonly string[];
  readonly systemColumns?: readonly string[];
  readonly customFieldKeys?: readonly string[];
  readonly fieldKeys?: readonly string[];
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
  'id',
  'recordId',
  'outboxId',
  'eventId',
  'event_id',
  'eventType',
  'event_type',
  'type',
  'payload',
  'data',
  'fields',
  'content',
  'idempotencyKey',
  'idempotency_key',
  'partitionKey',
  'partition_key',
  'state',
  'deliveryState',
  'delivery_state',
  'status',
  'attemptCount',
  'attempt_count',
  'attempts',
  'nextAttemptAt',
  'next_attempt_at',
  'lastErrorKind',
  'last_error_kind',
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
  'whereEquals',
  'setColumns',
  'returning',
  'orderBy',
  'limit',
  'batchSize',
  'batch_size',
  'offset',
  'now',
  'nowMs',
  'currentTime',
  'forUpdate',
  'skipLocked',
]);
export function buildOutboxInsert(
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

  const rawIdempotencyKey = Object.hasOwn(s, 'idempotencyKey')
    ? s.idempotencyKey
    : (Object.hasOwn(s, 'idempotency_key') ? s.idempotency_key : undefined);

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

  const rawPayload = Object.hasOwn(s, 'payload')
    ? s.payload
    : (Object.hasOwn(s, 'content')
        ? s.content
        : (Object.hasOwn(s, 'data') ? s.data : (Object.hasOwn(s, 'fields') ? s.fields : undefined)));

  let payloadObject: Readonly<Record<string, unknown>> = Object.freeze({});

  if (rawPayload !== undefined) {
    if (typeof rawPayload !== 'object' || rawPayload === null || Array.isArray(rawPayload)) {
      return err(new ValidationError({ field: 'payload', reason: 'invalid_type' }));
    }
    payloadObject = Object.freeze({ ...(rawPayload as Record<string, unknown>) });
  }

  const rawEventType = Object.hasOwn(s, 'eventType')
    ? s.eventType
    : (Object.hasOwn(s, 'event_type') ? s.event_type : (Object.hasOwn(s, 'type') ? s.type : undefined));

  if (rawEventType !== undefined) {
    if (
      typeof rawEventType !== 'string' ||
      rawEventType.length === 0 ||
      rawEventType !== rawEventType.trim()
    ) {
      return err(new ValidationError({ field: 'eventType', reason: 'invalid_type' }));
    }
  }

  const rawPartitionKey = Object.hasOwn(s, 'partitionKey')
    ? s.partitionKey
    : (Object.hasOwn(s, 'partition_key') ? s.partition_key : undefined);

  if (rawPartitionKey !== undefined) {
    if (
      typeof rawPartitionKey !== 'string' ||
      rawPartitionKey.length === 0 ||
      rawPartitionKey !== rawPartitionKey.trim()
    ) {
      return err(new ValidationError({ field: 'partitionKey', reason: 'invalid_type' }));
    }
  }

  const rawState = Object.hasOwn(s, 'state')
    ? s.state
    : (Object.hasOwn(s, 'deliveryState')
        ? s.deliveryState
        : (Object.hasOwn(s, 'status') ? s.status : undefined));

  if (rawState !== undefined) {
    if (typeof rawState !== 'string' || rawState.length === 0 || rawState !== rawState.trim()) {
      return err(new ValidationError({ field: 'state', reason: 'invalid_type' }));
    }
  }

  const rawAttemptCount = Object.hasOwn(s, 'attemptCount')
    ? s.attemptCount
    : (Object.hasOwn(s, 'attempt_count')
        ? s.attempt_count
        : (Object.hasOwn(s, 'attempts') ? s.attempts : undefined));

  if (rawAttemptCount !== undefined) {
    if (
      typeof rawAttemptCount !== 'number' ||
      !Number.isInteger(rawAttemptCount) ||
      rawAttemptCount < 0
    ) {
      return err(new ValidationError({ field: 'attemptCount', reason: 'invalid_type' }));
    }
  }

  const rawId = Object.hasOwn(s, 'id')
    ? s.id
    : (Object.hasOwn(s, 'recordId') ? s.recordId : (Object.hasOwn(s, 'eventId') ? s.eventId : undefined));

  if (rawId !== undefined) {
    if (typeof rawId !== 'string' || rawId.length === 0 || rawId !== rawId.trim()) {
      return err(new ValidationError({ field: 'id', reason: 'invalid_type' }));
    }
  }

  const rawSystemCols = Object.hasOwn(s, 'systemColumns') && s.systemColumns !== undefined
    ? s.systemColumns
    : (Object.hasOwn(s, 'allowedColumns') && s.allowedColumns !== undefined
        ? s.allowedColumns
        : (Object.hasOwn(s, 'allowedSystemColumns') && s.allowedSystemColumns !== undefined
            ? s.allowedSystemColumns
            : OUTBOX_SYSTEM_COLUMNS));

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
    idempotency_key: idempotencyKey,
  };

  const columnsList: string[] = ['idempotency_key'];

  if (rawEventType !== undefined) {
    columnsList.push('event_type');
    valuesMap.event_type = rawEventType;
  }

  columnsList.push('payload');
  valuesMap.payload = payloadObject;

  if (rawPartitionKey !== undefined) {
    columnsList.push('partition_key');
    valuesMap.partition_key = rawPartitionKey;
  }

  if (rawState !== undefined) {
    columnsList.push('state');
    valuesMap.state = rawState;
  }

  if (rawAttemptCount !== undefined) {
    columnsList.push('attempt_count');
    valuesMap.attempt_count = rawAttemptCount;
  }

  if (rawId !== undefined) {
    columnsList.push('id');
    valuesMap.id = rawId;
  }

  const rawNextAttemptAt = Object.hasOwn(s, 'nextAttemptAt')
    ? s.nextAttemptAt
    : (Object.hasOwn(s, 'next_attempt_at') ? s.next_attempt_at : undefined);
  if (rawNextAttemptAt !== undefined) {
    columnsList.push('next_attempt_at');
    valuesMap.next_attempt_at = rawNextAttemptAt;
  }

  const rawLastErrorKind = Object.hasOwn(s, 'lastErrorKind')
    ? s.lastErrorKind
    : (Object.hasOwn(s, 'last_error_kind') ? s.last_error_kind : undefined);
  if (rawLastErrorKind !== undefined) {
    columnsList.push('last_error_kind');
    valuesMap.last_error_kind = rawLastErrorKind;
  }

  const rawCreatedAt = Object.hasOwn(s, 'createdAt')
    ? s.createdAt
    : (Object.hasOwn(s, 'created_at') ? s.created_at : undefined);
  if (rawCreatedAt !== undefined) {
    columnsList.push('created_at');
    valuesMap.created_at = rawCreatedAt;
  }

  const rawUpdatedAt = Object.hasOwn(s, 'updatedAt')
    ? s.updatedAt
    : (Object.hasOwn(s, 'updated_at') ? s.updated_at : undefined);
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

  const table = Object.hasOwn(s, 'table') && typeof s.table === 'string' ? s.table : 'outbox';
  const returning = Object.hasOwn(s, 'returning') && Array.isArray(s.returning)
    ? (s.returning as readonly string[])
    : undefined;

  const scopedInsertRes = buildScopedInsertQuery({
    table,
    tenantColumn: 'tenant_id',
    columns: finalColumnsList,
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

export function buildOutboxClaim(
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
            : OUTBOX_SYSTEM_COLUMNS));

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

  const table = Object.hasOwn(s, 'table') && typeof s.table === 'string' ? s.table : 'outbox';
  const tableRes = quoteQualifiedIdentifier(table);
  if (!tableRes.ok) {
    return tableRes;
  }

  const quotedSelectCols: string[] = [];
  for (const col of selectColumns) {
    const qRes = quoteIdentifier(col);
    if (!qRes.ok) return qRes;
    quotedSelectCols.push(qRes.value);
  }

  const rawLimit = Object.hasOwn(s, 'limit')
    ? s.limit
    : (Object.hasOwn(s, 'batchSize') ? s.batchSize : (Object.hasOwn(s, 'batch_size') ? s.batch_size : undefined));

  if (rawLimit !== undefined) {
    if (typeof rawLimit !== 'number' || !Number.isSafeInteger(rawLimit) || rawLimit <= 0) {
      return err(new ValidationError({ field: 'limit', reason: 'invalid_limit' }));
    }
  }
  const limitValue = rawLimit !== undefined ? rawLimit : 10;

  const rawState = Object.hasOwn(s, 'state')
    ? s.state
    : (Object.hasOwn(s, 'deliveryState')
        ? s.deliveryState
        : (Object.hasOwn(s, 'status') ? s.status : undefined));

  const stateValue = rawState !== undefined ? rawState : 'pending';

  const rawNow = Object.hasOwn(s, 'now')
    ? s.now
    : (Object.hasOwn(s, 'nowMs')
        ? s.nowMs
        : (Object.hasOwn(s, 'currentTime')
            ? s.currentTime
            : (Object.hasOwn(s, 'nextAttemptAt') ? s.nextAttemptAt : undefined)));

  const nowValue = rawNow !== undefined ? rawNow : new Date().toISOString();

  const tenantColRes = quoteIdentifier('tenant_id');
  if (!tenantColRes.ok) return tenantColRes;
  const stateColRes = quoteIdentifier('state');
  if (!stateColRes.ok) return stateColRes;
  const nextAttemptColRes = quoteIdentifier('next_attempt_at');
  if (!nextAttemptColRes.ok) return nextAttemptColRes;
  const createdColRes = quoteIdentifier('created_at');
  if (!createdColRes.ok) return createdColRes;

  const values: unknown[] = [tenantId, stateValue, nowValue];

  const whereParts: string[] = [
    `${tenantColRes.value} = $1`,
    `${stateColRes.value} = $2`,
    `(${nextAttemptColRes.value} IS NULL OR ${nextAttemptColRes.value} <= $3)`,
  ];

  if (Object.hasOwn(s, 'whereEquals') && s.whereEquals !== undefined) {
    if (!Array.isArray(s.whereEquals)) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'invalid_type' }));
    }
    for (let i = 0; i < s.whereEquals.length; i++) {
      const col = s.whereEquals[i];
      if (typeof col !== 'string' || !allowedColumns.includes(col)) {
        return err(new ValidationError({ field: 'whereEquals', reason: 'column_not_allowed' }));
      }
      if (col !== 'tenant_id' && col !== 'state' && col !== 'next_attempt_at') {
        const qCol = quoteIdentifier(col);
        if (!qCol.ok) return qCol;
        const paramIdx = values.length + 1;
        whereParts.push(`${qCol.value} = $${paramIdx}`);
        const val = Object.hasOwn(s, col)
          ? s[col]
          : (Object.hasOwn(s, snakeToCamel(col)) ? s[snakeToCamel(col)] : undefined);
        values.push(val);
      }
    }
  }

  let orderBySql: string;
  if (Object.hasOwn(s, 'orderBy') && s.orderBy !== undefined) {
    const orderRes = buildOrderByClause(s.orderBy as readonly SortSpec[], allowedColumns);
    if (!orderRes.ok) return orderRes;
    orderBySql = orderRes.value;
  } else {
    orderBySql = `ORDER BY ${createdColRes.value} ASC`;
  }

  const limitIdx = values.length + 1;
  values.push(limitValue);

  let sql = `SELECT ${quotedSelectCols.join(', ')} FROM ${tableRes.value} WHERE ${whereParts.join(' AND ')} ${orderBySql} LIMIT $${limitIdx}`;

  if (s.forUpdate === true || s.skipLocked === true) {
    sql += ' FOR UPDATE SKIP LOCKED';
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

export function buildOutboxUpdate(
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

  const rawId = Object.hasOwn(s, 'id')
    ? s.id
    : (Object.hasOwn(s, 'recordId') ? s.recordId : (Object.hasOwn(s, 'outboxId') ? s.outboxId : undefined));

  if (
    rawId === undefined ||
    rawId === null ||
    typeof rawId !== 'string' ||
    rawId.length === 0 ||
    rawId !== rawId.trim()
  ) {
    return err(new ValidationError({ field: 'id', reason: 'invalid_type' }));
  }

  const rawSystemCols = Object.hasOwn(s, 'systemColumns') && s.systemColumns !== undefined
    ? s.systemColumns
    : (Object.hasOwn(s, 'allowedColumns') && s.allowedColumns !== undefined
        ? s.allowedColumns
        : (Object.hasOwn(s, 'allowedSystemColumns') && s.allowedSystemColumns !== undefined
            ? s.allowedSystemColumns
            : OUTBOX_SYSTEM_COLUMNS));

  const rawFieldKeys = Object.hasOwn(s, 'customFieldKeys') && s.customFieldKeys !== undefined
    ? s.customFieldKeys
    : (Object.hasOwn(s, 'fieldKeys') && s.fieldKeys !== undefined ? s.fieldKeys : []);

  const customColsRes = buildCustomFieldColumns(rawSystemCols, rawFieldKeys);
  if (!customColsRes.ok) {
    return customColsRes;
  }

  const allowedColumns = customColsRes.value.allowedColumns;

  if (Object.hasOwn(s, 'columns') && s.columns !== undefined) {
    if (!Array.isArray(s.columns)) {
      return err(new ValidationError({ field: 'columns', reason: 'invalid_type' }));
    }
    for (const col of s.columns) {
      if (typeof col !== 'string' || (!allowedColumns.includes(col) && col !== 'tenant_id')) {
        return err(new ValidationError({ field: 'setColumns', reason: 'column_not_allowed' }));
      }
    }
  }

  const setColumns: string[] = [];
  const valuesMap: Record<string, unknown> = {
    tenant_id: tenantId,
    id: rawId,
  };

  const rawState = Object.hasOwn(s, 'state')
    ? s.state
    : (Object.hasOwn(s, 'toState')
        ? s.toState
        : (Object.hasOwn(s, 'to') ? s.to : (Object.hasOwn(s, 'status') ? s.status : undefined)));

  if (rawState !== undefined) {
    if (typeof rawState !== 'string' || rawState.length === 0 || rawState !== rawState.trim()) {
      return err(new ValidationError({ field: 'state', reason: 'invalid_type' }));
    }
    setColumns.push('state');
    valuesMap.state = rawState;
  }

  const rawAttemptCount = Object.hasOwn(s, 'attemptCount')
    ? s.attemptCount
    : (Object.hasOwn(s, 'attempt_count')
        ? s.attempt_count
        : (Object.hasOwn(s, 'attempts') ? s.attempts : undefined));

  if (rawAttemptCount !== undefined) {
    if (
      typeof rawAttemptCount !== 'number' ||
      !Number.isInteger(rawAttemptCount) ||
      rawAttemptCount < 0
    ) {
      return err(new ValidationError({ field: 'attemptCount', reason: 'invalid_type' }));
    }
    setColumns.push('attempt_count');
    valuesMap.attempt_count = rawAttemptCount;
  }

  const rawNextAttemptAt = Object.hasOwn(s, 'nextAttemptAt')
    ? s.nextAttemptAt
    : (Object.hasOwn(s, 'next_attempt_at') ? s.next_attempt_at : undefined);

  if (rawNextAttemptAt !== undefined) {
    setColumns.push('next_attempt_at');
    valuesMap.next_attempt_at = rawNextAttemptAt;
  }

  const rawLastErrorKind = Object.hasOwn(s, 'lastErrorKind')
    ? s.lastErrorKind
    : (Object.hasOwn(s, 'last_error_kind') ? s.last_error_kind : undefined);

  if (rawLastErrorKind !== undefined) {
    setColumns.push('last_error_kind');
    valuesMap.last_error_kind = rawLastErrorKind;
  }

  const rawUpdatedAt = Object.hasOwn(s, 'updatedAt')
    ? s.updatedAt
    : (Object.hasOwn(s, 'updated_at') ? s.updated_at : undefined);

  if (rawUpdatedAt !== undefined) {
    setColumns.push('updated_at');
    valuesMap.updated_at = rawUpdatedAt;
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
      if (!setColumns.includes(col) && col !== 'tenant_id') {
        setColumns.push(col);
      }
      if (Object.hasOwn(s, col)) {
        valuesMap[col] = s[col];
      } else if (Object.hasOwn(s, snakeToCamel(col))) {
        valuesMap[col] = s[snakeToCamel(col)];
      }
    }
  }

  const propKeys = Object.keys(s);
  for (let i = 0; i < propKeys.length; i++) {
    const prop = propKeys[i]!;
    if (!SPEC_CONTROL_FIELDS.has(prop) && s[prop] !== undefined) {
      const col = camelToSnake(prop);
      if (!setColumns.includes(col) && allowedColumns.includes(col) && col !== 'tenant_id') {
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
      return err(new ValidationError({ field: 'setColumns', reason: 'column_not_allowed' }));
    }
  }

  let whereEquals: readonly string[];
  if (Object.hasOwn(s, 'whereEquals') && s.whereEquals !== undefined) {
    if (!Array.isArray(s.whereEquals)) {
      return err(new ValidationError({ field: 'whereEquals', reason: 'invalid_type' }));
    }
    for (const col of s.whereEquals) {
      if (typeof col !== 'string' || (!allowedColumns.includes(col) && col !== 'tenant_id')) {
        return err(new ValidationError({ field: 'whereEquals', reason: 'column_not_allowed' }));
      }
    }
    whereEquals = (s.whereEquals as readonly string[]).filter((c) => c !== 'tenant_id');
  } else {
    whereEquals = ['id'];
  }

  for (const col of whereEquals) {
    if (!Object.hasOwn(valuesMap, col)) {
      const val = Object.hasOwn(s, col)
        ? s[col]
        : (Object.hasOwn(s, snakeToCamel(col)) ? s[snakeToCamel(col)] : undefined);
      valuesMap[col] = val;
    }
  }

  const table = Object.hasOwn(s, 'table') && typeof s.table === 'string' ? s.table : 'outbox';
  const returning = Object.hasOwn(s, 'returning') && Array.isArray(s.returning)
    ? (s.returning as readonly string[])
    : undefined;

  const scopedUpdateRes = buildScopedUpdateQuery({
    table,
    tenantColumn: 'tenant_id',
    setColumns,
    allowedColumns,
    whereEquals,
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
