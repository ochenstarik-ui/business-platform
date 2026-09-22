/**
 * FND-API-92 — восемь копий timestamp(value): свести к одной.
 *
 * Критерии:
 * - К1. Во всём apps/api/src ровно одно определение timestamp — в iso-timestamp.ts.
 * - К2. timestamp занесён в реестр сторожа на повторы (tests/repeat-guard.ts,
 *   CONSOLIDATED_REGISTRY) с домом apps/api/src/iso-timestamp.ts и областью apps/api/src.
 * - К3. Поведение: Date и строка с поясом дают один и тот же ISO; строка без пояса разбирается
 *   как сейчас; неразборчивая строка — RangeError.
 * - К4. Хотя бы два потребителя (например, список ролей и список участников) отдают время в ISO
 *   при строке из базы — проверка через их публичные функции с поддельным клиентом базы.
 * - Весь прогон зелёный, eslint по всему хранилищу чистый.
 *
 * Правило 5: Единая нормализация путей к POSIX-формату одним местом на файл.
 * Правило 6: Соблюдение бюджета vitest (< 20 сек).
 */

import { describe, it, expect, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

import { assertUlid, permission } from '@krona/core';

import { timestamp } from '../src/iso-timestamp.js';
import { RolesService } from '../src/roles.js';
import { MembersService } from '../src/members.js';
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

interface DefInfo {
  file: string;
  line: number;
  snippet: string;
}

function findTimestampDefinitionsInFile(filePath: string): DefInfo[] {
  const content = fs.readFileSync(filePath, 'utf-8');
  const posixPath = toPosix(filePath);
  const relPath = toPosix(path.relative(REPO_ROOT, posixPath));
  const results: DefInfo[] = [];

  if (!content.includes('timestamp')) {
    return results;
  }

  const sf = ts.createSourceFile(relPath, content, ts.ScriptTarget.Latest, true);

  const visit = (node: ts.Node): void => {
    // 1. function timestamp(...) / export function timestamp(...)
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'timestamp') {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({
        file: relPath,
        line,
        snippet: node.getText(sf).slice(0, 100),
      });
    }
    // 2. const timestamp = ... / let timestamp = ... (только на уровне модуля или если значение — функция)
    else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'timestamp'
    ) {
      const stmt = node.parent?.parent;
      const isTopLevel = stmt?.parent && (ts.isSourceFile(stmt.parent) || ts.isModuleBlock(stmt.parent));
      const isFnInit = node.initializer && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer));
      if (isTopLevel || isFnInit) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        results.push({
          file: relPath,
          line,
          snippet: node.getText(sf).slice(0, 100),
        });
      }
    }
    // 3. class timestamp
    else if (ts.isClassDeclaration(node) && node.name?.text === 'timestamp') {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({
        file: relPath,
        line,
        snippet: node.getText(sf).slice(0, 100),
      });
    }
    // 4. export { ... as timestamp }
    else if (ts.isExportSpecifier(node)) {
      if (node.name.text === 'timestamp' && node.propertyName && node.propertyName.text !== 'timestamp') {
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

describe('FND-API-92 — восемь копий timestamp(value): свести к одной', () => {
  const EIGHT_FORMER_OWNERS = [
    'companies.ts',
    'contacts.ts',
    'dashboard.ts',
    'entity-records.ts',
    'invites.ts',
    'members.ts',
    'orders.ts',
    'roles.ts',
  ];

  describe('К1: Единое определение timestamp в apps/api/src/iso-timestamp.ts', () => {
    it('во всём apps/api/src ровно одно определение timestamp — в iso-timestamp.ts', () => {
      const entries = fs.readdirSync(API_SRC_DIR, { withFileTypes: true });
      const srcFiles = entries
        .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts'))
        .map((e) => toPosix(path.join(API_SRC_DIR, e.name)));

      const allDefinitions: DefInfo[] = [];
      for (const f of srcFiles) {
        const defs = findTimestampDefinitionsInFile(f);
        allDefinitions.push(...defs);
      }

      expect(allDefinitions).toHaveLength(1);
      expect(allDefinitions[0]?.file).toBe('apps/api/src/iso-timestamp.ts');
    });

    it('ни один из 8 прежних владельцев не содержит собственного определения timestamp', () => {
      for (const file of EIGHT_FORMER_OWNERS) {
        const filePath = toPosix(path.join(API_SRC_DIR, file));
        expect(fs.existsSync(filePath), `Файл ${file} обязан существовать`).toBe(true);

        const defs = findTimestampDefinitionsInFile(filePath);
        expect(
          defs,
          `Файл ${file} не должен содержать локального определения timestamp: ${JSON.stringify(defs)}`,
        ).toHaveLength(0);
      }
    });

    it('все 8 прежних владельцев импортируют timestamp из единого модуля ./iso-timestamp.js', () => {
      for (const file of EIGHT_FORMER_OWNERS) {
        const filePath = toPosix(path.join(API_SRC_DIR, file));
        const content = fs.readFileSync(filePath, 'utf-8');

        const hasImport =
          /import\s+{[^}]*\btimestamp\b[^}]*}\s+from\s+['"]\.\/iso-timestamp\.js['"]/.test(
            content,
          );
        expect(
          hasImport,
          `Файл ${file} обязан импортировать timestamp из ./iso-timestamp.js`,
        ).toBe(true);
      }
    });

    it('модуль iso-timestamp.ts экспортирует функцию timestamp', () => {
      expect(typeof timestamp).toBe('function');
      const isoPath = toPosix(path.join(API_SRC_DIR, 'iso-timestamp.ts'));
      const content = fs.readFileSync(isoPath, 'utf-8');
      expect(content).toMatch(/export\s+function\s+timestamp\s*\(/);
    });

    it('timestamp не выносится в публичный вход пакета apps/api/src/index.ts', () => {
      const indexPath = toPosix(path.join(API_SRC_DIR, 'index.ts'));
      const content = fs.readFileSync(indexPath, 'utf-8');
      expect(content).not.toMatch(/\btimestamp\b/);
      expect(content).not.toMatch(/iso-timestamp/);
    });
  });

  describe('К2: Сторож на повторы (tests/repeat-guard.ts, CONSOLIDATED_REGISTRY)', () => {
    it('timestamp занесён в CONSOLIDATED_REGISTRY с каноническим домом apps/api/src/iso-timestamp.ts и scope apps/api/src', () => {
      const item = CONSOLIDATED_REGISTRY.find((entry) => entry.symbol === 'timestamp');
      expect(item).toBeDefined();
      expect(toPosix(item?.canonicalFile ?? '')).toBe('apps/api/src/iso-timestamp.ts');
      expect(item?.scope).toBe('apps/api/src');
    });

    it('боевой сторож повторов checkRepeats для timestamp проходит без нарушений на живом хранилище', () => {
      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'timestamp',
            'apps/api/src/iso-timestamp.ts',
            'преобразование даты в ISO-строку',
            undefined,
            'apps/api/src',
          ),
        ],
      });

      expect(result.ok).toBe(true);
      expect(result.violations).toHaveLength(0);
      expect(result.problems).toHaveLength(0);
    });

    it('мутация: повторное определение timestamp в apps/api/src ловится сторожем и роняет проверку', () => {
      const repoFiles = getRepoFiles();
      const duplicate = {
        absolutePath: toPosix(path.join(REPO_ROOT, 'apps/api/src/duplicate-helper.ts')),
        relativePath: 'apps/api/src/duplicate-helper.ts',
        extension: '.ts',
        content:
          'export function timestamp(val: any): string { return String(val); }\n',
      };

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'timestamp',
            'apps/api/src/iso-timestamp.ts',
            'преобразование даты в ISO-строку',
            undefined,
            'apps/api/src',
          ),
        ],
        files: [...repoFiles, duplicate],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.length).toBeGreaterThan(0);
      const v = result.violations.find((viol) => viol.symbol === 'timestamp');
      expect(v).toBeDefined();
      expect(toPosix(v?.violatingFile ?? '')).toBe('apps/api/src/duplicate-helper.ts');
      expect(toPosix(v?.canonicalFile ?? '')).toBe('apps/api/src/iso-timestamp.ts');

      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem(
              'timestamp',
              'apps/api/src/iso-timestamp.ts',
              'преобразование даты в ISO-строку',
              undefined,
              'apps/api/src',
            ),
          ],
          files: [...repoFiles, duplicate],
        });
      }).toThrow(/timestamp/);
    });

    it('изоляция scope: определение timestamp вне apps/api/src не считается нарушением scoped-сторожа', () => {
      const repoFiles = getRepoFiles();
      const foreignFile = {
        absolutePath: toPosix(path.join(REPO_ROOT, 'packages/core/src/other-timestamp.ts')),
        relativePath: 'packages/core/src/other-timestamp.ts',
        extension: '.ts',
        content:
          'export function timestamp(val: any): string { return String(val); }\n',
      };

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'timestamp',
            'apps/api/src/iso-timestamp.ts',
            'преобразование даты в ISO-строку',
            undefined,
            'apps/api/src',
          ),
        ],
        files: [...repoFiles, foreignFile],
      });

      expect(result.ok).toBe(true);
      expect(result.violations).toHaveLength(0);
    });
  });

  describe('К3: Поведение функции timestamp', () => {
    it('Date возвращает корректную строку ISO-8601 в UTC', () => {
      const date = new Date('2026-09-22T09:00:00.000Z');
      expect(timestamp(date)).toBe('2026-09-22T09:00:00.000Z');
    });

    it('Date и строка с часовым поясом дают один и тот же ISO', () => {
      const tzString = '2026-09-22T12:00:00+03:00';
      const dateObj = new Date(tzString);

      const fromString = timestamp(tzString);
      const fromDate = timestamp(dateObj);

      expect(fromString).toBe('2026-09-22T09:00:00.000Z');
      expect(fromDate).toBe('2026-09-22T09:00:00.000Z');
      expect(fromString).toBe(fromDate);
    });

    it('корректно обрабатывает отрицательные часовые пояса', () => {
      const tzString = '2026-09-22T04:00:00-05:00';
      const dateObj = new Date(tzString);

      expect(timestamp(tzString)).toBe('2026-09-22T09:00:00.000Z');
      expect(timestamp(dateObj)).toBe('2026-09-22T09:00:00.000Z');
    });

    it('строка без часового пояса разбирается как сейчас (new Date(value).toISOString())', () => {
      const noTzString = '2026-09-22T09:00:00';
      const expected = new Date(noTzString).toISOString();
      expect(timestamp(noTzString)).toBe(expected);

      const dbStyleString = '2026-09-01 10:00:00';
      const expectedDb = new Date(dbStyleString).toISOString();
      expect(timestamp(dbStyleString)).toBe(expectedDb);
    });

    it('неразборчивая строка бросает RangeError (из toISOString)', () => {
      expect(() => timestamp('not-a-valid-date')).toThrow(RangeError);
      expect(() => timestamp('invalid-timestamp-value')).toThrow(RangeError);
      expect(() => timestamp('2026-99-99T99:99:99Z')).toThrow(RangeError);
      expect(() => timestamp('')).toThrow(RangeError);
      expect(() => timestamp('foo-bar')).toThrow(RangeError);
    });
  });

  describe('К4: Потребители отдают время в ISO при строке из базы с поддельным клиентом', () => {
    const tenantId = assertUlid('01J00000000000000000000000');
    const actorUserId = assertUlid('01J00000000000000000000001');
    const cursorSecret = 'timestamp-test-cursor-secret-at-least-32-bytes!!';

    const testContext: RequestContext = {
      tenantId,
      userId: actorUserId,
      roles: ['owner'],
      permissions: [permission('members:read'), permission('members:write')],
      locale: 'en-US',
      requestId: '01J00000000000000000000002',
    };

    it('потребитель 1: RolesService.list отдаёт created_at в ISO при строке из базы данных', async () => {
      const roleId = assertUlid('01J00000000000000000000050');
      const dbRowTimeString = '2026-09-01 10:00:00+00';

      const mockQuery = vi.fn(async (sql: string) => {
        if (sql.includes('FROM roles r')) {
          return {
            rows: [
              {
                id: roleId,
                name: 'manager',
                permissions: ['contacts:read'],
                created_at: dbRowTimeString,
                members_count: 0,
                invites_count: 0,
              },
            ],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 0 };
      });

      const client: TransactionClient = { query: mockQuery, release: vi.fn() };
      const transaction = new ApplicationTransaction({ connect: vi.fn(async () => client) });
      const rolesService = new RolesService(transaction, cursorSecret, () => roleId);

      const page = await runWithRequestContext(testContext, () =>
        rolesService.list({ limit: 10, sort: { field: 'name', direction: 'asc' } }),
      );

      expect(page.items).toHaveLength(1);
      expect(page.items[0]?.created_at).toBe('2026-09-01T10:00:00.000Z');
      expect(page.items[0]?.name).toBe('manager');
    });

    it('потребитель 2: MembersService.list отдаёт joined_at в ISO при строке из базы данных', async () => {
      const memberId = assertUlid('01J00000000000000000000060');
      const roleId = assertUlid('01J00000000000000000000050');
      const dbJoinedAtString = '2026-09-01 10:00:00+00';

      const mockQuery = vi.fn(async (sql: string) => {
        if (sql.includes('SELECT') && sql.includes('FROM users u')) {
          return {
            rows: [
              {
                id: memberId,
                email: 'test@example.com',
                role: 'admin',
                role_id: roleId,
                joined_at: dbJoinedAtString,
                user_created_at: dbJoinedAtString,
              },
            ],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 0 };
      });

      const client: TransactionClient = { query: mockQuery, release: vi.fn() };
      const transaction = new ApplicationTransaction({ connect: vi.fn(async () => client) });
      const membersService = new MembersService(transaction, cursorSecret);

      const result = await runWithRequestContext(testContext, () =>
        membersService.list({ limit: 10, sort: { field: 'id', direction: 'asc' } }),
      );

      expect(result.items).toHaveLength(1);
      expect(result.items[0]?.joined_at).toBe('2026-09-01T10:00:00.000Z');
      expect(result.items[0]?.email).toBe('test@example.com');
    });
  });
});
