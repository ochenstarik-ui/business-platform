import {
  type Ulid,
  generateUlid,
  permission,
} from '@krona/core';

import { ApplicationTransaction, type SqlPool } from './transaction.js';

export const READ_FIELD_DEFINITIONS = permission('records:read');
export const WRITE_FIELD_DEFINITIONS = permission('records:write');

export const FIELD_DEFINITION_PERMISSIONS = Object.freeze([
  READ_FIELD_DEFINITIONS,
  WRITE_FIELD_DEFINITIONS,
] as const);

export type FieldDefinitionRecord = Readonly<{
  id: Ulid;
  tenant_id?: string;
  tenantId?: string;
  entity_type_id: string;
  entityTypeId?: string;
  key: string;
  field_type: string;
  fieldType?: string;
  is_required: boolean;
  isRequired?: boolean;
  validation_rules?: Readonly<Record<string, unknown>>;
  validationRules?: Readonly<Record<string, unknown>>;
  label?: string | null;
  created_at?: string;
  createdAt?: string;
  updated_at?: string;
  updatedAt?: string;
}>;

export type FieldDefinitionListOptions = Readonly<{
  entityTypeId?: string;
  entity_type_id?: string;
  columns?: readonly string[];
  limit?: number;
  offset?: number;
  key?: string;
  id?: string;
  [key: string]: unknown;
}>;

export type CreateFieldDefinitionInput = Readonly<{
  entityTypeId?: string;
  entity_type_id?: string;
  key: string;
  type?: string;
  fieldType?: string;
  field_type?: string;
  label: string;
  required?: boolean;
  isRequired?: boolean;
  is_required?: boolean;
  defaultValue?: string;
  validationRules?: Readonly<Record<string, unknown>>;
  validation_rules?: Readonly<Record<string, unknown>>;
  id?: string;
  [key: string]: unknown;
}>;

export type UpdateFieldDefinitionInput = Readonly<{
  entityTypeId?: string;
  entity_type_id?: string;
  id?: string;
  key?: string;
  type?: string;
  fieldType?: string;
  field_type?: string;
  label?: string;
  required?: boolean;
  isRequired?: boolean;
  is_required?: boolean;
  defaultValue?: string;
  validationRules?: Readonly<Record<string, unknown>>;
  validation_rules?: Readonly<Record<string, unknown>>;
  [key: string]: unknown;
}>;

export class FieldDefinitionsService {
  public constructor(
    private readonly transaction: ApplicationTransaction,
    private readonly createAuditId: () => Ulid = generateUlid,
  ) {}

  public static fromPool(pool: SqlPool, createAuditId?: () => Ulid): FieldDefinitionsService {
    return new FieldDefinitionsService(new ApplicationTransaction(pool), createAuditId);
  }

  public async list(
    _entityTypeIdOrOptions: unknown,
    _maybeOptions?: unknown,
  ): Promise<readonly FieldDefinitionRecord[]> {
    throw new Error('не реализовано');
  }

  public async listFieldDefinitions(
    entityTypeIdOrOptions: unknown,
    maybeOptions?: unknown,
  ): Promise<readonly FieldDefinitionRecord[]> {
    return this.list(entityTypeIdOrOptions, maybeOptions);
  }

  public async get(_entityTypeIdOrInput: unknown, _maybeIdOrKey?: unknown): Promise<FieldDefinitionRecord> {
    throw new Error('не реализовано');
  }

  public async getFieldDefinition(
    entityTypeIdOrInput: unknown,
    maybeIdOrKey?: unknown,
  ): Promise<FieldDefinitionRecord> {
    return this.get(entityTypeIdOrInput, maybeIdOrKey);
  }

  public async create(
    _entityTypeIdOrInput: unknown,
    _maybeInput?: unknown,
  ): Promise<FieldDefinitionRecord> {
    throw new Error('не реализовано');
  }

  public async createFieldDefinition(
    entityTypeIdOrInput: unknown,
    maybeInput?: unknown,
  ): Promise<FieldDefinitionRecord> {
    return this.create(entityTypeIdOrInput, maybeInput);
  }

  public async update(
    _entityTypeIdOrId: unknown,
    _idOrInput?: unknown,
    _maybeInput?: unknown,
  ): Promise<FieldDefinitionRecord> {
    throw new Error('не реализовано');
  }

  public async updateFieldDefinition(
    entityTypeIdOrId: unknown,
    idOrInput?: unknown,
    maybeInput?: unknown,
  ): Promise<FieldDefinitionRecord> {
    return this.update(entityTypeIdOrId, idOrInput, maybeInput);
  }
}
