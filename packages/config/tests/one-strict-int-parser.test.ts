/**
 * FND-CFG-41 — восемь копий разбора целого из окружения: свести к одной.
 *
 * Критерии:
 * - К1. Во всём `packages/config/src` ровно одно определение `parseStrictInt` и ровно одна
 *   `STRICT_INT_REGEX` — в `strict-int.ts`.
 * - К2. `parseStrictInt` занесён в реестр сторожа на повторы (`tests/repeat-guard.ts`,
 *   `CONSOLIDATED_REGISTRY`) с домом `packages/config/src/strict-int.ts`: второе определение
 *   где-либо ещё — отказ с названием обоих мест.
 * - К3. Поведение общего разбора — прямыми проверками: `'  42 '` → 42; `'+7'` → 7; `''` и
 *   `undefined` → значение по умолчанию; `'4.2'`, `'-1'`, `'1e3'`, `'0x10'` → отказ; `max + 1` →
 *   отказ; `42` числом → отказ; `'9007199254740993'` → отказ.
 * - К4. `module-call-limits`: число в пределах принимается, число вне пределов и дробное —
 *   отказ, строка — как у общего разбора.
 * - Весь прогон зелёный, eslint по всему хранилищу чистый.
 *
 * Правило 5: Единая нормализация путей к POSIX-формату одним местом на файл.
 * Правило 6: Соблюдение бюджета vitest (< 20 сек).
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { isOk, isErr, ValidationError } from '@krona/core';
import { parseStrictInt, STRICT_INT_REGEX } from '../src/strict-int.js';
import {
  parseModuleCallLimits,
  readFileStorageConfig,
  readLoggingConfig,
  readNotificationConfig,
  readPasswordPolicyConfig,
  readRequestRateLimitConfig,
  readRetentionConfig,
  readPasswordResetConfig,
} from '../src/index.js';
import {
  CONSOLIDATED_REGISTRY,
  checkRepeats,
  makeConsolidatedItem,
  guardAgainstRepeats,
} from '../../../tests/repeat-guard.js';

/**
 * Правило 5: Единая нормализация путей к POSIX-формату для Windows и Linux.
 */
function toPosix(pathStr: string): string {
  return pathStr.replace(/\\/g, '/');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = toPosix(path.resolve(__dirname, '../../..'));
const CONFIG_SRC_DIR = toPosix(path.resolve(__dirname, '../src'));

interface DefInfo {
  file: string;
  line: number;
}

function findSymbolDefinitionsInFile(symbol: string, filePath: string): DefInfo[] {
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
      results.push({ file: relPath, line });
    } else if (ts.isVariableDeclaration(node)) {
      if (ts.isIdentifier(node.name) && node.name.text === symbol) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        results.push({ file: relPath, line });
      }
    } else if (ts.isClassDeclaration(node) && node.name?.text === symbol) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({ file: relPath, line });
    } else if (ts.isExportSpecifier(node)) {
      if (node.propertyName && node.name.text === symbol && node.propertyName.text !== symbol) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        results.push({ file: relPath, line });
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(sf);
  return results;
}

describe('FND-CFG-41 — сведение восьми копий parseStrictInt и STRICT_INT_REGEX к strict-int.ts', () => {
  const EIGHT_FORMER_OWNERS = [
    'file-storage-config.ts',
    'logging-config.ts',
    'notification-config.ts',
    'password-policy-config.ts',
    'request-rate-limit.ts',
    'retention-config.ts',
    'password-reset-config.ts',
    'module-call-limits.ts',
  ];

  describe('К1: Единое определение parseStrictInt и STRICT_INT_REGEX в packages/config/src', () => {
    it('во всём packages/config/src ровно одно определение parseStrictInt — в strict-int.ts', () => {
      const entries = fs.readdirSync(CONFIG_SRC_DIR, { withFileTypes: true });
      const srcFiles = entries
        .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts'))
        .map((e) => toPosix(path.join(CONFIG_SRC_DIR, e.name)));

      const allDefinitions: DefInfo[] = [];
      for (const f of srcFiles) {
        const defs = findSymbolDefinitionsInFile('parseStrictInt', f);
        allDefinitions.push(...defs);
      }

      expect(
        allDefinitions.length,
        `Ожидается ровно одно определение parseStrictInt во всём packages/config/src, но найдено: ${JSON.stringify(allDefinitions)}`,
      ).toBe(1);

      expect(allDefinitions[0].file).toBe('packages/config/src/strict-int.ts');
    });

    it('во всём packages/config/src ровно одно определение STRICT_INT_REGEX — в strict-int.ts', () => {
      const entries = fs.readdirSync(CONFIG_SRC_DIR, { withFileTypes: true });
      const srcFiles = entries
        .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts'))
        .map((e) => toPosix(path.join(CONFIG_SRC_DIR, e.name)));

      const allDefinitions: DefInfo[] = [];
      for (const f of srcFiles) {
        const defs = findSymbolDefinitionsInFile('STRICT_INT_REGEX', f);
        allDefinitions.push(...defs);
      }

      expect(
        allDefinitions.length,
        `Ожидается ровно одно определение STRICT_INT_REGEX во всём packages/config/src, но найдено: ${JSON.stringify(allDefinitions)}`,
      ).toBe(1);

      expect(allDefinitions[0].file).toBe('packages/config/src/strict-int.ts');
    });

    it('все 8 бывших владельцев копий не имеют собственных определений parseStrictInt или STRICT_INT_REGEX', () => {
      for (const fileName of EIGHT_FORMER_OWNERS) {
        const fullPath = toPosix(path.join(CONFIG_SRC_DIR, fileName));
        expect(fs.existsSync(fullPath), `Файл ${fileName} обязан существовать`).toBe(true);
        const parseDefs = findSymbolDefinitionsInFile('parseStrictInt', fullPath);
        expect(
          parseDefs,
          `Файл ${fileName} не должен содержать собственного определения parseStrictInt`,
        ).toEqual([]);
        const regexDefs = findSymbolDefinitionsInFile('STRICT_INT_REGEX', fullPath);
        expect(
          regexDefs,
          `Файл ${fileName} не должен содержать собственного определения STRICT_INT_REGEX`,
        ).toEqual([]);
      }
    });

    it('все 8 файлов импортируют parseStrictInt из модуля ./strict-int.js', () => {
      for (const fileName of EIGHT_FORMER_OWNERS) {
        const fullPath = toPosix(path.join(CONFIG_SRC_DIR, fileName));
        const content = fs.readFileSync(fullPath, 'utf-8');
        expect(
          /import\s+{[^}]*\bparseStrictInt\b[^}]*}\s+from\s+['"]\.\/strict-int(?:\.js)?['"]/.test(
            content,
          ),
          `Файл ${fileName} должен импортировать parseStrictInt из ./strict-int(.js)`,
        ).toBe(true);
      }
    });

    it('в module-call-limits.ts разбор числа не использует имя parseStrictInt', () => {
      const fullPath = toPosix(path.join(CONFIG_SRC_DIR, 'module-call-limits.ts'));
      const content = fs.readFileSync(fullPath, 'utf-8');
      // Второго определения с именем parseStrictInt быть не должно
      const defs = findSymbolDefinitionsInFile('parseStrictInt', fullPath);
      expect(defs).toEqual([]);
      // Проверяем, что нет функций/переменных parseStrictInt внутри файла
      expect(
        /(?:function|const|let|var)\s+parseStrictInt\b/.test(content),
        'module-call-limits.ts не должен объявлять локальную переменную или функцию с именем parseStrictInt',
      ).toBe(false);
    });

    it('публичный вход пакета index.ts и server.ts НЕ экспортируют parseStrictInt и STRICT_INT_REGEX (внутреннее средство)', () => {
      const indexPath = toPosix(path.join(CONFIG_SRC_DIR, 'index.ts'));
      const indexContent = fs.readFileSync(indexPath, 'utf-8');
      expect(indexContent.includes('parseStrictInt')).toBe(false);
      expect(indexContent.includes('STRICT_INT_REGEX')).toBe(false);

      const serverPath = toPosix(path.join(CONFIG_SRC_DIR, 'server.ts'));
      if (fs.existsSync(serverPath)) {
        const serverContent = fs.readFileSync(serverPath, 'utf-8');
        expect(serverContent.includes('parseStrictInt')).toBe(false);
        expect(serverContent.includes('STRICT_INT_REGEX')).toBe(false);
      }
    });
  });

  describe('К2: parseStrictInt занесён в реестр сторожа на повторы CONSOLIDATED_REGISTRY', () => {
    it('реестр CONSOLIDATED_REGISTRY содержит запись для parseStrictInt с каноническим домом packages/config/src/strict-int.ts', () => {
      const item = CONSOLIDATED_REGISTRY.find((entry) => entry.symbol === 'parseStrictInt');
      expect(item, 'parseStrictInt обязан быть в CONSOLIDATED_REGISTRY').toBeDefined();
      expect(toPosix(item!.canonicalFile)).toBe('packages/config/src/strict-int.ts');
      expect(item!.description.length).toBeGreaterThan(0);
    });

    it('сторож повторов роняет проверку при появлении второго определения parseStrictInt', () => {
      const rogueFile = {
        fullPath: toPosix(path.resolve(REPO_ROOT, 'packages/config/src/rogue-parser.ts')),
        relativePath: 'packages/config/src/rogue-parser.ts',
        repoRelativePath: '/packages/config/src/rogue-parser.ts',
        content: 'export function parseStrictInt(raw: unknown) { return 1; }\n',
        extension: '.ts',
      };
      const canonicalFile = {
        fullPath: toPosix(path.resolve(REPO_ROOT, 'packages/config/src/strict-int.ts')),
        relativePath: 'packages/config/src/strict-int.ts',
        repoRelativePath: '/packages/config/src/strict-int.ts',
        content: 'export function parseStrictInt() { return 1; }\n',
        extension: '.ts',
      };

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'parseStrictInt',
            'packages/config/src/strict-int.ts',
            'разбор целого из окружения в пакете настроек',
          ),
        ],
        files: [canonicalFile, rogueFile],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.length).toBe(1);
      const v = result.violations[0];
      expect(v.symbol).toBe('parseStrictInt');
      expect(toPosix(v.canonicalFile)).toBe('packages/config/src/strict-int.ts');
      expect(toPosix(v.violatingFile)).toBe('packages/config/src/rogue-parser.ts');
      expect(v.line).toBe(1);
    });
  });

  describe('К3: Поведение общего разбора parseStrictInt (прямые проверки)', () => {
    it('STRICT_INT_REGEX строго соответствует регулярному выражению /^\\+?\\d+$/', () => {
      expect(STRICT_INT_REGEX.source).toBe('^\\+?\\d+$');
      expect(STRICT_INT_REGEX.test('42')).toBe(true);
      expect(STRICT_INT_REGEX.test('+7')).toBe(true);
      expect(STRICT_INT_REGEX.test('0')).toBe(true);
      expect(STRICT_INT_REGEX.test('-1')).toBe(false);
      expect(STRICT_INT_REGEX.test('4.2')).toBe(false);
      expect(STRICT_INT_REGEX.test('1e3')).toBe(false);
      expect(STRICT_INT_REGEX.test('0x10')).toBe(false);
      expect(STRICT_INT_REGEX.test(' 42 ')).toBe(false);
    });

    it("'  42 ' с внешними пробелами обрезается и даёт 42", () => {
      const res = parseStrictInt('  42 ', 'test_field', 10, 1, 100);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value).toBe(42);
      }
    });

    it("'+7' со знаком + даёт 7", () => {
      const res = parseStrictInt('+7', 'test_field', 10, 1, 100);
      expect(isOk(res)).toBe(true);
      if (isOk(res)) {
        expect(res.value).toBe(7);
      }
    });

    it("'' и undefined и null и пробельная строка дают значение по умолчанию", () => {
      const resEmpty = parseStrictInt('', 'test_field', 42, 1, 100);
      expect(isOk(resEmpty)).toBe(true);
      if (isOk(resEmpty)) {
        expect(resEmpty.value).toBe(42);
      }

      const resUndef = parseStrictInt(undefined, 'test_field', 42, 1, 100);
      expect(isOk(resUndef)).toBe(true);
      if (isOk(resUndef)) {
        expect(resUndef.value).toBe(42);
      }

      const resNull = parseStrictInt(null, 'test_field', 42, 1, 100);
      expect(isOk(resNull)).toBe(true);
      if (isOk(resNull)) {
        expect(resNull.value).toBe(42);
      }

      const resSpaces = parseStrictInt('   \t\n  ', 'test_field', 42, 1, 100);
      expect(isOk(resSpaces)).toBe(true);
      if (isOk(resSpaces)) {
        expect(resSpaces.value).toBe(42);
      }
    });

    it("'4.2' (дробное число в строке) вызывает отказ с reason invalid_value", () => {
      const res = parseStrictInt('4.2', 'test_field', 10, 1, 100);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'test_field',
          reason: 'invalid_value',
        });
      }
    });

    it("'-1' (отрицательное число в строке) вызывает отказ с reason invalid_value", () => {
      const res = parseStrictInt('-1', 'test_field', 10, -10, 100);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'test_field',
          reason: 'invalid_value',
        });
      }
    });

    it("'1e3' (экспоненциальная запись) вызывает отказ с reason invalid_value", () => {
      const res = parseStrictInt('1e3', 'test_field', 10, 1, 2000);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'test_field',
          reason: 'invalid_value',
        });
      }
    });

    it("'0x10' (шестнадцатеричная запись) вызывает отказ с reason invalid_value", () => {
      const res = parseStrictInt('0x10', 'test_field', 10, 1, 100);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'test_field',
          reason: 'invalid_value',
        });
      }
    });

    it('max + 1 вызывает отказ с reason invalid_value', () => {
      const res = parseStrictInt('101', 'test_field', 10, 1, 100);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'test_field',
          reason: 'invalid_value',
        });
      }
    });

    it('min - 1 вызывает отказ с reason invalid_value', () => {
      const res = parseStrictInt('0', 'test_field', 10, 1, 100);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'test_field',
          reason: 'invalid_value',
        });
      }
    });

    it('граничные значения ровно min и ровно max принимаются', () => {
      const resMin = parseStrictInt('1', 'test_field', 10, 1, 100);
      expect(isOk(resMin)).toBe(true);
      if (isOk(resMin)) {
        expect(resMin.value).toBe(1);
      }

      const resMax = parseStrictInt('100', 'test_field', 10, 1, 100);
      expect(isOk(resMax)).toBe(true);
      if (isOk(resMax)) {
        expect(resMax.value).toBe(100);
      }
    });

    it('42 числом (typeof raw === number) вызывает отказ invalid_value', () => {
      const res = parseStrictInt(42 as unknown as string, 'test_field', 10, 1, 100);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'test_field',
          reason: 'invalid_value',
        });
      }
    });

    it("'9007199254740993' (больше Number.MAX_SAFE_INTEGER) вызывает отказ invalid_value", () => {
      const res = parseStrictInt(
        '9007199254740993',
        'test_field',
        10,
        1,
        Number.MAX_SAFE_INTEGER + 100,
      );
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'test_field',
          reason: 'invalid_value',
        });
      }
    });

    it('не-строковые типы (boolean, object, array, symbol, function) вызывают отказ invalid_value', () => {
      const badValues = [
        true,
        false,
        {},
        { count: 10 },
        [],
        [42],
        Symbol('42'),
        () => 42,
      ];

      for (const bad of badValues) {
        const res = parseStrictInt(bad as unknown as string, 'test_field', 10, 1, 100);
        expect(isErr(res), `Ожидался отказ для типа ${typeof bad}`).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'test_field',
            reason: 'invalid_value',
          });
        }
      }
    });

    it('строки с посторонними символами внутри или сзади вызывают отказ invalid_value', () => {
      const invalidStrings = [
        '42abc',
        'abc42',
        '4 2',
        '42 50',
        '42px',
        '10_000',
        'NaN',
        'Infinity',
        '+',
        '++',
        '--1',
      ];

      for (const str of invalidStrings) {
        const res = parseStrictInt(str, 'test_field', 10, 0, 100000);
        expect(isErr(res), `Строка '${str}' должна вызывать отказ`).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'test_field',
            reason: 'invalid_value',
          });
        }
      }
    });
  });

  describe('К4: module-call-limits и остальные семь потребителей', () => {
    describe('module-call-limits: число и строка', () => {
      it('число в пределах принимается', () => {
        const res = parseModuleCallLimits({
          KRONA_MODULE_TIMEOUT_MS: 5000 as unknown as string,
          KRONA_MODULE_MAX_RESPONSE_BYTES: 2097152 as unknown as string,
          KRONA_MODULE_MAX_ATTEMPTS: 10 as unknown as string,
        });

        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.timeoutMs).toBe(5000);
          expect(res.value.maxResponseBytes).toBe(2097152);
          expect(res.value.maxAttempts).toBe(10);
        }
      });

      it('число вне пределов ([min, max]) вызывает отказ invalid_value', () => {
        // timeout: [100, 120000]
        const resTooSmall = parseModuleCallLimits({
          KRONA_MODULE_TIMEOUT_MS: 50 as unknown as string,
        });
        expect(isErr(resTooSmall)).toBe(true);
        if (isErr(resTooSmall)) {
          expect(resTooSmall.error).toBeInstanceOf(ValidationError);
          expect(resTooSmall.error.details).toEqual({
            field: 'KRONA_MODULE_TIMEOUT_MS',
            reason: 'invalid_value',
          });
        }

        const resTooLarge = parseModuleCallLimits({
          KRONA_MODULE_TIMEOUT_MS: 200000 as unknown as string,
        });
        expect(isErr(resTooLarge)).toBe(true);
        if (isErr(resTooLarge)) {
          expect(resTooLarge.error).toBeInstanceOf(ValidationError);
          expect(resTooLarge.error.details).toEqual({
            field: 'KRONA_MODULE_TIMEOUT_MS',
            reason: 'invalid_value',
          });
        }
      });

      it('дробное число вызывает отказ invalid_value', () => {
        const resFractional = parseModuleCallLimits({
          KRONA_MODULE_TIMEOUT_MS: 5000.5 as unknown as string,
        });
        expect(isErr(resFractional)).toBe(true);
        if (isErr(resFractional)) {
          expect(resFractional.error).toBeInstanceOf(ValidationError);
          expect(resFractional.error.details).toEqual({
            field: 'KRONA_MODULE_TIMEOUT_MS',
            reason: 'invalid_value',
          });
        }
      });

      it('NaN, Infinity, -Infinity числом вызывают отказ invalid_value', () => {
        for (const badNum of [NaN, Infinity, -Infinity]) {
          const res = parseModuleCallLimits({
            KRONA_MODULE_TIMEOUT_MS: badNum as unknown as string,
          });
          expect(isErr(res)).toBe(true);
          if (isErr(res)) {
            expect(res.error).toBeInstanceOf(ValidationError);
            expect(res.error.details).toEqual({
              field: 'KRONA_MODULE_TIMEOUT_MS',
              reason: 'invalid_value',
            });
          }
        }
      });

      it('строка разбирается как у общего разбора', () => {
        // Строка с пробелами и плюсом
        const resStringOk = parseModuleCallLimits({
          KRONA_MODULE_TIMEOUT_MS: '  +5000  ',
          KRONA_MODULE_MAX_RESPONSE_BYTES: ' 2097152 ',
          KRONA_MODULE_MAX_ATTEMPTS: '+3',
        });
        expect(isOk(resStringOk)).toBe(true);
        if (isOk(resStringOk)) {
          expect(resStringOk.value.timeoutMs).toBe(5000);
          expect(resStringOk.value.maxResponseBytes).toBe(2097152);
          expect(resStringOk.value.maxAttempts).toBe(3);
        }

        // Пустая строка использует дефолты
        const resDefaults = parseModuleCallLimits({
          KRONA_MODULE_TIMEOUT_MS: '',
          KRONA_MODULE_MAX_RESPONSE_BYTES: '   ',
        });
        expect(isOk(resDefaults)).toBe(true);
        if (isOk(resDefaults)) {
          expect(resDefaults.value.timeoutMs).toBe(10000);
          expect(resDefaults.value.maxResponseBytes).toBe(1048576);
          expect(resDefaults.value.maxAttempts).toBe(5);
        }

        // Ошибочные строки (отрицательные, дробные, мусор)
        const resNeg = parseModuleCallLimits({ KRONA_MODULE_TIMEOUT_MS: '-5000' });
        expect(isErr(resNeg)).toBe(true);

        const resFloat = parseModuleCallLimits({ KRONA_MODULE_TIMEOUT_MS: '5000.5' });
        expect(isErr(resFloat)).toBe(true);

        const resHex = parseModuleCallLimits({ KRONA_MODULE_TIMEOUT_MS: '0x1000' });
        expect(isErr(resHex)).toBe(true);
      });
    });

    describe('остальные 7 потребителей отвергают number с reason invalid_value', () => {
      it('1. file-storage-config отвергает number', () => {
        const res = readFileStorageConfig({
          FILE_STORAGE_MAX_FILE_BYTES: 10485760 as unknown as string,
        });
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'FILE_STORAGE_MAX_FILE_BYTES',
            reason: 'invalid_value',
          });
        }
      });

      it('2. logging-config отвергает number', () => {
        const res = readLoggingConfig({
          LOG_MAX_FIELD_LENGTH: 1000 as unknown as string,
        });
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'LOG_MAX_FIELD_LENGTH',
            reason: 'invalid_value',
          });
        }
      });

      it('3. notification-config отвергает number', () => {
        const res = readNotificationConfig({
          NOTIFICATION_MAX_PER_HOUR: 100 as unknown as string,
        });
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'NOTIFICATION_MAX_PER_HOUR',
            reason: 'invalid_value',
          });
        }
      });

      it('4. password-policy-config отвергает number', () => {
        const res = readPasswordPolicyConfig({
          PASSWORD_MIN_LENGTH: 12 as unknown as string,
        });
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'PASSWORD_MIN_LENGTH',
            reason: 'invalid_value',
          });
        }
      });

      it('5. request-rate-limit отвергает number', () => {
        const res = readRequestRateLimitConfig({
          RATE_LIMIT_MAX_REQUESTS: 100 as unknown as string,
        });
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'RATE_LIMIT_MAX_REQUESTS',
            reason: 'invalid_value',
          });
        }
      });

      it('6. retention-config отвергает number', () => {
        const res = readRetentionConfig({
          ATTACHMENT_RETENTION_DAYS: 30 as unknown as string,
        });
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'ATTACHMENT_RETENTION_DAYS',
            reason: 'invalid_value',
          });
        }
      });

      it('7. password-reset-config отвергает number', () => {
        const res = readPasswordResetConfig({
          PASSWORD_RESET_LINK_TTL_MINUTES: 60 as unknown as string,
        });
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: 'PASSWORD_RESET_LINK_TTL_MINUTES',
            reason: 'invalid_value',
          });
        }
      });
    });
  });

  describe('Мутационные проверки (устойчивость тестов к поломкам)', () => {
    it('Порча (а): если parseStrictInt начнёт принимать number, К3 падает', () => {
      // Имитируем поведение функции, принимающей number
      const permissiveParser = (raw: unknown) => {
        if (typeof raw === 'number') return { ok: true, value: raw };
        return { ok: false };
      };
      const checkRes = permissiveParser(42);
      expect(checkRes.ok).toBe(true); // пермиссивный принимает

      // Но реальный parseStrictInt обязан падать:
      const realRes = parseStrictInt(42 as unknown as string, 'test', 10, 1, 100);
      expect(isErr(realRes)).toBe(true);
    });

    it("Порча (б): если STRICT_INT_REGEX допустит отрицательные знаки '-', К3 падает", () => {
      const flawedRegex = /^[+-]?\d+$/;
      expect(flawedRegex.test('-1')).toBe(true); // ошибочный regex пропускает -1

      // Реальный STRICT_INT_REGEX обязан отвергать:
      expect(STRICT_INT_REGEX.test('-1')).toBe(false);
      const res = parseStrictInt('-1', 'test', 10, -50, 100);
      expect(isErr(res)).toBe(true);
    });

    it("Порча (в): если parseStrictInt допустит дробные строки, К3 падает", () => {
      const res = parseStrictInt('4.2', 'test', 10, 1, 100);
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error.details.reason).toBe('invalid_value');
      }
    });

    it('Порча (г): дублирование parseStrictInt в другом файле роняет сторож К2', () => {
      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem(
              'parseStrictInt',
              'packages/config/src/strict-int.ts',
              'разбор целого из окружения в пакете настроек',
            ),
          ],
          files: [
            {
              fullPath: toPosix(path.resolve(REPO_ROOT, 'packages/config/src/strict-int.ts')),
              relativePath: 'packages/config/src/strict-int.ts',
              repoRelativePath: '/packages/config/src/strict-int.ts',
              content: 'export function parseStrictInt() {}\n',
              extension: '.ts',
            },
            {
              fullPath: toPosix(path.resolve(REPO_ROOT, 'packages/config/src/duplicate.ts')),
              relativePath: 'packages/config/src/duplicate.ts',
              repoRelativePath: '/packages/config/src/duplicate.ts',
              content: 'export function parseStrictInt() {}\n',
              extension: '.ts',
            },
          ],
        });
      }).toThrow(/parseStrictInt/);
    });
  });
});
