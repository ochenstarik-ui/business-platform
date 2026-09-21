import {
  type CoreFieldType,
  type Ulid,
  generateUlid,
  slugifyIdentifier,
} from '@krona/core';
import type { SqlClient, SqlPool, TransactionClient } from './transaction.js';
import { ApplicationTransaction } from './transaction.js';
import { rowsFrom } from './row-mapper.js';

export interface BaseDirectoryFieldSpec {
  readonly label: string;
  readonly type: CoreFieldType;
  readonly required?: boolean;
}

export interface BaseDirectorySpec {
  readonly name: string;
  readonly fields: readonly BaseDirectoryFieldSpec[];
}

export interface BaseDirectoryField {
  readonly label: string;
  readonly key: string;
  readonly type: CoreFieldType;
  readonly required: boolean;
}

export interface BaseDirectory {
  readonly name: string;
  readonly slug: string;
  readonly fields: readonly BaseDirectoryField[];
}

export interface SeededEntityTypeInfo {
  readonly id: Ulid | string;
  readonly slug: string;
  readonly name: string;
  readonly fieldsCount: number;
}

export interface SeedBaseDirectoriesResult {
  readonly entityTypesCount: number;
  readonly fieldsCount: number;
  readonly entityTypes: readonly SeededEntityTypeInfo[];
}

export interface SeedBaseDirectoriesOptions {
  readonly createId?: () => Ulid;
}

export const BASE_DIRECTORIES_SPEC: readonly BaseDirectorySpec[] = Object.freeze([
  {
    name: 'Номенклатура',
    fields: [
      { label: 'название', type: 'text' },
      { label: 'артикул', type: 'text' },
      { label: 'категория', type: 'text' },
      { label: 'единица измерения', type: 'text' },
      { label: 'цена', type: 'money' },
      { label: 'штрихкод', type: 'text' },
      { label: 'описание', type: 'text' },
    ],
  },
  {
    name: 'Категории',
    fields: [
      { label: 'название', type: 'text' },
      { label: 'родительская категория', type: 'text' },
      { label: 'порядок', type: 'integer' },
    ],
  },
  {
    name: 'Единицы измерения',
    fields: [
      { label: 'название', type: 'text' },
      { label: 'краткое обозначение', type: 'text' },
      { label: 'точность', type: 'integer' },
    ],
  },
  {
    name: 'Склады',
    fields: [
      { label: 'название', type: 'text' },
      { label: 'адрес', type: 'text' },
      { label: 'ответственный', type: 'text' },
    ],
  },
  {
    name: 'Поставщики',
    fields: [
      { label: 'название', type: 'text' },
      { label: 'ИНН', type: 'text' },
      { label: 'телефон', type: 'text' },
      { label: 'почта', type: 'text' },
      { label: 'адрес', type: 'text' },
      { label: 'комментарий', type: 'text' },
    ],
  },
  {
    name: 'Клиенты',
    fields: [
      { label: 'имя', type: 'text' },
      { label: 'телефон', type: 'text' },
      { label: 'почта', type: 'text' },
      { label: 'дата рождения', type: 'date' },
      { label: 'комментарий', type: 'text' },
    ],
  },
  {
    name: 'Точки продаж',
    fields: [
      { label: 'название', type: 'text' },
      { label: 'адрес', type: 'text' },
      { label: 'телефон', type: 'text' },
      { label: 'часы работы', type: 'text' },
    ],
  },
  {
    name: 'Кассы',
    fields: [
      { label: 'название', type: 'text' },
      { label: 'точка продаж', type: 'text' },
      { label: 'серийный номер', type: 'text' },
    ],
  },
  {
    name: 'Способы оплаты',
    fields: [
      { label: 'название', type: 'text' },
      { label: 'вид', type: 'text' },
      { label: 'комиссия', type: 'money' },
    ],
  },
  {
    name: 'Статусы заказов',
    fields: [
      { label: 'название', type: 'text' },
      { label: 'цвет', type: 'text' },
      { label: 'порядок', type: 'integer' },
    ],
  },
  {
    name: 'Причины отмены',
    fields: [
      { label: 'название', type: 'text' },
      { label: 'комментарий', type: 'text' },
    ],
  },
  {
    name: 'Скидки',
    fields: [
      { label: 'название', type: 'text' },
      { label: 'вид', type: 'text' },
      { label: 'размер', type: 'money' },
      { label: 'срок действия', type: 'text' },
    ],
  },
  {
    name: 'Налоговые ставки',
    fields: [
      { label: 'название', type: 'text' },
      { label: 'размер', type: 'money' },
    ],
  },
  {
    name: 'Должности',
    fields: [
      { label: 'название', type: 'text' },
    ],
  },
]);

function deriveTechnicalIdentifier(humanReadableText: string): string {
  const result = slugifyIdentifier(humanReadableText.trim());
  if (!result.ok) {
    throw result.error;
  }
  return result.value;
}

export function buildBaseDirectories(
  specs: readonly BaseDirectorySpec[] = BASE_DIRECTORIES_SPEC,
): readonly BaseDirectory[] {
  return Object.freeze(
    specs.map((spec) => {
      const slug = deriveTechnicalIdentifier(spec.name);
      const fields = Object.freeze(
        spec.fields.map((field) => Object.freeze({
          label: field.label,
          key: deriveTechnicalIdentifier(field.label),
          type: field.type,
          required: Boolean(field.required),
        })),
      );
      return Object.freeze({
        name: spec.name,
        slug,
        fields,
      });
    }),
  );
}

export const BASE_DIRECTORIES: readonly BaseDirectory[] = buildBaseDirectories();

interface DbRow {
  id: string;
  slug?: string;
  name?: string;
}


async function doSeedBaseDirectories(
  client: SqlClient,
  tenantId: string,
  options?: SeedBaseDirectoriesOptions,
): Promise<SeedBaseDirectoriesResult> {
  const createId = options?.createId ?? generateUlid;
  const directories = BASE_DIRECTORIES;
  const seededEntities: SeededEntityTypeInfo[] = [];
  let totalFieldsCount = 0;

  await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);

  for (const dir of directories) {
    const newId = createId();
    const insertRes = await client.query(
      `INSERT INTO entity_types (id, tenant_id, slug, name, is_system)
       VALUES ($1, $2, $3, $4, false)
       ON CONFLICT (tenant_id, slug) DO NOTHING
       RETURNING id, slug, name`,
      [newId, tenantId, dir.slug, dir.name],
    );
    const insertedRows = rowsFrom<DbRow>(insertRes);

    let entityTypeId: string;
    let entityTypeName = dir.name;
    if (insertedRows.length > 0 && insertedRows[0]?.id) {
      entityTypeId = insertedRows[0].id;
      entityTypeName = insertedRows[0].name ?? dir.name;
    } else {
      const fallbackRes = await client.query(
        'SELECT id, slug, name FROM entity_types WHERE tenant_id = $1 AND slug = $2 LIMIT 1',
        [tenantId, dir.slug],
      );
      const fallbackRows = rowsFrom<DbRow>(fallbackRes);
      entityTypeId = fallbackRows[0]?.id ?? newId;
      entityTypeName = fallbackRows[0]?.name ?? dir.name;
    }

    for (const field of dir.fields) {
      const fieldDefId = createId();
      await client.query(
        `INSERT INTO field_definitions (
           id, tenant_id, entity_type_id, key, field_type, is_required, validation_rules, label
         ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
         ON CONFLICT (tenant_id, entity_type_id, key) DO NOTHING`,
        [
          fieldDefId,
          tenantId,
          entityTypeId,
          field.key,
          field.type,
          field.required,
          '{}',
          field.label,
        ],
      );
    }

    totalFieldsCount += dir.fields.length;
    seededEntities.push(
      Object.freeze({
        id: entityTypeId,
        slug: dir.slug,
        name: entityTypeName,
        fieldsCount: dir.fields.length,
      }),
    );
  }

  return Object.freeze({
    entityTypesCount: seededEntities.length,
    fieldsCount: totalFieldsCount,
    entityTypes: Object.freeze(seededEntities),
  });
}

export async function seedBaseDirectories(
  clientOrPool: SqlClient | SqlPool | ApplicationTransaction,
  tenantId: string,
  options?: SeedBaseDirectoriesOptions,
): Promise<SeedBaseDirectoriesResult> {
  if (clientOrPool instanceof ApplicationTransaction) {
    return clientOrPool.execute(async (client) => doSeedBaseDirectories(client, tenantId, options));
  }

  if (
    typeof clientOrPool === 'object' &&
    clientOrPool !== null &&
    'connect' in clientOrPool &&
    typeof (clientOrPool as SqlPool).connect === 'function'
  ) {
    const transactionClient: TransactionClient = await (clientOrPool as SqlPool).connect();
    let destroy = false;
    try {
      await transactionClient.query('BEGIN');
      const result = await doSeedBaseDirectories(transactionClient, tenantId, options);
      await transactionClient.query('COMMIT');
      return result;
    } catch (error: unknown) {
      try {
        await transactionClient.query('ROLLBACK');
      } catch {
        destroy = true;
      }
      throw error;
    } finally {
      transactionClient.release(destroy);
    }
  }

  if (
    typeof clientOrPool === 'object' &&
    clientOrPool !== null &&
    'query' in clientOrPool &&
    typeof (clientOrPool as SqlClient).query === 'function'
  ) {
    return await doSeedBaseDirectories(clientOrPool as SqlClient, tenantId, options);
  }

  throw new Error('seedBaseDirectories: invalid clientOrPool argument');
}

export async function runSeedBaseDirectoriesCli(
  env: NodeJS.ProcessEnv = process.env,
): Promise<number> {
  const dbUrl = env.MIGRATION_DATABASE_URL ?? env.DATABASE_URL;
  if (!dbUrl || dbUrl.trim() === '') {
    console.error(JSON.stringify({ level: 'error', message: 'database_url_required' }));
    return 1;
  }

  const tenantId = env.TENANT_ID ?? env.BOOTSTRAP_TENANT_ID;
  if (!tenantId || tenantId.trim() === '') {
    console.error(JSON.stringify({ level: 'error', message: 'tenant_id_required' }));
    return 1;
  }

  const { createDatabasePool } = await import('./database-pool.js');
  const pool = createDatabasePool(dbUrl);
  try {
    const result = await seedBaseDirectories(pool, tenantId.trim());
    console.log(
      JSON.stringify({
        level: 'info',
        message: 'directories_seeded',
        tenantId: tenantId.trim(),
        entityTypesCount: result.entityTypesCount,
        fieldsCount: result.fieldsCount,
      }),
    );
    return 0;
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'seed_failed';
    console.error(JSON.stringify({ level: 'error', message: 'seed_failed', error: message }));
    return 1;
  } finally {
    await pool.end();
  }
}
