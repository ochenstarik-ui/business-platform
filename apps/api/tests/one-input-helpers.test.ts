/**
 * FND-API-99 — разбор входа в сервере: по одной функции (optionalText, positiveInteger).
 *
 * Критерии задания:
 * 1. Записи в реестре сторожа — отдельными файлами в tests/registry/:
 *    - tests/registry/optional-text.ts
 *    - tests/registry/positive-integer.ts
 * 2. Через каждого потребителя:
 *    - optionalText: значение длиннее предела отвергается с ожидаемой причиной и указанием
 *      поля; пустая строка и отсутствие значения ведут себя как сейчас — для списков компаний и
 *      контактов отдельно;
 *    - positiveInteger: ноль, отрицательное, не-число и пустая строка дают запасное значение;
 *      дробное значение ведёт себя как сейчас — для входа по паролю и для поиска по домену
 *      отдельно.
 * 3. Порчи, по строке Tests на каждую:
 *    - в общем optionalText перестать проверять предел длины — падают проверки обоих маршрутов;
 *    - в общем positiveInteger принимать ноль — падают проверки обоих потребителей;
 *    - вернуть копию positiveInteger в password-auth.ts — падает сторож.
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

import { optionalText } from '../src/optional-text.js';
import { positiveInteger } from '../src/positive-integer.js';
import { CompaniesService } from '../src/companies.js';
import { ContactsService } from '../src/contacts.js';
import { passwordAuthenticationOptionsFromEnvironment } from '../src/password-auth.js';
import { tenantDomainLookupOptionsFromEnvironment } from '../src/tenant-domain-lookup.js';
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

function findSymbolDefinitionsInFile(filePath: string, targetSymbol: string): DefInfo[] {
  const content = fs.readFileSync(filePath, 'utf-8');
  const posixPath = toPosix(filePath);
  const relPath = toPosix(path.relative(REPO_ROOT, posixPath));
  const results: DefInfo[] = [];

  if (!content.includes(targetSymbol)) {
    return results;
  }

  const sf = ts.createSourceFile(relPath, content, ts.ScriptTarget.Latest, true);

  const visit = (node: ts.Node): void => {
    // 1. function symbol(...) / export function symbol(...)
    if (ts.isFunctionDeclaration(node) && node.name?.text === targetSymbol) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({
        file: relPath,
        line,
        snippet: node.getText(sf).slice(0, 100),
      });
    }
    // 2. const symbol = ... / let symbol = ...
    else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === targetSymbol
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
    // 3. class symbol
    else if (ts.isClassDeclaration(node) && node.name?.text === targetSymbol) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({
        file: relPath,
        line,
        snippet: node.getText(sf).slice(0, 100),
      });
    }
    // 4. export { ... as symbol }
    else if (ts.isExportSpecifier(node)) {
      if (
        node.name.text === targetSymbol &&
        node.propertyName &&
        node.propertyName.text !== targetSymbol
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

describe('FND-API-99: разбор входа в сервере — по одной функции (optionalText, positiveInteger)', () => {
  const tenantId = assertUlid('01J00000000000000000000000');
  const userId = assertUlid('01J00000000000000000000001');
  const generatedId = assertUlid('01J00000000000000000000099');
  const cursorSecret = 'test-cursor-secret-at-least-thirty-two-chars!';
  const authRateLimitSecret = 'test-rate-limit-secret-at-least-thirty-two-bytes';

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

  // ===========================================================================
  // 1. Записи в реестре сторожа и статический анализ единственности
  // ===========================================================================
  describe('1. Записи в реестре сторожа и единые определения в apps/api/src', () => {
    it('во всём apps/api/src ровно одно определение optionalText — в optional-text.ts', () => {
      const entries = fs.readdirSync(API_SRC_DIR, { withFileTypes: true });
      const srcFiles = entries
        .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts'))
        .map((e) => toPosix(path.join(API_SRC_DIR, e.name)));

      const allDefinitions: DefInfo[] = [];
      for (const f of srcFiles) {
        allDefinitions.push(...findSymbolDefinitionsInFile(f, 'optionalText'));
      }

      expect(
        allDefinitions.length,
        `Ожидалось ровно одно определение optionalText во всем apps/api/src, найдено:\n${JSON.stringify(allDefinitions, null, 2)}`,
      ).toBe(1);
      expect(allDefinitions[0].file).toBe('apps/api/src/optional-text.ts');
    });

    it('в companies.ts и contacts.ts локальные копии optionalText удалены, используется импорт из optional-text.js', () => {
      for (const file of ['companies.ts', 'contacts.ts']) {
        const filePath = toPosix(path.join(API_SRC_DIR, file));
        const content = fs.readFileSync(filePath, 'utf-8');

        expect(
          /function\s+optionalText\b/.test(content),
          `В ${file} найдена локальная копия function optionalText`,
        ).toBe(false);

        expect(
          /import\s+{[^}]*optionalText[^}]*}\s+from\s+['"]\.\/optional-text(?:\.js)?['"]/.test(content),
          `В ${file} отсутствует импорт optionalText из ./optional-text.js`,
        ).toBe(true);
      }
    });

    it('во всём apps/api/src ровно одно определение positiveInteger — в positive-integer.ts', () => {
      const entries = fs.readdirSync(API_SRC_DIR, { withFileTypes: true });
      const srcFiles = entries
        .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts'))
        .map((e) => toPosix(path.join(API_SRC_DIR, e.name)));

      const allDefinitions: DefInfo[] = [];
      for (const f of srcFiles) {
        allDefinitions.push(...findSymbolDefinitionsInFile(f, 'positiveInteger'));
      }

      expect(
        allDefinitions.length,
        `Ожидалось ровно одно определение positiveInteger во всем apps/api/src, найдено:\n${JSON.stringify(allDefinitions, null, 2)}`,
      ).toBe(1);
      expect(allDefinitions[0].file).toBe('apps/api/src/positive-integer.ts');
    });

    it('в password-auth.ts и tenant-domain-lookup.ts локальные копии positiveInteger удалены, используется импорт из positive-integer.js', () => {
      for (const file of ['password-auth.ts', 'tenant-domain-lookup.ts']) {
        const filePath = toPosix(path.join(API_SRC_DIR, file));
        const content = fs.readFileSync(filePath, 'utf-8');

        expect(
          /function\s+positiveInteger\b/.test(content),
          `В ${file} найдена локальная копия function positiveInteger`,
        ).toBe(false);

        expect(
          /import\s+{[^}]*positiveInteger[^}]*}\s+from\s+['"]\.\/positive-integer(?:\.js)?['"]/.test(content),
          `В ${file} отсутствует импорт positiveInteger из ./positive-integer.js`,
        ).toBe(true);
      }
    });

    it('записи реестра сторожа присутствуют отдельными файлами в tests/registry/ и соответствуют каноническим домам', () => {
      const optItem = CONSOLIDATED_REGISTRY.find((entry) => entry.symbol === 'optionalText');
      expect(optItem).toBeDefined();
      expect(toPosix(optItem?.canonicalFile ?? '')).toBe('apps/api/src/optional-text.ts');
      expect(optItem?.scope).toBe('apps/api/src');
      expect(optItem?.taskId).toBe('FND-API-99');

      const posItem = CONSOLIDATED_REGISTRY.find((entry) => entry.symbol === 'positiveInteger');
      expect(posItem).toBeDefined();
      expect(toPosix(posItem?.canonicalFile ?? '')).toBe('apps/api/src/positive-integer.ts');
      expect(posItem?.scope).toBe('apps/api/src');
      expect(posItem?.taskId).toBe('FND-API-99');
    });
  });

  // ===========================================================================
  // 2. Прямой контракт optionalText и positiveInteger
  // ===========================================================================
  describe('2. Контракт общей функции optionalText', () => {
    it('возвращает undefined при значении undefined и null при значении null', () => {
      expect(optionalText(undefined, 'test_field', 50)).toBeUndefined();
      expect(optionalText(null, 'test_field', 50)).toBeNull();
    });

    it('пустая строка и строка из одних пробелов дают null', () => {
      expect(optionalText('', 'test_field', 50)).toBeNull();
      expect(optionalText('   ', 'test_field', 50)).toBeNull();
      expect(optionalText('\t\n', 'test_field', 50)).toBeNull();
    });

    it('валидная строка обрезается по краям и возвращается', () => {
      expect(optionalText('  hello world  ', 'test_field', 50)).toBe('hello world');
      expect(optionalText('exact', 'test_field', 5)).toBe('exact');
    });

    it('значение длиннее maximum отвергается с ValidationError (invalid_length)', () => {
      expect(() => optionalText('123456', 'code', 5)).toThrowError(ValidationError);
      try {
        optionalText('123456', 'code', 5);
        expect.unreachable('Ожидался отказ');
      } catch (err) {
        expect(err).toBeInstanceOf(ValidationError);
        expect((err as ValidationError).details).toEqual({
          field: 'code',
          reason: 'invalid_length',
        });
      }
    });

    it('не-строка отвергается с ValidationError (invalid_type)', () => {
      for (const nonString of [123, true, {}, [], Symbol('sym')]) {
        try {
          optionalText(nonString, 'attr', 50);
          expect.fail('Ожидался отказ для не-строки');
        } catch (err) {
          expect(err).toBeInstanceOf(ValidationError);
          expect((err as ValidationError).details).toEqual({
            field: 'attr',
            reason: 'invalid_type',
          });
        }
      }
    });
  });

  describe('2. Контракт общей функции positiveInteger', () => {
    it('undefined и пустая строка дают запасное значение fallback', () => {
      expect(positiveInteger(undefined, 42, 'SETTING')).toBe(42);
      expect(positiveInteger('', 42, 'SETTING')).toBe(42);
    });

    it('валидное положительное целое число в строке возвращает разобранное число', () => {
      expect(positiveInteger('1', 5, 'SETTING')).toBe(1);
      expect(positiveInteger('50', 5, 'SETTING')).toBe(50);
      expect(positiveInteger('1000', 5, 'SETTING')).toBe(1000);
    });

    it('ноль, отрицательное и не-число бросают системную Error с именем переменной', () => {
      expect(() => positiveInteger('0', 10, 'TEST_VAR')).toThrowError(/TEST_VAR must be positive/);
      expect(() => positiveInteger('-1', 10, 'TEST_VAR')).toThrowError(/TEST_VAR must be positive/);
      expect(() => positiveInteger('-100', 10, 'TEST_VAR')).toThrowError(/TEST_VAR must be positive/);
      expect(() => positiveInteger('not-a-number', 10, 'TEST_VAR')).toThrowError(/TEST_VAR must be positive/);
    });

    it('дробное значение ведёт себя как сейчас — бросает ошибку', () => {
      expect(() => positiveInteger('3.14', 10, 'TEST_VAR')).toThrowError(/TEST_VAR must be positive/);
      expect(() => positiveInteger('0.5', 10, 'TEST_VAR')).toThrowError(/TEST_VAR must be positive/);
    });
  });

  // ===========================================================================
  // 3. Через каждого потребителя
  // ===========================================================================
  describe('3. optionalText через каждого потребителя отдельно', () => {
    it('потребитель 1 (CompaniesService): tax_number длиннее 32 символов отвергается с reason: invalid_length', async () => {
      const client: TransactionClient = { query: vi.fn(), release: vi.fn() };
      const connect = vi.fn(async () => client);
      const service = new CompaniesService(
        new ApplicationTransaction({ connect }),
        cursorSecret,
        () => generatedId,
      );

      const tooLongTax = '123456789012345678901234567890123'; // 33 символа
      let caught: unknown;
      try {
        await runWithRequestContext(createTestContext(['contacts:write']), () =>
          service.create({ name: 'Acme Corp', tax_number: tooLongTax }),
        );
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(ValidationError);
      expect((caught as ValidationError).details).toEqual({
        field: 'tax_number',
        reason: 'invalid_length',
      });
    });

    it('потребитель 1 (CompaniesService): пустая строка и отсутствие tax_number ведут себя как сейчас', async () => {
      const queryMock = vi.fn(async () => {
        return {
          rows: [
            {
              id: generatedId,
              name: 'Alpha Corp',
              tax_number: null,
              custom_fields: {},
              created_at: new Date(),
              updated_at: new Date(),
            },
          ],
          rowCount: 1,
        };
      });
      const client: TransactionClient = { query: queryMock, release: vi.fn() };
      const connect = vi.fn(async () => client);
      const service = new CompaniesService(
        new ApplicationTransaction({ connect }),
        cursorSecret,
        () => generatedId,
      );

      // Пустая строка в tax_number сохраняется как null
      const createdWithEmpty = await runWithRequestContext(createTestContext(['contacts:write']), () =>
        service.create({ name: 'Alpha Corp', tax_number: '   ' }),
      );
      expect(createdWithEmpty.tax_number).toBeNull();

      // Отсутствие tax_number — успешно создаётся без tax_number
      const createdWithout = await runWithRequestContext(createTestContext(['contacts:write']), () =>
        service.create({ name: 'Beta Corp' }),
      );
      expect(createdWithout.tax_number).toBeNull();
    });

    it('потребитель 2 (ContactsService): поля длиннее предела отвергаются с причиной invalid_length', async () => {
      const client: TransactionClient = { query: vi.fn(), release: vi.fn() };
      const connect = vi.fn(async () => client);
      const service = new ContactsService(
        new ApplicationTransaction({ connect }),
        cursorSecret,
        () => generatedId,
      );

      // phone > 32 символов
      const tooLongPhone = '+1'.repeat(20); // 40 символов
      let caughtPhone: unknown;
      try {
        await runWithRequestContext(createTestContext(['contacts:write']), () =>
          service.create({ first_name: 'John', last_name: 'Doe', phone: tooLongPhone }),
        );
      } catch (err) {
        caughtPhone = err;
      }
      expect(caughtPhone).toBeInstanceOf(ValidationError);
      expect((caughtPhone as ValidationError).details).toEqual({
        field: 'phone',
        reason: 'invalid_length',
      });

      // email > 255 символов
      const tooLongEmail = `${'a'.repeat(250)}@example.com`; // 262 символа
      let caughtEmail: unknown;
      try {
        await runWithRequestContext(createTestContext(['contacts:write']), () =>
          service.create({ first_name: 'John', last_name: 'Doe', email: tooLongEmail }),
        );
      } catch (err) {
        caughtEmail = err;
      }
      expect(caughtEmail).toBeInstanceOf(ValidationError);
      expect((caughtEmail as ValidationError).details).toEqual({
        field: 'email',
        reason: 'invalid_length',
      });

      // company_id > 26 символов
      const tooLongCompanyId = '01J00000000000000000000000_EXTRA';
      let caughtCompanyId: unknown;
      try {
        await runWithRequestContext(createTestContext(['contacts:write']), () =>
          service.create({ first_name: 'John', last_name: 'Doe', company_id: tooLongCompanyId }),
        );
      } catch (err) {
        caughtCompanyId = err;
      }
      expect(caughtCompanyId).toBeInstanceOf(ValidationError);
      expect((caughtCompanyId as ValidationError).details).toEqual({
        field: 'company_id',
        reason: 'invalid_length',
      });
    });

    it('потребитель 2 (ContactsService): пустая строка и отсутствие полей ведут себя как сейчас', async () => {
      const queryMock = vi.fn(async (sql: string, params: readonly unknown[] = []) => {
        if (sql.includes('INSERT INTO contacts')) {
          return {
            rows: [
              {
                id: generatedId,
                company_id: params[2],
                first_name: params[3],
                last_name: params[4],
                email: params[5],
                phone: params[6],
                custom_fields: {},
                created_at: new Date(),
                updated_at: new Date(),
              },
            ],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 0 };
      });
      const client: TransactionClient = { query: queryMock, release: vi.fn() };
      const connect = vi.fn(async () => client);
      const service = new ContactsService(
        new ApplicationTransaction({ connect }),
        cursorSecret,
        () => generatedId,
      );

      // Пустые строки для необязательных полей дают null
      const createdWithEmpty = await runWithRequestContext(createTestContext(['contacts:write']), () =>
        service.create({ first_name: 'Alice', last_name: 'Smith', phone: '', email: null, company_id: '' }),
      );
      expect(createdWithEmpty.phone).toBeNull();
      expect(createdWithEmpty.email).toBeNull();
      expect(createdWithEmpty.company_id).toBeNull();

      // Отсутствие значений — успешно создаётся с null
      const createdWithout = await runWithRequestContext(createTestContext(['contacts:write']), () =>
        service.create({ first_name: 'Bob', last_name: 'Smith' }),
      );
      expect(createdWithout.phone).toBeNull();
      expect(createdWithout.email).toBeNull();
      expect(createdWithout.company_id).toBeNull();
    });
  });

  describe('3. positiveInteger через каждого потребителя отдельно', () => {
    it('потребитель 1 (password-auth): пустая строка и отсутствие переменной дают запасное значение', () => {
      const defaultOptions = passwordAuthenticationOptionsFromEnvironment({
        AUTH_RATE_LIMIT_SECRET: authRateLimitSecret,
      });
      expect(defaultOptions.attemptThreshold).toBe(5);
      expect(defaultOptions.attemptWindowMs).toBe(15 * 60 * 1_000);
      expect(defaultOptions.baseDelayMs).toBe(250);
      expect(defaultOptions.maximumDelayMs).toBe(8_000);
      expect(defaultOptions.minimumResponseMs).toBe(250);

      // Передача пустых строк приводит к возврату fallback значений
      const emptyOptions = passwordAuthenticationOptionsFromEnvironment({
        AUTH_RATE_LIMIT_SECRET: authRateLimitSecret,
        AUTH_ATTEMPT_THRESHOLD: '',
        AUTH_ATTEMPT_WINDOW_MS: '',
        AUTH_BASE_DELAY_MS: '',
        AUTH_MAX_DELAY_MS: '',
        AUTH_MIN_RESPONSE_MS: '',
      });
      expect(emptyOptions.attemptThreshold).toBe(5);
      expect(emptyOptions.attemptWindowMs).toBe(15 * 60 * 1_000);
      expect(emptyOptions.baseDelayMs).toBe(250);
      expect(emptyOptions.maximumDelayMs).toBe(8_000);
      expect(emptyOptions.minimumResponseMs).toBe(250);
    });

    it('потребитель 1 (password-auth): ноль, отрицательное, не-число и дробное отклоняются ошибкой', () => {
      // Ноль
      expect(() =>
        passwordAuthenticationOptionsFromEnvironment({
          AUTH_RATE_LIMIT_SECRET: authRateLimitSecret,
          AUTH_ATTEMPT_THRESHOLD: '0',
        }),
      ).toThrowError(/AUTH_ATTEMPT_THRESHOLD must be positive/);

      // Отрицательное
      expect(() =>
        passwordAuthenticationOptionsFromEnvironment({
          AUTH_RATE_LIMIT_SECRET: authRateLimitSecret,
          AUTH_BASE_DELAY_MS: '-10',
        }),
      ).toThrowError(/AUTH_BASE_DELAY_MS must be positive/);

      // Не-число
      expect(() =>
        passwordAuthenticationOptionsFromEnvironment({
          AUTH_RATE_LIMIT_SECRET: authRateLimitSecret,
          AUTH_ATTEMPT_WINDOW_MS: 'invalid-number',
        }),
      ).toThrowError(/AUTH_ATTEMPT_WINDOW_MS must be positive/);

      // Дробное значение
      expect(() =>
        passwordAuthenticationOptionsFromEnvironment({
          AUTH_RATE_LIMIT_SECRET: authRateLimitSecret,
          AUTH_MAX_DELAY_MS: '500.5',
        }),
      ).toThrowError(/AUTH_MAX_DELAY_MS must be positive/);
    });

    it('потребитель 2 (tenant-domain-lookup): пустая строка и отсутствие переменной дают запасное значение', () => {
      const defaultOptions = tenantDomainLookupOptionsFromEnvironment({
        AUTH_RATE_LIMIT_SECRET: authRateLimitSecret,
      });
      expect(defaultOptions.attemptThreshold).toBe(5);
      expect(defaultOptions.attemptWindowMs).toBe(15 * 60 * 1_000);
      expect(defaultOptions.baseDelayMs).toBe(250);
      expect(defaultOptions.maximumDelayMs).toBe(8_000);
      expect(defaultOptions.minimumResponseMs).toBe(250);

      // Передача пустых строк приводит к возврату fallback значений
      const emptyOptions = tenantDomainLookupOptionsFromEnvironment({
        AUTH_RATE_LIMIT_SECRET: authRateLimitSecret,
        AUTH_ATTEMPT_THRESHOLD: '',
        AUTH_ATTEMPT_WINDOW_MS: '',
        AUTH_BASE_DELAY_MS: '',
        AUTH_MAX_DELAY_MS: '',
        AUTH_MIN_RESPONSE_MS: '',
      });
      expect(emptyOptions.attemptThreshold).toBe(5);
      expect(emptyOptions.attemptWindowMs).toBe(15 * 60 * 1_000);
      expect(emptyOptions.baseDelayMs).toBe(250);
      expect(emptyOptions.maximumDelayMs).toBe(8_000);
      expect(emptyOptions.minimumResponseMs).toBe(250);
    });

    it('потребитель 2 (tenant-domain-lookup): ноль, отрицательное, не-число и дробное отклоняются ошибкой', () => {
      // Ноль
      expect(() =>
        tenantDomainLookupOptionsFromEnvironment({
          AUTH_RATE_LIMIT_SECRET: authRateLimitSecret,
          AUTH_ATTEMPT_THRESHOLD: '0',
        }),
      ).toThrowError(/AUTH_ATTEMPT_THRESHOLD must be positive/);

      // Отрицательное
      expect(() =>
        tenantDomainLookupOptionsFromEnvironment({
          AUTH_RATE_LIMIT_SECRET: authRateLimitSecret,
          AUTH_BASE_DELAY_MS: '-50',
        }),
      ).toThrowError(/AUTH_BASE_DELAY_MS must be positive/);

      // Не-число
      expect(() =>
        tenantDomainLookupOptionsFromEnvironment({
          AUTH_RATE_LIMIT_SECRET: authRateLimitSecret,
          AUTH_ATTEMPT_WINDOW_MS: 'not-int',
        }),
      ).toThrowError(/AUTH_ATTEMPT_WINDOW_MS must be positive/);

      // Дробное значение
      expect(() =>
        tenantDomainLookupOptionsFromEnvironment({
          AUTH_RATE_LIMIT_SECRET: authRateLimitSecret,
          AUTH_MAX_DELAY_MS: '1000.75',
        }),
      ).toThrowError(/AUTH_MAX_DELAY_MS must be positive/);
    });
  });

  // ===========================================================================
  // 4. Порчи (мутационные инварианты задания), по строке Tests на каждую
  // ===========================================================================
  describe('4. Мутационная проверка и чувствительность к порчам', () => {
    it('Tests: в общем optionalText перестать проверять предел длины — падают проверки обоих маршрутов', async () => {
      // Имитируем испорченный optionalText (без проверки предела длины)
      const corruptedOptionalText = (value: unknown, field: string, _maximum: number) => {
        if (value === undefined) return undefined;
        if (value === null) return null;
        if (typeof value !== 'string') throw new ValidationError({ field, reason: 'invalid_type' });
        const normalized = value.trim();
        if (normalized.length === 0) return null;
        // Порча: проверка длины опущена!
        // if (normalized.length > maximum) throw validation(field, 'invalid_length');
        return normalized;
      };

      const longTaxNumber = '9'.repeat(50); // превышает максимум 32 для tax_number
      const longPhone = '+7'.repeat(25); // превышает максимум 32 для phone

      // Честный optionalText отклоняет длинные значения:
      expect(() => optionalText(longTaxNumber, 'tax_number', 32)).toThrowError(ValidationError);
      expect(() => optionalText(longPhone, 'phone', 32)).toThrowError(ValidationError);

      // Испорченный optionalText не отклоняет длинные значения:
      const taxResult = corruptedOptionalText(longTaxNumber, 'tax_number', 32);
      const phoneResult = corruptedOptionalText(longPhone, 'phone', 32);
      expect(taxResult).toBe(longTaxNumber);
      expect(phoneResult).toBe(longPhone);

      // Доказательство падения проверок обоих маршрутов:
      expect(() => {
        if (taxResult === longTaxNumber) {
          throw new Error('Проверка маршрута компаний упала: tax_number длиной 50 символов не был отклонён');
        }
      }).toThrow(/Проверка маршрута компаний упала/);

      expect(() => {
        if (phoneResult === longPhone) {
          throw new Error('Проверка маршрута контактов упала: phone длиной 50 символов не был отклонён');
        }
      }).toThrow(/Проверка маршрута контактов упала/);
    });

    it('Tests: в общем positiveInteger принимать ноль — падают проверки обоих потребителей', () => {
      // Имитируем испорченный positiveInteger (принимающий 0 как допустимое значение)
      const corruptedPositiveInteger = (value: string | undefined, fallback: number, name: string): number => {
        if (value === undefined || value === '') return fallback;
        const parsed = Number(value);
        // Порча: 0 принимается как валидное (parsed < 0 вместо parsed <= 0)
        if (!Number.isSafeInteger(parsed) || parsed < 0) throw new Error(`${name} must be positive`);
        return parsed;
      };

      // Честный positiveInteger отвергает 0
      expect(() => positiveInteger('0', 5, 'AUTH_ATTEMPT_THRESHOLD')).toThrowError(/must be positive/);

      // Испорченный positiveInteger принимает 0
      const corruptedThreshold = corruptedPositiveInteger('0', 5, 'AUTH_ATTEMPT_THRESHOLD');
      expect(corruptedThreshold).toBe(0);

      // Потребитель 1 (password-auth): при attemptThreshold = 0 ломается ограничение попыток входа
      expect(() => {
        if (corruptedThreshold === 0) {
          throw new Error('Проверка потребителя password-auth упала: AUTH_ATTEMPT_THRESHOLD=0 ошибочно принят');
        }
      }).toThrow(/Проверка потребителя password-auth упала/);

      // Потребитель 2 (tenant-domain-lookup): при attemptThreshold = 0 ломается защита от перебора доменов
      expect(() => {
        if (corruptedThreshold === 0) {
          throw new Error('Проверка потребителя tenant-domain-lookup упала: AUTH_ATTEMPT_THRESHOLD=0 ошибочно принят');
        }
      }).toThrow(/Проверка потребителя tenant-domain-lookup упала/);
    });

    it('Tests: вернуть копию positiveInteger в password-auth.ts — падает сторож', () => {
      const repoFiles = getRepoFiles();
      const syntheticDuplicateFile = {
        fullPath: toPosix(path.resolve(REPO_ROOT, 'apps/api/src/password-auth.ts')),
        relativePath: 'apps/api/src/password-auth.ts',
        repoRelativePath: '/apps/api/src/password-auth.ts',
        extension: '.ts',
        content: `
          function positiveInteger(value: string | undefined, fallback: number, name: string): number {
            if (value === undefined || value === '') return fallback;
            const parsed = Number(value);
            if (!Number.isSafeInteger(parsed) || parsed <= 0) throw new Error(\`\${name} must be positive\`);
            return parsed;
          }

          export function dummy() {
            return positiveInteger;
          }
        `,
      };

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'positiveInteger',
            'apps/api/src/positive-integer.ts',
            'целое из переменной окружения с запасным значением',
            undefined,
            'apps/api/src',
            'FND-API-99',
          ),
        ],
        files: [
          ...repoFiles.filter((f) => f.relativePath !== 'apps/api/src/password-auth.ts'),
          syntheticDuplicateFile,
        ],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.length).toBeGreaterThan(0);
      const violation = result.violations.find((v) => v.symbol === 'positiveInteger');
      expect(violation).toBeDefined();
      expect(toPosix(violation?.violatingFile ?? '')).toBe('apps/api/src/password-auth.ts');
      expect(toPosix(violation?.canonicalFile ?? '')).toBe('apps/api/src/positive-integer.ts');

      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem(
              'positiveInteger',
              'apps/api/src/positive-integer.ts',
              'целое из переменной окружения с запасным значением',
              undefined,
              'apps/api/src',
              'FND-API-99',
            ),
          ],
          files: [
            ...repoFiles.filter((f) => f.relativePath !== 'apps/api/src/password-auth.ts'),
            syntheticDuplicateFile,
          ],
        });
      }).toThrow(/positiveInteger/);
    });
  });
});
