import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

import * as core from '@krona/core';
import {
  assertUlid,
  NotFoundError,
  permission,
  ValidationError,
  type Ulid,
} from '@krona/core';

import * as db from '@krona/db';
import * as auth from '../src/authorization.js';

import {
  EntityTypesService,
  READ_ENTITY_TYPES,
  ENTITY_TYPE_PERMISSIONS,
  type EntityTypeListOptions,
} from '../src/entity-types.js';
import {
  FieldDefinitionsService,
  READ_FIELD_DEFINITIONS,
  WRITE_FIELD_DEFINITIONS,
  FIELD_DEFINITION_PERMISSIONS,
  type FieldDefinitionListOptions,
  type CreateFieldDefinitionInput,
  type UpdateFieldDefinitionInput,
} from '../src/field-definitions.js';
import {
  EntityRecordsService,
  READ_ENTITY_RECORDS,
  WRITE_ENTITY_RECORDS,
} from '../src/entity-records.js';
import { runWithRequestContext, type RequestContext } from '../src/request-context.js';
import {
  BUILTIN_ROUTE_ROOTS,
  createApiServer,
  isBuiltinRoute,
} from '../src/server.js';
import { ApplicationTransaction, type TransactionClient } from '../src/transaction.js';

const currentDir = dirname(fileURLToPath(import.meta.url));
const caddyfilePath = resolve(currentDir, '../Caddyfile');

const tenantId = assertUlid('01J00000000000000000000000');
const otherTenantId = assertUlid('01J00000000000000000000099');
const actorUserId = assertUlid('01J00000000000000000000001');
const entityTypeId = assertUlid('01J00000000000000000000010');
const fieldDefId = assertUlid('01J00000000000000000000030');
const cursorSecret = 'entity-records-test-cursor-secret-at-least-32-bytes!';

function buildContext(
  roles: string[],
  permissions: RequestContext['permissions'],
  userId: Ulid = actorUserId,
  currentTenantId: Ulid = tenantId,
): RequestContext {
  return {
    tenantId: currentTenantId,
    userId,
    roles,
    permissions,
    locale: 'en-US',
    requestId: '01J00000000000000000000002',
  };
}

const readWriteAuthorizedContext = buildContext(
  ['admin'],
  [
    permission(READ_ENTITY_TYPES),
    permission(READ_FIELD_DEFINITIONS),
    permission(WRITE_FIELD_DEFINITIONS),
    permission(READ_ENTITY_RECORDS),
    permission(WRITE_ENTITY_RECORDS),
    permission('records:read'),
    permission('records:write'),
  ],
);

const readOnlyAuthorizedContext = buildContext(
  ['member'],
  [
    permission(READ_ENTITY_TYPES),
    permission(READ_FIELD_DEFINITIONS),
    permission(READ_ENTITY_RECORDS),
    permission('records:read'),
  ],
);

const writeOnlyAuthorizedContext = buildContext(
  ['member'],
  [
    permission(WRITE_FIELD_DEFINITIONS),
    permission(WRITE_ENTITY_RECORDS),
    permission('records:write'),
  ],
);

const unauthorizedContext = buildContext(['guest'], []);

function entityTypeDbRow(
  id: string,
  slug: string,
  name: string,
  isSystem: boolean = false,
  tenant: string = tenantId,
) {
  return {
    id,
    tenant_id: tenant,
    slug,
    name,
    is_system: isSystem,
    created_at: new Date('2026-09-01T10:00:00.000Z'),
    updated_at: new Date('2026-09-01T10:00:00.000Z'),
  };
}

function fieldDefinitionDbRow(
  id: string,
  typeId: string,
  key: string,
  fieldType: string = 'text',
  options?: Partial<{
    is_required: boolean;
    label: string;
    validation_rules: Record<string, unknown>;
    tenant_id: string;
  }>,
) {
  return {
    id,
    tenant_id: options?.tenant_id ?? tenantId,
    entity_type_id: typeId,
    key,
    field_type: fieldType,
    is_required: options?.is_required ?? false,
    label: options?.label ?? 'Test Label',
    validation_rules: options?.validation_rules ?? {},
    created_at: new Date('2026-09-01T10:00:00.000Z'),
    updated_at: new Date('2026-09-01T10:00:00.000Z'),
  };
}

type TransactionQuerySpy = ReturnType<
  typeof vi.fn<(sql: string, values?: readonly unknown[]) => Promise<{ rows: readonly unknown[]; rowCount: number }>>
>;

interface MockTransactionClient extends TransactionClient {
  query: TransactionQuerySpy;
}

function createTransactionClientDouble(
  userQuery?: TransactionClient['query'],
): { client: MockTransactionClient; query: TransactionQuerySpy } {
  const query: TransactionQuerySpy = vi.fn(async (sql: string, values?: readonly unknown[]) => {
    const trimmed = sql.trim();
    if (trimmed === 'BEGIN' || trimmed === 'COMMIT' || trimmed === 'ROLLBACK') {
      return { rows: [], rowCount: 0 };
    }
    if (trimmed.startsWith('SELECT set_config')) {
      return { rows: [{ set_config: values?.[0] ?? '' }], rowCount: 1 };
    }
    if (userQuery) {
      return (await userQuery(sql, values)) as { rows: readonly unknown[]; rowCount: number };
    }
    return { rows: [], rowCount: 0 };
  });
  const client: MockTransactionClient = { query, release: vi.fn() };
  return { client, query };
}

function typeHarness(query?: TransactionClient['query']) {
  const { client, query: clientQuery } = createTransactionClientDouble(query);
  const connect = vi.fn(async () => client);
  const transaction = new ApplicationTransaction({ connect });
  const service = new EntityTypesService(transaction);
  return { connect, client, query: query ?? clientQuery, clientQuery, transaction, service };
}

function fieldHarness(query?: TransactionClient['query']) {
  const { client, query: clientQuery } = createTransactionClientDouble(query);
  const connect = vi.fn(async () => client);
  const transaction = new ApplicationTransaction({ connect });
  const service = new FieldDefinitionsService(transaction);
  return { connect, client, query: query ?? clientQuery, clientQuery, transaction, service };
}

const servers: ReturnType<typeof createApiServer>[] = [];

async function startTestServer(options?: {
  entityTypesService?: Parameters<typeof createApiServer>[0]['entityTypesService'];
  fieldDefinitionsService?: Parameters<typeof createApiServer>[0]['fieldDefinitionsService'];
  sessionService?: Parameters<typeof createApiServer>[0]['sessionService'];
}) {
  const defaultSessionService = {
    authenticate: vi.fn(async (token?: string) => {
      if (token === 'admin-token') {
        return { sessionId: '01J00000000000000000000088', context: readWriteAuthorizedContext };
      }
      if (token === 'readonly-token') {
        return { sessionId: '01J00000000000000000000089', context: readOnlyAuthorizedContext };
      }
      if (token === 'writeonly-token') {
        return { sessionId: '01J00000000000000000000090', context: writeOnlyAuthorizedContext };
      }
      if (token === 'unauthorized-token') {
        return { sessionId: '01J00000000000000000000091', context: unauthorizedContext };
      }
      return null;
    }),
    refresh: vi.fn(),
    revoke: vi.fn(),
  };

  const server = createApiServer({
    readinessCheck: async () => ({ postgres: true, redis: true }),
    sessionService: options?.sessionService ?? defaultSessionService,
    ...(options?.entityTypesService ? { entityTypesService: options.entityTypesService } : {}),
    ...(options?.fieldDefinitionsService ? { fieldDefinitionsService: options.fieldDefinitionsService } : {}),
  });

  servers.push(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (typeof address !== 'object' || address === null) {
    throw new Error('Server address missing');
  }
  return `http://127.0.0.1:${address.port}`;
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(
    servers.splice(0).map((server) => {
      server.closeAllConnections();
      return new Promise<void>((resolve) => server.close(() => resolve()));
    }),
  );
});

describe('FND-API-61: Permissions, Route Constants & Caddy Sync', () => {
  it('defines permission constants for entity types and field definitions', () => {
    expect(READ_ENTITY_TYPES).toBeDefined();
    expect(READ_FIELD_DEFINITIONS).toBeDefined();
    expect(WRITE_FIELD_DEFINITIONS).toBeDefined();
    expect(ENTITY_TYPE_PERMISSIONS).toContain(READ_ENTITY_TYPES);
    expect(FIELD_DEFINITION_PERMISSIONS).toContain(READ_FIELD_DEFINITIONS);
    expect(FIELD_DEFINITION_PERMISSIONS).toContain(WRITE_FIELD_DEFINITIONS);
  });

  it('declares reading and modifying schema as separate permissions', () => {
    expect(READ_FIELD_DEFINITIONS).not.toEqual(WRITE_FIELD_DEFINITIONS);
  });

  it('includes /entity-types and /field-definitions in BUILTIN_ROUTE_ROOTS and isBuiltinRoute', () => {
    expect(BUILTIN_ROUTE_ROOTS).toContain('/entity-types');
    expect(BUILTIN_ROUTE_ROOTS).toContain('/field-definitions');
    expect(isBuiltinRoute('/entity-types')).toBe(true);
    expect(isBuiltinRoute('/entity-types/01J00000000000000000000010')).toBe(true);
    expect(isBuiltinRoute('/field-definitions')).toBe(true);
    expect(isBuiltinRoute('/field-definitions/01J00000000000000000000030')).toBe(true);
  });

  it('Caddyfile configures explicit @api routes for /entity-types and /field-definitions', async () => {
    const caddyContent = await readFile(caddyfilePath, 'utf8');
    expect(caddyContent).toMatch(/\/entity-types\b/);
    expect(caddyContent).toMatch(/\/entity-types\/\*/);
    expect(caddyContent).toMatch(/\/field-definitions\b/);
    expect(caddyContent).toMatch(/\/field-definitions\/\*/);
  });
});

describe('FND-API-61: EntityTypesService', () => {
  it('list: selects entity types for tenant using buildEntityTypeSelect', async () => {
    let capturedSql = '';
    let capturedValues: readonly unknown[] = [];
    const query = vi.fn(async (sql: string, values?: readonly unknown[]) => {
      capturedSql = sql;
      capturedValues = values ?? [];
      return {
        rows: [
          entityTypeDbRow(entityTypeId, 'orders', 'Orders', false),
          entityTypeDbRow(assertUlid('01J00000000000000000000011'), 'contacts', 'Contacts', true),
        ],
        rowCount: 2,
      };
    });
    const { service } = typeHarness(query);

    const items = await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.list({ limit: 10 }),
    );

    expect(items.length).toBe(2);
    expect(items[0]!.id).toBe(entityTypeId);
    expect(items[0]!.slug).toBe('orders');
    expect(items[0]!.name).toBe('Orders');
    expect(capturedSql.toLowerCase()).toContain('select');
    expect(capturedSql.toLowerCase()).toContain('entity_types');
    expect(capturedValues).toContain(tenantId);
  });

  it('list: supports alias listEntityTypes and filters by slug and is_system', async () => {
    let capturedValues: readonly unknown[] = [];
    const query = vi.fn(async (_sql: string, values?: readonly unknown[]) => {
      capturedValues = values ?? [];
      return {
        rows: [entityTypeDbRow(entityTypeId, 'custom_type', 'Custom', false)],
        rowCount: 1,
      };
    });
    const { service } = typeHarness(query);

    const items = await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.listEntityTypes({ slug: 'custom_type', isSystem: false }),
    );

    expect(items.length).toBe(1);
    expect(items[0]!.slug).toBe('custom_type');
    expect(capturedValues).toContain(tenantId);
    expect(capturedValues).toContain('custom_type');
  });

  it('list: distinguishes read permission — rejects without READ_ENTITY_TYPES before calling DB', async () => {
    let queryCalled = false;
    const query = vi.fn(async () => {
      queryCalled = true;
      return { rows: [], rowCount: 0 };
    });
    const { service } = typeHarness(query);

    let caught: unknown;
    try {
      await runWithRequestContext(unauthorizedContext, () => service.list());
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(NotFoundError);
    expect(queryCalled).toBe(false);
  });

  it('list: enforces tenant isolation — ignores foreign tenantId in options and uses context.tenantId', async () => {
    let capturedValues: readonly unknown[] = [];
    const query = vi.fn(async (_sql: string, values?: readonly unknown[]) => {
      capturedValues = values ?? [];
      return { rows: [], rowCount: 0 };
    });
    const { service } = typeHarness(query);

    await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.list({ tenantId: otherTenantId, tenant_id: otherTenantId } as unknown as EntityTypeListOptions),
    );

    expect(capturedValues).toContain(tenantId);
    expect(capturedValues).not.toContain(otherTenantId);
  });

  it('get: retrieves entity type by ULID id using buildEntityTypeSelect', async () => {
    let capturedValues: readonly unknown[] = [];
    const query = vi.fn(async (_sql: string, values?: readonly unknown[]) => {
      capturedValues = values ?? [];
      return {
        rows: [entityTypeDbRow(entityTypeId, 'orders', 'Orders')],
        rowCount: 1,
      };
    });
    const { service } = typeHarness(query);

    const item = await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.get(entityTypeId),
    );

    expect(item.id).toBe(entityTypeId);
    expect(item.slug).toBe('orders');
    expect(capturedValues).toContain(tenantId);
    expect(capturedValues).toContain(entityTypeId);
  });

  it('get: supports alias getEntityType and throws NotFoundError when record does not exist', async () => {
    const query = vi.fn(async () => ({ rows: [], rowCount: 0 }));
    const { service } = typeHarness(query);

    let caught: unknown;
    try {
      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.getEntityType(assertUlid('01J00000000000000000000099')),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(NotFoundError);
  });

  it('get: distinguishes read permission — rejects without READ_ENTITY_TYPES before calling DB', async () => {
    let queryCalled = false;
    const query = vi.fn(async () => {
      queryCalled = true;
      return { rows: [], rowCount: 0 };
    });
    const { service } = typeHarness(query);

    let caught: unknown;
    try {
      await runWithRequestContext(unauthorizedContext, () => service.get(entityTypeId));
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(NotFoundError);
    expect(queryCalled).toBe(false);
  });
});

describe('FND-API-61: FieldDefinitionsService', () => {
  it('list: selects field definitions for entity type using buildFieldDefinitionSelect', async () => {
    let capturedSql = '';
    let capturedValues: readonly unknown[] = [];
    const query = vi.fn(async (sql: string, values?: readonly unknown[]) => {
      capturedSql = sql;
      capturedValues = values ?? [];
      return {
        rows: [
          fieldDefinitionDbRow(fieldDefId, entityTypeId, 'title', 'text'),
          fieldDefinitionDbRow(assertUlid('01J00000000000000000000031'), entityTypeId, 'priority', 'integer'),
        ],
        rowCount: 2,
      };
    });
    const { service } = fieldHarness(query);

    const items = await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.list({ entityTypeId, limit: 50 }),
    );

    expect(items.length).toBe(2);
    expect(items[0]!.id).toBe(fieldDefId);
    expect(items[0]!.key).toBe('title');
    expect(items[0]!.fieldType).toBe('text');
    expect(capturedSql.toLowerCase()).toContain('select');
    expect(capturedSql.toLowerCase()).toContain('field_definitions');
    expect(capturedValues).toContain(tenantId);
    expect(capturedValues).toContain(entityTypeId);
  });

  it('list: supports alias listFieldDefinitions and direct entityTypeId string', async () => {
    const query = vi.fn(async () => ({
      rows: [fieldDefinitionDbRow(fieldDefId, entityTypeId, 'status', 'text')],
      rowCount: 1,
    }));
    const { service } = fieldHarness(query);

    const items = await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.listFieldDefinitions(entityTypeId),
    );

    expect(items.length).toBe(1);
    expect(items[0]!.key).toBe('status');
  });

  it('list: distinguishes read permission — rejects without READ_FIELD_DEFINITIONS before calling DB', async () => {
    let queryCalled = false;
    const query = vi.fn(async () => {
      queryCalled = true;
      return { rows: [], rowCount: 0 };
    });
    const { service } = fieldHarness(query);

    let caught: unknown;
    try {
      await runWithRequestContext(unauthorizedContext, () =>
        service.list({ entityTypeId }),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(NotFoundError);
    expect(queryCalled).toBe(false);
  });

  it('list: enforces tenant isolation — ignores foreign tenantId in options and uses context.tenantId', async () => {
    let capturedValues: readonly unknown[] = [];
    const query = vi.fn(async (_sql: string, values?: readonly unknown[]) => {
      capturedValues = values ?? [];
      return { rows: [], rowCount: 0 };
    });
    const { service } = fieldHarness(query);

    await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.list({
        entityTypeId,
        tenantId: otherTenantId,
        tenant_id: otherTenantId,
      } as unknown as FieldDefinitionListOptions),
    );

    expect(capturedValues).toContain(tenantId);
    expect(capturedValues).not.toContain(otherTenantId);
  });

  it('get: retrieves field definition by id using buildFieldDefinitionSelect', async () => {
    let capturedValues: readonly unknown[] = [];
    const query = vi.fn(async (_sql: string, values?: readonly unknown[]) => {
      capturedValues = values ?? [];
      return {
        rows: [fieldDefinitionDbRow(fieldDefId, entityTypeId, 'price', 'money')],
        rowCount: 1,
      };
    });
    const { service } = fieldHarness(query);

    const item = await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.get(entityTypeId, fieldDefId),
    );

    expect(item.id).toBe(fieldDefId);
    expect(item.key).toBe('price');
    expect(capturedValues).toContain(tenantId);
    expect(capturedValues).toContain(entityTypeId);
    expect(capturedValues).toContain(fieldDefId);
  });

  it('get: supports alias getFieldDefinition and throws NotFoundError when not found', async () => {
    const query = vi.fn(async () => ({ rows: [], rowCount: 0 }));
    const { service } = fieldHarness(query);

    let caught: unknown;
    try {
      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.getFieldDefinition(entityTypeId, fieldDefId),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(NotFoundError);
  });

  it('get: distinguishes read permission — rejects without READ_FIELD_DEFINITIONS before calling DB', async () => {
    let queryCalled = false;
    const query = vi.fn(async () => {
      queryCalled = true;
      return { rows: [], rowCount: 0 };
    });
    const { service } = fieldHarness(query);

    let caught: unknown;
    try {
      await runWithRequestContext(unauthorizedContext, () =>
        service.get(entityTypeId, fieldDefId),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(NotFoundError);
    expect(queryCalled).toBe(false);
  });

  it('create: creates field definition using validateFieldDefinition, buildFieldDefinitionInsert, and audit', async () => {
    let capturedSqls: string[] = [];
    let capturedInsertValues: readonly unknown[] = [];
    const query = vi.fn(async (sql: string, values?: readonly unknown[]) => {
      capturedSqls.push(sql);
      if (sql.includes('INSERT INTO') && sql.includes('field_definitions')) {
        capturedInsertValues = values ?? [];
        return {
          rows: [
            fieldDefinitionDbRow(fieldDefId, entityTypeId, 'custom_score', 'integer', {
              is_required: true,
              label: 'Custom Score',
              validation_rules: { min: 0 },
            }),
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    });
    const { service } = fieldHarness(query);

    const input: CreateFieldDefinitionInput = {
      entityTypeId,
      key: 'custom_score',
      type: 'integer',
      label: 'Custom Score',
      required: true,
      validationRules: { min: 0 },
    };

    const created = await runWithRequestContext(readWriteAuthorizedContext, () =>
      service.create(input),
    );

    expect(created.id).toBe(fieldDefId);
    expect(created.key).toBe('custom_score');
    expect(created.fieldType).toBe('integer');
    expect(created.isRequired).toBe(true);
    expect(capturedInsertValues).toContain(tenantId);
    expect(capturedInsertValues).toContain(entityTypeId);
    expect(capturedInsertValues).toContain('custom_score');

    const auditInsert = capturedSqls.find((s) => s.includes('INSERT INTO audit_log'));
    expect(auditInsert).toBeDefined();
  });

  it('create: supports alias createFieldDefinition', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('INSERT INTO') && sql.includes('field_definitions')) {
        return {
          rows: [fieldDefinitionDbRow(fieldDefId, entityTypeId, 'notes', 'text')],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    });
    const { service } = fieldHarness(query);

    const created = await runWithRequestContext(readWriteAuthorizedContext, () =>
      service.createFieldDefinition({
        entityTypeId,
        key: 'notes',
        type: 'text',
        label: 'Notes',
      }),
    );

    expect(created.key).toBe('notes');
  });

  it('create: distinguishes write permission — without WRITE_FIELD_DEFINITIONS rejects before DB or validation', async () => {
    let queryCalled = false;
    const query = vi.fn(async () => {
      queryCalled = true;
      return { rows: [], rowCount: 0 };
    });
    const { service } = fieldHarness(query);

    let caught: unknown;
    try {
      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.create({
          entityTypeId,
          key: 'disallowed',
          type: 'text',
          label: 'Disallowed',
        }),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(NotFoundError);
    expect(queryCalled).toBe(false);
  });

  it('create: permission check strictly precedes input validation for invalid input', async () => {
    let queryCalled = false;
    const query = vi.fn(async () => {
      queryCalled = true;
      return { rows: [], rowCount: 0 };
    });
    const { service } = fieldHarness(query);

    let caught: unknown;
    try {
      await runWithRequestContext(unauthorizedContext, () =>
        service.create({
          entityTypeId: '',
          key: '123_invalid_start',
          type: 'nonexistent_type',
          label: '',
        } as unknown as CreateFieldDefinitionInput),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(NotFoundError);
    expect(caught).not.toBeInstanceOf(ValidationError);
    expect(queryCalled).toBe(false);
  });

  it('create: validates field definition via validateFieldDefinition, rejecting invalid key or type with exact toEqual', async () => {
    const { service } = fieldHarness(vi.fn(async () => ({ rows: [], rowCount: 0 })));

    let keyError: unknown;
    try {
      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.create({
          entityTypeId,
          key: 'Invalid-Capital-Key',
          type: 'text',
          label: 'Bad Key',
        }),
      );
    } catch (e) {
      keyError = e;
    }
    expect(keyError).toBeInstanceOf(ValidationError);
    expect((keyError as ValidationError).details).toEqual({
      field: 'key',
      reason: 'invalid_key',
    });

    let typeError: unknown;
    try {
      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.create({
          entityTypeId,
          key: 'valid_key',
          type: 'unsupported_custom_type',
          label: 'Bad Type',
        }),
      );
    } catch (e) {
      typeError = e;
    }
    expect(typeError).toBeInstanceOf(ValidationError);
    expect((typeError as ValidationError).details).toEqual({
      field: 'type',
      reason: 'unknown_type',
    });
  });

  it('create: enforces tenant isolation — ignores foreign tenantId in input and uses context.tenantId', async () => {
    let capturedInsertValues: readonly unknown[] = [];
    const query = vi.fn(async (sql: string, values?: readonly unknown[]) => {
      if (sql.includes('INSERT INTO') && sql.includes('field_definitions')) {
        capturedInsertValues = values ?? [];
        return {
          rows: [fieldDefinitionDbRow(fieldDefId, entityTypeId, 'iso_field', 'text')],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    });
    const { service } = fieldHarness(query);

    await runWithRequestContext(readWriteAuthorizedContext, () =>
      service.create({
        entityTypeId,
        key: 'iso_field',
        type: 'text',
        label: 'Iso Field',
        tenantId: otherTenantId,
        tenant_id: otherTenantId,
      } as unknown as CreateFieldDefinitionInput),
    );

    expect(capturedInsertValues).toContain(tenantId);
    expect(capturedInsertValues).not.toContain(otherTenantId);
  });

  it('update: updates field definition using validateFieldDefinition, buildFieldDefinitionUpdate, and audit', async () => {
    let capturedSqls: string[] = [];
    let capturedUpdateValues: readonly unknown[] = [];
    const query = vi.fn(async (sql: string, values?: readonly unknown[]) => {
      capturedSqls.push(sql);
      if (sql.includes('field_definitions') && sql.toUpperCase().includes('SELECT')) {
        return {
          rows: [fieldDefinitionDbRow(fieldDefId, entityTypeId, 'item_count', 'integer', { label: 'Old' })],
          rowCount: 1,
        };
      }
      if (sql.toUpperCase().includes('UPDATE') && sql.includes('field_definitions')) {
        capturedUpdateValues = values ?? [];
        return {
          rows: [
            fieldDefinitionDbRow(fieldDefId, entityTypeId, 'item_count', 'integer', {
              label: 'Updated Label',
              is_required: true,
            }),
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    });
    const { service } = fieldHarness(query);

    const updated = await runWithRequestContext(readWriteAuthorizedContext, () =>
      service.update(entityTypeId, fieldDefId, {
        label: 'Updated Label',
        required: true,
      }),
    );

    expect(updated.id).toBe(fieldDefId);
    expect(updated.label).toBe('Updated Label');
    expect(updated.isRequired).toBe(true);
    expect(capturedUpdateValues).toContain(tenantId);
    expect(capturedUpdateValues).toContain(entityTypeId);
    expect(capturedUpdateValues).toContain(fieldDefId);

    const auditInsert = capturedSqls.find((s) => s.includes('INSERT INTO audit_log'));
    expect(auditInsert).toBeDefined();
  });

  it('update: supports alias updateFieldDefinition and throws NotFoundError when record does not exist', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT') && sql.includes('field_definitions')) {
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 0 };
    });
    const { service } = fieldHarness(query);

    let caught: unknown;
    try {
      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.updateFieldDefinition(entityTypeId, fieldDefId, { label: 'Non-existent' }),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(NotFoundError);
  });

  it('update: distinguishes write permission — without WRITE_FIELD_DEFINITIONS rejects before DB, validation, or audited.execute', async () => {
    let connectCalled = false;
    let queryCalled = false;
    const query = vi.fn(async () => {
      queryCalled = true;
      return {
        rows: [fieldDefinitionDbRow(fieldDefId, entityTypeId, 'item_count', 'integer', { label: 'Old' })],
        rowCount: 1,
      };
    });
    const client: TransactionClient = { query, release: vi.fn() };
    const connect = vi.fn(async () => {
      connectCalled = true;
      return client;
    });
    const transaction = new ApplicationTransaction({ connect });
    const service = new FieldDefinitionsService(transaction);
    const audited = (service as unknown as { audited: { execute: (...args: unknown[]) => unknown } }).audited;
    const auditedSpy = vi.spyOn(audited, 'execute');
    const requirePermissionSpy = vi.spyOn(auth, 'requirePermission');

    // Case 1: valid input without WRITE_FIELD_DEFINITIONS -> primary guard throws NotFoundError before audited.execute or DB
    let caught: unknown;
    try {
      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.update(entityTypeId, fieldDefId, { label: 'New' }),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(NotFoundError);
    expect(caught).not.toBeInstanceOf(ValidationError);
    expect(requirePermissionSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId }),
      WRITE_FIELD_DEFINITIONS,
    );
    expect(auditedSpy).not.toHaveBeenCalled();
    expect(connectCalled).toBe(false);
    expect(queryCalled).toBe(false);
    expect(connect).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();

    // Case 2: invalid input without WRITE_FIELD_DEFINITIONS -> primary guard must reject with NotFoundError before validation
    let caughtInvalid: unknown;
    try {
      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.update('', '', { label: 'Invalid' }),
      );
    } catch (e) {
      caughtInvalid = e;
    }

    expect(caughtInvalid).toBeInstanceOf(NotFoundError);
    expect(caughtInvalid).not.toBeInstanceOf(ValidationError);
    expect(auditedSpy).not.toHaveBeenCalled();
    expect(connectCalled).toBe(false);
    expect(queryCalled).toBe(false);

    // Case 3: with WRITE_FIELD_DEFINITIONS -> audited.execute is invoked and DB query runs
    const updated = await runWithRequestContext(readWriteAuthorizedContext, () =>
      service.update(entityTypeId, fieldDefId, { label: 'Updated Label' }),
    );
    expect(updated.id).toBe(fieldDefId);
    expect(auditedSpy).toHaveBeenCalled();
    expect(connectCalled).toBe(true);
    expect(queryCalled).toBe(true);
  });

  it('update: rejects update if entityTypeId or id is missing or empty with exact details', async () => {
    const { service } = fieldHarness(vi.fn(async () => ({ rows: [], rowCount: 0 })));

    let typeIdError: unknown;
    try {
      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.update('', fieldDefId, { label: 'Updated' }),
      );
    } catch (e) {
      typeIdError = e;
    }
    expect(typeIdError).toBeInstanceOf(ValidationError);
    expect((typeIdError as ValidationError).details).toEqual({
      field: 'entity_type_id',
      reason: 'required',
    });

    let idError: unknown;
    try {
      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.update(entityTypeId, '', { label: 'Updated' }),
      );
    } catch (e) {
      idError = e;
    }
    expect(idError).toBeInstanceOf(ValidationError);
    expect((idError as ValidationError).details).toEqual({
      field: 'id',
      reason: 'required',
    });
  });

  it('update: validates modified form via validateFieldDefinition when type or key is updated', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT') && sql.includes('field_definitions')) {
        return {
          rows: [fieldDefinitionDbRow(fieldDefId, entityTypeId, 'score', 'integer', { label: 'Score' })],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    });
    const { service } = fieldHarness(query);

    let typeError: unknown;
    try {
      await runWithRequestContext(readWriteAuthorizedContext, () =>
        service.update(entityTypeId, fieldDefId, {
          type: 'invalid_new_type',
        }),
      );
    } catch (e) {
      typeError = e;
    }

    expect(typeError).toBeInstanceOf(ValidationError);
    expect((typeError as ValidationError).details).toEqual({
      field: 'type',
      reason: 'unknown_type',
    });
  });
});

describe('FND-API-61: HTTP Endpoints in createApiServer', () => {
  function mockEntityTypesService(): EntityTypesService {
    return {
      list: vi.fn(async () => [
        { id: entityTypeId, slug: 'orders', name: 'Orders', isSystem: false },
      ]),
      listEntityTypes: vi.fn(async () => [
        { id: entityTypeId, slug: 'orders', name: 'Orders', isSystem: false },
      ]),
      get: vi.fn(async () => ({
        id: entityTypeId,
        slug: 'orders',
        name: 'Orders',
        isSystem: false,
      })),
      getEntityType: vi.fn(async () => ({
        id: entityTypeId,
        slug: 'orders',
        name: 'Orders',
        isSystem: false,
      })),
    } as unknown as EntityTypesService;
  }

  function mockFieldDefinitionsService(): FieldDefinitionsService {
    return {
      list: vi.fn(async () => [
        {
          id: fieldDefId,
          entityTypeId,
          key: 'title',
          fieldType: 'text',
          isRequired: true,
          label: 'Title',
          validationRules: {},
        },
      ]),
      listFieldDefinitions: vi.fn(async () => []),
      get: vi.fn(async () => ({
        id: fieldDefId,
        entityTypeId,
        key: 'title',
        fieldType: 'text',
        isRequired: true,
        label: 'Title',
        validationRules: {},
      })),
      getFieldDefinition: vi.fn(async () => null),
      create: vi.fn(async (input: CreateFieldDefinitionInput) => ({
        id: fieldDefId,
        entityTypeId: input.entityTypeId,
        key: input.key,
        fieldType: input.type,
        isRequired: input.required ?? false,
        label: input.label ?? input.key,
        validationRules: input.validationRules ?? {},
      })),
      createFieldDefinition: vi.fn(),
      update: vi.fn(async (typeId: string, id: string, input: UpdateFieldDefinitionInput) => ({
        id,
        entityTypeId: typeId,
        key: 'title',
        fieldType: 'text',
        isRequired: input.required ?? true,
        label: input.label ?? 'Updated Title',
        validationRules: input.validationRules ?? {},
      })),
      updateFieldDefinition: vi.fn(),
    } as unknown as FieldDefinitionsService;
  }

  it('GET /entity-types returns 200 with list for authorized user', async () => {
    const typesService = mockEntityTypesService();
    const baseUrl = await startTestServer({ entityTypesService: typesService });

    const response = await fetch(`${baseUrl}/entity-types`, {
      headers: {
        authorization: 'Bearer readonly-token',
        accept: 'application/json',
      },
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as { data: Array<{ id: string; slug: string }> };
    expect(body.data.length).toBe(1);
    expect(body.data[0]!.id).toBe(entityTypeId);
    expect(body.data[0]!.slug).toBe('orders');
  });

  it('GET /entity-types/:id returns 200 with entity type', async () => {
    const typesService = mockEntityTypesService();
    const baseUrl = await startTestServer({ entityTypesService: typesService });

    const response = await fetch(`${baseUrl}/entity-types/${entityTypeId}`, {
      headers: {
        authorization: 'Bearer readonly-token',
        accept: 'application/json',
      },
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as { data: { id: string; slug: string } };
    expect(body.data.id).toBe(entityTypeId);
  });

  it('GET /field-definitions returns 200 with field definitions', async () => {
    const fieldsService = mockFieldDefinitionsService();
    const baseUrl = await startTestServer({ fieldDefinitionsService: fieldsService });

    const response = await fetch(`${baseUrl}/field-definitions?entity_type_id=${entityTypeId}`, {
      headers: {
        authorization: 'Bearer readonly-token',
        accept: 'application/json',
      },
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as { data: Array<{ id: string; key: string }> };
    expect(body.data.length).toBe(1);
    expect(body.data[0]!.id).toBe(fieldDefId);
    expect(body.data[0]!.key).toBe('title');
  });

  it('POST /field-definitions returns 201 with created definition and asserts JSON content-type', async () => {
    const fieldsService = mockFieldDefinitionsService();
    const baseUrl = await startTestServer({ fieldDefinitionsService: fieldsService });

    const badContentRes = await fetch(`${baseUrl}/field-definitions`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer admin-token',
        'content-type': 'text/plain',
      },
      body: 'not json',
    });
    expect(badContentRes.status).toBe(415);

    const okRes = await fetch(`${baseUrl}/field-definitions`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer admin-token',
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        entity_type_id: entityTypeId,
        key: 'priority',
        type: 'integer',
        label: 'Priority',
      }),
    });
    expect(okRes.status).toBe(201);
    const body = (await okRes.json()) as { data: { id: string; key: string } };
    expect(body.data.id).toBe(fieldDefId);
    expect(body.data.key).toBe('priority');
  });

  it('GET /field-definitions/:id returns 200 with field definition', async () => {
    const fieldsService = mockFieldDefinitionsService();
    const baseUrl = await startTestServer({ fieldDefinitionsService: fieldsService });

    const response = await fetch(`${baseUrl}/field-definitions/${fieldDefId}?entity_type_id=${entityTypeId}`, {
      headers: {
        authorization: 'Bearer readonly-token',
        accept: 'application/json',
      },
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as { data: { id: string } };
    expect(body.data.id).toBe(fieldDefId);
  });

  it('PATCH /field-definitions/:id returns 200 with updated field definition', async () => {
    const fieldsService = mockFieldDefinitionsService();
    const baseUrl = await startTestServer({ fieldDefinitionsService: fieldsService });

    const response = await fetch(`${baseUrl}/field-definitions/${fieldDefId}?entity_type_id=${entityTypeId}`, {
      method: 'PATCH',
      headers: {
        authorization: 'Bearer admin-token',
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        label: 'Updated Label',
      }),
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as { data: { id: string; label: string } };
    expect(body.data.id).toBe(fieldDefId);
    expect(body.data.label).toBe('Updated Label');
  });

  it('returns 503 when entityTypesService or fieldDefinitionsService is unavailable', async () => {
    const baseUrl = await startTestServer();

    const resTypes = await fetch(`${baseUrl}/entity-types`, {
      headers: { authorization: 'Bearer readonly-token' },
    });
    expect(resTypes.status).toBe(503);

    const resFields = await fetch(`${baseUrl}/field-definitions`, {
      headers: { authorization: 'Bearer readonly-token' },
    });
    expect(resFields.status).toBe(503);
  });
});

describe('FND-API-61: Requirement 3 — entity-records uses buildFieldDefinitionSelect', () => {
  it('fetchFieldDefinitions in entity-records.ts delegates to buildFieldDefinitionSelect from db', async () => {
    const selectSpy = vi.spyOn(db, 'buildFieldDefinitionSelect');
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('field_definitions')) {
        return {
          rows: [
            fieldDefinitionDbRow(fieldDefId, entityTypeId, 'title', 'text', { is_required: true }),
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('INSERT INTO') && sql.includes('entity_records')) {
        return {
          rows: [
            {
              id: assertUlid('01J00000000000000000000020'),
              entity_type_id: entityTypeId,
              tenant_id: tenantId,
              fields: { title: 'Hello' },
              owner_id: null,
              created_at: new Date('2026-09-01T10:00:00.000Z'),
              updated_at: new Date('2026-09-01T10:00:00.000Z'),
              deleted_at: null,
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    });

    const client: TransactionClient = { query, release: vi.fn() };
    const connect = vi.fn(async () => client);
    const transaction = new ApplicationTransaction({ connect });
    const recordsService = new EntityRecordsService(transaction, cursorSecret);

    await runWithRequestContext(readWriteAuthorizedContext, () =>
      recordsService.create({
        entityTypeId,
        fields: { title: 'Hello' },
      }),
    );

    expect(selectSpy).toHaveBeenCalled();
    const matchingCall = selectSpy.mock.calls.find((call) => {
      const spec = call[0] as Record<string, unknown>;
      return spec && spec.entityTypeId === entityTypeId && spec.tenantId === tenantId;
    });
    expect(matchingCall).toBeDefined();
  });
});

describe('FND-API-61: Acceptance Criteria Mutation Guards', () => {
  it('Mutation guard 1: право на чтение убрано у списка типов роняет прогон', async () => {
    let queryCalled = false;
    const query = vi.fn(async () => {
      queryCalled = true;
      return { rows: [], rowCount: 0 };
    });
    const { service } = typeHarness(query);

    let caught: unknown;
    try {
      await runWithRequestContext(writeOnlyAuthorizedContext, () => service.list());
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(NotFoundError);
    expect(queryCalled).toBe(false);
  });

  it('Mutation guard 2: право на чтение убрано у списка определений роняет прогон', async () => {
    let queryCalled = false;
    const query = vi.fn(async () => {
      queryCalled = true;
      return { rows: [], rowCount: 0 };
    });
    const { service } = fieldHarness(query);

    let caught: unknown;
    try {
      await runWithRequestContext(writeOnlyAuthorizedContext, () =>
        service.list({ entityTypeId }),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(NotFoundError);
    expect(queryCalled).toBe(false);
  });

  it('Mutation guard 3: право на запись убрано у заведения поля роняет прогон', async () => {
    let connectCalled = false;
    let queryCalled = false;
    const query = vi.fn(async () => {
      queryCalled = true;
      return { rows: [], rowCount: 0 };
    });
    const client: TransactionClient = { query, release: vi.fn() };
    const connect = vi.fn(async () => {
      connectCalled = true;
      return client;
    });
    const transaction = new ApplicationTransaction({ connect });
    const service = new FieldDefinitionsService(transaction);
    const audited = (service as unknown as { audited: { execute: (...args: unknown[]) => unknown } }).audited;
    const auditedSpy = vi.spyOn(audited, 'execute');
    const requirePermissionSpy = vi.spyOn(auth, 'requirePermission');

    let caught: unknown;
    try {
      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.create({
          entityTypeId,
          key: 'guarded_field',
          type: 'text',
          label: 'Guarded Field',
        }),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(NotFoundError);
    expect(caught).not.toBeInstanceOf(ValidationError);
    expect(requirePermissionSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId }),
      WRITE_FIELD_DEFINITIONS,
    );
    expect(auditedSpy).not.toHaveBeenCalled();
    expect(connectCalled).toBe(false);
    expect(queryCalled).toBe(false);
    expect(connect).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();

    // Invalid input under read-only: must reject with NotFoundError before validation
    let caughtInvalid: unknown;
    try {
      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.create({
          entityTypeId: '',
          key: '',
          type: '',
          label: '',
        } as unknown as CreateFieldDefinitionInput),
      );
    } catch (e) {
      caughtInvalid = e;
    }
    expect(caughtInvalid).toBeInstanceOf(NotFoundError);
    expect(caughtInvalid).not.toBeInstanceOf(ValidationError);
    expect(auditedSpy).not.toHaveBeenCalled();
  });

  it('Mutation guard 4: право на запись убрано у правки поля роняет прогон', async () => {
    let connectCalled = false;
    let queryCalled = false;
    const query = vi.fn(async () => {
      queryCalled = true;
      return {
        rows: [fieldDefinitionDbRow(fieldDefId, entityTypeId, 'item_count', 'integer')],
        rowCount: 1,
      };
    });
    const client: TransactionClient = { query, release: vi.fn() };
    const connect = vi.fn(async () => {
      connectCalled = true;
      return client;
    });
    const transaction = new ApplicationTransaction({ connect });
    const service = new FieldDefinitionsService(transaction);
    const audited = (service as unknown as { audited: { execute: (...args: unknown[]) => unknown } }).audited;
    const auditedSpy = vi.spyOn(audited, 'execute');
    const requirePermissionSpy = vi.spyOn(auth, 'requirePermission');

    let caught: unknown;
    try {
      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.update(entityTypeId, fieldDefId, { label: 'New Label' }),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(NotFoundError);
    expect(caught).not.toBeInstanceOf(ValidationError);
    expect(requirePermissionSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId }),
      WRITE_FIELD_DEFINITIONS,
    );
    expect(auditedSpy).not.toHaveBeenCalled();
    expect(connectCalled).toBe(false);
    expect(queryCalled).toBe(false);
    expect(connect).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();

    // Invalid input under read-only: must reject with NotFoundError before validation
    let caughtInvalid: unknown;
    try {
      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.update('', '', { label: 'Invalid' }),
      );
    } catch (e) {
      caughtInvalid = e;
    }
    expect(caughtInvalid).toBeInstanceOf(NotFoundError);
    expect(caughtInvalid).not.toBeInstanceOf(ValidationError);
    expect(auditedSpy).not.toHaveBeenCalled();
  });

  it('Mutation guard 4b: право на запись у правки перенесено ниже обращения к базе роняет прогон', async () => {
    let connectCalled = false;
    let queryCalled = false;
    const query = vi.fn(async () => {
      queryCalled = true;
      return {
        rows: [fieldDefinitionDbRow(fieldDefId, entityTypeId, 'item_count', 'integer')],
        rowCount: 1,
      };
    });
    const client: TransactionClient = { query, release: vi.fn() };
    const connect = vi.fn(async () => {
      connectCalled = true;
      return client;
    });
    const transaction = new ApplicationTransaction({ connect });
    const service = new FieldDefinitionsService(transaction);
    const audited = (service as unknown as { audited: { execute: (...args: unknown[]) => unknown } }).audited;
    const auditedSpy = vi.spyOn(audited, 'execute');
    const requirePermissionSpy = vi.spyOn(auth, 'requirePermission');

    let caught: unknown;
    try {
      await runWithRequestContext(unauthorizedContext, () =>
        service.update(entityTypeId, fieldDefId, { label: 'Order Check' }),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(NotFoundError);
    expect(requirePermissionSpy).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId }),
      WRITE_FIELD_DEFINITIONS,
    );
    expect(auditedSpy).not.toHaveBeenCalled();
    expect(connectCalled).toBe(false);
    expect(queryCalled).toBe(false);
    expect(connect).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it('Mutation guard 5: право на запись у заведения перенесено ниже обращения к базе роняет прогон', async () => {
    let connectCalled = false;
    let queryCalled = false;
    const query = vi.fn(async () => {
      queryCalled = true;
      return { rows: [], rowCount: 0 };
    });
    const client: TransactionClient = { query, release: vi.fn() };
    const connect = vi.fn(async () => {
      connectCalled = true;
      return client;
    });
    const transaction = new ApplicationTransaction({ connect });
    const service = new FieldDefinitionsService(transaction);

    let caught: unknown;
    try {
      await runWithRequestContext(unauthorizedContext, () =>
        service.create({
          entityTypeId,
          key: 'order_check',
          type: 'text',
          label: 'Order Check',
        }),
      );
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(NotFoundError);
    expect(connectCalled).toBe(false);
    expect(queryCalled).toBe(false);
    expect(connect).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it('Mutation guard 6: арендатор взят из тела запроса вместо контекста роняет прогон', async () => {
    let capturedValues: readonly unknown[] = [];
    const query = vi.fn(async (sql: string, values?: readonly unknown[]) => {
      if (sql.includes('INSERT INTO') && sql.includes('field_definitions')) {
        capturedValues = values ?? [];
        return {
          rows: [fieldDefinitionDbRow(fieldDefId, entityTypeId, 'iso_guard', 'text')],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    });
    const { service } = fieldHarness(query);

    await runWithRequestContext(readWriteAuthorizedContext, () =>
      service.create({
        entityTypeId,
        key: 'iso_guard',
        type: 'text',
        label: 'Iso Guard',
        tenantId: otherTenantId,
        tenant_id: otherTenantId,
      } as unknown as CreateFieldDefinitionInput),
    );

    expect(capturedValues).toContain(tenantId);
    expect(capturedValues).not.toContain(otherTenantId);
  });

  it('Mutation guard 7: validateFieldDefinition обезврежен при заведении роняет прогон', async () => {
    const validateSpy = vi.spyOn(core, 'validateFieldDefinition');
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('INSERT INTO') && sql.includes('field_definitions')) {
        return {
          rows: [fieldDefinitionDbRow(fieldDefId, entityTypeId, 'field_val', 'text')],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    });
    const { service } = fieldHarness(query);

    await runWithRequestContext(readWriteAuthorizedContext, () =>
      service.create({
        entityTypeId,
        key: 'field_val',
        type: 'text',
        label: 'Field Val',
      }),
    );

    expect(validateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'field_val', type: 'text', label: 'Field Val' }),
    );
  });

  it('Mutation guard 8: validateFieldDefinition обезврежен при правке роняет прогон', async () => {
    const validateSpy = vi.spyOn(core, 'validateFieldDefinition');
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('SELECT') && sql.includes('field_definitions')) {
        return {
          rows: [fieldDefinitionDbRow(fieldDefId, entityTypeId, 'field_val', 'text', { label: 'Initial' })],
          rowCount: 1,
        };
      }
      if (sql.toUpperCase().includes('UPDATE') && sql.includes('field_definitions')) {
        return {
          rows: [fieldDefinitionDbRow(fieldDefId, entityTypeId, 'field_val', 'integer', { label: 'Updated' })],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    });
    const { service } = fieldHarness(query);

    await runWithRequestContext(readWriteAuthorizedContext, () =>
      service.update(entityTypeId, fieldDefId, {
        type: 'integer',
        label: 'Updated',
      }),
    );

    expect(validateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'integer', label: 'Updated' }),
    );
  });

  it('Mutation guard 9: чтение определений пошло мимо сборщика (вернулся сырой запрос) роняет прогон', async () => {
    const selectSpy = vi.spyOn(db, 'buildFieldDefinitionSelect');
    const query = vi.fn(async () => ({
      rows: [fieldDefinitionDbRow(fieldDefId, entityTypeId, 'f_builder', 'text')],
      rowCount: 1,
    }));
    const { service } = fieldHarness(query);

    await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.list({ entityTypeId }),
    );

    expect(selectSpy).toHaveBeenCalled();
  });

  it('Mutation guard 10: новый корень не добавлен в настройку Caddy роняет прогон', async () => {
    const caddyContent = await readFile(caddyfilePath, 'utf8');
    const apiLine = caddyContent
      .split('\n')
      .find((line) => line.trim().startsWith('@api path '));

    expect(apiLine).toBeDefined();
    expect(apiLine).toContain('/entity-types');
    expect(apiLine).toContain('/entity-types/*');
    expect(apiLine).toContain('/field-definitions');
    expect(apiLine).toContain('/field-definitions/*');
  });
});

describe('FND-API-63: Transaction lifecycle and tenant isolation in EntityTypesService', () => {
  it('служба открывает сделку, устанавливает арендатора перед рабочим запросом и завершает сделку COMMIT', async () => {
    const { service, client } = typeHarness(async () => ({
      rows: [entityTypeDbRow(entityTypeId, 'orders', 'Orders')],
      rowCount: 1,
    }));

    const result = await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.get(entityTypeId),
    );

    expect(result.id).toBe(entityTypeId);

    const calls = client.query.mock.calls;
    const sqls = calls.map(([sql]) => sql.trim());

    const beginIndex = sqls.indexOf('BEGIN');
    const setConfigIndex = sqls.findIndex((s) => s.startsWith("SELECT set_config('app.tenant_id'"));
    const businessIndex = sqls.findIndex(
      (s) => !s.startsWith('BEGIN') && !s.startsWith('COMMIT') && !s.startsWith('SELECT set_config'),
    );
    const commitIndex = sqls.indexOf('COMMIT');

    expect(beginIndex).toBe(0);
    expect(setConfigIndex).toBeGreaterThan(beginIndex);
    expect(businessIndex).toBeGreaterThan(setConfigIndex);
    expect(calls[setConfigIndex]![1]?.[0]).toBe(tenantId);
    expect(calls[setConfigIndex]![1]).toContain(tenantId);
    expect(commitIndex).toBeGreaterThan(businessIndex);
    expect(commitIndex).toBe(sqls.length - 1);
  });

  it('служба откатывает сделку ROLLBACK при ошибке рабочего запроса', async () => {
    const { service, client } = typeHarness(async () => {
      throw new Error('db failure');
    });

    let err: unknown;
    try {
      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.get(entityTypeId),
      );
    } catch (e) {
      err = e;
    }

    expect(err).toBeDefined();

    const calls = client.query.mock.calls;
    const sqls = calls.map(([sql]) => sql.trim());

    expect(sqls[0]).toBe('BEGIN');
    expect(sqls).toContain('ROLLBACK');
    expect(sqls).not.toContain('COMMIT');
  });

  it('порча: служба перестала открывать сделку роняет прогон', async () => {
    const { service, client } = typeHarness(async () => ({
      rows: [entityTypeDbRow(entityTypeId, 'orders', 'Orders')],
      rowCount: 1,
    }));
    await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.get(entityTypeId),
    );
    const sqls = client.query.mock.calls.map(([s]) => s.trim());
    expect(sqls[0]).toBe('BEGIN');
  });

  it('порча: арендатор не устанавливается перед рабочим запросом роняет прогон', async () => {
    const { service, client } = typeHarness(async () => ({
      rows: [entityTypeDbRow(entityTypeId, 'orders', 'Orders')],
      rowCount: 1,
    }));
    await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.list({ limit: 10 }),
    );
    const calls = client.query.mock.calls;
    const setConfigIdx = calls.findIndex(([s]) => s.trim().startsWith("SELECT set_config('app.tenant_id'"));
    const firstBusinessIdx = calls.findIndex(
      ([s]) => !s.trim().startsWith('BEGIN') && !s.trim().startsWith('COMMIT') && !s.trim().startsWith('SELECT set_config'),
    );
    expect(setConfigIdx).toBeGreaterThan(-1);
    expect(firstBusinessIdx).toBeGreaterThan(setConfigIdx);
    expect(calls[setConfigIdx]![1]?.[0]).toBe(tenantId);
    expect(calls[setConfigIdx]![1]).toContain(tenantId);
  });

  it('порча: арендатор устанавливается не из контекста запроса, а из тела роняет прогон', async () => {
    let capturedValues: readonly unknown[] = [];
    const { service, client } = typeHarness(async (_sql, values) => {
      capturedValues = values ?? [];
      return { rows: [], rowCount: 0 };
    });

    await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.list({
        tenantId: otherTenantId,
        tenant_id: otherTenantId,
      } as unknown as EntityTypeListOptions),
    );

    const calls = client.query.mock.calls;
    const setConfigCall = calls.find(([s]) => s.trim().startsWith("SELECT set_config('app.tenant_id'"));
    expect(setConfigCall).toBeDefined();
    expect(setConfigCall![1]?.[0]).toBe(tenantId);
    expect(setConfigCall![1]).toContain(tenantId);
    expect(setConfigCall![1]).not.toEqual([otherTenantId]);
    expect(capturedValues).toContain(tenantId);
    expect(capturedValues).not.toContain(otherTenantId);
  });

  it('порча: сделка не завершается роняет прогон', async () => {
    const { service, client } = typeHarness(async () => ({
      rows: [entityTypeDbRow(entityTypeId, 'orders', 'Orders')],
      rowCount: 1,
    }));
    await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.get(entityTypeId),
    );
    const calls = client.query.mock.calls;
    const sqls = calls.map(([sql]) => sql.trim());
    const commitIdx = sqls.indexOf('COMMIT');
    const businessIdx = sqls.findIndex(
      (s) => !s.startsWith('BEGIN') && !s.startsWith('COMMIT') && !s.startsWith('SELECT set_config'),
    );
    expect(commitIdx).toBeGreaterThan(businessIdx);
    expect(commitIdx).toBe(sqls.length - 1);
  });
});

describe('FND-API-63: Transaction lifecycle and tenant isolation in FieldDefinitionsService', () => {
  it('служба открывает сделку, устанавливает арендатора перед рабочим запросом и завершает сделку COMMIT', async () => {
    const { service, client } = fieldHarness(async () => ({
      rows: [fieldDefinitionDbRow(fieldDefId, entityTypeId, 'title', 'text')],
      rowCount: 1,
    }));

    const result = await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.get(entityTypeId, fieldDefId),
    );

    expect(result.id).toBe(fieldDefId);

    const calls = client.query.mock.calls;
    const sqls = calls.map(([sql]) => sql.trim());

    const beginIndex = sqls.indexOf('BEGIN');
    const setConfigIndex = sqls.findIndex((s) => s.startsWith("SELECT set_config('app.tenant_id'"));
    const businessIndex = sqls.findIndex(
      (s) => !s.startsWith('BEGIN') && !s.startsWith('COMMIT') && !s.startsWith('SELECT set_config'),
    );
    const commitIndex = sqls.indexOf('COMMIT');

    expect(beginIndex).toBe(0);
    expect(setConfigIndex).toBeGreaterThan(beginIndex);
    expect(businessIndex).toBeGreaterThan(setConfigIndex);
    expect(calls[setConfigIndex]![1]?.[0]).toBe(tenantId);
    expect(calls[setConfigIndex]![1]).toContain(tenantId);
    expect(commitIndex).toBeGreaterThan(businessIndex);
    expect(commitIndex).toBe(sqls.length - 1);
  });

  it('служба откатывает сделку ROLLBACK при ошибке рабочего запроса', async () => {
    const { service, client } = fieldHarness(async () => {
      throw new Error('db failure');
    });

    let err: unknown;
    try {
      await runWithRequestContext(readOnlyAuthorizedContext, () =>
        service.get(entityTypeId, fieldDefId),
      );
    } catch (e) {
      err = e;
    }

    expect(err).toBeDefined();

    const calls = client.query.mock.calls;
    const sqls = calls.map(([sql]) => sql.trim());

    expect(sqls[0]).toBe('BEGIN');
    expect(sqls).toContain('ROLLBACK');
    expect(sqls).not.toContain('COMMIT');
  });

  it('порча: служба перестала открывать сделку роняет прогон', async () => {
    const { service, client } = fieldHarness(async () => ({
      rows: [fieldDefinitionDbRow(fieldDefId, entityTypeId, 'title', 'text')],
      rowCount: 1,
    }));
    await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.get(entityTypeId, fieldDefId),
    );
    const sqls = client.query.mock.calls.map(([s]) => s.trim());
    expect(sqls[0]).toBe('BEGIN');
  });

  it('порча: арендатор не устанавливается перед рабочим запросом роняет прогон', async () => {
    const { service, client } = fieldHarness(async () => ({
      rows: [fieldDefinitionDbRow(fieldDefId, entityTypeId, 'title', 'text')],
      rowCount: 1,
    }));
    await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.list({ entityTypeId }),
    );
    const calls = client.query.mock.calls;
    const setConfigIdx = calls.findIndex(([s]) => s.trim().startsWith("SELECT set_config('app.tenant_id'"));
    const firstBusinessIdx = calls.findIndex(
      ([s]) => !s.trim().startsWith('BEGIN') && !s.trim().startsWith('COMMIT') && !s.trim().startsWith('SELECT set_config'),
    );
    expect(setConfigIdx).toBeGreaterThan(-1);
    expect(firstBusinessIdx).toBeGreaterThan(setConfigIdx);
    expect(calls[setConfigIdx]![1]?.[0]).toBe(tenantId);
    expect(calls[setConfigIdx]![1]).toContain(tenantId);
  });

  it('порча: арендатор устанавливается не из контекста запроса, а из тела роняет прогон', async () => {
    let capturedValues: readonly unknown[] = [];
    const { service, client } = fieldHarness(async (_sql, values) => {
      capturedValues = values ?? [];
      return { rows: [], rowCount: 0 };
    });

    await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.list({
        entityTypeId,
        tenantId: otherTenantId,
        tenant_id: otherTenantId,
      } as unknown as FieldDefinitionListOptions),
    );

    const calls = client.query.mock.calls;
    const setConfigCall = calls.find(([s]) => s.trim().startsWith("SELECT set_config('app.tenant_id'"));
    expect(setConfigCall).toBeDefined();
    expect(setConfigCall![1]?.[0]).toBe(tenantId);
    expect(setConfigCall![1]).toContain(tenantId);
    expect(setConfigCall![1]).not.toEqual([otherTenantId]);
    expect(capturedValues).toContain(tenantId);
    expect(capturedValues).not.toContain(otherTenantId);
  });

  it('порча: сделка не завершается роняет прогон', async () => {
    const { service, client } = fieldHarness(async () => ({
      rows: [fieldDefinitionDbRow(fieldDefId, entityTypeId, 'title', 'text')],
      rowCount: 1,
    }));
    await runWithRequestContext(readOnlyAuthorizedContext, () =>
      service.get(entityTypeId, fieldDefId),
    );
    const calls = client.query.mock.calls;
    const sqls = calls.map(([sql]) => sql.trim());
    const commitIdx = sqls.indexOf('COMMIT');
    const businessIdx = sqls.findIndex(
      (s) => !s.startsWith('BEGIN') && !s.startsWith('COMMIT') && !s.startsWith('SELECT set_config'),
    );
    expect(commitIdx).toBeGreaterThan(businessIdx);
    expect(commitIdx).toBe(sqls.length - 1);
  });
});

