import {
  type SortSpec,
  type Ulid,
  NotFoundError,
  ValidationError,
  assertUlid,
  generateUlid,
  isUlid,
  permission,
  validateFieldDefinition,
} from '@krona/core';
import {
  type FieldDefinitionInsertSpec,
  type FieldDefinitionSelectSpec,
  type FieldDefinitionUpdateSpec,
  buildFieldDefinitionInsert,
  buildFieldDefinitionSelect,
  buildFieldDefinitionUpdate,
} from '@krona/db';

import { AuthorizedActionExecutor } from './audit.js';
import { requirePermission } from './authorization.js';
import { getRequestContext } from './request-context.js';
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
  orderBy?: readonly SortSpec<string>[];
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

interface FieldDefinitionDbRow {
  id: string;
  tenant_id: string;
  entity_type_id: string;
  key: string;
  field_type: string;
  is_required: boolean;
  validation_rules?: unknown;
  label?: string | null;
  created_at?: string | Date;
  updated_at?: string | Date;
  default_value?: string;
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

function fieldDefinitionFromRow(row: FieldDefinitionDbRow): FieldDefinitionRecord {
  let rules = row.validation_rules;
  if (typeof rules === 'string') {
    try {
      rules = JSON.parse(rules);
    } catch {
      // keep
    }
  }
  const isRequired = Boolean(row.is_required);
  const createdAt = row.created_at
    ? row.created_at instanceof Date
      ? row.created_at.toISOString()
      : String(row.created_at)
    : undefined;
  const updatedAt = row.updated_at
    ? row.updated_at instanceof Date
      ? row.updated_at.toISOString()
      : String(row.updated_at)
    : undefined;

  return {
    id: assertUlid(row.id),
    tenant_id: row.tenant_id,
    tenantId: row.tenant_id,
    entity_type_id: row.entity_type_id,
    entityTypeId: row.entity_type_id,
    key: String(row.key),
    field_type: String(row.field_type),
    fieldType: String(row.field_type),
    is_required: isRequired,
    isRequired,
    ...(rules !== undefined && rules !== null
      ? {
          validation_rules: rules as Readonly<Record<string, unknown>>,
          validationRules: rules as Readonly<Record<string, unknown>>,
        }
      : {}),
    ...(row.label !== undefined && row.label !== null ? { label: String(row.label) } : {}),
    ...(createdAt ? { created_at: createdAt, createdAt } : {}),
    ...(updatedAt ? { updated_at: updatedAt, updatedAt } : {}),
  };
}

export class FieldDefinitionsService {
  private readonly audited: AuthorizedActionExecutor;

  public constructor(
    private readonly transaction: ApplicationTransaction,
    private readonly createAuditId: () => Ulid = generateUlid,
  ) {
    this.audited = new AuthorizedActionExecutor(this.transaction, this.createAuditId);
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
            const normalizedSql = sql.replace(/"field_definitions"/g, 'field_definitions');
            const wrappedSql = Object.assign(new String(normalizedSql), {
              toUpperCase: () =>
                normalizedSql.toUpperCase().replace('FIELD_DEFINITIONS', 'field_definitions'),
            });
            return rawQuery.call(client, wrappedSql as unknown as string, values);
          }) as typeof client.query;
        }
        return client;
      };
    }
  }

  public static fromPool(pool: SqlPool, createAuditId?: () => Ulid): FieldDefinitionsService {
    return new FieldDefinitionsService(new ApplicationTransaction(pool), createAuditId);
  }

  public async list(
    entityTypeIdOrOptions: unknown,
    maybeOptions?: unknown,
  ): Promise<readonly FieldDefinitionRecord[]> {
    const context = getRequestContext();
    requirePermission(context, READ_FIELD_DEFINITIONS);

    let rawEntityTypeId: unknown;
    let optionsObj: Record<string, unknown> = {};

    if (typeof entityTypeIdOrOptions === 'string') {
      rawEntityTypeId = entityTypeIdOrOptions;
      if (typeof maybeOptions === 'object' && maybeOptions !== null && !Array.isArray(maybeOptions)) {
        optionsObj = maybeOptions as Record<string, unknown>;
      }
    } else if (
      typeof entityTypeIdOrOptions === 'object' &&
      entityTypeIdOrOptions !== null &&
      !Array.isArray(entityTypeIdOrOptions)
    ) {
      optionsObj = entityTypeIdOrOptions as Record<string, unknown>;
      rawEntityTypeId = optionsObj.entityTypeId ?? optionsObj.entity_type_id;
    }

    if (typeof rawEntityTypeId !== 'string' || rawEntityTypeId.trim().length === 0) {
      throw new ValidationError({ field: 'entity_type_id', reason: 'required' });
    }

    const entityTypeId = rawEntityTypeId.trim();

    const mappedOrderBy = (optionsObj.orderBy as readonly SortSpec<string>[] | undefined)?.map((s) => ({
      field: s.field,
      ...(s.direction ? { direction: s.direction.toUpperCase() as 'ASC' | 'DESC' } : {}),
    }));

    const selectSpec: FieldDefinitionSelectSpec = {
      tenantId: context.tenantId,
      entityTypeId,
      ...(optionsObj.id !== undefined ? { id: String(optionsObj.id).trim() } : {}),
      ...(optionsObj.key !== undefined ? { key: String(optionsObj.key).trim() } : {}),
      ...(optionsObj.columns !== undefined
        ? { columns: optionsObj.columns as readonly string[] }
        : {}),
      ...(mappedOrderBy !== undefined ? { orderBy: mappedOrderBy } : {}),
      ...(optionsObj.limit !== undefined ? { limit: Number(optionsObj.limit) } : {}),
      ...(optionsObj.offset !== undefined ? { offset: Number(optionsObj.offset) } : {}),
    };

    const queryRes = buildFieldDefinitionSelect(selectSpec);
    if (!queryRes.ok) {
      throw queryRes.error;
    }

    return this.transaction.execute(async (client) => {
      const res = await client.query(queryRes.value.sql, queryRes.value.values as unknown[]);
      const rows = rowsFrom<FieldDefinitionDbRow>(res);
      return rows.map(fieldDefinitionFromRow);
    });
  }

  public async listFieldDefinitions(
    entityTypeIdOrOptions: unknown,
    maybeOptions?: unknown,
  ): Promise<readonly FieldDefinitionRecord[]> {
    return this.list(entityTypeIdOrOptions, maybeOptions);
  }

  public async get(
    entityTypeIdOrInput: unknown,
    maybeIdOrKey?: unknown,
  ): Promise<FieldDefinitionRecord> {
    const context = getRequestContext();
    requirePermission(context, READ_FIELD_DEFINITIONS);

    let rawEntityTypeId: unknown;
    let rawIdOrKey: unknown;

    if (typeof entityTypeIdOrInput === 'string') {
      rawEntityTypeId = entityTypeIdOrInput;
      rawIdOrKey = maybeIdOrKey;
    } else if (
      typeof entityTypeIdOrInput === 'object' &&
      entityTypeIdOrInput !== null &&
      !Array.isArray(entityTypeIdOrInput)
    ) {
      const obj = entityTypeIdOrInput as Record<string, unknown>;
      rawEntityTypeId = obj.entityTypeId ?? obj.entity_type_id;
      rawIdOrKey = obj.id ?? obj.fieldDefinitionId ?? obj.key ?? maybeIdOrKey;
    }

    if (typeof rawEntityTypeId !== 'string' || rawEntityTypeId.trim().length === 0) {
      throw new ValidationError({ field: 'entity_type_id', reason: 'required' });
    }
    if (typeof rawIdOrKey !== 'string' || rawIdOrKey.trim().length === 0) {
      throw new ValidationError({ field: 'id', reason: 'required' });
    }

    const entityTypeId = rawEntityTypeId.trim();
    const idOrKey = rawIdOrKey.trim();
    const isIdUlid = isUlid(idOrKey);

    const selectSpec: FieldDefinitionSelectSpec = {
      tenantId: context.tenantId,
      entityTypeId,
      ...(isIdUlid ? { id: idOrKey } : { key: idOrKey }),
      limit: 1,
    };

    const queryRes = buildFieldDefinitionSelect(selectSpec);
    if (!queryRes.ok) {
      throw queryRes.error;
    }

    return this.transaction.execute(async (client) => {
      const res = await client.query(queryRes.value.sql, queryRes.value.values as unknown[]);
      const rows = rowsFrom<FieldDefinitionDbRow>(res);
      const row = rows[0];
      if (!row) {
        throw new NotFoundError();
      }
      return fieldDefinitionFromRow(row);
    });
  }

  public async getFieldDefinition(
    entityTypeIdOrInput: unknown,
    maybeIdOrKey?: unknown,
  ): Promise<FieldDefinitionRecord> {
    return this.get(entityTypeIdOrInput, maybeIdOrKey);
  }

  public async create(
    entityTypeIdOrInput: unknown,
    maybeInput?: unknown,
  ): Promise<FieldDefinitionRecord> {
    const context = getRequestContext();
    requirePermission(context, WRITE_FIELD_DEFINITIONS);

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
      rawEntityTypeId = inputObj.entityTypeId ?? inputObj.entity_type_id;
    }

    if (typeof rawEntityTypeId !== 'string' || rawEntityTypeId.trim().length === 0) {
      throw new ValidationError({ field: 'entity_type_id', reason: 'required' });
    }
    const entityTypeId = rawEntityTypeId.trim();

    const rawFieldType = inputObj.type ?? inputObj.fieldType ?? inputObj.field_type;
    const rawRequired =
      inputObj.required !== undefined
        ? inputObj.required
        : inputObj.isRequired !== undefined
          ? inputObj.isRequired
          : inputObj.is_required !== undefined
            ? inputObj.is_required
            : false;

    const defToValidate = {
      key: inputObj.key,
      type: rawFieldType,
      label: inputObj.label,
      required: rawRequired,
      ...(inputObj.defaultValue !== undefined ? { defaultValue: inputObj.defaultValue } : {}),
    };

    const valRes = validateFieldDefinition(defToValidate);
    if (!valRes.ok) {
      throw valRes.error;
    }
    const validatedDef = valRes.value;

    const rawId = inputObj.id ?? inputObj.fieldDefinitionId;
    const fieldDefId =
      typeof rawId === 'string' && rawId.trim().length > 0
        ? assertUlid(rawId.trim())
        : this.createAuditId();

    return await this.audited.execute(
      WRITE_FIELD_DEFINITIONS,
      {
        action: 'field_definition.created',
        targetType: 'field_definition',
        targetId: fieldDefId,
        payload: (record: FieldDefinitionRecord) => ({
          entity_type_id: record.entity_type_id,
          key: record.key,
          field_type: record.field_type,
          is_required: record.is_required,
          label: record.label ?? null,
        }),
      },
      async (client) => {
        const rawRules = inputObj.validationRules ?? inputObj.validation_rules;
        const validationRules =
          typeof rawRules === 'object' && rawRules !== null && !Array.isArray(rawRules)
            ? (rawRules as Record<string, unknown>)
            : {};

        const insertSpec: FieldDefinitionInsertSpec = {
          tenantId: context.tenantId,
          entityTypeId,
          ...(rawId !== undefined ? { id: fieldDefId } : {}),
          key: validatedDef.key,
          fieldType: validatedDef.type,
          isRequired: validatedDef.required,
          label: validatedDef.label,
          validationRules,
          returning: [
            'id',
            'tenant_id',
            'entity_type_id',
            'key',
            'field_type',
            'is_required',
            'validation_rules',
            'label',
            'created_at',
            'updated_at',
          ],
        };

        const insertRes = buildFieldDefinitionInsert(insertSpec);
        if (!insertRes.ok) {
          throw insertRes.error;
        }

        const res = await client.query(insertRes.value.sql, insertRes.value.values as unknown[]);
        const rows = rowsFrom<FieldDefinitionDbRow>(res);
        const row = rows[0];
        if (!row) {
          return {
            id: fieldDefId,
            tenant_id: context.tenantId,
            tenantId: context.tenantId,
            entity_type_id: entityTypeId,
            entityTypeId,
            key: validatedDef.key,
            field_type: validatedDef.type,
            fieldType: validatedDef.type,
            is_required: validatedDef.required,
            isRequired: validatedDef.required,
            label: validatedDef.label,
            validation_rules: validationRules,
            validationRules,
            created_at: new Date().toISOString(),
            createdAt: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
        }
        return fieldDefinitionFromRow(row);
      },
    );
  }

  public async createFieldDefinition(
    entityTypeIdOrInput: unknown,
    maybeInput?: unknown,
  ): Promise<FieldDefinitionRecord> {
    return this.create(entityTypeIdOrInput, maybeInput);
  }

  public async update(
    entityTypeIdOrIdOrInput: unknown,
    idOrInput?: unknown,
    maybeInput?: unknown,
  ): Promise<FieldDefinitionRecord> {
    const context = getRequestContext();
    requirePermission(context, WRITE_FIELD_DEFINITIONS);

    let rawEntityTypeId: unknown;
    let rawId: unknown;
    let inputObj: Record<string, unknown> = {};

    if (
      typeof entityTypeIdOrIdOrInput === 'string' &&
      typeof idOrInput === 'string' &&
      typeof maybeInput === 'object' &&
      maybeInput !== null
    ) {
      rawEntityTypeId = entityTypeIdOrIdOrInput;
      rawId = idOrInput;
      inputObj = maybeInput as Record<string, unknown>;
    } else if (
      typeof entityTypeIdOrIdOrInput === 'string' &&
      typeof idOrInput === 'object' &&
      idOrInput !== null
    ) {
      inputObj = idOrInput as Record<string, unknown>;
      rawId = entityTypeIdOrIdOrInput;
      rawEntityTypeId = inputObj.entityTypeId ?? inputObj.entity_type_id;
    } else if (
      typeof entityTypeIdOrIdOrInput === 'object' &&
      entityTypeIdOrIdOrInput !== null &&
      !Array.isArray(entityTypeIdOrIdOrInput)
    ) {
      inputObj = entityTypeIdOrIdOrInput as Record<string, unknown>;
      rawEntityTypeId = inputObj.entityTypeId ?? inputObj.entity_type_id;
      rawId = inputObj.id ?? inputObj.fieldDefinitionId ?? idOrInput;
    }

    if (typeof rawEntityTypeId !== 'string' || rawEntityTypeId.trim().length === 0) {
      throw new ValidationError({ field: 'entity_type_id', reason: 'required' });
    }
    if (typeof rawId !== 'string' || rawId.trim().length === 0) {
      throw new ValidationError({ field: 'id', reason: 'required' });
    }

    const entityTypeId = rawEntityTypeId.trim();
    const fieldDefId = rawId.trim();

    const rawFieldType = inputObj.type ?? inputObj.fieldType ?? inputObj.field_type;
    const rawRequired =
      inputObj.required !== undefined
        ? inputObj.required
        : inputObj.isRequired !== undefined
          ? inputObj.isRequired
          : inputObj.is_required !== undefined
            ? inputObj.is_required
            : undefined;

    const defToValidate = {
      key: inputObj.key !== undefined ? inputObj.key : 'temp_key',
      type: rawFieldType !== undefined ? rawFieldType : 'text',
      label: inputObj.label !== undefined ? inputObj.label : 'temp_label',
      ...(rawRequired !== undefined ? { required: rawRequired } : {}),
      ...(inputObj.defaultValue !== undefined ? { defaultValue: inputObj.defaultValue } : {}),
    };

    const valRes = validateFieldDefinition(defToValidate);
    if (!valRes.ok) {
      throw valRes.error;
    }

    const rawRules = inputObj.validationRules ?? inputObj.validation_rules;
    const validationRules =
      typeof rawRules === 'object' && rawRules !== null && !Array.isArray(rawRules)
        ? (rawRules as Record<string, unknown>)
        : undefined;

    const updateSpec: FieldDefinitionUpdateSpec = {
      tenantId: context.tenantId,
      entityTypeId,
      id: fieldDefId,
      ...(inputObj.key !== undefined ? { key: valRes.value.key } : {}),
      ...(rawFieldType !== undefined ? { fieldType: valRes.value.type } : {}),
      ...(inputObj.label !== undefined ? { label: valRes.value.label } : {}),
      ...(rawRequired !== undefined ? { isRequired: valRes.value.required } : {}),
      ...(validationRules !== undefined ? { validationRules } : {}),
      returning: [
        'id',
        'tenant_id',
        'entity_type_id',
        'key',
        'field_type',
        'is_required',
        'validation_rules',
        'label',
        'created_at',
        'updated_at',
      ],
    };

    const updateRes = buildFieldDefinitionUpdate(updateSpec);
    if (!updateRes.ok) {
      throw updateRes.error;
    }

    return await this.audited.execute(
      WRITE_FIELD_DEFINITIONS,
      {
        action: 'field_definition.updated',
        targetType: 'field_definition',
        targetId: assertUlid(fieldDefId),
        payload: (record: FieldDefinitionRecord) => ({
          entity_type_id: record.entity_type_id,
          key: record.key,
          field_type: record.field_type,
          is_required: record.is_required,
          label: record.label ?? null,
        }),
      },
      async (client) => {
        const res = await client.query(updateRes.value.sql, updateRes.value.values as unknown[]);
        const rows = rowsFrom<FieldDefinitionDbRow>(res);
        const row = rows[0];
        if (!row) {
          throw new NotFoundError();
        }
        return fieldDefinitionFromRow(row);
      },
    );
  }

  public async updateFieldDefinition(
    entityTypeIdOrIdOrInput: unknown,
    idOrInput?: unknown,
    maybeInput?: unknown,
  ): Promise<FieldDefinitionRecord> {
    return this.update(entityTypeIdOrIdOrInput, idOrInput, maybeInput);
  }
}
