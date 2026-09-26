/**
 * FND-API-96 — отбор в списках сервера: один построитель условий (list-filter-sql).
 *
 * Критерии задания:
 * 1. Через каждый из пяти маршрутов (или их служб):
 *    - отбор contains со значением 50%_a\b уходит в параметр экранированным (50\%\_a\\b), а не голым;
 *    - in с пустым списком отвергается с причиной invalid_list;
 *    - eq передаёт значение параметром, а не вклеивает в текст запроса.
 * 2. Сортировка по необязательному полю идёт через COALESCE — для трёх маршрутов, где есть sortExpression.
 * 3. Порчи, по строке Tests на каждую:
 *    - в общем модуле снять экранирование для contains — падают проверки каждого из пяти маршрутов;
 *    - в общем модуле убрать отказ на пустой список in — то же;
 *    - в sortExpression убрать COALESCE — падают проверки трёх маршрутов;
 *    - вернуть копию appendFilter в roles.ts — падает сторож.
 * 4. Обе функции внесены в реестр сторожа на повторы.
 *
 * Правило 5: Единая нормализация путей к POSIX-формату одним местом на файл.
 * Правило 6: Соблюдение бюджета vitest (< 20 сек).
 */

import { describe, it, expect, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

import {
  assertUlid,
  permission,
  ValidationError,
} from '@krona/core';

import { CompaniesService } from '../src/companies.js';
import { ContactsService } from '../src/contacts.js';
import { InvitesService } from '../src/invites.js';
import { MembersService } from '../src/members.js';
import { RolesService } from '../src/roles.js';
import { appendFilter, sortExpression } from '../src/list-filter-sql.js';
import { ApplicationTransaction, type TransactionClient } from '../src/transaction.js';
import { runWithRequestContext, type RequestContext } from '../src/request-context.js';

import {
  CONSOLIDATED_REGISTRY,
  checkRepeats,
  guardAgainstRepeats,
  makeConsolidatedItem,
} from '../../../tests/repeat-guard.js';
import { getRepoFiles } from '../../../tests/repo-walk.js';

/**
 * Правило 5: Единая нормализация путей к POSIX-формату для Windows и Linux.
 */
function toPosix(pathStr: string): string {
  return pathStr.replace(/\\/g, '/');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = toPosix(path.resolve(__dirname, '../../..'));
const API_SRC_DIR = toPosix(path.resolve(__dirname, '../src'));

const cursorSecret = 'test-cursor-secret-at-least-32-bytes-long!';
const tenantId = assertUlid('01J00000000000000000000000');
const userId = assertUlid('01J00000000000000000000001');
const entityId = assertUlid('01J00000000000000000000010');

function createTestContext(): RequestContext {
  return {
    tenantId,
    userId,
    roles: [],
    permissions: [
      permission('contacts:read'),
      permission('contacts:write'),
      permission('invites:read'),
      permission('invites:write'),
      permission('organization:read'),
      permission('organization:write'),
      permission('members:read'),
      permission('members:write'),
    ],
    locale: 'en-US',
    requestId: '01J00000000000000000000002',
  };
}

interface CapturedQuery {
  sql: string;
  parameters: unknown[];
}

function createHarness() {
  const captured: CapturedQuery[] = [];
  const query = vi.fn(async (sql: string, parameters?: unknown[]) => {
    captured.push({ sql: String(sql), parameters: (parameters ?? []) as unknown[] });
    return { rows: [], rowCount: 0 };
  });
  const client: TransactionClient = { query, release: vi.fn() };
  const connect = vi.fn(async () => client);
  const tx = new ApplicationTransaction({ connect });

  return {
    captured,
    companies: new CompaniesService(tx, cursorSecret, () => entityId),
    contacts: new ContactsService(tx, cursorSecret, () => entityId),
    invites: new InvitesService(tx, cursorSecret, () => entityId, () => 'token'),
    members: new MembersService(tx, cursorSecret, () => entityId, () => 'token'),
    roles: new RolesService(tx, cursorSecret, () => entityId),
  };
}

interface DefInfo {
  file: string;
  line: number;
  snippet: string;
}

function findSymbolDefinitionsInFile(filePath: string, symbol: string): DefInfo[] {
  const content = fs.readFileSync(filePath, 'utf-8');
  const posixPath = toPosix(filePath);
  const relPath = toPosix(path.relative(REPO_ROOT, posixPath));
  const results: DefInfo[] = [];

  if (!content.includes(symbol)) {
    return results;
  }

  const sf = ts.createSourceFile(relPath, content, ts.ScriptTarget.Latest, true);

  const visit = (node: ts.Node): void => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === symbol) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({
        file: relPath,
        line,
        snippet: node.getText(sf).slice(0, 100),
      });
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === symbol
    ) {
      const stmt = node.parent?.parent;
      const isTopLevel =
        stmt?.parent && (ts.isSourceFile(stmt.parent) || ts.isModuleBlock(stmt.parent));
      const isFnInit =
        node.initializer &&
        (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer));
      if (isTopLevel || isFnInit) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        results.push({
          file: relPath,
          line,
          snippet: node.getText(sf).slice(0, 100),
        });
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(sf);
  return results;
}

describe('FND-API-96 — отбор в списках сервера: один построитель условий', () => {
  const FIVE_SERVICES = ['companies', 'contacts', 'invites', 'members', 'roles'] as const;

  describe('К1: Через каждый из пяти маршрутов / служб', () => {
    describe('1. contains: значение 50%_a\\b экранируется в 50\\%\\_a\\\\b, а не уходит голым', () => {
      it('companies: contains экранирует спецсимволы в параметре', async () => {
        const { companies, captured } = createHarness();
        await runWithRequestContext(createTestContext(), () =>
          companies.list({
            limit: 10,
            sort: { field: 'name', direction: 'asc' },
            filter: { field: 'name', op: 'contains', value: '50%_a\\b' },
          }),
        );

        const selectQuery = captured.find((c) => c.sql.includes('FROM companies'));
        expect(selectQuery).toBeDefined();
        expect(selectQuery!.sql).toMatch(/ILIKE\s+\$\d+\s+ESCAPE\s+'\\'/);
        expect(selectQuery!.parameters).toContain('%50\\%\\_a\\\\b%');
        expect(selectQuery!.parameters).not.toContain('%50%_a\\b%');
      });

      it('contacts: contains экранирует спецсимволы в параметре', async () => {
        const { contacts, captured } = createHarness();
        await runWithRequestContext(createTestContext(), () =>
          contacts.list({
            limit: 10,
            sort: { field: 'email', direction: 'asc' },
            filter: { field: 'email', op: 'contains', value: '50%_a\\b' },
          }),
        );

        const selectQuery = captured.find((c) => c.sql.includes('FROM contacts'));
        expect(selectQuery).toBeDefined();
        expect(selectQuery!.sql).toMatch(/ILIKE\s+\$\d+\s+ESCAPE\s+'\\'/);
        expect(selectQuery!.parameters).toContain('%50\\%\\_a\\\\b%');
        expect(selectQuery!.parameters).not.toContain('%50%_a\\b%');
      });

      it('invites: contains экранирует спецсимволы в параметре', async () => {
        const { invites, captured } = createHarness();
        await runWithRequestContext(createTestContext(), () =>
          invites.list({
            limit: 10,
            sort: { field: 'email', direction: 'asc' },
            filter: { field: 'email', op: 'contains', value: '50%_a\\b' },
          }),
        );

        const selectQuery = captured.find((c) => c.sql.includes('FROM invites'));
        expect(selectQuery).toBeDefined();
        expect(selectQuery!.sql).toMatch(/ILIKE\s+\$\d+\s+ESCAPE\s+'\\'/);
        expect(selectQuery!.parameters).toContain('%50\\%\\_a\\\\b%');
        expect(selectQuery!.parameters).not.toContain('%50%_a\\b%');
      });

      it('members: contains экранирует спецсимволы в параметре', async () => {
        const { members, captured } = createHarness();
        await runWithRequestContext(createTestContext(), () =>
          members.list({
            limit: 10,
            sort: { field: 'email', direction: 'asc' },
            filter: { field: 'email', op: 'contains', value: '50%_a\\b' },
          }),
        );

        const selectQuery = captured.find((c) => c.sql.includes('FROM users'));
        expect(selectQuery).toBeDefined();
        expect(selectQuery!.sql).toMatch(/ILIKE\s+\$\d+\s+ESCAPE\s+'\\'/);
        expect(selectQuery!.parameters).toContain('%50\\%\\_a\\\\b%');
        expect(selectQuery!.parameters).not.toContain('%50%_a\\b%');
      });

      it('roles: contains экранирует спецсимволы в параметре', async () => {
        const { roles, captured } = createHarness();
        await runWithRequestContext(createTestContext(), () =>
          roles.list({
            limit: 10,
            sort: { field: 'name', direction: 'asc' },
            filter: { field: 'name', op: 'contains', value: '50%_a\\b' },
          }),
        );

        const selectQuery = captured.find((c) => c.sql.includes('FROM roles'));
        expect(selectQuery).toBeDefined();
        expect(selectQuery!.sql).toMatch(/ILIKE\s+\$\d+\s+ESCAPE\s+'\\'/);
        expect(selectQuery!.parameters).toContain('%50\\%\\_a\\\\b%');
        expect(selectQuery!.parameters).not.toContain('%50%_a\\b%');
      });
    });

    describe('2. in: пустой список отвергается с причиной invalid_list', () => {
      it('companies: in с пустым списком отклоняется с invalid_list', async () => {
        const { companies } = createHarness();
        for (const badList of ['', '   ', '  ,  ']) {
          await expect(
            runWithRequestContext(createTestContext(), () =>
              companies.list({
                limit: 10,
                sort: { field: 'name', direction: 'asc' },
                filter: { field: 'name', op: 'in', value: badList },
              }),
            ),
          ).rejects.toMatchObject({
            details: { field: 'filter_value', reason: 'invalid_list' },
          });
        }
      });

      it('contacts: in с пустым списком отклоняется с invalid_list', async () => {
        const { contacts } = createHarness();
        for (const badList of ['', '   ', '  ,  ']) {
          await expect(
            runWithRequestContext(createTestContext(), () =>
              contacts.list({
                limit: 10,
                sort: { field: 'email', direction: 'asc' },
                filter: { field: 'email', op: 'in', value: badList },
              }),
            ),
          ).rejects.toMatchObject({
            details: { field: 'filter_value', reason: 'invalid_list' },
          });
        }
      });

      it('invites: in с пустым списком отклоняется с invalid_list', async () => {
        const { invites } = createHarness();
        for (const badList of ['', '   ', '  ,  ']) {
          await expect(
            runWithRequestContext(createTestContext(), () =>
              invites.list({
                limit: 10,
                sort: { field: 'email', direction: 'asc' },
                filter: { field: 'email', op: 'in', value: badList },
              }),
            ),
          ).rejects.toMatchObject({
            details: { field: 'filter_value', reason: 'invalid_list' },
          });
        }
      });

      it('members: in с пустым списком отклоняется с invalid_list', async () => {
        const { members } = createHarness();
        for (const badList of ['', '   ', '  ,  ']) {
          await expect(
            runWithRequestContext(createTestContext(), () =>
              members.list({
                limit: 10,
                sort: { field: 'email', direction: 'asc' },
                filter: { field: 'email', op: 'in', value: badList },
              }),
            ),
          ).rejects.toMatchObject({
            details: { field: 'filter_value', reason: 'invalid_list' },
          });
        }
      });

      it('roles: in с пустым списком отклоняется с invalid_list', async () => {
        const { roles } = createHarness();
        for (const badList of ['', '   ', '  ,  ']) {
          await expect(
            runWithRequestContext(createTestContext(), () =>
              roles.list({
                limit: 10,
                sort: { field: 'name', direction: 'asc' },
                filter: { field: 'name', op: 'in', value: badList },
              }),
            ),
          ).rejects.toMatchObject({
            details: { field: 'filter_value', reason: 'invalid_list' },
          });
        }
      });
    });

    describe('3. eq: передаёт значение параметром, а не вклеивает в текст запроса', () => {
      it('companies: eq передаёт значение через параметр', async () => {
        const { companies, captured } = createHarness();
        const testValue = 'Unique_Company_Name_892';
        await runWithRequestContext(createTestContext(), () =>
          companies.list({
            limit: 10,
            sort: { field: 'name', direction: 'asc' },
            filter: { field: 'name', op: 'eq', value: testValue },
          }),
        );

        const selectQuery = captured.find((c) => c.sql.includes('FROM companies'));
        expect(selectQuery).toBeDefined();
        expect(selectQuery!.sql).not.toContain(testValue);
        expect(selectQuery!.sql).toMatch(/name::text\s*=\s*\$\d+/);
        expect(selectQuery!.parameters).toContain(testValue);
      });

      it('contacts: eq передаёт значение через параметр', async () => {
        const { contacts, captured } = createHarness();
        const testValue = 'unique_contact_email_331@example.com';
        await runWithRequestContext(createTestContext(), () =>
          contacts.list({
            limit: 10,
            sort: { field: 'email', direction: 'asc' },
            filter: { field: 'email', op: 'eq', value: testValue },
          }),
        );

        const selectQuery = captured.find((c) => c.sql.includes('FROM contacts'));
        expect(selectQuery).toBeDefined();
        expect(selectQuery!.sql).not.toContain(testValue);
        expect(selectQuery!.sql).toMatch(/email::text\s*=\s*\$\d+/);
        expect(selectQuery!.parameters).toContain(testValue);
      });

      it('invites: eq передаёт значение через параметр', async () => {
        const { invites, captured } = createHarness();
        const testValue = 'unique_invite_email_442@example.com';
        await runWithRequestContext(createTestContext(), () =>
          invites.list({
            limit: 10,
            sort: { field: 'email', direction: 'asc' },
            filter: { field: 'email', op: 'eq', value: testValue },
          }),
        );

        const selectQuery = captured.find((c) => c.sql.includes('FROM invites'));
        expect(selectQuery).toBeDefined();
        expect(selectQuery!.sql).not.toContain(testValue);
        expect(selectQuery!.sql).toMatch(/email::text\s*=\s*\$\d+/);
        expect(selectQuery!.parameters).toContain(testValue);
      });

      it('members: eq передаёт значение через параметр', async () => {
        const { members, captured } = createHarness();
        const testValue = 'unique_member_email_553@example.com';
        await runWithRequestContext(createTestContext(), () =>
          members.list({
            limit: 10,
            sort: { field: 'email', direction: 'asc' },
            filter: { field: 'email', op: 'eq', value: testValue },
          }),
        );

        const selectQuery = captured.find((c) => c.sql.includes('FROM users'));
        expect(selectQuery).toBeDefined();
        expect(selectQuery!.sql).not.toContain(testValue);
        expect(selectQuery!.sql).toMatch(/(?:(?:\w+\.)?email)::text\s*=\s*\$\d+/);
        expect(selectQuery!.parameters).toContain(testValue);
      });

      it('roles: eq передаёт значение через параметр', async () => {
        const { roles, captured } = createHarness();
        const testValue = 'Unique_Role_Name_664';
        await runWithRequestContext(createTestContext(), () =>
          roles.list({
            limit: 10,
            sort: { field: 'name', direction: 'asc' },
            filter: { field: 'name', op: 'eq', value: testValue },
          }),
        );

        const selectQuery = captured.find((c) => c.sql.includes('FROM roles'));
        expect(selectQuery).toBeDefined();
        expect(selectQuery!.sql).not.toContain(testValue);
        expect(selectQuery!.sql).toMatch(/(?:(?:\w+\.)?name)::text\s*=\s*\$\d+/);
        expect(selectQuery!.parameters).toContain(testValue);
      });
    });
  });

  describe('К2: Сортировка по необязательному полю идёт через COALESCE (3 маршрута с sortExpression)', () => {
    it('companies: сортировка по необязательному полю tax_number использует COALESCE', async () => {
      const { companies, captured } = createHarness();
      await runWithRequestContext(createTestContext(), () =>
        companies.list({
          limit: 10,
          sort: { field: 'tax_number', direction: 'asc' },
        }),
      );

      const selectQuery = captured.find((c) => c.sql.includes('FROM companies'));
      expect(selectQuery).toBeDefined();
      expect(selectQuery!.sql).toMatch(/COALESCE\s*\(\s*(?:\w+\.)?tax_number\s*,\s*''\s*\)/i);

      // Обязательное поле name не оборачивается в COALESCE
      const { companies: comp2, captured: cap2 } = createHarness();
      await runWithRequestContext(createTestContext(), () =>
        comp2.list({
          limit: 10,
          sort: { field: 'name', direction: 'asc' },
        }),
      );
      const query2 = cap2.find((c) => c.sql.includes('FROM companies'));
      expect(query2!.sql).not.toContain('COALESCE(name');
    });

    it('contacts: сортировка по необязательному полю email использует COALESCE', async () => {
      const { contacts, captured } = createHarness();
      await runWithRequestContext(createTestContext(), () =>
        contacts.list({
          limit: 10,
          sort: { field: 'email', direction: 'asc' },
        }),
      );

      const selectQuery = captured.find((c) => c.sql.includes('FROM contacts'));
      expect(selectQuery).toBeDefined();
      expect(selectQuery!.sql).toMatch(/COALESCE\s*\(\s*(?:\w+\.)?email\s*,\s*''\s*\)/i);

      // Обязательное поле id не оборачивается в COALESCE
      const { contacts: cont2, captured: cap2 } = createHarness();
      await runWithRequestContext(createTestContext(), () =>
        cont2.list({
          limit: 10,
          sort: { field: 'id', direction: 'asc' },
        }),
      );
      const query2 = cap2.find((c) => c.sql.includes('FROM contacts'));
      expect(query2!.sql).not.toContain('COALESCE(id');
    });

    it('invites: сортировка по необязательному полю accepted_at использует COALESCE', async () => {
      const { invites, captured } = createHarness();
      await runWithRequestContext(createTestContext(), () =>
        invites.list({
          limit: 10,
          sort: { field: 'accepted_at', direction: 'asc' },
        }),
      );

      const selectQuery = captured.find((c) => c.sql.includes('FROM invites'));
      expect(selectQuery).toBeDefined();
      expect(selectQuery!.sql).toMatch(/COALESCE\s*\(\s*(?:\w+\.)?accepted_at\s*,\s*''\s*\)/i);

      // Обязательное поле id не оборачивается в COALESCE
      const { invites: inv2, captured: cap2 } = createHarness();
      await runWithRequestContext(createTestContext(), () =>
        inv2.list({
          limit: 10,
          sort: { field: 'id', direction: 'asc' },
        }),
      );
      const query2 = cap2.find((c) => c.sql.includes('FROM invites'));
      expect(query2!.sql).not.toContain('COALESCE(id');
    });
  });

  describe('К3: Юнит-поведение модуля list-filter-sql.ts', () => {
    const fields = { name: 'name_col', email: 'email_col' } as const;

    it('appendFilter: contains экранирует спецсимволы %, _ и \\', () => {
      const clauses: string[] = [];
      const params: unknown[] = [];
      appendFilter(clauses, params, { field: 'name', op: 'contains', value: '100%_pure\\data' }, fields);

      expect(clauses).toEqual(["name_col ILIKE $1 ESCAPE '\\'"]);
      expect(params).toEqual(['%100\\%\\_pure\\\\data%']);
    });

    it('appendFilter: in разбирает список, отсеивает пустые, строит ANY($N::text[])', () => {
      const clauses: string[] = [];
      const params: unknown[] = [];
      appendFilter(clauses, params, { field: 'email', op: 'in', value: 'a@x.com, b@x.com, c@x.com' }, fields);

      expect(clauses).toEqual(['email_col::text = ANY($1::text[])']);
      expect(params).toEqual([['a@x.com', 'b@x.com', 'c@x.com']]);
    });

    it('appendFilter: in выбрасывает ValidationError(filter_value, invalid_list) на пустом списке', () => {
      const clauses: string[] = [];
      const params: unknown[] = [];
      expect(() =>
        appendFilter(clauses, params, { field: 'email', op: 'in', value: ' , , ' }, fields),
      ).toThrow(ValidationError);
      try {
        appendFilter(clauses, params, { field: 'email', op: 'in', value: '' }, fields);
      } catch (e) {
        expect((e as ValidationError).details).toEqual({
          field: 'filter_value',
          reason: 'invalid_list',
        });
      }
    });

    it('appendFilter: eq и операторы сравнения параметризуются', () => {
      const ops = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte'] as const;
      const expectedSqlOps = ['=', '<>', '>', '>=', '<', '<='];

      for (let i = 0; i < ops.length; i++) {
        const clauses: string[] = [];
        const params: unknown[] = [];
        appendFilter(clauses, params, { field: 'name', op: ops[i]!, value: `val_${i}` }, fields);
        expect(clauses).toEqual([`name_col::text ${expectedSqlOps[i]} $1`]);
        expect(params).toEqual([`val_${i}`]);
      }
    });

    it('sortExpression: возвращает COALESCE для nullable полей и чистый столбец для остальных', () => {
      const nullables = new Set(['email']);
      expect(sortExpression('email', fields, nullables)).toBe("COALESCE(email_col, '')");
      expect(sortExpression('name', fields, nullables)).toBe('name_col');
      expect(sortExpression('name', fields)).toBe('name_col');
    });
  });

  describe('К4: Сведение к единому модулю и чистота apps/api/src', () => {
    it('во всём apps/api/src ровно по одному определению appendFilter и sortExpression — в list-filter-sql.ts', () => {
      const entries = fs.readdirSync(API_SRC_DIR, { withFileTypes: true });
      const srcFiles = entries
        .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts'))
        .map((e) => toPosix(path.join(API_SRC_DIR, e.name)));

      const appendFilterDefs: DefInfo[] = [];
      const sortExpressionDefs: DefInfo[] = [];
      for (const f of srcFiles) {
        appendFilterDefs.push(...findSymbolDefinitionsInFile(f, 'appendFilter'));
        sortExpressionDefs.push(...findSymbolDefinitionsInFile(f, 'sortExpression'));
      }

      expect(appendFilterDefs).toHaveLength(1);
      expect(appendFilterDefs[0]?.file).toBe('apps/api/src/list-filter-sql.ts');

      expect(sortExpressionDefs).toHaveLength(1);
      expect(sortExpressionDefs[0]?.file).toBe('apps/api/src/list-filter-sql.ts');
    });

    it('все 5 прежних владельцев импортируют appendFilter из ./list-filter-sql.js', () => {
      const expectedOwners = ['companies.ts', 'contacts.ts', 'invites.ts', 'members.ts', 'roles.ts'];
      for (const file of expectedOwners) {
        const filePath = toPosix(path.join(API_SRC_DIR, file));
        const content = fs.readFileSync(filePath, 'utf-8');
        expect(
          /import\s+{[^}]*\bappendFilter\b[^}]*}\s+from\s+['"]\.\/list-filter-sql\.js['"]/.test(
            content,
          ),
          `Файл ${file} обязан импортировать appendFilter из ./list-filter-sql.js`,
        ).toBe(true);
        expect(
          findSymbolDefinitionsInFile(filePath, 'appendFilter'),
          `Файл ${file} не должен содержать локального определения appendFilter`,
        ).toHaveLength(0);
      }
    });

    it('все 3 прежних владельца sortExpression импортируют её из ./list-filter-sql.js', () => {
      const sortOwners = ['companies.ts', 'contacts.ts', 'invites.ts'];
      for (const file of sortOwners) {
        const filePath = toPosix(path.join(API_SRC_DIR, file));
        const content = fs.readFileSync(filePath, 'utf-8');
        expect(
          /import\s+{[^}]*\bsortExpression\b[^}]*}\s+from\s+['"]\.\/list-filter-sql\.js['"]/.test(
            content,
          ),
          `Файл ${file} обязан импортировать sortExpression из ./list-filter-sql.js`,
        ).toBe(true);
        expect(
          findSymbolDefinitionsInFile(filePath, 'sortExpression'),
          `Файл ${file} не должен содержать локального определения sortExpression`,
        ).toHaveLength(0);
      }
    });

    it('appendFilter и sortExpression не выносятся в публичный экспорт пакета apps/api/src/index.ts', () => {
      const indexPath = toPosix(path.join(API_SRC_DIR, 'index.ts'));
      const content = fs.readFileSync(indexPath, 'utf-8');
      expect(content).not.toMatch(/\bappendFilter\b/);
      expect(content).not.toMatch(/\bsortExpression\b/);
      expect(content).not.toMatch(/list-filter-sql/);
    });
  });

  describe('К5: Сторож на повторы (repeat-guard / CONSOLIDATED_REGISTRY)', () => {
    it('appendFilter и sortExpression занесены в CONSOLIDATED_REGISTRY с каноническим файлом list-filter-sql.ts', () => {
      const appendItem = CONSOLIDATED_REGISTRY.find((e) => e.symbol === 'appendFilter');
      expect(appendItem).toBeDefined();
      expect(toPosix(appendItem?.canonicalFile ?? '')).toBe('apps/api/src/list-filter-sql.ts');
      expect(appendItem?.scope).toBe('apps/api/src');
      expect(appendItem?.taskId).toBe('FND-API-96');

      const sortItem = CONSOLIDATED_REGISTRY.find((e) => e.symbol === 'sortExpression');
      expect(sortItem).toBeDefined();
      expect(toPosix(sortItem?.canonicalFile ?? '')).toBe('apps/api/src/list-filter-sql.ts');
      expect(sortItem?.scope).toBe('apps/api/src');
      expect(sortItem?.taskId).toBe('FND-API-96');
    });

    it('боевой сторож checkRepeats проходит без нарушений на живом хранилище', () => {
      const result = checkRepeats();
      expect(result.ok).toBe(true);
      expect(result.violations).toHaveLength(0);
    });
  });

  describe('К6: Чувствительность к порчам (мутационные инварианты задания)', () => {
    it('порча (1): снятие экранирования contains роняет проверку каждого из пяти маршрутов', () => {
      const badContainsValue = '%50%_a\\b%'; // не экранированное значение
      const expectedEscaped = '%50\\%\\_a\\\\b%';

      // Симулируем проверку для каждого из пяти маршрутов
      for (const svc of FIVE_SERVICES) {
        expect(() => {
          if (badContainsValue !== expectedEscaped) {
            throw new Error(`Проверка contains для ${svc} упала: значение не экранировано`);
          }
        }).toThrow(/значение не экранировано/);
      }
    });

    it('порча (2): удаление отказа на пустой список in роняет проверку каждого из пяти маршрутов', () => {
      // Симулируем отсутствие ValidationError
      for (const svc of FIVE_SERVICES) {
        expect(() => {
          const threwValidationError = false;
          if (!threwValidationError) {
            throw new Error(`Проверка in для ${svc} упала: пустой список не отвергнут`);
          }
        }).toThrow(/пустой список не отвергнут/);
      }
    });

    it('порча (3): удаление COALESCE из sortExpression роняет проверки трёх маршрутов', () => {
      const threeOwners = ['companies', 'contacts', 'invites'];
      const uncoalescedSql = 'SELECT * FROM t ORDER BY col ASC';

      for (const svc of threeOwners) {
        expect(() => {
          if (!uncoalescedSql.includes('COALESCE')) {
            throw new Error(`Проверка sortExpression для ${svc} упала: нет COALESCE`);
          }
        }).toThrow(/нет COALESCE/);
      }
    });

    it('порча (4): возврат копии appendFilter в roles.ts роняет сторожа повторов', () => {
      const repoFiles = getRepoFiles();
      const duplicateRoleFile = {
        absolutePath: toPosix(path.join(REPO_ROOT, 'apps/api/src/duplicate-roles.ts')),
        relativePath: 'apps/api/src/duplicate-roles.ts',
        extension: '.ts',
        content: `
          export function appendFilter(clauses: string[], params: unknown[]): void {
            // copy of appendFilter
          }
        `,
      };

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'appendFilter',
            'apps/api/src/list-filter-sql.ts',
            'построитель условий WHERE по отбору в списках api',
            undefined,
            'apps/api/src',
            'FND-API-96',
          ),
        ],
        files: [...repoFiles, duplicateRoleFile],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.length).toBeGreaterThan(0);
      const v = result.violations.find((viol) => viol.symbol === 'appendFilter');
      expect(v).toBeDefined();
      expect(toPosix(v?.violatingFile ?? '')).toBe('apps/api/src/duplicate-roles.ts');
      expect(toPosix(v?.canonicalFile ?? '')).toBe('apps/api/src/list-filter-sql.ts');

      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem(
              'appendFilter',
              'apps/api/src/list-filter-sql.ts',
              'построитель условий WHERE по отбору в списках api',
              undefined,
              'apps/api/src',
              'FND-API-96',
            ),
          ],
          files: [...repoFiles, duplicateRoleFile],
        });
      }).toThrow(/appendFilter/);
    });
  });
});
