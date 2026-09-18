import {
  type SortSpec,
  type Ulid,
  ConflictError,
  NotFoundError,
  ValidationError,
  assertUlid,
  generateUlid,
  isUlid,
  permission,
} from '@krona/core';
import {
  type EntityTypeSelectSpec,
  buildEntityTypeSelect,
  buildEntityTypeInsert,
} from '@krona/db';

import { requirePermission } from './authorization.js';
import { getRequestContext, type RequestContext } from './request-context.js';
import { ApplicationTransaction, type SqlPool } from './transaction.js';

export const READ_ENTITY_TYPES = permission('records:read');

export const ENTITY_TYPE_PERMISSIONS = Object.freeze([
  READ_ENTITY_TYPES,
] as const);

export type CreateEntityTypeInput = Readonly<{
  slug: string;
  name: string;
  [key: string]: unknown;
}>;

export type CreatedEntityType = Readonly<{
  id: Ulid;
  slug: string;
  name: string;
  is_system: boolean;
  created_at: string;
  updated_at: string;
}>;

export const ENTITY_TYPE_SLUG_REGEX = /^[a-z][a-z0-9_]{0,62}$/;

export function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const err = error as Record<string, unknown>;
  if (err.code === '23505') return true;
  if (typeof err.message === 'string') {
    const msg = err.message.toLowerCase();
    if (
      msg.includes('duplicate key') ||
      msg.includes('unique constraint') ||
      msg.includes('slug_taken') ||
      msg.includes('23505')
    ) {
      return true;
    }
  }
  return false;
}

export class SlugTakenError extends ConflictError {
  public constructor() {
    super({ reason: 'slug_taken' });
    this.name = 'SlugTakenError';
  }
}

export function isTenantOwner(context: RequestContext): boolean {
  if (
    typeof (context as unknown as Record<string, unknown>).role === 'string' &&
    ((context as unknown as Record<string, unknown>).role === 'owner' ||
      (context as unknown as Record<string, unknown>).role === 'role:owner')
  ) {
    return true;
  }
  if (Array.isArray(context.roles)) {
    if (context.roles.some((r) => r === 'owner' || r === 'role:owner')) {
      return true;
    }
  }
  if (Array.isArray(context.permissions)) {
    if (context.permissions.some((p) => p === 'owner' || p === 'role:owner')) {
      return true;
    }
  }
  return false;
}

export function requireTenantOwner(context: RequestContext): void {
  if (!isTenantOwner(context)) {
    throw new NotFoundError();
  }
}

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
  public constructor(
    private readonly transaction: ApplicationTransaction,
    private readonly createId: () => Ulid = generateUlid,
  ) {}

  public static fromPool(pool: SqlPool, createId?: () => Ulid): EntityTypesService {
    return new EntityTypesService(new ApplicationTransaction(pool), createId);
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

  public async create(input: CreateEntityTypeInput): Promise<CreatedEntityType> {
    const context = getRequestContext();
    requireTenantOwner(context);

    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new ValidationError({ field: 'body', reason: 'invalid_type' });
    }

    const rawSlug = input.slug;
    if (typeof rawSlug !== 'string' || !ENTITY_TYPE_SLUG_REGEX.test(rawSlug)) {
      throw new ValidationError({ field: 'slug', reason: 'invalid_slug' });
    }

    const rawName = input.name;
    if (typeof rawName !== 'string' || rawName.trim().length === 0) {
      throw new ValidationError({ field: 'name', reason: 'invalid_name' });
    }

    const slug = rawSlug;
    const name = rawName.trim();
    const entityTypeId = this.createId();

    const insertSpec = {
      tenantId: context.tenantId,
      id: entityTypeId,
      slug,
      name,
      isSystem: false,
      returning: ['id', 'slug', 'name', 'is_system', 'created_at', 'updated_at'] as const,
    };

    const queryRes = buildEntityTypeInsert(insertSpec);
    if (!queryRes.ok) {
      throw queryRes.error;
    }

    return this.transaction.execute(async (client) => {
      let res: unknown;
      try {
        res = await client.query(queryRes.value.sql, queryRes.value.values as unknown[]);
      } catch (error: unknown) {
        if (isUniqueViolation(error)) {
          throw new SlugTakenError();
        }
        throw error;
      }

      const rows = rowsFrom<EntityTypeDbRow>(res);
      const row = rows[0];
      const now = new Date().toISOString();

      if (!row) {
        return Object.freeze({
          id: entityTypeId,
          slug,
          name,
          is_system: false,
          created_at: now,
          updated_at: now,
        });
      }

      const createdAt =
        row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at ?? now);
      const updatedAt =
        row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at ?? now);

      return Object.freeze({
        id: assertUlid(row.id),
        slug: String(row.slug),
        name: String(row.name),
        is_system: false,
        created_at: createdAt,
        updated_at: updatedAt,
      });
    });
  }
}
