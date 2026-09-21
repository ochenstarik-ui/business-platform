import { describe, it, expect, vi } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import {
  ValidationError,
  ConflictError,
  permission,
  assertUlid,
} from '@krona/core';

import {
  positiveLimit,
  DEFAULT_LIMIT,
  MAX_LIMIT,
  parsePagination,
  isUniqueViolation,
  parseCompanyListOptions,
  parseContactListOptions,
  parseDashboardQuery,
  parseEntityRecordListOptions,
  parseHistoryListOptions,
  parseInviteListOptions,
  parseMemberListOptions,
  parseOrderListOptions,
  parseRoleListOptions,
  CompaniesService,
  ContactsService,
  EntityTypesService,
  InvitesService,
  OrdersService,
  RolesService,
  ApplicationTransaction,
  runWithRequestContext,
  type RequestContext,
  type TransactionClient,
  SlugTakenError,
} from '../src/index.js';

// Rule 5: Normalize all filesystem paths for cross-platform Windows / Linux compatibility
function normalizePath(p: string): string {
  return p.replace(/\\/g, '/');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const API_SRC_DIR = normalizePath(path.resolve(__dirname, '../src'));

function getAllSrcTsFiles(dir: string = API_SRC_DIR): string[] {
  const result: string[] = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = normalizePath(path.join(dir, entry.name));
    if (entry.isDirectory()) {
      result.push(...getAllSrcTsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) {
      result.push(fullPath);
    }
  }
  return result;
}

interface FunctionFinding {
  readonly file: string;
  readonly name: string;
  readonly line: number;
}

/**
 * Detects definitions of page limit constraint functions by their structural AST logic,
 * not merely by function identifier name.
 */
function findLimitDefinitions(sourceCode: string, filePath: string): FunctionFinding[] {
  const findings: FunctionFinding[] = [];
  const normalizedFile = normalizePath(filePath);
  const sourceFile = ts.createSourceFile(
    normalizedFile,
    sourceCode,
    ts.ScriptTarget.Latest,
    true,
  );

  function checkFunction(node: ts.Node, name: string): void {
    const text = node.getText(sourceFile);
    if (ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) return;

    const isDirectLimitFunction =
      /invalid_limit/i.test(text) &&
      /\b(?:Math\.floor|parseInt|Number|typeof)\b/.test(text) &&
      !/\boffset\b/i.test(text) &&
      !text.startsWith('import ') &&
      !text.startsWith('export {');

    if (isDirectLimitFunction) {
      const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
      findings.push({
        file: normalizedFile,
        name: name || '<anonymous>',
        line: line + 1,
      });
    }
  }

  function walk(node: ts.Node): void {
    if (ts.isFunctionDeclaration(node)) {
      const name = node.name ? node.name.text : '';
      checkFunction(node, name);
    } else if (ts.isVariableDeclaration(node) && node.initializer) {
      if (
        ts.isArrowFunction(node.initializer) ||
        ts.isFunctionExpression(node.initializer)
      ) {
        const name = ts.isIdentifier(node.name) ? node.name.text : '';
        checkFunction(node.initializer, name);
      }
    }
    ts.forEachChild(node, walk);
  }

  walk(sourceFile);
  return findings;
}

/**
 * Detects general definitions of unique violation recognition functions by structural logic
 * (checking error code '23505' or uniqueness error classification without constraint narrowing).
 */
function findUniqueViolationDefinitions(sourceCode: string, filePath: string): FunctionFinding[] {
  const findings: FunctionFinding[] = [];
  const normalizedFile = normalizePath(filePath);
  const sourceFile = ts.createSourceFile(
    normalizedFile,
    sourceCode,
    ts.ScriptTarget.Latest,
    true,
  );

  function checkFunction(node: ts.Node, name: string): void {
    const text = node.getText(sourceFile);
    if (ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) return;

    const hasGeneralUniqueCheckLogic =
      /'23505'|"23505"/.test(text) &&
      /\b(?:error|err)\b/i.test(text) &&
      /\b(?:code)\b/.test(text) &&
      /\breturn\b/.test(text) &&
      !/\bconstraint\b/i.test(text) &&
      !text.startsWith('import ') &&
      !text.startsWith('export {');

    if (hasGeneralUniqueCheckLogic) {
      const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
      findings.push({
        file: normalizedFile,
        name: name || '<anonymous>',
        line: line + 1,
      });
    }
  }

  function walk(node: ts.Node): void {
    if (ts.isFunctionDeclaration(node)) {
      const name = node.name ? node.name.text : '';
      checkFunction(node, name);
    } else if (ts.isVariableDeclaration(node) && node.initializer) {
      if (
        ts.isArrowFunction(node.initializer) ||
        ts.isFunctionExpression(node.initializer)
      ) {
        const name = ts.isIdentifier(node.name) ? node.name.text : '';
        checkFunction(node.initializer, name);
      }
    }
    ts.forEachChild(node, walk);
  }

  walk(sourceFile);
  return findings;
}

// Helpers for testing services under request context
const tenantId = assertUlid('01J00000000000000000000000');
const userId = assertUlid('01J00000000000000000000001');
const cursorSecret = '01234567890123456789012345678901';
const newId = assertUlid('01J00000000000000000000002');
const customerId = assertUlid('01J00000000000000000000003');
const warehouseId = assertUlid('01J00000000000000000000004');
const variantId = assertUlid('01J00000000000000000000005');
const roleId = assertUlid('01J00000000000000000000009');

function mockContext(permStrings: string[] = []): RequestContext {
  return {
    tenantId,
    userId,
    userRole: 'owner',
    roles: ['owner'],
    permissions: permStrings.map((p) => permission(p)),
    locale: 'en-US',
    requestId: '01J00000000000000000000002',
    traceId: 'trace-fnd-api-80',
  };
}

function mockHarness(queryFn: (sql: string, params?: readonly unknown[]) => Promise<unknown>) {
  const client: TransactionClient = {
    query: vi.fn((sql: string, params?: readonly unknown[]) => queryFn(sql, params)),
    release: vi.fn(),
  };
  const transaction = new ApplicationTransaction({
    connect: vi.fn(async () => client),
  });
  return { transaction, client };
}

describe('FND-API-80: Единые реализации positiveLimit и isUniqueViolation', () => {
  // ===========================================================================
  // К1. Копий не осталось
  // ===========================================================================
  describe('К1: Копий не осталось в apps/api/src', () => {
    it('в пакете apps/api/src есть ровно одно определение функции ограничения страницы', () => {
      const allFiles = getAllSrcTsFiles();
      const allFindings: FunctionFinding[] = [];

      for (const file of allFiles) {
        const content = fs.readFileSync(file, 'utf-8');
        const findings = findLimitDefinitions(content, file);
        allFindings.push(...findings);
      }

      expect(
        allFindings.length,
        `Ожидалось ровно 1 определение функции ограничения страницы, найдено ${allFindings.length}: ${JSON.stringify(allFindings, null, 2)}`,
      ).toBe(1);

      expect(allFindings[0]?.file.endsWith('/pagination.ts')).toBe(true);
    });

    it('в пакете apps/api/src есть ровно одно общее определение функции опознания ошибки уникальности', () => {
      const allFiles = getAllSrcTsFiles();
      const allFindings: FunctionFinding[] = [];

      for (const file of allFiles) {
        const content = fs.readFileSync(file, 'utf-8');
        const findings = findUniqueViolationDefinitions(content, file);
        allFindings.push(...findings);
      }

      expect(
        allFindings.length,
        `Ожидалось ровно 1 общее определение функции опознания ошибки уникальности, найдено ${allFindings.length}: ${JSON.stringify(allFindings, null, 2)}`,
      ).toBe(1);

      expect(allFindings[0]?.file.endsWith('/db-errors.ts')).toBe(true);
    });

    it('ни один из 9 маршрутов не содержит локальной копии positiveLimit или isUniqueViolation', () => {
      const routeFiles = [
        'companies.ts',
        'contacts.ts',
        'dashboard.ts',
        'entity-records.ts',
        'history.ts',
        'invites.ts',
        'members.ts',
        'orders.ts',
        'roles.ts',
      ];

      for (const routeName of routeFiles) {
        const filePath = normalizePath(path.join(API_SRC_DIR, routeName));
        const content = fs.readFileSync(filePath, 'utf-8');

        expect(
          /function\s+positiveLimit\b/.test(content),
          `В ${routeName} найдена локальная копия function positiveLimit`,
        ).toBe(false);

        expect(
          /function\s+isUniqueViolation\b/.test(content),
          `В ${routeName} найдена локальная копия function isUniqueViolation`,
        ).toBe(false);

        expect(
          /import\s+{[^}]*positiveLimit[^}]*}\s+from\s+['"]\.\/pagination(?:\.js)?['"]/.test(content),
          `В ${routeName} отсутствует импорт positiveLimit из pagination`,
        ).toBe(true);
      }
    });

    it('сторож порчи (а): заведение второй копии ограничения страницы роняет проверку', () => {
      const fakeDuplicateFile = `
        function customPageLimit(val: unknown, f = 'limit'): number {
          if (!val) return 50;
          const n = Number(val);
          if (!Number.isInteger(n) || n <= 0 || n > 200) {
            throw new ValidationError(f, 'invalid_limit');
          }
          return n;
        }
      `;
      const detected = findLimitDefinitions(fakeDuplicateFile, '/virtual/duplicate.ts');
      expect(detected.length).toBeGreaterThan(0);
      expect(detected[0]?.name).toBe('customPageLimit');
    });
  });

  // ===========================================================================
  // К2. Поведение одинаково во всех маршрутах
  // ===========================================================================
  describe('К2: Поведение одинаково во всех маршрутах', () => {
    const emptyValues = [undefined, null, ''];
    const invalidValues = [
      { raw: 0, str: '0', desc: 'ноль' },
      { raw: -1, str: '-1', desc: 'отрицательное -1' },
      { raw: -10, str: '-10', desc: 'отрицательное -10' },
      { raw: 1.5, str: '1.5', desc: 'дробное 1.5' },
      { raw: 10.25, str: '10.25', desc: 'дробное 10.25' },
      { raw: 201, str: '201', desc: 'больше предела 201' },
      { raw: 999999, str: '999999', desc: 'больше предела 999999' },
      { raw: 'abc', str: 'abc', desc: 'не число abc' },
      { raw: 'true', str: 'true', desc: 'не число true' },
      { raw: NaN, str: 'NaN', desc: 'не число NaN' },
    ];

    describe('Общее средство positiveLimit отвечает единообразно', () => {
      it('для пустых значений возвращает defaultLimit (50 по умолчанию)', () => {
        for (const val of emptyValues) {
          expect(positiveLimit(val)).toBe(DEFAULT_LIMIT);
          expect(positiveLimit(val)).toBe(50);
        }
      });

      it('учитывает options.defaultLimit при пустом значении', () => {
        expect(positiveLimit(undefined, 'limit', { defaultLimit: 25 })).toBe(25);
        expect(positiveLimit('', 'limit', { defaultLimit: 100 })).toBe(100);
      });

      it('для допустимых положительных целых возвращает число', () => {
        expect(positiveLimit(1)).toBe(1);
        expect(positiveLimit('1')).toBe(1);
        expect(positiveLimit(50)).toBe(50);
        expect(positiveLimit('50')).toBe(50);
        expect(positiveLimit(200)).toBe(200);
        expect(positiveLimit('200')).toBe(MAX_LIMIT);
      });

      it('для спорных негодных значений (ноль, минус, дробь, превышение, не число) бросает ValidationError с reason=invalid_limit', () => {
        for (const { raw, str, desc } of invalidValues) {
          expect(
            () => positiveLimit(raw),
            `positiveLimit(${desc}) должен бросить ValidationError`,
          ).toThrowError(ValidationError);

          expect(
            () => positiveLimit(str),
            `positiveLimit("${str}" - ${desc}) должен бросить ValidationError`,
          ).toThrowError(ValidationError);

          try {
            positiveLimit(raw, 'custom_field');
            expect.fail(`Должна быть ошибка для ${desc}`);
          } catch (err) {
            expect(err).toBeInstanceOf(ValidationError);
            expect((err as ValidationError).details).toEqual({
              field: 'custom_field',
              reason: 'invalid_limit',
            });
          }
        }
      });
    });

    describe('Все 9 маршрутов ведут себя одинаково для спорных значений', () => {
      const standardParsers: Array<{
        name: string;
        parse: (q: URLSearchParams) => { limit: number };
      }> = [
        { name: 'companies', parse: (q: URLSearchParams) => parseCompanyListOptions(q) },
        { name: 'contacts', parse: (q: URLSearchParams) => parseContactListOptions(q) },
        {
          name: 'entity-records',
          parse: (q: URLSearchParams) => {
            q.set('entity_type_id', '00000000-0000-0000-0000-000000000001');
            return parseEntityRecordListOptions(q);
          },
        },
        { name: 'history', parse: (q: URLSearchParams) => parseHistoryListOptions(q) },
        { name: 'invites', parse: (q: URLSearchParams) => parseInviteListOptions(q) },
        { name: 'members', parse: (q: URLSearchParams) => parseMemberListOptions(q) },
        { name: 'orders', parse: (q: URLSearchParams) => parseOrderListOptions(q) },
        { name: 'roles', parse: (q: URLSearchParams) => parseRoleListOptions(q) },
      ];

      for (const { name, parse } of standardParsers) {
        describe(`маршрут ${name}`, () => {
          it('возвращает лимит 50 при отсутствии параметра', () => {
            const res = parse(new URLSearchParams());
            expect(res.limit).toBe(50);
          });

          it('возвращает переданный корректный лимит (1, 50, 200)', () => {
            for (const n of [1, 50, 200]) {
              const res = parse(new URLSearchParams({ limit: String(n) }));
              expect(res.limit).toBe(n);
            }
          });

          it('отклоняет спорные значения (ноль, минус, дробь, превышение, не число) с ошибкой invalid_limit', () => {
            for (const { str, desc } of invalidValues) {
              expect(
                () => parse(new URLSearchParams({ limit: str })),
                `${name}: limit=${str} (${desc}) обязан давать отказ`,
              ).toThrowError(ValidationError);

              try {
                parse(new URLSearchParams({ limit: str }));
              } catch (err) {
                expect((err as ValidationError).details?.field).toBe('limit');
                expect((err as ValidationError).details?.reason).toBe('invalid_limit');
              }
            }
          });
        });
      }

      describe('маршрут dashboard (branch_limit и recent_limit)', () => {
        it('возвращает лимиты 50 по умолчанию при валидном периоде без лимитов', () => {
          const res = parseDashboardQuery(new URLSearchParams({ period: 'week' }));
          expect(res.branchLimit).toBe(50);
          expect(res.recentLimit).toBe(50);
        });

        it('возвращает переданные корректные лимиты (1, 50, 200)', () => {
          for (const n of [1, 50, 200]) {
            const res = parseDashboardQuery(
              new URLSearchParams({ period: 'week', branch_limit: String(n), recent_limit: String(n) }),
            );
            expect(res.branchLimit).toBe(n);
            expect(res.recentLimit).toBe(n);
          }
        });

        it('отклоняет негодный branch_limit с именем поля branch_limit', () => {
          for (const { str, desc } of invalidValues) {
            expect(
              () => parseDashboardQuery(new URLSearchParams({ period: 'week', branch_limit: str })),
              `dashboard branch_limit=${str} (${desc}) обязан давать отказ`,
            ).toThrowError(ValidationError);

            try {
              parseDashboardQuery(new URLSearchParams({ period: 'week', branch_limit: str }));
            } catch (err) {
              expect((err as ValidationError).details?.field).toBe('branch_limit');
              expect((err as ValidationError).details?.reason).toBe('invalid_limit');
            }
          }
        });

        it('отклоняет негодный recent_limit с именем поля recent_limit', () => {
          for (const { str, desc } of invalidValues) {
            expect(
              () => parseDashboardQuery(new URLSearchParams({ period: 'week', recent_limit: str })),
              `dashboard recent_limit=${str} (${desc}) обязан давать отказ`,
            ).toThrowError(ValidationError);

            try {
              parseDashboardQuery(new URLSearchParams({ period: 'week', recent_limit: str }));
            } catch (err) {
              expect((err as ValidationError).details?.field).toBe('recent_limit');
              expect((err as ValidationError).details?.reason).toBe('invalid_limit');
            }
          }
        });
      });
    });

    it('сторож порчи (б): изменение пределов роняет тест поведения', () => {
      expect(MAX_LIMIT).toBe(200);
      expect(positiveLimit(200)).toBe(200);
      expect(() => positiveLimit(201)).toThrowError(ValidationError);
    });
  });

  // ===========================================================================
  // К3. Сироты нет
  // ===========================================================================
  describe('К3: Сироты нет', () => {
    it('файл pagination.ts существует и не является сиротой (активно импортируется в пакете)', () => {
      const paginationFile = normalizePath(path.join(API_SRC_DIR, 'pagination.ts'));
      expect(fs.existsSync(paginationFile)).toBe(true);

      const allFiles = getAllSrcTsFiles().filter((f) => !f.endsWith('/pagination.ts'));
      const importingFiles: string[] = [];

      for (const file of allFiles) {
        const content = fs.readFileSync(file, 'utf-8');
        if (/from\s+['"](?:\.\/|\.\.\/)pagination(?:\.js)?['"]/.test(content)) {
          importingFiles.push(path.basename(file));
        }
      }

      expect(importingFiles.length).toBeGreaterThanOrEqual(10);
      expect(importingFiles).toContain('companies.ts');
      expect(importingFiles).toContain('contacts.ts');
      expect(importingFiles).toContain('dashboard.ts');
      expect(importingFiles).toContain('entity-records.ts');
      expect(importingFiles).toContain('history.ts');
      expect(importingFiles).toContain('invites.ts');
      expect(importingFiles).toContain('members.ts');
      expect(importingFiles).toContain('orders.ts');
      expect(importingFiles).toContain('roles.ts');
      expect(importingFiles).toContain('index.ts');
    });

    it('все файлы в apps/api/src, относящиеся к пагинации или лимитам, активно используются', () => {
      const allFiles = getAllSrcTsFiles();
      const paginationRelated = allFiles.filter((f) => {
        const base = path.basename(f).toLowerCase();
        return base.includes('pagination') || base.includes('paging') || base.includes('limit');
      });

      for (const pFile of paginationRelated) {
        const pBase = path.basename(pFile).replace(/\.ts$/, '');
        const otherFiles = allFiles.filter((f) => f !== pFile);
        const hasImporter = otherFiles.some((f) => {
          const content = fs.readFileSync(f, 'utf-8');
          return new RegExp(`from\\s+['"](?:\\./|\\.\\./)${pBase}(?:\\.js)?['"]`).test(content);
        });
        expect(
          hasImporter,
          `Файл ${path.basename(pFile)} является сиротой (нет импортов в других файлах src)`,
        ).toBe(true);
      }
    });

    it('существующая функция parsePagination также сохранена и работоспособна', () => {
      const res = parsePagination(new URLSearchParams('limit=25&offset=10'));
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.value).toEqual({ limit: 25, offset: 10 });
      }
    });
  });

  // ===========================================================================
  // К4. Ошибка уникальности опознаётся одинаково
  // ===========================================================================
  describe('К4: Ошибка уникальности опознаётся одинаково во всех маршрутах', () => {
    const pgUniqueError = Object.assign(new Error('duplicate key value violates unique constraint'), {
      code: '23505',
    });
    const pgForeignKeyError = Object.assign(new Error('foreign key constraint violation'), {
      code: '23503',
    });
    const pgGenericError = new Error('database connection timeout');

    it('isUniqueViolation безошибочно опознает код 23505 и отвергает другие коды/ошибки', () => {
      expect(isUniqueViolation(pgUniqueError)).toBe(true);
      expect(isUniqueViolation({ code: '23505' })).toBe(true);
      expect(isUniqueViolation({ code: '23505', message: 'anything' })).toBe(true);

      expect(isUniqueViolation(pgForeignKeyError)).toBe(false);
      expect(isUniqueViolation(pgGenericError)).toBe(false);
      expect(isUniqueViolation({ code: '42P01' })).toBe(false);
      expect(isUniqueViolation(null)).toBe(false);
      expect(isUniqueViolation(undefined)).toBe(false);
      expect(isUniqueViolation('23505')).toBe(false);
      expect(isUniqueViolation({})).toBe(false);
    });

    it('RolesService переводит 23505 в ConflictError', async () => {
      const { transaction } = mockHarness(async (sql) => {
        if (/INSERT/i.test(sql)) throw pgUniqueError;
        return { rows: [], rowCount: 0 };
      });
      const roles = new RolesService(transaction, cursorSecret, () => newId);
      await expect(
        runWithRequestContext(mockContext(['members:read', 'members:write']), () =>
          roles.create({ name: 'admin', permissions: [] }),
        ),
      ).rejects.toBeInstanceOf(ConflictError);
    });

    it('CompaniesService переводит 23505 в ConflictError', async () => {
      const { transaction } = mockHarness(async (sql) => {
        if (/INSERT/i.test(sql)) throw pgUniqueError;
        return { rows: [], rowCount: 0 };
      });
      const companies = new CompaniesService(transaction, cursorSecret, () => newId);
      await expect(
        runWithRequestContext(mockContext(['contacts:write']), () =>
          companies.create({ name: 'Acme Corp' }),
        ),
      ).rejects.toBeInstanceOf(ConflictError);
    });

    it('ContactsService переводит 23505 в ConflictError', async () => {
      const { transaction } = mockHarness(async (sql) => {
        if (/INSERT/i.test(sql)) throw pgUniqueError;
        return { rows: [], rowCount: 0 };
      });
      const contacts = new ContactsService(transaction, cursorSecret, () => newId);
      await expect(
        runWithRequestContext(mockContext(['contacts:write']), () =>
          contacts.create({ first_name: 'John', last_name: 'Doe' }),
        ),
      ).rejects.toBeInstanceOf(ConflictError);
    });

    it('InvitesService переводит 23505 в ConflictError', async () => {
      const { transaction } = mockHarness(async (sql) => {
        if (sql.includes('FROM roles')) return { rows: [{ id: roleId, name: 'member' }], rowCount: 1 };
        if (sql.includes('FROM invites') && sql.includes('SELECT')) return { rows: [], rowCount: 0 };
        if (/INSERT/i.test(sql)) throw pgUniqueError;
        return { rows: [], rowCount: 0 };
      });
      const invites = new InvitesService(transaction, cursorSecret, () => newId);
      await expect(
        runWithRequestContext(mockContext(['invites:write']), () =>
          invites.issue({ email: 'test@krona.local', role: 'member', role_id: roleId }),
        ),
      ).rejects.toBeInstanceOf(ConflictError);
    });

    it('OrdersService переводит 23505 в ConflictError', async () => {
      const { transaction } = mockHarness(async (sql) => {
        if (sql.includes('SELECT id FROM contacts')) return { rows: [{ id: customerId }], rowCount: 1 };
        if (sql.includes('SELECT id FROM warehouses')) return { rows: [{ id: warehouseId }], rowCount: 1 };
        if (/INSERT/i.test(sql)) throw pgUniqueError;
        return { rows: [], rowCount: 0 };
      });
      const orders = new OrdersService(transaction, cursorSecret, () => newId);
      await expect(
        runWithRequestContext(mockContext(['orders:write']), () =>
          orders.create({
            customer_type: 'contact',
            customer_id: customerId,
            warehouse_id: warehouseId,
            order_number: 'ORD-001',
            tax_mode: 'exclusive',
            rounding_mode: 'half_up',
            items: [
              {
                product_variant_id: variantId,
                name_snapshot: 'Test item',
                sku_snapshot: 'SKU-1',
                quantity: 1,
                unit_price: { amount_minor: '1000', currency_code: 'RUB' },
                tax_rate: { numerator: '20', denominator: '100' },
              },
            ],
          }),
        ),
      ).rejects.toBeInstanceOf(ConflictError);
    });

    it('EntityTypesService переводит 23505 в SlugTakenError', async () => {
      const { transaction } = mockHarness(async (sql) => {
        if (/INSERT/i.test(sql)) throw pgUniqueError;
        return { rows: [], rowCount: 0 };
      });
      const entityTypes = new EntityTypesService(transaction);
      await expect(
        runWithRequestContext(mockContext(['entity_types:write']), () =>
          entityTypes.create({ name: 'Custom', slug: 'custom' }),
        ),
      ).rejects.toBeInstanceOf(SlugTakenError);
    });

    it('ни один сервис не глотает и не превращает в ConflictError другие ошибки базы (23503, connection error)', async () => {
      const { transaction } = mockHarness(async (sql) => {
        if (/INSERT/i.test(sql)) throw pgForeignKeyError;
        return { rows: [], rowCount: 0 };
      });
      const companies = new CompaniesService(transaction, cursorSecret, () => newId);

      try {
        await runWithRequestContext(mockContext(['contacts:write']), () =>
          companies.create({ name: 'Acme Corp' }),
        );
        expect.fail('Должна была выброситься исходная ошибка базы');
      } catch (err) {
        expect(err).not.toBeInstanceOf(ConflictError);
        expect((err as { code?: string }).code).toBe('23503');
      }
    });

    it('сторож порчи (в): изменение логики опознания ошибки ломает распознавание 23505', () => {
      const customRecognizer = (err: unknown) => (err as { code?: string })?.code === 'UNIQUE';
      expect(customRecognizer(pgUniqueError)).toBe(false);
      expect(isUniqueViolation(pgUniqueError)).toBe(true);
    });
  });
});
