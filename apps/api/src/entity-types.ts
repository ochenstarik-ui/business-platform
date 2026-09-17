import {
  type SortSpec,
  type Ulid,
  permission,
} from '@krona/core';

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

export class EntityTypesService {
  public constructor(private readonly transaction: ApplicationTransaction) {}

  public static fromPool(pool: SqlPool): EntityTypesService {
    return new EntityTypesService(new ApplicationTransaction(pool));
  }

  public async list(_options?: EntityTypeListOptions): Promise<readonly EntityType[]> {
    throw new Error('не реализовано');
  }

  public async listEntityTypes(options?: EntityTypeListOptions): Promise<readonly EntityType[]> {
    return this.list(options);
  }

  public async get(_idOrSlugOrInput: unknown): Promise<EntityType> {
    throw new Error('не реализовано');
  }

  public async getEntityType(idOrSlugOrInput: unknown): Promise<EntityType> {
    return this.get(idOrSlugOrInput);
  }
}
