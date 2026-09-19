import { readdirSync, readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

import { assertUlid, permission } from '@krona/core';
import { ENTITY_TYPES_SYSTEM_COLUMNS, FIELD_DEFINITIONS_SYSTEM_COLUMNS } from '@krona/db';

import { EntityTypesService, READ_ENTITY_TYPES } from '../src/entity-types.js';
import { FieldDefinitionsService, READ_FIELD_DEFINITIONS } from '../src/field-definitions.js';
import { runWithRequestContext, type RequestContext } from '../src/request-context.js';
import { ApplicationTransaction, type TransactionClient } from '../src/transaction.js';

// FND-API-76 (review finding): a select must not ask for a column no migration creates. The
// columns every migration declares are read from the migration files; the columns the api asks
// for are taken from the SQL the services really send, captured through a recording client.

const currentDir = dirname(fileURLToPath(import.meta.url));
const migrationsDir = resolve(currentDir, '../migrations');
const srcDir = resolve(currentDir, '../src');

const IDENTIFIER_RE = /^[a-z_][a-z0-9_]*$/;
const CONSTRAINT_PREFIX_RE = /^(CONSTRAINT|PRIMARY KEY|UNIQUE|FOREIGN KEY|CHECK|EXCLUDE|LIKE)\b/i;

/** Splits a CREATE TABLE body into its entries: commas inside parentheses do not split. */
function splitTopLevel(body: string): string[] {
  const entries: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of body) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) {
      entries.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  entries.push(current.trim());
  return entries;
}

function declaredColumns(): Map<string, Set<string>> {
  const tables = new Map<string, Set<string>>();
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.up.sql'))
    .sort();

  for (const file of files) {
    const sql = readFileSync(resolve(migrationsDir, file), 'utf8').replace(/--[^\n]*/g, '');

    for (const m of sql.matchAll(/CREATE TABLE (?:IF NOT EXISTS )?(\w+)\s*\(([\s\S]*?)\n\);/g)) {
      const table = m[1] ?? '';
      const columns = tables.get(table) ?? new Set<string>();
      for (const entry of splitTopLevel(m[2] ?? '')) {
        if (entry.length === 0 || CONSTRAINT_PREFIX_RE.test(entry)) continue;
        const column = /^(\w+)\s+\w/.exec(entry)?.[1];
        if (column !== undefined) columns.add(column);
      }
      tables.set(table, columns);
    }

    for (const m of sql.matchAll(/ALTER TABLE (?:IF EXISTS )?(\w+)([\s\S]*?);/g)) {
      const table = m[1] ?? '';
      const body = m[2] ?? '';
      const columns = tables.get(table) ?? new Set<string>();
      for (const add of body.matchAll(/ADD COLUMN (?:IF NOT EXISTS )?(\w+)/g)) {
        columns.add(add[1] ?? '');
      }
      for (const drop of body.matchAll(/DROP COLUMN (?:IF EXISTS )?(\w+)/g)) {
        columns.delete(drop[1] ?? '');
      }
      for (const rename of body.matchAll(/RENAME COLUMN (\w+) TO (\w+)/g)) {
        columns.delete(rename[1] ?? '');
        columns.add(rename[2] ?? '');
      }
      tables.set(table, columns);
    }
  }
  return tables;
}

function selectedColumns(sql: string, table: string): string[] {
  const m = new RegExp(`SELECT (.+?) FROM "?${table}"?\\b`, 's').exec(sql);
  if (!m) {
    throw new Error(`no SELECT ... FROM ${table} in: ${sql}`);
  }
  return (m[1] ?? '').split(',').map((part) => {
    const column = part.trim().replace(/^"|"$/g, '');
    if (!IDENTIFIER_RE.test(column)) {
      throw new Error(`cannot read a plain column from "${part.trim()}" in: ${sql}`);
    }
    return column;
  });
}

const tenantId = assertUlid('01J00000000000000000000000');
const userId = assertUlid('01J00000000000000000000001');
const entityTypeId = assertUlid('01J00000000000000000000010');

const readContext: RequestContext = {
  tenantId,
  userId,
  roles: ['member'],
  permissions: [permission(READ_ENTITY_TYPES), permission(READ_FIELD_DEFINITIONS)],
  locale: 'en-US',
  requestId: '01J00000000000000000000002',
};

function recordingTransaction(): { transaction: ApplicationTransaction; sent: string[] } {
  const sent: string[] = [];
  const client: TransactionClient = {
    query: vi.fn(async (sql: string) => {
      sent.push(sql);
      return { rows: [], rowCount: 0 };
    }),
    release: vi.fn(),
  };
  const transaction = new ApplicationTransaction({ connect: async () => client });
  return { transaction, sent };
}

function selectsSentTo(sent: readonly string[], table: string): string[] {
  return sent.filter((sql) => new RegExp(`^SELECT .+ FROM "?${table}"?\\b`, 's').test(sql.trim()));
}

describe('FND-API-76 review: selected columns exist in the migrations', () => {
  const tables = declaredColumns();

  it('reads the field_definitions and entity_types tables from the migrations', () => {
    expect(tables.size).toBeGreaterThan(10);
    const fieldDefinitions = tables.get('field_definitions');
    expect(fieldDefinitions).toBeDefined();
    // The three columns the first-run defect was about: added by 202609190010, not by CREATE TABLE.
    expect([...(fieldDefinitions ?? [])]).toEqual(expect.arrayContaining(['label', 'created_at', 'updated_at']));
    expect([...(fieldDefinitions ?? [])]).toEqual(expect.arrayContaining(['id', 'tenant_id', 'entity_type_id', 'key']));
    expect(tables.get('entity_types')).toBeDefined();
    expect([...(tables.get('entity_types') ?? [])]).toEqual(expect.arrayContaining(['slug', 'is_system']));
    // Constraint lines are not columns.
    for (const columns of tables.values()) {
      for (const column of columns) {
        expect(column).toMatch(IDENTIFIER_RE);
      }
      expect([...columns]).not.toContain('CONSTRAINT');
      expect([...columns]).not.toContain('UNIQUE');
    }
  });

  it('field definition selects, as the service sends them, ask only for declared columns', async () => {
    const { transaction, sent } = recordingTransaction();
    const service = new FieldDefinitionsService(transaction);
    await runWithRequestContext(readContext, () => service.list(entityTypeId));
    await runWithRequestContext(readContext, () =>
      service.get(entityTypeId, '01J00000000000000000000030').catch(() => undefined),
    );

    const selects = selectsSentTo(sent, 'field_definitions');
    expect(selects.length).toBeGreaterThanOrEqual(2);
    const declared = tables.get('field_definitions') ?? new Set<string>();
    for (const sql of selects) {
      const columns = selectedColumns(sql, 'field_definitions');
      expect(columns.length).toBeGreaterThanOrEqual(5);
      const undeclared = columns.filter((c) => !declared.has(c));
      expect(undeclared, `columns selected but never created by a migration, in: ${sql}`).toEqual([]);
    }
  });

  it('entity type selects, as the service sends them, ask only for declared columns', async () => {
    const { transaction, sent } = recordingTransaction();
    const service = new EntityTypesService(transaction);
    await runWithRequestContext(readContext, () => service.list());

    const selects = selectsSentTo(sent, 'entity_types');
    expect(selects.length).toBeGreaterThanOrEqual(1);
    const declared = tables.get('entity_types') ?? new Set<string>();
    for (const sql of selects) {
      const columns = selectedColumns(sql, 'entity_types');
      expect(columns.length).toBeGreaterThanOrEqual(5);
      const undeclared = columns.filter((c) => !declared.has(c));
      expect(undeclared, `columns selected but never created by a migration, in: ${sql}`).toEqual([]);
    }
  });

  it('the system column lists of the query builders match the migrations in both directions', () => {
    const cases: readonly [string, readonly string[]][] = [
      ['field_definitions', FIELD_DEFINITIONS_SYSTEM_COLUMNS],
      ['entity_types', ENTITY_TYPES_SYSTEM_COLUMNS],
    ];
    for (const [table, systemColumns] of cases) {
      const declared = [...(tables.get(table) ?? [])].sort();
      expect(declared.length, table).toBeGreaterThan(5);
      expect([...systemColumns].sort(), `system columns of ${table}`).toEqual(declared);
    }
  });

  it('plain single-table selects written in the api sources ask only for declared columns', () => {
    const found: string[] = [];
    const problems: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = resolve(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
          continue;
        }
        if (!entry.name.endsWith('.ts')) continue;
        const source = readFileSync(full, 'utf8');
        for (const m of source.matchAll(/SELECT ((?:[a-z_][a-z0-9_]*)(?:, [a-z_][a-z0-9_]*)*) FROM ([a-z_][a-z0-9_]*)\b/g)) {
          const table = m[2] ?? '';
          const declared = tables.get(table);
          if (declared === undefined) continue;
          const rel = relative(srcDir, full).replace(/\\/g, '/');
          found.push(`${rel}: ${m[0]}`);
          for (const column of (m[1] ?? '').split(', ')) {
            if (!declared.has(column)) {
              problems.push(`${rel}: column ${column} of ${table} is not created by any migration (${m[0]})`);
            }
          }
        }
      }
    };
    walk(srcDir);
    expect(found.length).toBeGreaterThan(3);
    expect(found.some((f) => f.includes('FROM roles'))).toBe(true);
    expect(problems).toEqual([]);
  });
});
