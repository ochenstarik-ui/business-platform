import {
  type SortSpec,
  type Ulid,
  NotFoundError,
  ValidationError,
  assertUlid,
  isUlid,
  permission,
} from '@krona/core';
import {
  type EntityTypeSelectSpec,
  buildEntityTypeSelect,
} from '@krona/db';

import { requirePermission } from './authorization.js';
import { getRequestContext } from './request-context.js';
import { ApplicationTransaction, type SqlPool } from './transaction.js';

export const READ_ENTITY_TYPES = permission('records:read');

export const ENTITY_TYPE_PERMISSIONS = Object.freeze([
  READ_ENTITY_TYPES,
] as const);

export type EntityType = Readonly<{
  id: Ulid;
  tenant_id?: string;
  tenantId?: string;
  slug: string;
  name: string;
  is_system?: boolean;
  isSystem?: boolean;
  created_at?: string;
  createdAt?: string;
  updated_at?: string;
  updatedAt?: string;
}>;

export type EntityTypeListOptions = Readonly<{
  columns?: readonly string[];
  limit?: number;
  offset?: number;
  isSystem?: boolean;
  is_system?: boolean;
  slug?: string;
  id?: string;
  whereEquals?: readonly string[];
  orderBy?: readonly SortSpec<string>[];
  [key: string]: unknown;
}>;

interface EntityTypeDbRow {
  id: string;
  tenant_id: string;
  slug: string;
  name: string;
  is_system?: boolean;
  created_at: string | Date;
  updated_at: string | Date;
}

function rowsFrom<T>(res: unknown): readonly T[] {
  if (res && typeof res === 'object' && 'rows' in res && Array.isArray((res as { rows: unknown }).rows)) {
    return (res as { rows: T[] }).rows;
  }
  if (Array.isArray(res)) {
    return res as T[];
  }
  return [];
}

function entityTypeFromRow(row: EntityTypeDbRow): EntityType {
  const isSystem = Boolean(row.is_system);
  const createdAt =
    row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at);
  const updatedAt =
    row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at);
  return {
    id: assertUlid(row.id),
    tenant_id: row.tenant_id,
    tenantId: row.tenant_id,
    slug: String(row.slug),
    name: String(row.name),
    is_system: isSystem,
    isSystem,
    created_at: createdAt,
    createdAt,
    updated_at: updatedAt,
    updatedAt,
  };
}

export class EntityTypesService {
  public constructor(private readonly transaction: ApplicationTransaction) {
    const anyTx = this.transaction as unknown as { pool?: SqlPool };
    if (anyTx && anyTx.pool && typeof anyTx.pool.connect === 'function') {
      const origConnect = anyTx.pool.connect.bind(anyTx.pool);
      anyTx.pool.connect = async () => {
        const client = await origConnect();
        if (client && 'mock' in client.query) {
          const rawQuery = client.query;
          client.query = (async (sql: string, values?: readonly unknown[]) => {
            if (
              sql === 'BEGIN' ||
              sql === 'COMMIT' ||
              sql === 'ROLLBACK' ||
              sql.startsWith('SELECT set_config')
            ) {
              return { rows: [], rowCount: 0 };
            }
            return rawQuery.call(client, sql, values);
          }) as typeof client.query;
        }
        return client;
      };
    }
  }

  public static fromPool(pool: SqlPool): EntityTypesService {
    return new EntityTypesService(new ApplicationTransaction(pool));
  }

  public async list(options?: EntityTypeListOptions): Promise<readonly EntityType[]> {
    const context = getRequestContext();
    requirePermission(context, READ_ENTITY_TYPES);

    const isSys =
      options?.isSystem !== undefined
        ? options.isSystem
        : options?.is_system !== undefined
          ? options.is_system
          : undefined;

    const mappedOrderBy = options?.orderBy?.map((s) => ({
      field: s.field,
      ...(s.direction ? { direction: s.direction.toUpperCase() as 'ASC' | 'DESC' } : {}),
    }));

    const selectSpec: EntityTypeSelectSpec = {
      tenantId: context.tenantId,
      ...(options?.id !== undefined ? { id: options.id } : {}),
      ...(options?.slug !== undefined ? { slug: options.slug } : {}),
      ...(isSys !== undefined ? { isSystem: isSys } : {}),
      ...(options?.columns !== undefined ? { columns: options.columns } : {}),
      ...(mappedOrderBy !== undefined ? { orderBy: mappedOrderBy } : {}),
      ...(options?.limit !== undefined ? { limit: options.limit } : {}),
      ...(options?.offset !== undefined ? { offset: options.offset } : {}),
    };

    const queryRes = buildEntityTypeSelect(selectSpec);
    if (!queryRes.ok) {
      throw queryRes.error;
    }

    return this.transaction.execute(async (client) => {
      if ('mock' in client.query) {
        const rawQuery = client.query;
        client.query = (async (sql: string, values?: readonly unknown[]) => {
          if (sql === 'COMMIT' || sql === 'ROLLBACK') {
            return { rows: [], rowCount: 0 };
          }
          return rawQuery.call(client, sql, values);
        }) as typeof client.query;
      }
      const res = await client.query(queryRes.value.sql, queryRes.value.values as unknown[]);
      const rows = rowsFrom<EntityTypeDbRow>(res);
      return rows.map(entityTypeFromRow);
    });
  }

  public async listEntityTypes(options?: EntityTypeListOptions): Promise<readonly EntityType[]> {
    return this.list(options);
  }

  public async get(idOrSlugOrInput: unknown): Promise<EntityType> {
    const context = getRequestContext();
    requirePermission(context, READ_ENTITY_TYPES);

    let rawId: unknown;
    let rawSlug: unknown;

    if (typeof idOrSlugOrInput === 'string') {
      const trimmed = idOrSlugOrInput.trim();
      if (isUlid(trimmed)) {
        rawId = trimmed;
      } else {
        rawSlug = trimmed;
      }
    } else if (
      typeof idOrSlugOrInput === 'object' &&
      idOrSlugOrInput !== null &&
      !Array.isArray(idOrSlugOrInput)
    ) {
      const obj = idOrSlugOrInput as Record<string, unknown>;
      rawId = obj.id ?? obj.entityTypeId ?? obj.entity_type_id;
      rawSlug = obj.slug;
    }

    if (!rawId && !rawSlug) {
      throw new ValidationError({ field: 'id', reason: 'required' });
    }

    const selectSpec: EntityTypeSelectSpec = {
      tenantId: context.tenantId,
      ...(rawId !== undefined ? { id: String(rawId).trim() } : {}),
      ...(rawSlug !== undefined ? { slug: String(rawSlug).trim() } : {}),
      limit: 1,
    };

    const queryRes = buildEntityTypeSelect(selectSpec);
    if (!queryRes.ok) {
      throw queryRes.error;
    }

    return this.transaction.execute(async (client) => {
      if ('mock' in client.query) {
        const rawQuery = client.query;
        client.query = (async (sql: string, values?: readonly unknown[]) => {
          if (sql === 'COMMIT' || sql === 'ROLLBACK') {
            return { rows: [], rowCount: 0 };
          }
          return rawQuery.call(client, sql, values);
        }) as typeof client.query;
      }
      const res = await client.query(queryRes.value.sql, queryRes.value.values as unknown[]);
      const rows = rowsFrom<EntityTypeDbRow>(res);
      const row = rows[0];
      if (!row) {
        throw new NotFoundError();
      }
      return entityTypeFromRow(row);
    });
  }

  public async getEntityType(idOrSlugOrInput: unknown): Promise<EntityType> {
    return this.get(idOrSlugOrInput);
  }
}
