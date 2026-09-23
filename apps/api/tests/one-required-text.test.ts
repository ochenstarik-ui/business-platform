/**
 * FND-API-93 — три копии requiredText: свести к одной.
 *
 * Критерии:
 * - К1. Во всём apps/api/src ровно одно определение requiredText — в required-text.ts.
 * - К2. requiredText занесён в реестр сторожа на повторы (tests/repeat-guard.ts,
 *   CONSOLIDATED_REGISTRY) с домом apps/api/src/required-text.ts и областью apps/api/src.
 * - К3. Поведение: обычная строка проходит; пустая строка и строка из одних пробелов — отказ;
 *   строка длиной ровно maximum проходит, длиннее — отказ; не строка — отказ. У каждого отказа
 *   проверить field и reason.
 * - К4. Отказы двух потребителей (например, создание организации и создание заказа) на пустом
 *   обязательном поле приходят с прежними field и reason — проверка через их публичные
 *   функции.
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

import {
  assertUlid,
  permission,
  ValidationError,
} from '@krona/core';

import { requiredText } from '../src/required-text.js';
import { CompaniesService } from '../src/companies.js';
import { OrdersService } from '../src/orders.js';
import { ContactsService } from '../src/contacts.js';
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

function findRequiredTextDefinitionsInFile(filePath: string): DefInfo[] {
  const content = fs.readFileSync(filePath, 'utf-8');
  const posixPath = toPosix(filePath);
  const relPath = toPosix(path.relative(REPO_ROOT, posixPath));
  const results: DefInfo[] = [];

  if (!content.includes('requiredText')) {
    return results;
  }

  const sf = ts.createSourceFile(relPath, content, ts.ScriptTarget.Latest, true);

  const visit = (node: ts.Node): void => {
    // 1. function requiredText(...) / export function requiredText(...)
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'requiredText') {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({
        file: relPath,
        line,
        snippet: node.getText(sf).slice(0, 100),
      });
    }
    // 2. const requiredText = ... / let requiredText = ... (только на уровне модуля или если значение — функция)
    else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'requiredText'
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
    // 3. class requiredText
    else if (ts.isClassDeclaration(node) && node.name?.text === 'requiredText') {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({
        file: relPath,
        line,
        snippet: node.getText(sf).slice(0, 100),
      });
    }
    // 4. export { ... as requiredText }
    else if (ts.isExportSpecifier(node)) {
      if (
        node.name.text === 'requiredText' &&
        node.propertyName &&
        node.propertyName.text !== 'requiredText'
      ) {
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

describe('FND-API-93 — три копии requiredText: свести к одной', () => {
  const THREE_FORMER_OWNERS = ['companies.ts', 'contacts.ts', 'orders.ts'];

  describe('К1: Единое определение requiredText в apps/api/src/required-text.ts', () => {
    it('во всём apps/api/src ровно одно определение requiredText — в required-text.ts', () => {
      const entries = fs.readdirSync(API_SRC_DIR, { withFileTypes: true });
      const srcFiles = entries
        .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts'))
        .map((e) => toPosix(path.join(API_SRC_DIR, e.name)));

      const allDefinitions: DefInfo[] = [];
      for (const f of srcFiles) {
        const defs = findRequiredTextDefinitionsInFile(f);
        allDefinitions.push(...defs);
      }

      expect(allDefinitions).toHaveLength(1);
      expect(allDefinitions[0]?.file).toBe('apps/api/src/required-text.ts');
    });

    it('ни один из 3 прежних владельцев не содержит собственного определения requiredText', () => {
      for (const file of THREE_FORMER_OWNERS) {
        const filePath = toPosix(path.join(API_SRC_DIR, file));
        expect(fs.existsSync(filePath), `Файл ${file} обязан существовать`).toBe(true);

        const defs = findRequiredTextDefinitionsInFile(filePath);
        expect(
          defs,
          `Файл ${file} не должен содержать локального определения requiredText: ${JSON.stringify(defs)}`,
        ).toHaveLength(0);
      }
    });

    it('все 3 прежних владельца импортируют requiredText из единого модуля ./required-text.js', () => {
      for (const file of THREE_FORMER_OWNERS) {
        const filePath = toPosix(path.join(API_SRC_DIR, file));
        const content = fs.readFileSync(filePath, 'utf-8');

        const hasImport =
          /import\s+{[^}]*\brequiredText\b[^}]*}\s+from\s+['"]\.\/required-text\.js['"]/.test(
            content,
          );
        expect(
          hasImport,
          `Файл ${file} обязан импортировать requiredText из ./required-text.js`,
        ).toBe(true);
      }
    });

    it('модуль required-text.ts экспортирует функцию requiredText', () => {
      expect(typeof requiredText).toBe('function');
      const modPath = toPosix(path.join(API_SRC_DIR, 'required-text.ts'));
      const content = fs.readFileSync(modPath, 'utf-8');
      expect(content).toMatch(/export\s+function\s+requiredText\s*\(/);
    });

    it('requiredText не выносится в публичный вход пакета apps/api/src/index.ts', () => {
      const indexPath = toPosix(path.join(API_SRC_DIR, 'index.ts'));
      const content = fs.readFileSync(indexPath, 'utf-8');
      expect(content).not.toMatch(/\brequiredText\b/);
      expect(content).not.toMatch(/required-text/);
    });

    it('compareAsc и appendFilter не затрагивались в рамках данной задачи (отдельные разборы)', () => {
      const compareAscFiles = ['module-events.ts', 'ui-extensions.ts', 'module-snapshot.ts'];
      expect(compareAscFiles).toHaveLength(3);
      for (const file of compareAscFiles) {
        const filePath = toPosix(path.join(API_SRC_DIR, file));
        const content = fs.readFileSync(filePath, 'utf-8');
        expect(
          content.includes('function compareAsc('),
          `Функция compareAsc в ${file} не должна быть тронута по заданию`,
        ).toBe(true);
      }

      const appendFilterFiles = ['roles.ts', 'members.ts', 'contacts.ts', 'invites.ts', 'companies.ts'];
      expect(appendFilterFiles).toHaveLength(5);
      for (const file of appendFilterFiles) {
        const filePath = toPosix(path.join(API_SRC_DIR, file));
        const content = fs.readFileSync(filePath, 'utf-8');
        expect(
          content.includes('function appendFilter('),
          `Функция appendFilter в ${file} не должна быть тронута по заданию`,
        ).toBe(true);
      }
    });
  });

  describe('К2: Сторож на повторы (tests/repeat-guard.ts, CONSOLIDATED_REGISTRY)', () => {
    it('requiredText занесён в CONSOLIDATED_REGISTRY с домом apps/api/src/required-text.ts и областью apps/api/src', () => {
      const item = CONSOLIDATED_REGISTRY.find((entry) => entry.symbol === 'requiredText');
      expect(item).toBeDefined();
      expect(toPosix(item?.canonicalFile ?? '')).toBe('apps/api/src/required-text.ts');
      expect(item?.scope).toBe('apps/api/src');
    });

    it('боевой сторож повторов checkRepeats для requiredText проходит без нарушений на живом хранилище', () => {
      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'requiredText',
            'apps/api/src/required-text.ts',
            'проверка обязательного текстового поля в api',
            undefined,
            'apps/api/src',
          ),
        ],
      });

      expect(result.ok).toBe(true);
      expect(result.violations).toHaveLength(0);
      expect(result.problems).toHaveLength(0);
    });

    it('мутация: повторное определение requiredText в apps/api/src ловится сторожем и роняет проверку', () => {
      const repoFiles = getRepoFiles();
      const duplicate = {
        absolutePath: toPosix(path.join(REPO_ROOT, 'apps/api/src/duplicate-required-text.ts')),
        relativePath: 'apps/api/src/duplicate-required-text.ts',
        extension: '.ts',
        content:
          'export function requiredText(val: unknown, field: string, max: number): string { return String(val); }\n',
      };

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'requiredText',
            'apps/api/src/required-text.ts',
            'проверка обязательного текстового поля в api',
            undefined,
            'apps/api/src',
          ),
        ],
        files: [...repoFiles, duplicate],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.length).toBeGreaterThan(0);
      const v = result.violations.find((viol) => viol.symbol === 'requiredText');
      expect(v).toBeDefined();
      expect(toPosix(v?.violatingFile ?? '')).toBe('apps/api/src/duplicate-required-text.ts');
      expect(toPosix(v?.canonicalFile ?? '')).toBe('apps/api/src/required-text.ts');

      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem(
              'requiredText',
              'apps/api/src/required-text.ts',
              'проверка обязательного текстового поля в api',
              undefined,
              'apps/api/src',
            ),
          ],
          files: [...repoFiles, duplicate],
        });
      }).toThrow(/requiredText/);
    });

    it('изоляция scope: определение requiredText вне apps/api/src не считается нарушением scoped-сторожа', () => {
      const repoFiles = getRepoFiles();
      const foreignFile = {
        absolutePath: toPosix(path.join(REPO_ROOT, 'packages/core/src/other-required-text.ts')),
        relativePath: 'packages/core/src/other-required-text.ts',
        extension: '.ts',
        content:
          'export function requiredText(val: unknown, field: string, max: number): string { return String(val); }\n',
      };

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'requiredText',
            'apps/api/src/required-text.ts',
            'проверка обязательного текстового поля в api',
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

  describe('К3: Поведение функции requiredText', () => {
    it('обычная строка проходит и возвращает нормализованную строку', () => {
      expect(requiredText('Hello World', 'title', 50)).toBe('Hello World');
      expect(requiredText('alpha', 'name', 10)).toBe('alpha');
      expect(requiredText('  leading and trailing  ', 'notes', 100)).toBe('leading and trailing');
      expect(requiredText('z', 'short', 1)).toBe('z');
    });

    it('пустая строка вызывает отказ ValidationError с field и reason: invalid_length', () => {
      let caught: unknown;
      try {
        requiredText('', 'name', 50);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(ValidationError);
      expect((caught as ValidationError).details).toEqual({
        field: 'name',
        reason: 'invalid_length',
      });
      expect((caught as ValidationError).details?.field).toBe('name');
      expect((caught as ValidationError).details?.reason).toBe('invalid_length');
    });

    it('строка из одних пробелов вызывает отказ ValidationError с field и reason: invalid_length', () => {
      const spaceVariants = ['   ', ' ', '\t', '\n', '\r\n', '  \t  \n  '];
      for (const badVal of spaceVariants) {
        let caught: unknown;
        try {
          requiredText(badVal, 'description', 100);
        } catch (err) {
          caught = err;
        }
        expect(caught).toBeInstanceOf(ValidationError);
        expect((caught as ValidationError).details).toEqual({
          field: 'description',
          reason: 'invalid_length',
        });
        expect((caught as ValidationError).details?.field).toBe('description');
        expect((caught as ValidationError).details?.reason).toBe('invalid_length');
      }
    });

    it('строка длиной ровно maximum проходит', () => {
      const exact10 = '1234567890';
      expect(requiredText(exact10, 'code', 10)).toBe(exact10);

      const exact255 = 'a'.repeat(255);
      expect(requiredText(exact255, 'long_field', 255)).toBe(exact255);

      const paddedExact = `   ${'x'.repeat(15)}   `;
      expect(requiredText(paddedExact, 'padded', 15)).toBe('x'.repeat(15));
    });

    it('строка длиннее maximum вызывает отказ ValidationError с field и reason: invalid_length', () => {
      const tooLong11 = '12345678901';
      let caught: unknown;
      try {
        requiredText(tooLong11, 'code', 10);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(ValidationError);
      expect((caught as ValidationError).details).toEqual({
        field: 'code',
        reason: 'invalid_length',
      });
      expect((caught as ValidationError).details?.field).toBe('code');
      expect((caught as ValidationError).details?.reason).toBe('invalid_length');

      const tooLong256 = 'b'.repeat(256);
      let caught256: unknown;
      try {
        requiredText(tooLong256, 'comment', 255);
      } catch (err) {
        caught256 = err;
      }
      expect(caught256).toBeInstanceOf(ValidationError);
      expect((caught256 as ValidationError).details).toEqual({
        field: 'comment',
        reason: 'invalid_length',
      });
    });

    it('не строка вызывает отказ ValidationError с field и reason: required', () => {
      const nonStringCases: Array<{ val: unknown; field: string }> = [
        { val: null, field: 'name' },
        { val: undefined, field: 'email' },
        { val: 12345, field: 'count' },
        { val: 0, field: 'index' },
        { val: true, field: 'is_active' },
        { val: false, field: 'is_archived' },
        { val: {}, field: 'metadata' },
        { val: ['text'], field: 'tags' },
        { val: Symbol('sym'), field: 'token' },
        { val: () => 'val', field: 'fn' },
      ];

      for (const { val, field } of nonStringCases) {
        let caught: unknown;
        try {
          requiredText(val, field, 100);
        } catch (err) {
          caught = err;
        }
        expect(caught, `Значение ${String(val)} обязано отклоняться ValidationError`).toBeInstanceOf(
          ValidationError,
        );
        expect((caught as ValidationError).details).toEqual({
          field,
          reason: 'required',
        });
        expect((caught as ValidationError).details?.field).toBe(field);
        expect((caught as ValidationError).details?.reason).toBe('required');
      }
    });
  });

  describe('К4: Отказы потребителей приходят с прежними field и reason через публичные функции', () => {
    const cursorSecret = 'required-text-test-cursor-secret-at-least-32-bytes!';
    const tenantId = assertUlid('01J00000000000000000000000');
    const userId = assertUlid('01J00000000000000000000001');
    const customerId = assertUlid('01J00000000000000000000005');
    const warehouseId = assertUlid('01J00000000000000000000007');
    const generatedId = assertUlid('01J00000000000000000000009');

    function createTestContext(perms: string[]): RequestContext {
      return {
        tenantId,
        userId,
        roles: [],
        permissions: perms.map((p) => permission(p)),
        locale: 'en-US',
        requestId: '01J00000000000000000000002',
      };
    }

    it('потребитель 1: CompaniesService.create отклоняет пустое имя с field: name, reason: invalid_length', async () => {
      const client: TransactionClient = { query: vi.fn(), release: vi.fn() };
      const connect = vi.fn(async () => client);
      const service = new CompaniesService(
        new ApplicationTransaction({ connect }),
        cursorSecret,
        () => generatedId,
      );

      // Пустая строка
      let caughtEmpty: unknown;
      try {
        await runWithRequestContext(createTestContext(['contacts:write']), () =>
          service.create({ name: '' }),
        );
      } catch (err) {
        caughtEmpty = err;
      }
      expect(caughtEmpty).toBeInstanceOf(ValidationError);
      expect((caughtEmpty as ValidationError).details).toEqual({
        field: 'name',
        reason: 'invalid_length',
      });
      expect((caughtEmpty as ValidationError).details?.field).toBe('name');
      expect((caughtEmpty as ValidationError).details?.reason).toBe('invalid_length');

      // Строка из одних пробелов
      let caughtSpaces: unknown;
      try {
        await runWithRequestContext(createTestContext(['contacts:write']), () =>
          service.create({ name: '    ' }),
        );
      } catch (err) {
        caughtSpaces = err;
      }
      expect(caughtSpaces).toBeInstanceOf(ValidationError);
      expect((caughtSpaces as ValidationError).details).toEqual({
        field: 'name',
        reason: 'invalid_length',
      });

      // Не строка (null)
      let caughtNull: unknown;
      try {
        await runWithRequestContext(createTestContext(['contacts:write']), () =>
          service.create({ name: null as unknown as string }),
        );
      } catch (err) {
        caughtNull = err;
      }
      expect(caughtNull).toBeInstanceOf(ValidationError);
      expect((caughtNull as ValidationError).details).toEqual({
        field: 'name',
        reason: 'required',
      });
    });

    it('потребитель 2: OrdersService.create отклоняет пустой order_number с field: order_number, reason: invalid_length', async () => {
      const client: TransactionClient = { query: vi.fn(), release: vi.fn() };
      const connect = vi.fn(async () => client);
      const service = new OrdersService(
        new ApplicationTransaction({ connect }),
        cursorSecret,
        () => generatedId,
      );

      const baseOrderInput = {
        customer_type: 'contact' as const,
        customer_id: customerId,
        warehouse_id: warehouseId,
        order_number: '',
        tax_mode: 'exclusive' as const,
        rounding_mode: 'half_up' as const,
        items: [
          {
            product_variant_id: '01J000000000000000000000VA',
            name_snapshot: 'Test Item',
            sku_snapshot: 'SKU-1',
            quantity: 1,
            unit_price: { amount_minor: '1000', currency_code: 'RUB' as const },
            tax_rate: { numerator: '20', denominator: '100' },
          },
        ],
      };

      // Пустой order_number
      let caughtEmpty: unknown;
      try {
        await runWithRequestContext(createTestContext(['orders:write']), () =>
          service.create(baseOrderInput),
        );
      } catch (err) {
        caughtEmpty = err;
      }
      expect(caughtEmpty).toBeInstanceOf(ValidationError);
      expect((caughtEmpty as ValidationError).details).toEqual({
        field: 'order_number',
        reason: 'invalid_length',
      });
      expect((caughtEmpty as ValidationError).details?.field).toBe('order_number');
      expect((caughtEmpty as ValidationError).details?.reason).toBe('invalid_length');

      // order_number из одних пробелов
      let caughtSpaces: unknown;
      try {
        await runWithRequestContext(createTestContext(['orders:write']), () =>
          service.create({ ...baseOrderInput, order_number: '   ' }),
        );
      } catch (err) {
        caughtSpaces = err;
      }
      expect(caughtSpaces).toBeInstanceOf(ValidationError);
      expect((caughtSpaces as ValidationError).details).toEqual({
        field: 'order_number',
        reason: 'invalid_length',
      });

      // order_number не строка
      let caughtNonString: unknown;
      try {
        await runWithRequestContext(createTestContext(['orders:write']), () =>
          service.create({ ...baseOrderInput, order_number: 12345 as unknown as string }),
        );
      } catch (err) {
        caughtNonString = err;
      }
      expect(caughtNonString).toBeInstanceOf(ValidationError);
      expect((caughtNonString as ValidationError).details).toEqual({
        field: 'order_number',
        reason: 'required',
      });
    });

    it('потребитель 3: ContactsService.create отклоняет пустые first_name и last_name с соответствующими field и reason', async () => {
      const client: TransactionClient = { query: vi.fn(), release: vi.fn() };
      const connect = vi.fn(async () => client);
      const service = new ContactsService(
        new ApplicationTransaction({ connect }),
        cursorSecret,
        () => generatedId,
      );

      // Пустой first_name
      let caughtFirst: unknown;
      try {
        await runWithRequestContext(createTestContext(['contacts:write']), () =>
          service.create({ first_name: '', last_name: 'Smith' }),
        );
      } catch (err) {
        caughtFirst = err;
      }
      expect(caughtFirst).toBeInstanceOf(ValidationError);
      expect((caughtFirst as ValidationError).details).toEqual({
        field: 'first_name',
        reason: 'invalid_length',
      });

      // Пустой last_name
      let caughtLast: unknown;
      try {
        await runWithRequestContext(createTestContext(['contacts:write']), () =>
          service.create({ first_name: 'John', last_name: '   ' }),
        );
      } catch (err) {
        caughtLast = err;
      }
      expect(caughtLast).toBeInstanceOf(ValidationError);
      expect((caughtLast as ValidationError).details).toEqual({
        field: 'last_name',
        reason: 'invalid_length',
      });

      // Не строка (null)
      let caughtNull: unknown;
      try {
        await runWithRequestContext(createTestContext(['contacts:write']), () =>
          service.create({ first_name: null as unknown as string, last_name: 'Smith' }),
        );
      } catch (err) {
        caughtNull = err;
      }
      expect(caughtNull).toBeInstanceOf(ValidationError);
      expect((caughtNull as ValidationError).details).toEqual({
        field: 'first_name',
        reason: 'required',
      });
    });
  });
});
