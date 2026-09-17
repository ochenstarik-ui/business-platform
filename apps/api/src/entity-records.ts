import { Buffer } from 'node:buffer';
import { randomBytes as cryptoRandomBytes } from 'node:crypto';

import {
  generateUlid,
  permission,
  type Cursor,
  type FilterSpec,
  type Page,
  type RandomBytes,
  type SortSpec,
  type Ulid,
} from '@krona/core';

import { AuthorizedActionExecutor } from './audit.js';
import { ApplicationTransaction } from './transaction.js';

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

export function parseEntityRecordListOptions(_parameters: URLSearchParams): EntityRecordListOptions {
  throw new Error('не реализовано');
}

export class EntityRecordsService {
  protected readonly audited: AuthorizedActionExecutor;
  protected readonly cursorSecret: string;
  protected readonly createId: () => Ulid;
  protected readonly randomBytes: RandomBytes;

  public constructor(
    protected readonly transaction: ApplicationTransaction,
    cursorSecretOrCreateId: string | (() => Ulid) = process.env.ENTITY_RECORD_CURSOR_SECRET ??
      process.env.MEMBER_CURSOR_SECRET ??
      '0'.repeat(32),
    createIdOrRandomBytes?: (() => Ulid) | RandomBytes,
    randomBytes?: RandomBytes,
  ) {
    let resolvedCursorSecret: string;
    let resolvedCreateId: () => Ulid;
    let resolvedRandomBytes: RandomBytes;

    if (typeof cursorSecretOrCreateId === 'function') {
      resolvedCreateId = cursorSecretOrCreateId;
      resolvedCursorSecret =
        process.env.ENTITY_RECORD_CURSOR_SECRET ??
        process.env.MEMBER_CURSOR_SECRET ??
        '0'.repeat(32);
      resolvedRandomBytes =
        typeof createIdOrRandomBytes === 'function' && createIdOrRandomBytes.length === 1
          ? (createIdOrRandomBytes as RandomBytes)
          : (size: number) => cryptoRandomBytes(size);
    } else {
      resolvedCursorSecret = cursorSecretOrCreateId;
      resolvedCreateId =
        typeof createIdOrRandomBytes === 'function'
          ? (createIdOrRandomBytes as () => Ulid)
          : generateUlid;
      resolvedRandomBytes = randomBytes ?? ((size: number) => cryptoRandomBytes(size));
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
    this.audited = new AuthorizedActionExecutor(transaction);
  }

  public async list(_options: EntityRecordListOptions): Promise<Page<EntityRecord>> {
    throw new Error('не реализовано');
  }

  public async listEntityRecords(options: EntityRecordListOptions): Promise<Page<EntityRecord>> {
    return this.list(options);
  }

  public async get(_entityTypeIdOrInput: unknown, _maybeId?: unknown): Promise<EntityRecord> {
    throw new Error('не реализовано');
  }

  public async getEntityRecord(
    entityTypeIdOrInput: unknown,
    maybeId?: unknown,
  ): Promise<EntityRecord> {
    return this.get(entityTypeIdOrInput, maybeId);
  }

  public async create(_entityTypeIdOrInput: unknown, _maybeInput?: unknown): Promise<EntityRecord> {
    throw new Error('не реализовано');
  }

  public async createEntityRecord(
    entityTypeIdOrInput: unknown,
    maybeInput?: unknown,
  ): Promise<EntityRecord> {
    return this.create(entityTypeIdOrInput, maybeInput);
  }

  public async update(
    _idOrEntityType: unknown,
    _maybeIdOrInput?: unknown,
    _maybeInput?: unknown,
  ): Promise<EntityRecord> {
    throw new Error('не реализовано');
  }

  public async updateEntityRecord(
    idOrEntityType: unknown,
    maybeIdOrInput?: unknown,
    maybeInput?: unknown,
  ): Promise<EntityRecord> {
    return this.update(idOrEntityType, maybeIdOrInput, maybeInput);
  }
}
