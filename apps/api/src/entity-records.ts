import { Buffer } from 'node:buffer';
import { randomBytes as cryptoRandomBytes } from 'node:crypto';

import {
  applyFieldValidationRules,
  assertUlid,
  buildPage,
  buildSchemaFromFieldRows,
  derivePartitionKey,
  entitySchemaAllowedFields,
  err,
  fieldValueFromStorage,
  fieldValueToStorage,
  filterBy,
  generateUlid,
  idempotencyKey,
  isUlid,
  NotFoundError,
  partitionKey,
  permission,
  sortBy,
  validateEntityRecord,
  ValidationError,
  type Cursor,
  type FieldDefinition,
  type FieldDefinitionRow,
  type FilterOperator,
  type FilterSpec,
  type IdempotencyKey,
  type Page,
  type PartitionKey,
  type RandomBytes,
  type Result,
  type SortDirection,
  type SortSpec,
  type Ulid,
} from '@krona/core';

import {
  buildEntityRecordCount,
  buildEntityRecordDelete,
  buildEntityRecordInsert,
  buildEntityRecordSelect,
  buildEntityRecordUpdate,
  buildFieldDefinitionSelect,
  buildOutboxInsert,
  type EntityRecordCountSpec,
  type EntityRecordDeleteSpec,
  type EntityRecordFilter,
  type EntityRecordInsertSpec,
  type EntityRecordSelectSpec,
  type EntityRecordUpdateSpec,
  type EntityRecordWrite,
  type OutboxInsertSpec,
} from '@krona/db';

import { AuthorizedActionExecutor } from './audit.js';
import { requirePermission } from './authorization.js';
import type { QueryResult } from './database-pool.js';
import { decodeCursor, unwrapPage } from './paging-unwrap.js';
import { getRequestContext } from './request-context.js';
import { ApplicationTransaction, type SqlClient } from './transaction.js';

export const ENTITY_RECORD_CREATED_EVENT = 'entity.record.created.v1' as const;
export const ENTITY_RECORD_UPDATED_EVENT = 'entity.record.updated.v1' as const;
export const ENTITY_RECORD_DELETED_EVENT = 'entity.record.deleted.v1' as const;

export type EntityRecordEventType =
  | typeof ENTITY_RECORD_CREATED_EVENT
  | typeof ENTITY_RECORD_UPDATED_EVENT
  | typeof ENTITY_RECORD_DELETED_EVENT;

export type EntityRecordChangeKind = 'created' | 'updated' | 'deleted';

export interface EntityRecordEventPayload {
  readonly id: string;
  readonly recordId: string;
  readonly record_id?: string;
  readonly entityTypeId: string;
  readonly entity_type_id?: string;
  readonly tenantId: string;
  readonly tenant_id?: string;
  readonly action: EntityRecordChangeKind;
  readonly changeType?: EntityRecordChangeKind;
  readonly change_type?: EntityRecordChangeKind;
  readonly occurredAt: string;
  readonly occurred_at?: string;
  readonly fields?: Readonly<Record<string, unknown>>;
  readonly [key: string]: unknown;
}

export interface BuildEntityRecordOutboxInsertSpec {
  readonly tenantId: string;
  readonly entityTypeId: string;
  readonly recordId: string;
  readonly action: EntityRecordChangeKind;
  readonly fields?: Readonly<Record<string, unknown>>;
  readonly occurredAt?: string;
  readonly idempotencyKey?: string;
}

export type { IdempotencyKey, PartitionKey, OutboxInsertSpec };

function sanitizeEventPayloadFields(
  fields: Readonly<Record<string, unknown>> | undefined,
): Record<string, unknown> {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) {
    return {};
  }
  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) {
      continue;
    }
    if (typeof value === 'bigint') {
      sanitized[key] = value.toString();
    } else if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      sanitized[key] = sanitizeEventPayloadFields(value as Record<string, unknown>);
    } else {
      sanitized[key] = value;
    }
  }
  return sanitized;
}

export function buildEntityRecordOutboxInsert(
  spec: BuildEntityRecordOutboxInsertSpec | unknown,
): Result<EntityRecordWrite, ValidationError> {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    return err(new ValidationError({ field: 'spec', reason: 'invalid_type' }));
  }

  const s = spec as Record<string, unknown>;

  const tenantId =
    typeof s.tenantId === 'string'
      ? s.tenantId
      : (typeof s.tenant_id === 'string' ? s.tenant_id : undefined);

  if (
    typeof tenantId !== 'string' ||
    tenantId.length === 0 ||
    tenantId !== tenantId.trim()
  ) {
    return err(new ValidationError({ field: 'tenantId', reason: 'invalid_type' }));
  }

  const entityTypeId =
    typeof s.entityTypeId === 'string'
      ? s.entityTypeId
      : (typeof s.entity_type_id === 'string' ? s.entity_type_id : undefined);

  if (
    typeof entityTypeId !== 'string' ||
    entityTypeId.length === 0 ||
    entityTypeId !== entityTypeId.trim()
  ) {
    return err(new ValidationError({ field: 'entityTypeId', reason: 'invalid_type' }));
  }

  const rawRecordId =
    typeof s.recordId === 'string'
      ? s.recordId
      : (typeof s.record_id === 'string'
          ? s.record_id
          : (typeof s.id === 'string' ? s.id : undefined));

  if (
    typeof rawRecordId !== 'string' ||
    rawRecordId.length === 0 ||
    rawRecordId !== rawRecordId.trim()
  ) {
    return err(new ValidationError({ field: 'recordId', reason: 'invalid_type' }));
  }

  if (!isUlid(rawRecordId)) {
    return err(new ValidationError({ field: 'recordId', reason: 'invalid_ulid' }));
  }
  const recordId = rawRecordId;

  const rawAction =
    typeof s.action === 'string'
      ? s.action
      : (typeof s.changeType === 'string'
          ? s.changeType
          : (typeof s.change_type === 'string' ? s.change_type : undefined));

  if (
    rawAction !== 'created' &&
    rawAction !== 'updated' &&
    rawAction !== 'deleted'
  ) {
    return err(new ValidationError({ field: 'action', reason: 'invalid_action' }));
  }
  const action = rawAction;

  const partitionRes = derivePartitionKey({
    tenantId,
    aggregateType: entityTypeId,
    aggregateId: recordId,
  });
  if (!partitionRes.ok) {
    return partitionRes;
  }
  const pKey = partitionKey(partitionRes.value);

  const providedIdem =
    s.idempotencyKey !== undefined
      ? s.idempotencyKey
      : (s.idempotency_key !== undefined ? s.idempotency_key : undefined);

  let idemKey: IdempotencyKey;
  if (providedIdem !== undefined) {
    if (typeof providedIdem !== 'string') {
      return err(new ValidationError({ field: 'idempotencyKey', reason: 'invalid_type' }));
    }
    try {
      idemKey = idempotencyKey(providedIdem);
    } catch (caught) {
      if (caught instanceof ValidationError) {
        return err(caught);
      }
      return err(new ValidationError({ field: 'idempotencyKey', reason: 'invalid' }));
    }
  } else if (typeof s.outboxId === 'string' && s.outboxId.trim().length > 0) {
    idemKey = idempotencyKey(s.outboxId.trim());
  } else {
    idemKey = idempotencyKey(generateUlid());
  }

  let eventType: EntityRecordEventType;
  if (action === 'created') {
    eventType = ENTITY_RECORD_CREATED_EVENT;
  } else if (action === 'updated') {
    eventType = ENTITY_RECORD_UPDATED_EVENT;
  } else {
    eventType = ENTITY_RECORD_DELETED_EVENT;
  }

  const rawOutboxId =
    typeof s.outboxId === 'string' && isUlid(s.outboxId.trim())
      ? s.outboxId.trim()
      : (typeof s.outbox_id === 'string' && isUlid(s.outbox_id.trim())
          ? s.outbox_id.trim()
          : generateUlid());

  const rawOccurredAt =
    typeof s.occurredAt === 'string' && s.occurredAt.trim().length > 0
      ? s.occurredAt.trim()
      : (typeof s.occurred_at === 'string' && s.occurred_at.trim().length > 0
          ? s.occurred_at.trim()
          : new Date().toISOString());

  const rawFields =
    typeof s.fields === 'object' && s.fields !== null && !Array.isArray(s.fields)
      ? (s.fields as Record<string, unknown>)
      : (typeof s.payload === 'object' && s.payload !== null && !Array.isArray(s.payload)
          ? (s.payload as Record<string, unknown>)
          : {});

  const sanitizedFields = sanitizeEventPayloadFields(rawFields);

  const payload: Record<string, unknown> = {
    ...sanitizedFields,
    id: recordId,
    recordId,
    record_id: recordId,
    entityTypeId,
    entity_type_id: entityTypeId,
    tenantId,
    tenant_id: tenantId,
    action,
    changeType: action,
    change_type: action,
    operation: action,
    occurredAt: rawOccurredAt,
    occurred_at: rawOccurredAt,
    fields: sanitizedFields,
  };

  const outboxSpec: OutboxInsertSpec = {
    id: rawOutboxId,
    tenantId,
    eventType,
    idempotencyKey: idemKey,
    partitionKey: pKey,
    payload,
  };

  return buildOutboxInsert(outboxSpec);
}

export const READ_ENTITY_RECORDS = permission('records:read');

export const WRITE_ENTITY_RECORDS = permission('records:write');

export const ENTITY_RECORD_PERMISSIONS = Object.freeze([
  READ_ENTITY_RECORDS,
  WRITE_ENTITY_RECORDS,
] as const);

export type EntityRecord = Readonly<{
  id: Ulid;
  tenant_id?: string;
  tenantId?: string;
  entity_type_id: string;
  entityTypeId?: string;
  fields: Readonly<Record<string, unknown>>;
  customFields?: Readonly<Record<string, unknown>>;
  owner_id?: string | null;
  ownerId?: string | null;
  created_at: string;
  createdAt?: string;
  updated_at: string;
  updatedAt?: string;
  deleted_at?: string | null;
  deletedAt?: string | null;
}>;

export type EntityRecordListOptions = Readonly<{
  entityTypeId: string;
  cursor?: Cursor;
  limit: number;
  direction?: SortDirection;
  sortField?: string;
  sortBy?: string;
  sort?: SortSpec<string>;
  filter?: FilterSpec<string>;
  query?: string;
  customFieldKeys?: readonly string[];
}>;

export type CreateEntityRecordInput = Readonly<{
  id?: string;
  entityTypeId?: string;
  entity_type_id?: string;
  fields: Readonly<Record<string, unknown>>;
  owner_id?: string | null;
  ownerId?: string | null;
  [key: string]: unknown;
}>;

export type UpdateEntityRecordInput = Readonly<{
  id?: string;
  recordId?: string;
  entityTypeId?: string;
  entity_type_id?: string;
  fields?: Readonly<Record<string, unknown>>;
  owner_id?: string | null;
  ownerId?: string | null;
  [key: string]: unknown;
}>;

export type DeleteEntityRecordInput = Readonly<{
  id?: string;
  recordId?: string;
  entityTypeId?: string;
  entity_type_id?: string;
  [key: string]: unknown;
}>;

export type EntityRecordPage = Page<EntityRecord> & Readonly<{
  total: number;
  totalCount?: number;
}>;

type FieldDefinitionDbRow = Readonly<{
  id: string;
  key: string;
  field_type: string;
  is_required: boolean;
  label?: string;
  validation_rules?: unknown;
}>;

type EntityRecordDbRow = Readonly<{
  id: string;
  tenant_id: string;
  entity_type_id: string;
  fields: unknown;
  owner_id?: string | null;
  created_at: Date | string;
  updated_at: Date | string;
  deleted_at?: Date | string | null;
}>;

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

function rowsFrom<Row extends Record<string, unknown>>(result: unknown): readonly Row[] {
  return (result as QueryResult<Row>).rows;
}

function timestamp(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function validation(field: string, reason: string): ValidationError {
  return new ValidationError({ field, reason });
}

const ALLOWED_FILTER_OPERATORS = new Set<string>([
  'eq',
  'ne',
  'gt',
  'gte',
  'lt',
  'lte',
  'in',
  'contains',
]);

function positiveLimit(raw: unknown): number {
  if (raw === null || raw === undefined || raw === '') return DEFAULT_LIMIT;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || Number.isNaN(parsed)) {
    throw validation('limit', 'invalid_limit');
  }
  const intVal = Math.floor(parsed);
  if (intVal < 1) return 1;
  if (intVal > MAX_LIMIT) return MAX_LIMIT;
  return intVal;
}

export function parseEntityRecordListOptions(
  parameters: URLSearchParams | Record<string, unknown>,
): EntityRecordListOptions {
  const getParam = (keys: readonly string[]): string | null => {
    for (const key of keys) {
      if (parameters instanceof URLSearchParams) {
        const val = parameters.get(key);
        if (val !== null) return val;
      } else if (typeof parameters === 'object' && parameters !== null) {
        const val = (parameters as Record<string, unknown>)[key];
        if (val !== undefined && val !== null) return String(val);
      }
    }
    return null;
  };

  const entityTypeId = getParam([
    'entity_type_id',
    'entityTypeId',
    'entity_type',
    'entityType',
    'type',
  ]);

  if (!entityTypeId || entityTypeId.trim().length === 0) {
    throw validation('entity_type_id', 'required');
  }

  const cursorValue = getParam(['cursor']);
  const sortField = getParam(['sort', 'sort_field', 'sortField', 'sortBy']) ?? 'id';
  const rawDirection = getParam(['direction', 'sort_direction', 'sortDirection']) ?? 'asc';
  const direction = rawDirection.toLowerCase();
  if (direction !== 'asc' && direction !== 'desc') {
    throw validation('direction', 'invalid_direction');
  }

  const filterField = getParam(['filter_field', 'filterField', 'filter_key', 'filterKey', 'field']);
  const filterOperator = getParam(['filter_op', 'filterOp', 'filter_operator', 'filterOperator', 'op', 'operator']);
  const filterValue = getParam(['filter_value', 'filterValue', 'value']);
  let filter: FilterSpec<string> | undefined;

  if (filterField !== null || filterOperator !== null || filterValue !== null) {
    if (filterField === null || filterField.trim().length === 0) {
      throw validation('filter_field', 'required');
    }
    if (
      filterOperator === null ||
      filterOperator.trim().length === 0 ||
      !ALLOWED_FILTER_OPERATORS.has(filterOperator)
    ) {
      throw validation('filter_op', 'operator_not_allowed');
    }
    if (filterValue === null) {
      throw validation('filter_value', 'required');
    }
    filter = filterBy(filterField, filterOperator as FilterOperator, filterValue);
  }

  const query = getParam(['query', 'q'])?.trim();
  const page = getParam(['page']);
  if (page !== null && page !== '1') throw validation('page', 'cursor_required');

  const rawLimit = getParam(['limit', 'per_page', 'perPage']);

  return {
    entityTypeId: entityTypeId.trim(),
    limit: positiveLimit(rawLimit),
    direction: direction as SortDirection,
    sortField,
    sortBy: sortField,
    sort: sortBy(sortField, direction as SortDirection),
    ...(cursorValue === null ? {} : { cursor: cursorValue as Cursor }),
    ...(query === undefined || query === '' ? {} : { query }),
    ...(filter === undefined ? {} : { filter }),
  };
}

function resolveSystemFields(
  rows: readonly FieldDefinitionRow[],
  configured?: readonly FieldDefinition[],
): readonly FieldDefinition[] {
  if (configured && configured.length > 0) {
    return configured;
  }
  const customKeys = new Set(rows.map((r) => r.key));
  const candidateKeys = ['sys_name', 'sys_type', 'sys_record', 'sys_item', 'sys_default'];
  const key = candidateKeys.find((k) => !customKeys.has(k)) ?? 'sys_fallback';
  return [{ key, type: 'text', label: 'System', required: false }];
}

export interface FieldDefinitionRowWithRules extends FieldDefinitionRow {
  readonly validation_rules?: unknown;
}

async function fetchFieldDefinitions(
  client: SqlClient,
  tenantId: string,
  entityTypeId: string,
): Promise<readonly FieldDefinitionRowWithRules[]> {
  const selectRes = buildFieldDefinitionSelect({
    tenantId,
    entityTypeId,
    columns: ['id', 'key', 'field_type', 'is_required', 'label', 'validation_rules'],
    orderBy: [{ field: 'key', direction: 'ASC' }],
  });
  if (!selectRes.ok) {
    throw selectRes.error;
  }
  const res = await client.query(selectRes.value.sql, selectRes.value.values as unknown[]);
  const rows = rowsFrom<FieldDefinitionDbRow>(res);
  return rows.map((r) => {
    let rules = r.validation_rules;
    if (typeof rules === 'string') {
      try {
        rules = JSON.parse(rules);
      } catch {
        // keep as is
      }
    }
    return {
      key: String(r.key),
      field_type: String(r.field_type),
      is_required: Boolean(r.is_required),
      ...(r.label !== undefined && r.label !== null ? { label: String(r.label) } : {}),
      ...(rules !== undefined && rules !== null ? { validation_rules: rules } : {}),
    };
  });
}

function entityRecordFromRow(
  row: EntityRecordDbRow,
  fieldRows?: readonly FieldDefinitionRow[],
): EntityRecord {
  const rawFields =
    typeof row.fields === 'object' && row.fields !== null && !Array.isArray(row.fields)
      ? (row.fields as Record<string, unknown>)
      : typeof row.fields === 'string'
        ? (JSON.parse(row.fields) as Record<string, unknown>)
        : {};

  const fieldTypeMap = fieldRows ? new Map(fieldRows.map((f) => [f.key, f.field_type])) : null;
  const outputFields: Record<string, unknown> = {};

  for (const [key, rawValue] of Object.entries(rawFields)) {
    const fieldType = fieldTypeMap?.get(key);
    if (fieldType) {
      const fromStorage = fieldValueFromStorage(rawValue, fieldType);
      if (!fromStorage.ok) {
        throw fromStorage.error;
      }
      outputFields[key] = fromStorage.value;
    } else {
      outputFields[key] = rawValue;
    }
  }

  const createdAtIso = timestamp(row.created_at);
  const updatedAtIso = timestamp(row.updated_at);
  const deletedAtIso = row.deleted_at ? timestamp(row.deleted_at) : null;
  const owner = row.owner_id ?? null;
  const frozenFields = Object.freeze(outputFields);

  return {
    id: assertUlid(row.id),
    tenant_id: row.tenant_id,
    tenantId: row.tenant_id,
    entity_type_id: row.entity_type_id,
    entityTypeId: row.entity_type_id,
    fields: frozenFields,
    customFields: frozenFields,
    owner_id: owner,
    ownerId: owner,
    created_at: createdAtIso,
    createdAt: createdAtIso,
    updated_at: updatedAtIso,
    updatedAt: updatedAtIso,
    deleted_at: deletedAtIso,
    deletedAt: deletedAtIso,
  };
}

function safeAuditPayload(fields: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (typeof v === 'bigint') {
      result[k] = v.toString();
    } else {
      result[k] = v;
    }
  }
  return result;
}

const SYSTEM_RESERVED_FIELD_KEYS = new Set([
  'tenantId',
  'tenant_id',
  'entityTypeId',
  'entity_type_id',
  'id',
  'recordId',
  'record_id',
]);

function normalizeFieldInput(rawFields: Record<string, unknown>): Record<string, unknown> {
  const normalized: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(rawFields)) {
    if (SYSTEM_RESERVED_FIELD_KEYS.has(key)) {
      continue;
    }
    if (val === undefined) {
      continue;
    }
    if (typeof val === 'bigint') {
      normalized[key] = val.toString();
    } else if (typeof val === 'number') {
      normalized[key] = String(val);
    } else if (typeof val === 'boolean') {
      normalized[key] = String(val);
    } else if (typeof val === 'object' && val !== null) {
      normalized[key] = JSON.stringify(val);
    } else {
      normalized[key] = val;
    }
  }
  return normalized;
}

export class EntityRecordsService {
  protected readonly audited: AuthorizedActionExecutor;
  protected readonly cursorSecret: string;
  protected readonly createId: () => Ulid;
  protected readonly randomBytes: RandomBytes;
  protected readonly configuredSystemFields?: readonly FieldDefinition[] | undefined;

  public constructor(
    protected readonly transaction: ApplicationTransaction,
    cursorSecretOrCreateId: string | (() => Ulid) = process.env.ENTITY_RECORD_CURSOR_SECRET ??
      process.env.MEMBER_CURSOR_SECRET ??
      '0'.repeat(32),
    createIdOrRandomBytesOrSystemFields?: (() => Ulid) | RandomBytes | readonly FieldDefinition[],
    randomBytesOrSystemFields?: RandomBytes | readonly FieldDefinition[],
    systemFields?: readonly FieldDefinition[],
  ) {
    let resolvedCursorSecret: string;
    let resolvedCreateId: () => Ulid;
    let resolvedRandomBytes: RandomBytes;
    let resolvedSystemFields: readonly FieldDefinition[] | undefined;

    if (typeof cursorSecretOrCreateId === 'function') {
      resolvedCreateId = cursorSecretOrCreateId;
      resolvedCursorSecret =
        process.env.ENTITY_RECORD_CURSOR_SECRET ??
        process.env.MEMBER_CURSOR_SECRET ??
        '0'.repeat(32);
      resolvedRandomBytes =
        typeof createIdOrRandomBytesOrSystemFields === 'function' &&
        createIdOrRandomBytesOrSystemFields.length === 1
          ? (createIdOrRandomBytesOrSystemFields as RandomBytes)
          : (size: number) => cryptoRandomBytes(size);
      if (Array.isArray(randomBytesOrSystemFields)) {
        resolvedSystemFields = randomBytesOrSystemFields;
      }
    } else {
      resolvedCursorSecret = cursorSecretOrCreateId;
      if (Array.isArray(createIdOrRandomBytesOrSystemFields)) {
        resolvedCreateId = generateUlid;
        resolvedRandomBytes = (size: number) => cryptoRandomBytes(size);
        resolvedSystemFields = createIdOrRandomBytesOrSystemFields;
      } else if (typeof createIdOrRandomBytesOrSystemFields === 'function') {
        resolvedCreateId = createIdOrRandomBytesOrSystemFields as () => Ulid;
        if (Array.isArray(randomBytesOrSystemFields)) {
          resolvedRandomBytes = (size: number) => cryptoRandomBytes(size);
          resolvedSystemFields = randomBytesOrSystemFields;
        } else {
          resolvedRandomBytes =
            typeof randomBytesOrSystemFields === 'function'
              ? randomBytesOrSystemFields
              : (size: number) => cryptoRandomBytes(size);
          resolvedSystemFields = systemFields;
        }
      } else {
        resolvedCreateId = generateUlid;
        if (Array.isArray(randomBytesOrSystemFields)) {
          resolvedRandomBytes = (size: number) => cryptoRandomBytes(size);
          resolvedSystemFields = randomBytesOrSystemFields;
        } else {
          resolvedRandomBytes =
            typeof randomBytesOrSystemFields === 'function'
              ? randomBytesOrSystemFields
              : (size: number) => cryptoRandomBytes(size);
          resolvedSystemFields = systemFields;
        }
      }
    }

    if (
      typeof resolvedCursorSecret !== 'string' ||
      Buffer.byteLength(resolvedCursorSecret, 'utf8') < 32
    ) {
      throw validation('cursor_secret', 'invalid_secret');
    }

    this.cursorSecret = resolvedCursorSecret;
    this.createId = resolvedCreateId;
    this.randomBytes = resolvedRandomBytes;
    this.configuredSystemFields = resolvedSystemFields;
    this.audited = new AuthorizedActionExecutor(transaction);
  }

  public async list(options: EntityRecordListOptions): Promise<EntityRecordPage> {
    const context = getRequestContext();
    requirePermission(context, READ_ENTITY_RECORDS);

    if (
      !options ||
      typeof options.entityTypeId !== 'string' ||
      options.entityTypeId.trim().length === 0
    ) {
      throw validation('entity_type_id', 'required');
    }

    const entityTypeId = options.entityTypeId.trim();
    const cursorId = decodeCursor(options.cursor, this.cursorSecret);

    return this.transaction.execute(async (client) => {
      const filters: EntityRecordFilter[] = [];
      if (options.filter) {
        filters.push({
          key: options.filter.field,
          op: options.filter.op,
          value: options.filter.value,
        });
      }

      const sortField = options.sort?.field ?? 'id';
      const dbSortDirection: 'ASC' | 'DESC' =
        options.sort?.direction?.toLowerCase() === 'desc' ? 'DESC' : 'ASC';

      const customFieldKeys = options.customFieldKeys ?? [];

      const selectSpec: EntityRecordSelectSpec = {
        tenantId: context.tenantId,
        entityTypeId,
        systemColumns: [
          'id',
          'tenant_id',
          'entity_type_id',
          'fields',
          'owner_id',
          'created_at',
          'updated_at',
          'deleted_at',
        ],
        customFieldKeys,
        ...(filters.length > 0 ? { filters } : {}),
        limit: options.limit + 1,
        orderBy: [{ field: sortField, direction: dbSortDirection }],
        ...(cursorId !== undefined
          ? {
              after: true,
              uniqueKey: 'id',
              nonNullColumns: ['id'],
              cursorValues: [cursorId],
            }
          : {}),
      };

      const selectRes = buildEntityRecordSelect(selectSpec);
      if (!selectRes.ok) {
        throw selectRes.error;
      }

      const countSpec: EntityRecordCountSpec = {
        tenantId: context.tenantId,
        entityTypeId,
        customFieldKeys,
        ...(filters.length > 0 ? { filters } : {}),
      };

      const countRes = buildEntityRecordCount(countSpec);
      if (!countRes.ok) {
        throw countRes.error;
      }

      const countQueryResult = await client.query(
        countRes.value.sql,
        countRes.value.values as unknown[],
      );
      const countRows = rowsFrom<Record<string, unknown>>(countQueryResult);
      const countRow = countRows[0];
      const rawCount = countRow ? (countRow.count ?? countRow['COUNT(*)'] ?? countRow['count(*)'] ?? 0) : 0;
      const total = typeof rawCount === 'bigint' ? Number(rawCount) : Number(rawCount ?? 0);

      const rows = rowsFrom<EntityRecordDbRow>(
        await client.query(selectRes.value.sql, selectRes.value.values as unknown[]),
      );

      const records = rows.map((r) => entityRecordFromRow(r));

      const pageResult = buildPage(
        records,
        options.limit,
        (record) => record.id,
        this.cursorSecret,
      );
      const basePage = unwrapPage(pageResult);

      return Object.freeze({
        ...basePage,
        total,
        totalCount: total,
      });
    });
  }

  public async listEntityRecords(options: EntityRecordListOptions): Promise<EntityRecordPage> {
    return this.list(options);
  }

  public async get(entityTypeIdOrInput: unknown, maybeId?: unknown): Promise<EntityRecord> {
    const context = getRequestContext();
    requirePermission(context, READ_ENTITY_RECORDS);

    let rawEntityTypeId: unknown;
    let rawId: unknown;

    if (typeof entityTypeIdOrInput === 'string') {
      rawEntityTypeId = entityTypeIdOrInput;
      rawId = maybeId;
    } else if (
      typeof entityTypeIdOrInput === 'object' &&
      entityTypeIdOrInput !== null &&
      !Array.isArray(entityTypeIdOrInput)
    ) {
      const obj = entityTypeIdOrInput as Record<string, unknown>;
      rawEntityTypeId = obj.entityTypeId ?? obj.entity_type_id ?? obj.entityType;
      rawId = obj.id ?? obj.recordId ?? maybeId;
    }

    if (
      typeof rawEntityTypeId !== 'string' ||
      rawEntityTypeId.trim().length === 0
    ) {
      throw validation('entity_type_id', 'required');
    }

    if (typeof rawId !== 'string' || rawId.trim().length === 0) {
      throw validation('id', 'required');
    }

    const entityTypeId = (rawEntityTypeId as string).trim();
    const recordId = assertUlid((rawId as string).trim());

    return this.transaction.execute(async (client) => {
      const rows = rowsFrom<EntityRecordDbRow>(
        await client.query(
          `SELECT id, tenant_id, entity_type_id, fields, owner_id, created_at, updated_at, deleted_at
           FROM entity_records
           WHERE tenant_id = $1 AND entity_type_id = $2 AND id = $3 AND deleted_at IS NULL`,
          [context.tenantId, entityTypeId, recordId],
        ),
      );
      const row = rows[0];
      if (!row) {
        throw new NotFoundError();
      }
      return entityRecordFromRow(row);
    });
  }

  public async getEntityRecord(
    entityTypeIdOrInput: unknown,
    maybeId?: unknown,
  ): Promise<EntityRecord> {
    return this.get(entityTypeIdOrInput, maybeId);
  }

  public async create(entityTypeIdOrInput: unknown, maybeInput?: unknown): Promise<EntityRecord> {
    const context = getRequestContext();
    requirePermission(context, WRITE_ENTITY_RECORDS);

    let rawEntityTypeId: unknown;
    let inputObj: Record<string, unknown> = {};

    if (typeof entityTypeIdOrInput === 'string') {
      rawEntityTypeId = entityTypeIdOrInput;
      if (typeof maybeInput === 'object' && maybeInput !== null && !Array.isArray(maybeInput)) {
        inputObj = maybeInput as Record<string, unknown>;
      }
    } else if (
      typeof entityTypeIdOrInput === 'object' &&
      entityTypeIdOrInput !== null &&
      !Array.isArray(entityTypeIdOrInput)
    ) {
      inputObj = entityTypeIdOrInput as Record<string, unknown>;
      rawEntityTypeId = inputObj.entityTypeId ?? inputObj.entity_type_id ?? inputObj.entityType;
    }

    if (
      typeof rawEntityTypeId !== 'string' ||
      rawEntityTypeId.trim().length === 0
    ) {
      throw validation('entity_type_id', 'required');
    }

    const rawFields =
      typeof inputObj.fields === 'object' && inputObj.fields !== null && !Array.isArray(inputObj.fields)
        ? (inputObj.fields as Record<string, unknown>)
        : typeof inputObj.customFields === 'object' && inputObj.customFields !== null && !Array.isArray(inputObj.customFields)
          ? (inputObj.customFields as Record<string, unknown>)
          : inputObj.fields;

    if (typeof rawFields !== 'object' || rawFields === null || Array.isArray(rawFields)) {
      throw validation('fields', 'invalid_type');
    }

    const rawId = inputObj.id ?? inputObj.recordId;
    const recordId =
      typeof rawId === 'string' && rawId.trim().length > 0
        ? assertUlid(rawId.trim())
        : this.createId();
    const rawOwnerId = inputObj.owner_id ?? inputObj.ownerId;
    const ownerId =
      typeof rawOwnerId === 'string' && rawOwnerId.trim().length > 0
        ? assertUlid(rawOwnerId.trim())
        : null;

    return await this.audited.execute(
      WRITE_ENTITY_RECORDS,
      {
        action: 'entity_record.created',
        targetType: 'entity_record',
        targetId: recordId,
        payload: (record: EntityRecord) => ({
          entity_type_id: record.entity_type_id,
          fields: safeAuditPayload(record.fields),
        }),
      },
      async (client) => {
        const entityTypeId = (rawEntityTypeId as string).trim();
        const fieldRows = await fetchFieldDefinitions(client, context.tenantId, entityTypeId);
          const systemFields = resolveSystemFields(fieldRows, this.configuredSystemFields);

          const schemaRes = buildSchemaFromFieldRows(entityTypeId, systemFields, fieldRows);
          if (!schemaRes.ok) {
            throw schemaRes.error;
          }
          const schema = schemaRes.value;

          const allowedRes = entitySchemaAllowedFields(schema);
          if (!allowedRes.ok) {
            throw allowedRes.error;
          }

          const normalizedFields = normalizeFieldInput(rawFields as Record<string, unknown>);
          const validateRes = validateEntityRecord(schema, normalizedFields);
          if (!validateRes.ok) {
            throw validateRes.error;
          }
          const validatedRecord = validateRes.value;

          const fieldTypeMap = new Map(fieldRows.map((f) => [f.key, f.field_type]));
          const fieldRulesMap = new Map(
            fieldRows.map((f) => [f.key, f.validation_rules]),
          );

          for (const [key, value] of Object.entries(validatedRecord.values)) {
            const fieldType = fieldTypeMap.get(key);
            const rules = fieldRulesMap.get(key);
            if (fieldType) {
              const rulesRes = applyFieldValidationRules(value, fieldType, rules);
              if (!rulesRes.ok) {
                throw rulesRes.error;
              }
            }
          }

          const storageFields: Record<string, unknown> = {};

          for (const [key, value] of Object.entries(validatedRecord.values)) {
            const fieldType = fieldTypeMap.get(key);
            if (fieldType) {
              const toStorageRes = fieldValueToStorage(value, fieldType);
              if (!toStorageRes.ok) {
                throw toStorageRes.error;
              }
              storageFields[key] = toStorageRes.value;
            }
          }

          const insertSpec: EntityRecordInsertSpec = {
            tenantId: context.tenantId,
            entityTypeId,
            id: recordId,
            fields: storageFields,
            ...(ownerId ? { owner_id: ownerId } : {}),
            returning: [
              'id',
              'tenant_id',
              'entity_type_id',
              'fields',
              'owner_id',
              'created_at',
              'updated_at',
              'deleted_at',
            ],
          };

          const insertRes = buildEntityRecordInsert(insertSpec);
          if (!insertRes.ok) {
            throw insertRes.error;
          }

          const res = await client.query(insertRes.value.sql, insertRes.value.values as unknown[]);
          const rows = rowsFrom<EntityRecordDbRow>(res);
          const insertedRow = rows[0];
          if (!insertedRow) {
            throw new NotFoundError();
          }
          const record = entityRecordFromRow(insertedRow, fieldRows);

          const outboxRes = buildEntityRecordOutboxInsert({
            tenantId: context.tenantId,
            entityTypeId,
            recordId: record.id,
            action: 'created',
            fields: record.fields,
            occurredAt: record.createdAt,
            idempotencyKey: (inputObj.idempotencyKey ?? inputObj.idempotency_key) as string | undefined,
          });
          if (!outboxRes.ok) {
            throw outboxRes.error;
          }
          await client.query(outboxRes.value.sql, outboxRes.value.values as unknown[]);

          return record;
        },
      );
    }

  public async createEntityRecord(
    entityTypeIdOrInput: unknown,
    maybeInput?: unknown,
  ): Promise<EntityRecord> {
    return this.create(entityTypeIdOrInput, maybeInput);
  }

  public async update(
    idOrEntityType: unknown,
    maybeIdOrInput?: unknown,
    maybeInput?: unknown,
  ): Promise<EntityRecord> {
    const context = getRequestContext();
    requirePermission(context, WRITE_ENTITY_RECORDS);

    let rawEntityTypeId: unknown;
    let rawId: unknown;
    let inputObj: Record<string, unknown> = {};

    if (typeof idOrEntityType === 'string' && typeof maybeIdOrInput === 'string') {
      rawEntityTypeId = idOrEntityType;
      rawId = maybeIdOrInput;
      if (typeof maybeInput === 'object' && maybeInput !== null && !Array.isArray(maybeInput)) {
        inputObj = maybeInput as Record<string, unknown>;
      }
    } else if (
      typeof idOrEntityType === 'string' &&
      typeof maybeIdOrInput === 'object' &&
      maybeIdOrInput !== null
    ) {
      inputObj = maybeIdOrInput as Record<string, unknown>;
      rawId = idOrEntityType;
      rawEntityTypeId = inputObj.entityTypeId ?? inputObj.entity_type_id ?? inputObj.entityType;
    } else if (
      typeof idOrEntityType === 'object' &&
      idOrEntityType !== null &&
      !Array.isArray(idOrEntityType)
    ) {
      inputObj = idOrEntityType as Record<string, unknown>;
      rawEntityTypeId = inputObj.entityTypeId ?? inputObj.entity_type_id ?? inputObj.entityType;
      rawId = inputObj.id ?? inputObj.recordId ?? maybeIdOrInput;
    }

    if (
      typeof rawEntityTypeId !== 'string' ||
      rawEntityTypeId.trim().length === 0
    ) {
      throw validation('entity_type_id', 'required');
    }

    if (typeof rawId !== 'string' || rawId.trim().length === 0) {
      throw validation('id', 'required');
    }

    const recordId = assertUlid(rawId.trim());

    const rawFields =
      typeof inputObj.fields === 'object' && inputObj.fields !== null && !Array.isArray(inputObj.fields)
        ? (inputObj.fields as Record<string, unknown>)
        : typeof inputObj.customFields === 'object' && inputObj.customFields !== null && !Array.isArray(inputObj.customFields)
          ? (inputObj.customFields as Record<string, unknown>)
          : inputObj.fields;

    if (typeof rawFields !== 'object' || rawFields === null || Array.isArray(rawFields)) {
      throw validation('fields', 'invalid_type');
    }

    const rawOwnerId = inputObj.owner_id ?? inputObj.ownerId;
    const ownerId =
      typeof rawOwnerId === 'string' && rawOwnerId.trim().length > 0
        ? assertUlid(rawOwnerId.trim())
        : rawOwnerId === null
          ? null
          : undefined;

    return await this.audited.execute(
      WRITE_ENTITY_RECORDS,
      {
        action: 'entity_record.updated',
        targetType: 'entity_record',
        targetId: recordId,
        payload: (record: EntityRecord) => ({
          entity_type_id: record.entity_type_id,
          fields: safeAuditPayload(record.fields),
        }),
      },
      async (client) => {
        const entityTypeId = (rawEntityTypeId as string).trim();
        const fieldRows = await fetchFieldDefinitions(client, context.tenantId, entityTypeId);
        const systemFields = resolveSystemFields(fieldRows, this.configuredSystemFields);
        const schemaRes = buildSchemaFromFieldRows(entityTypeId, systemFields, fieldRows);
        if (!schemaRes.ok) {
          throw schemaRes.error;
        }
        const schema = schemaRes.value;

        const allowedRes = entitySchemaAllowedFields(schema);
        if (!allowedRes.ok) {
          throw allowedRes.error;
        }

        const normalizedFields = normalizeFieldInput(rawFields as Record<string, unknown>);
        const validateRes = validateEntityRecord(schema, normalizedFields);
        if (!validateRes.ok) {
          throw validateRes.error;
        }
        const validatedRecord = validateRes.value;

        const fieldTypeMap = new Map(fieldRows.map((f) => [f.key, f.field_type]));
        const fieldRulesMap = new Map(
          fieldRows.map((f) => [f.key, f.validation_rules]),
        );

        for (const [key, value] of Object.entries(validatedRecord.values)) {
          const fieldType = fieldTypeMap.get(key);
          const rules = fieldRulesMap.get(key);
          if (fieldType) {
            const rulesRes = applyFieldValidationRules(value, fieldType, rules);
            if (!rulesRes.ok) {
              throw rulesRes.error;
            }
          }
        }

        const storageFields: Record<string, unknown> = {};

        for (const [key, value] of Object.entries(validatedRecord.values)) {
          const fieldType = fieldTypeMap.get(key);
          if (fieldType) {
            const toStorageRes = fieldValueToStorage(value, fieldType);
            if (!toStorageRes.ok) {
              throw toStorageRes.error;
            }
            storageFields[key] = toStorageRes.value;
          }
        }

        const updateSpec: EntityRecordUpdateSpec = {
          tenantId: context.tenantId,
          entityTypeId,
          id: recordId,
          fields: storageFields,
          ...(ownerId !== undefined ? { owner_id: ownerId } : {}),
          whereEquals: ['id', 'entity_type_id'],
          returning: [
            'id',
            'tenant_id',
            'entity_type_id',
            'fields',
            'owner_id',
            'created_at',
            'updated_at',
            'deleted_at',
          ],
        };

        const updateRes = buildEntityRecordUpdate(updateSpec);
        if (!updateRes.ok) {
          throw updateRes.error;
        }

        const rows = rowsFrom<EntityRecordDbRow>(
          await client.query(updateRes.value.sql, updateRes.value.values as unknown[]),
        );
        const updatedRow = rows[0];
        if (!updatedRow) {
          throw new NotFoundError();
        }
        const record = entityRecordFromRow(updatedRow, fieldRows);

        const outboxRes = buildEntityRecordOutboxInsert({
          tenantId: context.tenantId,
          entityTypeId,
          recordId: record.id,
          action: 'updated',
          fields: record.fields,
          occurredAt: record.updatedAt,
          idempotencyKey: (inputObj.idempotencyKey ?? inputObj.idempotency_key) as string | undefined,
        });
        if (!outboxRes.ok) {
          throw outboxRes.error;
        }
        await client.query(outboxRes.value.sql, outboxRes.value.values as unknown[]);

        return record;
      },
    );
  }

  public async updateEntityRecord(
    idOrEntityType: unknown,
    maybeIdOrInput?: unknown,
    maybeInput?: unknown,
  ): Promise<EntityRecord> {
    return this.update(idOrEntityType, maybeIdOrInput, maybeInput);
  }

  public async count(optionsOrEntityTypeId: EntityRecordListOptions | string): Promise<number> {
    const context = getRequestContext();
    requirePermission(context, READ_ENTITY_RECORDS);

    let options: EntityRecordListOptions;
    if (typeof optionsOrEntityTypeId === 'string') {
      options = { entityTypeId: optionsOrEntityTypeId, limit: DEFAULT_LIMIT };
    } else {
      options = optionsOrEntityTypeId;
    }

    if (
      !options ||
      typeof options.entityTypeId !== 'string' ||
      options.entityTypeId.trim().length === 0
    ) {
      throw validation('entity_type_id', 'required');
    }

    const entityTypeId = options.entityTypeId.trim();

    return this.transaction.execute(async (client) => {
      const filters: EntityRecordFilter[] = [];
      if (options.filter) {
        filters.push({
          key: options.filter.field,
          op: options.filter.op,
          value: options.filter.value,
        });
      }

      const customFieldKeys = options.customFieldKeys ?? [];

      const countSpec: EntityRecordCountSpec = {
        tenantId: context.tenantId,
        entityTypeId,
        customFieldKeys,
        ...(filters.length > 0 ? { filters } : {}),
      };

      const countRes = buildEntityRecordCount(countSpec);
      if (!countRes.ok) {
        throw countRes.error;
      }

      const countQueryResult = await client.query(
        countRes.value.sql,
        countRes.value.values as unknown[],
      );
      const countRows = rowsFrom<Record<string, unknown>>(countQueryResult);
      const countRow = countRows[0];
      const rawCount = countRow ? (countRow.count ?? countRow['COUNT(*)'] ?? countRow['count(*)'] ?? 0) : 0;
      return typeof rawCount === 'bigint' ? Number(rawCount) : Number(rawCount ?? 0);
    });
  }

  public async countEntityRecords(
    optionsOrEntityTypeId: EntityRecordListOptions | string,
  ): Promise<number> {
    return this.count(optionsOrEntityTypeId);
  }

  public async delete(
    entityTypeIdOrInput: unknown,
    maybeId?: unknown,
  ): Promise<EntityRecord> {
    const context = getRequestContext();
    requirePermission(context, WRITE_ENTITY_RECORDS);

    let rawEntityTypeId: unknown;
    let rawId: unknown;
    let inputObj: Record<string, unknown> = {};

    if (typeof entityTypeIdOrInput === 'string' && typeof maybeId === 'string') {
      if (isUlid(entityTypeIdOrInput) && !isUlid(maybeId)) {
        rawEntityTypeId = maybeId;
        rawId = entityTypeIdOrInput;
      } else {
        rawEntityTypeId = entityTypeIdOrInput;
        rawId = maybeId;
      }
    } else if (
      typeof entityTypeIdOrInput === 'object' &&
      entityTypeIdOrInput !== null &&
      !Array.isArray(entityTypeIdOrInput)
    ) {
      inputObj = entityTypeIdOrInput as Record<string, unknown>;
      rawEntityTypeId = inputObj.entityTypeId ?? inputObj.entity_type_id ?? inputObj.entityType;
      rawId = inputObj.id ?? inputObj.recordId ?? maybeId;
    } else if (typeof entityTypeIdOrInput === 'string' && maybeId === undefined) {
      rawId = entityTypeIdOrInput;
    } else if (
      typeof maybeId === 'object' &&
      maybeId !== null &&
      !Array.isArray(maybeId)
    ) {
      inputObj = maybeId as Record<string, unknown>;
    }

    if (
      typeof rawEntityTypeId !== 'string' ||
      rawEntityTypeId.trim().length === 0
    ) {
      throw validation('entity_type_id', 'required');
    }

    if (typeof rawId !== 'string' || rawId.trim().length === 0) {
      throw validation('id', 'required');
    }

    const entityTypeId = (rawEntityTypeId as string).trim();
    const recordId = assertUlid((rawId as string).trim());

    return await this.audited.execute(
      WRITE_ENTITY_RECORDS,
      {
        action: 'entity_record.deleted',
        targetType: 'entity_record',
        targetId: recordId,
        payload: (record: EntityRecord) => ({
          entity_type_id: record.entity_type_id,
          fields: safeAuditPayload(record.fields),
        }),
      },
      async (client) => {
        const deleteSpec: EntityRecordDeleteSpec = {
          tenantId: context.tenantId,
          entityTypeId,
          id: recordId,
          returning: [
            'id',
            'tenant_id',
            'entity_type_id',
            'fields',
            'owner_id',
            'created_at',
            'updated_at',
            'deleted_at',
          ],
        };

        const deleteRes = buildEntityRecordDelete(deleteSpec);
        if (!deleteRes.ok) {
          throw deleteRes.error;
        }

        const rows = rowsFrom<EntityRecordDbRow>(
          await client.query(deleteRes.value.sql, deleteRes.value.values as unknown[]),
        );
        const deletedRow = rows[0];
        if (!deletedRow) {
          throw new NotFoundError();
        }

        const record = entityRecordFromRow(deletedRow);

        const outboxRes = buildEntityRecordOutboxInsert({
          tenantId: context.tenantId,
          entityTypeId,
          recordId: record.id,
          action: 'deleted',
          fields: record.fields,
          occurredAt: record.deletedAt ?? record.updatedAt ?? new Date().toISOString(),
          idempotencyKey: (inputObj.idempotencyKey ?? inputObj.idempotency_key) as string | undefined,
        });
        if (!outboxRes.ok) {
          throw outboxRes.error;
        }
        await client.query(outboxRes.value.sql, outboxRes.value.values as unknown[]);

        return Object.freeze({
          ...record,
          deleted: true,
          success: true,
        });
      },
    );
  }

  public async deleteEntityRecord(
    entityTypeIdOrInput: unknown,
    maybeId?: unknown,
  ): Promise<EntityRecord> {
    return this.delete(entityTypeIdOrInput, maybeId);
  }
}
