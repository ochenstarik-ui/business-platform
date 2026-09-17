import { Buffer } from 'node:buffer';
import { randomBytes as cryptoRandomBytes } from 'node:crypto';

import {
  assertUlid,
  buildPage,
  buildSchemaFromFieldRows,
  entitySchemaAllowedFields,
  fieldValueFromStorage,
  fieldValueToStorage,
  filterBy,
  generateUlid,
  NotFoundError,
  permission,
  sortBy,
  validateEntityRecord,
  ValidationError,
  type Cursor,
  type FieldDefinition,
  type FieldDefinitionRow,
  type FilterOperator,
  type FilterSpec,
  type Page,
  type RandomBytes,
  type SortDirection,
  type SortSpec,
  type Ulid,
} from '@krona/core';

import {
  buildEntityRecordInsert,
  buildEntityRecordSelect,
  buildEntityRecordUpdate,
  type EntityRecordFilter,
  type EntityRecordInsertSpec,
  type EntityRecordSelectSpec,
  type EntityRecordUpdateSpec,
} from '@krona/db';

import { AuthorizedActionExecutor } from './audit.js';
import { requirePermission } from './authorization.js';
import type { QueryResult } from './database-pool.js';
import { decodeCursor, unwrapPage } from './paging-unwrap.js';
import { getRequestContext } from './request-context.js';
import { ApplicationTransaction, type SqlClient } from './transaction.js';

export const READ_ENTITY_RECORDS = {
  anyOf: [
    permission('entity_records:read'),
    permission('entity-records:read'),
    permission('entities:read'),
    permission('records:read'),
  ],
} as const;

export const WRITE_ENTITY_RECORDS = {
  anyOf: [
    permission('entity_records:write'),
    permission('entity-records:write'),
    permission('entities:write'),
    permission('records:write'),
  ],
} as const;

export const ENTITY_RECORD_PERMISSIONS = {
  read: READ_ENTITY_RECORDS,
  write: WRITE_ENTITY_RECORDS,
} as const;

export type EntityRecord = Readonly<{
  id: Ulid;
  entity_type_id: string;
  fields: Readonly<Record<string, unknown>>;
  owner_id?: string | null;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
}>;

export type EntityRecordListOptions = Readonly<{
  entityTypeId: string;
  cursor?: Cursor;
  limit: number;
  sort?: SortSpec<string>;
  filter?: FilterSpec<string>;
  query?: string;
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

type EntityTypeDbRow = Readonly<{
  id: string;
  slug: string;
  name: string;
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
const MAX_LIMIT = 200;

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

function positiveLimit(raw: string | null): number {
  if (raw === null || raw === '') return DEFAULT_LIMIT;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > MAX_LIMIT) {
    throw validation('limit', 'invalid_limit');
  }
  return parsed;
}

export function parseEntityRecordListOptions(parameters: URLSearchParams): EntityRecordListOptions {
  const entityTypeId =
    parameters.get('entity_type_id') ??
    parameters.get('entityTypeId') ??
    parameters.get('entity_type') ??
    parameters.get('type');

  if (!entityTypeId || typeof entityTypeId !== 'string' || entityTypeId.trim().length === 0) {
    throw validation('entity_type_id', 'required');
  }

  const cursorValue = parameters.get('cursor');
  const sortField = parameters.get('sort') ?? 'id';
  const direction = parameters.get('direction') ?? 'asc';
  if (direction !== 'asc' && direction !== 'desc') {
    throw validation('direction', 'invalid_direction');
  }

  const filterField = parameters.get('filter_field') ?? parameters.get('filter_key');
  const filterOperator = parameters.get('filter_op') ?? parameters.get('filter_operator');
  const filterValue = parameters.get('filter_value');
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

  const query = parameters.get('query')?.trim();
  const page = parameters.get('page');
  if (page !== null && page !== '1') throw validation('page', 'cursor_required');

  return {
    entityTypeId: entityTypeId.trim(),
    limit: positiveLimit(parameters.get('limit') ?? parameters.get('per_page')),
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

async function resolveEntityType(
  client: SqlClient,
  tenantId: string,
  entityTypeId: string,
): Promise<EntityTypeDbRow> {
  const rows = rowsFrom<EntityTypeDbRow>(
    await client.query(
      `SELECT id, slug, name
       FROM entity_types
       WHERE tenant_id = $1 AND (id = $2 OR slug = $2)
       LIMIT 1`,
      [tenantId, entityTypeId],
    ),
  );
  const row = rows[0];
  if (!row) {
    throw new NotFoundError();
  }
  return row;
}

async function fetchFieldDefinitions(
  client: SqlClient,
  tenantId: string,
  entityTypeId: string,
): Promise<readonly FieldDefinitionRow[]> {
  const rows = rowsFrom<FieldDefinitionDbRow>(
    await client.query(
      `SELECT id, key, field_type, is_required, label
       FROM field_definitions
       WHERE tenant_id = $1 AND entity_type_id = $2
       ORDER BY key ASC`,
      [tenantId, entityTypeId],
    ),
  );
  return rows.map((r) => ({
    key: String(r.key),
    field_type: String(r.field_type),
    is_required: Boolean(r.is_required),
    ...(r.label !== undefined && r.label !== null ? { label: String(r.label) } : {}),
  }));
}

function entityRecordFromRow(
  row: EntityRecordDbRow,
  fieldRows: readonly FieldDefinitionRow[],
): EntityRecord {
  const rawFields =
    typeof row.fields === 'object' && row.fields !== null && !Array.isArray(row.fields)
      ? (row.fields as Record<string, unknown>)
      : typeof row.fields === 'string'
        ? (JSON.parse(row.fields) as Record<string, unknown>)
        : {};

  const fieldTypeMap = new Map(fieldRows.map((f) => [f.key, f.field_type]));
  const outputFields: Record<string, unknown> = {};

  for (const [key, rawValue] of Object.entries(rawFields)) {
    const fieldType = fieldTypeMap.get(key);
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

  return {
    id: assertUlid(row.id),
    entity_type_id: row.entity_type_id,
    fields: Object.freeze(outputFields),
    owner_id: row.owner_id ?? null,
    created_at: timestamp(row.created_at),
    updated_at: timestamp(row.updated_at),
    deleted_at: row.deleted_at ? timestamp(row.deleted_at) : null,
  };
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
      throw new Error('ENTITY_RECORD_CURSOR_SECRET must be at least 32 bytes');
    }

    this.cursorSecret = resolvedCursorSecret;
    this.createId = resolvedCreateId;
    this.randomBytes = resolvedRandomBytes;
    this.configuredSystemFields = resolvedSystemFields;
    this.audited = new AuthorizedActionExecutor(transaction);
  }

  public async list(options: EntityRecordListOptions): Promise<Page<EntityRecord>> {
    const context = getRequestContext();
    requirePermission(context, READ_ENTITY_RECORDS);

    if (
      !options ||
      typeof options.entityTypeId !== 'string' ||
      options.entityTypeId.trim().length === 0
    ) {
      throw validation('entity_type_id', 'required');
    }

    const cursorId = decodeCursor(options.cursor, this.cursorSecret);

    return this.transaction.execute(async (client) => {
      const entityType = await resolveEntityType(client, context.tenantId, options.entityTypeId);
      const fieldRows = await fetchFieldDefinitions(client, context.tenantId, entityType.id);
      const systemFields = resolveSystemFields(fieldRows, this.configuredSystemFields);

      const schemaRes = buildSchemaFromFieldRows(entityType.slug, systemFields, fieldRows);
      if (!schemaRes.ok) {
        throw schemaRes.error;
      }
      const allowedRes = entitySchemaAllowedFields(schemaRes.value);
      if (!allowedRes.ok) {
        throw allowedRes.error;
      }
      const customFieldKeys = allowedRes.value;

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

      const selectSpec: EntityRecordSelectSpec = {
        tenantId: context.tenantId,
        entityTypeId: entityType.id,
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

      const rows = rowsFrom<EntityRecordDbRow>(
        await client.query(selectRes.value.sql, selectRes.value.values as unknown[]),
      );

      const records = rows.map((r) => entityRecordFromRow(r, fieldRows));

      return unwrapPage(
        buildPage(
          records,
          options.limit,
          (record) => record.id,
          this.cursorSecret,
        ),
      );
    });
  }

  public async listEntityRecords(options: EntityRecordListOptions): Promise<Page<EntityRecord>> {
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

    const recordId = assertUlid(rawId.trim());

    return this.transaction.execute(async (client) => {
      const entityType = await resolveEntityType(client, context.tenantId, (rawEntityTypeId as string).trim());
      const fieldRows = await fetchFieldDefinitions(client, context.tenantId, entityType.id);

      const rows = rowsFrom<EntityRecordDbRow>(
        await client.query(
          `SELECT id, tenant_id, entity_type_id, fields, owner_id, created_at, updated_at, deleted_at
           FROM entity_records
           WHERE tenant_id = $1 AND entity_type_id = $2 AND id = $3 AND deleted_at IS NULL`,
          [context.tenantId, entityType.id, recordId],
        ),
      );
      const row = rows[0];
      if (!row) {
        throw new NotFoundError();
      }
      return entityRecordFromRow(row, fieldRows);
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
          fields: record.fields,
        }),
      },
      async (client) => {
        const entityType = await resolveEntityType(
          client,
          context.tenantId,
          (rawEntityTypeId as string).trim(),
        );
        const fieldRows = await fetchFieldDefinitions(client, context.tenantId, entityType.id);
        const systemFields = resolveSystemFields(fieldRows, this.configuredSystemFields);

        const schemaRes = buildSchemaFromFieldRows(entityType.slug, systemFields, fieldRows);
        if (!schemaRes.ok) {
          throw schemaRes.error;
        }
        const schema = schemaRes.value;

        const allowedRes = entitySchemaAllowedFields(schema);
        if (!allowedRes.ok) {
          throw allowedRes.error;
        }

        const validateRes = validateEntityRecord(schema, rawFields);
        if (!validateRes.ok) {
          throw validateRes.error;
        }
        const validatedRecord = validateRes.value;

        const fieldTypeMap = new Map(fieldRows.map((f) => [f.key, f.field_type]));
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
          entityTypeId: entityType.id,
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

        const rows = rowsFrom<EntityRecordDbRow>(
          await client.query(insertRes.value.sql, insertRes.value.values as unknown[]),
        );
        const insertedRow = rows[0];
        if (!insertedRow) {
          throw new Error('entity_record_insert_failed');
        }
        return entityRecordFromRow(insertedRow, fieldRows);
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
          fields: record.fields,
        }),
      },
      async (client) => {
        const entityType = await resolveEntityType(
          client,
          context.tenantId,
          (rawEntityTypeId as string).trim(),
        );
        const fieldRows = await fetchFieldDefinitions(client, context.tenantId, entityType.id);

        const existingRows = rowsFrom<EntityRecordDbRow>(
          await client.query(
            `SELECT id, tenant_id, entity_type_id, fields, owner_id, created_at, updated_at, deleted_at
             FROM entity_records
             WHERE tenant_id = $1 AND entity_type_id = $2 AND id = $3 AND deleted_at IS NULL
             FOR UPDATE`,
            [context.tenantId, entityType.id, recordId],
          ),
        );
        const existingRow = existingRows[0];
        if (!existingRow) {
          throw new NotFoundError();
        }

        const systemFields = resolveSystemFields(fieldRows, this.configuredSystemFields);
        const schemaRes = buildSchemaFromFieldRows(entityType.slug, systemFields, fieldRows);
        if (!schemaRes.ok) {
          throw schemaRes.error;
        }
        const schema = schemaRes.value;

        const allowedRes = entitySchemaAllowedFields(schema);
        if (!allowedRes.ok) {
          throw allowedRes.error;
        }

        const existingRawFields =
          typeof existingRow.fields === 'object' &&
          existingRow.fields !== null &&
          !Array.isArray(existingRow.fields)
            ? (existingRow.fields as Record<string, unknown>)
            : {};

        const mergedInput: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(existingRawFields)) {
          mergedInput[k] = v === null || v === undefined ? '' : String(v);
        }
        for (const [k, v] of Object.entries(rawFields)) {
          mergedInput[k] = v;
        }

        const validateRes = validateEntityRecord(schema, mergedInput);
        if (!validateRes.ok) {
          throw validateRes.error;
        }
        const validatedRecord = validateRes.value;

        const fieldTypeMap = new Map(fieldRows.map((f) => [f.key, f.field_type]));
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
          entityTypeId: entityType.id,
          id: recordId,
          fields: storageFields,
          ...(ownerId !== undefined ? { owner_id: ownerId } : {}),
          whereEquals: ['id'],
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
        return entityRecordFromRow(updatedRow, fieldRows);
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
}
