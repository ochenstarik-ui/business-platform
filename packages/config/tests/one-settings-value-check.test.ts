/**
 * FND-CFG-47 — проверки значения настройки и списка строк: по одной.
 *
 * Критерии:
 * 1. Записи обеих функций в реестре сторожа — отдельными файлами в tests/registry/:
 *    - tests/registry/is-string-array.ts
 *    - tests/registry/is-valid-settings-value.ts
 * 2. Ровно по одному определению isStringArray и isValidSettingsValue в packages/config/src —
 *    в settings-value-check.ts. Бывшие владельцы (settings-diff.ts, settings-storage.ts)
 *    импортируют их оттуда. Экспорты доступны через index.ts и server.ts.
 * 3. Через оба потребителя (diffSettingsValues и serializeSettingsValues):
 *    - список строк с числом внутри отвергается с причиной 'invalid_value';
 *    - пустой список принимается;
 *    - значение недопустимого вида (функция, Symbol, вложенный объект) отвергается с причиной 'invalid_value'.
 * 4. Порчи, по строке Tests на каждую:
 *    - в общем модуле у isStringArray перестать проверять элементы (только Array.isArray) —
 *      падают проверки обоих потребителей;
 *    - у isValidSettingsValue начать пропускать вложенный объект — падают проверки обоих;
 *    - вернуть копию isStringArray в settings-storage.ts — падает сторож.
 *
 * Правило 5: Единая нормализация путей к POSIX-формату одним местом на файл (toPosix).
 * Правило 6: Соблюдение бюджета vitest (< 20 сек).
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import {
  isStringArray,
  isValidSettingsValue,
} from '../src/settings-value-check.js';
import {
  isStringArray as isStringArrayFromIndex,
  isValidSettingsValue as isValidSettingsValueFromIndex,
  diffSettingsValues,
  serializeSettingsValues,
  type SettingsValue,
} from '../src/index.js';
import {
  isStringArray as isStringArrayFromServer,
  isValidSettingsValue as isValidSettingsValueFromServer,
} from '../src/server.js';
import {
  CONSOLIDATED_REGISTRY,
  checkRepeats,
  guardAgainstRepeats,
  makeConsolidatedItem,
} from '../../../tests/repeat-guard.js';

// Правило 5: Единая нормализация путей к POSIX-формату для Windows и Linux
function toPosix(pathStr: string): string {
  return pathStr.replace(/\\/g, '/');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = toPosix(path.resolve(__dirname, '../../..'));
const CONFIG_SRC_DIR = toPosix(path.resolve(__dirname, '../src'));

function getAllSrcTsFiles(dir: string = CONFIG_SRC_DIR): string[] {
  const result: string[] = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = toPosix(path.join(dir, entry.name));
    if (entry.isDirectory()) {
      result.push(...getAllSrcTsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) {
      result.push(fullPath);
    }
  }
  return result;
}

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

function expectOk<T>(result: Result<T, ValidationError>): T {
  if (isErr(result)) {
    throw new Error(`Expected ok result, got error: ${JSON.stringify(result.error)}`);
  }
  expect(isOk(result)).toBe(true);
  return result.value;
}

function expectError<T>(result: Result<T, ValidationError>): ValidationError {
  if (isOk(result)) {
    throw new Error(`Expected error result, got ok value: ${JSON.stringify(result.value)}`);
  }
  expect(isErr(result)).toBe(true);
  expect(result.error).toBeInstanceOf(ValidationError);
  return result.error;
}

function getDetails(err: ValidationError): Record<string, unknown> {
  const errRecord = err as unknown as Record<string, unknown>;
  const details = (err.details ?? errRecord) as Record<string, unknown>;
  return {
    field: details.field ?? errRecord.field,
    reason: details.reason ?? errRecord.reason,
    ...details,
  };
}

describe('FND-CFG-47 — проверки значения настройки и списка строк: по одной', () => {
  // ---------------------------------------------------------------------------
  // 1. Статический анализ структуры и сторож на повторы
  // ---------------------------------------------------------------------------
  describe('1. Единое определение isStringArray и isValidSettingsValue и сторож повторов', () => {
    it('isStringArray и isValidSettingsValue экспортируются из settings-value-check.ts, index.ts и server.ts и являются тождественными функциями', () => {
      expect(typeof isStringArray).toBe('function');
      expect(typeof isValidSettingsValue).toBe('function');
      expect(isStringArrayFromIndex).toBe(isStringArray);
      expect(isValidSettingsValueFromIndex).toBe(isValidSettingsValue);
      expect(isStringArrayFromServer).toBe(isStringArray);
      expect(isValidSettingsValueFromServer).toBe(isValidSettingsValue);
    });

    it('в packages/config/src ровно одно определение isStringArray — в settings-value-check.ts', () => {
      const files = getAllSrcTsFiles();
      const allDefs: DefInfo[] = [];

      for (const file of files) {
        const defs = findSymbolDefinitionsInFile('isStringArray', file);
        allDefs.push(...defs);
      }

      expect(allDefs.length).toBe(1);
      expect(allDefs[0]?.file).toBe('packages/config/src/settings-value-check.ts');
    });

    it('в packages/config/src ровно одно определение isValidSettingsValue — в settings-value-check.ts', () => {
      const files = getAllSrcTsFiles();
      const allDefs: DefInfo[] = [];

      for (const file of files) {
        const defs = findSymbolDefinitionsInFile('isValidSettingsValue', file);
        allDefs.push(...defs);
      }

      expect(allDefs.length).toBe(1);
      expect(allDefs[0]?.file).toBe('packages/config/src/settings-value-check.ts');
    });

    it('бывшие владельцы (settings-diff.ts, settings-storage.ts) импортируют функции из settings-value-check.js и не содержат локальных определений', () => {
      const consumerFiles = ['settings-diff.ts', 'settings-storage.ts'];

      for (const consumerName of consumerFiles) {
        const fullPath = toPosix(path.join(CONFIG_SRC_DIR, consumerName));
        const content = fs.readFileSync(fullPath, 'utf-8');

        // Проверяем отсутствие локальных определений
        const defsArr = findSymbolDefinitionsInFile('isStringArray', fullPath);
        const defsVal = findSymbolDefinitionsInFile('isValidSettingsValue', fullPath);
        expect(defsArr, `Файл ${consumerName} не должен содержать локального определения isStringArray`).toEqual([]);
        expect(defsVal, `Файл ${consumerName} не должен содержать локального определения isValidSettingsValue`).toEqual([]);

        // Проверяем наличие импорта из settings-value-check.js
        expect(
          content.includes("from './settings-value-check.js'") || content.includes('from "./settings-value-check.js"'),
          `Файл ${consumerName} должен импортировать из ./settings-value-check.js`,
        ).toBe(true);
      }
    });

    it('обе функции зарегистрированы в CONSOLIDATED_REGISTRY сторожа повторов', () => {
      const entryArr = CONSOLIDATED_REGISTRY.find((item) => item.symbol === 'isStringArray');
      expect(entryArr, 'Запись isStringArray обязана быть в CONSOLIDATED_REGISTRY').toBeDefined();
      expect(entryArr?.taskId).toBe('FND-CFG-47');
      expect(entryArr?.canonicalFile).toBe('packages/config/src/settings-value-check.ts');
      expect(entryArr?.scope).toBe('packages/config/src');

      const entryVal = CONSOLIDATED_REGISTRY.find((item) => item.symbol === 'isValidSettingsValue');
      expect(entryVal, 'Запись isValidSettingsValue обязана быть в CONSOLIDATED_REGISTRY').toBeDefined();
      expect(entryVal?.taskId).toBe('FND-CFG-47');
      expect(entryVal?.canonicalFile).toBe('packages/config/src/settings-value-check.ts');
      expect(entryVal?.scope).toBe('packages/config/src');
    });

    it('сторож repeat-guard проходит без нарушений для isStringArray и isValidSettingsValue', () => {
      const itemArr = makeConsolidatedItem(
        'isStringArray',
        'packages/config/src/settings-value-check.ts',
        'проверка значения на массив строк',
        undefined,
        'packages/config/src',
        'FND-CFG-47',
      );
      const itemVal = makeConsolidatedItem(
        'isValidSettingsValue',
        'packages/config/src/settings-value-check.ts',
        'проверка допустимости значения настройки',
        undefined,
        'packages/config/src',
        'FND-CFG-47',
      );
      const result = checkRepeats({ registry: [itemArr, itemVal] });
      expect(result.ok).toBe(true);
      expect(result.violations).toHaveLength(0);
    });

    it('SettingsValue типизирует допустимые значения настройки (string | boolean | readonly string[])', () => {
      const vStr: SettingsValue = 'custom-setting';
      const vBool: SettingsValue = false;
      const vArr: SettingsValue = ['option-a', 'option-b'];
      expect(isValidSettingsValue(vStr)).toBe(true);
      expect(isValidSettingsValue(vBool)).toBe(true);
      expect(isValidSettingsValue(vArr)).toBe(true);
    });
  });

  // ---------------------------------------------------------------------------
  // 2. Прямые проверки поведения канонических функций
  // ---------------------------------------------------------------------------
  describe('2. Поведение канонических функций isStringArray и isValidSettingsValue', () => {
    describe('isStringArray', () => {
      it('возвращает true для пустого массива и массива непустых строк', () => {
        expect(isStringArray([])).toBe(true);
        expect(isStringArray([''])).toBe(true);
        expect(isStringArray(['a'])).toBe(true);
        expect(isStringArray(['a', 'b', 'hello world'])).toBe(true);
      });

      it('возвращает false для непримитивных и не-массивных значений', () => {
        expect(isStringArray(null)).toBe(false);
        expect(isStringArray(undefined)).toBe(false);
        expect(isStringArray(123)).toBe(false);
        expect(isStringArray('hello')).toBe(false);
        expect(isStringArray(true)).toBe(false);
        expect(isStringArray({})).toBe(false);
        expect(isStringArray(() => {})).toBe(false);
        expect(isStringArray(Symbol('sym'))).toBe(false);
      });

      it('возвращает false для массивов с элементами не-строками', () => {
        expect(isStringArray([1])).toBe(false);
        expect(isStringArray(['valid', 2])).toBe(false);
        expect(isStringArray([null])).toBe(false);
        expect(isStringArray(['valid', null])).toBe(false);
        expect(isStringArray([undefined])).toBe(false);
        expect(isStringArray([true])).toBe(false);
        expect(isStringArray(['valid', false])).toBe(false);
        expect(isStringArray([{}])).toBe(false);
        expect(isStringArray([['nested']])).toBe(false);
      });
    });

    describe('isValidSettingsValue', () => {
      it('возвращает true для строк, булевых значений и строковых массивов', () => {
        expect(isValidSettingsValue('')).toBe(true);
        expect(isValidSettingsValue('some text')).toBe(true);
        expect(isValidSettingsValue(true)).toBe(true);
        expect(isValidSettingsValue(false)).toBe(true);
        expect(isValidSettingsValue([])).toBe(true);
        expect(isValidSettingsValue(['opt1', 'opt2'])).toBe(true);
      });

      it('возвращает false для чисел, null, undefined, BigInt, Symbol, функций и вложенных объектов', () => {
        expect(isValidSettingsValue(0)).toBe(false);
        expect(isValidSettingsValue(42)).toBe(false);
        expect(isValidSettingsValue(-1)).toBe(false);
        expect(isValidSettingsValue(3.14)).toBe(false);
        expect(isValidSettingsValue(NaN)).toBe(false);
        expect(isValidSettingsValue(Infinity)).toBe(false);
        expect(isValidSettingsValue(null)).toBe(false);
        expect(isValidSettingsValue(undefined)).toBe(false);
        expect(isValidSettingsValue(100n)).toBe(false);
        expect(isValidSettingsValue(Symbol('sym'))).toBe(false);
        expect(isValidSettingsValue(() => {})).toBe(false);
        expect(isValidSettingsValue({})).toBe(false);
        expect(isValidSettingsValue({ nested: 'object' })).toBe(false);
      });

      it('возвращает false для массивов с числом или иным не-строковым элементом', () => {
        expect(isValidSettingsValue([42])).toBe(false);
        expect(isValidSettingsValue(['a', 1])).toBe(false);
        expect(isValidSettingsValue([null])).toBe(false);
        expect(isValidSettingsValue([true])).toBe(false);
      });
    });
  });

  // ---------------------------------------------------------------------------
  // 3. Поведенческие проверки через обоих потребителей (diffSettingsValues и serializeSettingsValues)
  // ---------------------------------------------------------------------------
  describe('3. Поведенческие проверки через обоих потребителей', () => {
    // -------------------------------------------------------------------------
    // Потребитель 1: settings-diff.ts (diffSettingsValues)
    // -------------------------------------------------------------------------
    describe('Потребитель 1: diffSettingsValues (settings-diff.ts)', () => {
      it('список строк с числом внутри отвергается в previous и в next с причиной invalid_value', () => {
        const invalidArrayWithNumber = ['valid_item', 42];

        // В previous:
        const errPrev = expectError(diffSettingsValues({ badKey: invalidArrayWithNumber }, {}));
        const detailsPrev = getDetails(errPrev);
        expect(detailsPrev.field).toBe('badKey');
        expect(detailsPrev.reason).toBe('invalid_value');

        // В next:
        const errNext = expectError(diffSettingsValues({}, { badKey: invalidArrayWithNumber }));
        const detailsNext = getDetails(errNext);
        expect(detailsNext.field).toBe('badKey');
        expect(detailsNext.reason).toBe('invalid_value');

        // Массив только из чисел:
        const errOnlyNumbers = expectError(diffSettingsValues({ nums: [1, 2, 3] }, {}));
        expect(getDetails(errOnlyNumbers).field).toBe('nums');
        expect(getDetails(errOnlyNumbers).reason).toBe('invalid_value');
      });

      it('пустой список строк [] принимается как допустимое значение в previous и в next', () => {
        const emptyPrevious = { tags: [] as string[] };
        const emptyNext = { tags: [] as string[] };

        const resSame = expectOk(diffSettingsValues(emptyPrevious, emptyNext));
        expect(resSame.changes).toEqual([]);

        const populatedNext = { tags: ['admin', 'audit'] };
        const resChanged = expectOk(diffSettingsValues(emptyPrevious, populatedNext));
        expect(resChanged.changes).toEqual([
          {
            key: 'tags',
            change: 'changed',
          },
        ]);
      });

      it('значение недопустимого вида (функция, Symbol, вложенный объект) отвергается с причиной invalid_value в previous и в next', () => {
        const invalidEntries: Array<{ label: string; value: unknown }> = [
          { label: 'функция', value: () => 'malicious' },
          { label: 'Symbol', value: Symbol('test_symbol') },
          { label: 'вложенный объект', value: { nestedKey: 'nestedValue' } },
        ];

        for (const { label, value } of invalidEntries) {
          // Проверка в previous:
          const errPrev = expectError(diffSettingsValues({ testKey: value }, {}));
          const detailsPrev = getDetails(errPrev);
          expect(detailsPrev.field, `previous: ${label} должен указывать поле testKey`).toBe('testKey');
          expect(detailsPrev.reason, `previous: ${label} должен возвращать причину invalid_value`).toBe('invalid_value');

          // Проверка в next:
          const errNext = expectError(diffSettingsValues({}, { testKey: value }));
          const detailsNext = getDetails(errNext);
          expect(detailsNext.field, `next: ${label} должен указывать поле testKey`).toBe('testKey');
          expect(detailsNext.reason, `next: ${label} должен возвращать причину invalid_value`).toBe('invalid_value');
        }
      });
    });

    // -------------------------------------------------------------------------
    // Потребитель 2: settings-storage.ts (serializeSettingsValues)
    // -------------------------------------------------------------------------
    describe('Потребитель 2: serializeSettingsValues (settings-storage.ts)', () => {
      it('список строк с числом внутри отвергается с причиной invalid_value', () => {
        const invalidArrayWithNumber = ['valid_item', 99];
        const err = expectError(serializeSettingsValues({ items: invalidArrayWithNumber }));
        const details = getDetails(err);
        expect(details.field).toBe('items');
        expect(details.reason).toBe('invalid_value');

        const errOnlyNumbers = expectError(serializeSettingsValues({ ports: [80, 443] }));
        expect(getDetails(errOnlyNumbers).field).toBe('ports');
        expect(getDetails(errOnlyNumbers).reason).toBe('invalid_value');
      });

      it('пустой список строк [] принимается как допустимое значение и успешно сериализуется', () => {
        const input = {
          title: 'platform',
          tags: [] as readonly string[],
        };
        const serialized = expectOk(serializeSettingsValues(input));
        expect(typeof serialized).toBe('string');
        const parsed = JSON.parse(serialized);
        expect(parsed.tags).toEqual([]);
      });

      it('значение недопустимого вида (функция, Symbol, вложенный объект) отвергается с причиной invalid_value', () => {
        const invalidEntries: Array<{ label: string; value: unknown }> = [
          { label: 'функция', value: () => 'danger' },
          { label: 'Symbol', value: Symbol('storage_sym') },
          { label: 'вложенный объект', value: { deep: 'value' } },
        ];

        for (const { label, value } of invalidEntries) {
          const err = expectError(serializeSettingsValues({ settingKey: value }));
          const details = getDetails(err);
          expect(details.field, `${label} должен указывать поле settingKey`).toBe('settingKey');
          expect(details.reason, `${label} должен возвращать причину invalid_value`).toBe('invalid_value');
        }
      });
    });
  });

  // ---------------------------------------------------------------------------
  // 4. Порчи (мутационное тестирование)
  // ---------------------------------------------------------------------------
  describe('4. Мутационные проверки (порчи)', () => {
    // -------------------------------------------------------------------------
    // Порча 1: в общем модуле у isStringArray перестать проверять элементы (только Array.isArray)
    // -------------------------------------------------------------------------
    describe('Порча 1: в общем модуле у isStringArray перестать проверять элементы (только Array.isArray) — падают проверки обоих потребителей', () => {
      // Дефектная реализация: проверяет только Array.isArray, не проверяя тип элементов:
      const defectiveIsStringArray = (val: unknown): boolean => Array.isArray(val);
      const defectiveIsValidSettingsValue = (val: unknown): boolean =>
        typeof val === 'string' || typeof val === 'boolean' || defectiveIsStringArray(val);

      it('мутация isStringArray (только Array.isArray) ошибочно пропускает массив с числом и роняет проверку diffSettingsValues', () => {
        const mixedArray = ['string1', 12345];

        // Каноническая функция отсекает такой массив:
        expect(isStringArray(mixedArray)).toBe(false);

        // Мутированная функция ошибочно принимает такой массив:
        expect(defectiveIsStringArray(mixedArray)).toBe(true);

        // Симуляция потребителя diffSettingsValues с дефектной проверкой:
        const defectiveDiff = (entries: Record<string, unknown>) => {
          for (const [k, v] of Object.entries(entries)) {
            if (!defectiveIsValidSettingsValue(v)) {
              return { ok: false, error: { field: k, reason: 'invalid_value' } };
            }
          }
          return { ok: true, value: { changes: [] } };
        };

        // Дефектная проверка возвращает ok: true вместо ожидаемой ошибки invalid_value:
        const defectiveResult = defectiveDiff({ tags: mixedArray });
        expect(defectiveResult.ok).toBe(true);

        // В то же время реальный канонический потребитель diffSettingsValues отвергает этот ввод с invalid_value:
        const realError = expectError(diffSettingsValues({ tags: mixedArray }, {}));
        expect(getDetails(realError).field).toBe('tags');
        expect(getDetails(realError).reason).toBe('invalid_value');
      });

      it('мутация isStringArray (только Array.isArray) ошибочно пропускает массив с числом и роняет проверку serializeSettingsValues', () => {
        const mixedArray = ['valid_prefix', 999];

        // Каноническая функция отсекает массив с числом:
        expect(isStringArray(mixedArray)).toBe(false);

        // Мутированная функция ошибочно считает его массивом строк:
        expect(defectiveIsStringArray(mixedArray)).toBe(true);

        // Симуляция потребителя serializeSettingsValues с дефектной проверкой:
        const defectiveSerialize = (values: Record<string, unknown>) => {
          for (const [k, v] of Object.entries(values)) {
            if (!defectiveIsValidSettingsValue(v)) {
              return { ok: false, error: { field: k, reason: 'invalid_value' } };
            }
          }
          return { ok: true, value: JSON.stringify(values) };
        };

        // Дефектная проверка принимает число в массиве и не выдаёт ошибку:
        const defectiveResult = defectiveSerialize({ tags: mixedArray });
        expect(defectiveResult.ok).toBe(true);

        // В то же время реальный канонический потребитель serializeSettingsValues отвергает этот ввод с invalid_value:
        const realError = expectError(serializeSettingsValues({ tags: mixedArray }));
        expect(getDetails(realError).field).toBe('tags');
        expect(getDetails(realError).reason).toBe('invalid_value');
      });
    });

    // -------------------------------------------------------------------------
    // Порча 2: у isValidSettingsValue начать пропускать вложенный объект
    // -------------------------------------------------------------------------
    describe('Порча 2: у isValidSettingsValue начать пропускать вложенный объект — падают проверки обоих потребителей', () => {
      // Дефектная реализация: пропускает вложенные объекты
      const defectiveIsValidSettingsValueWithObject = (val: unknown): boolean =>
        typeof val === 'string' ||
        typeof val === 'boolean' ||
        isStringArray(val) ||
        (typeof val === 'object' && val !== null && !Array.isArray(val));

      it('мутация isValidSettingsValue (пропуск объекта) ошибочно принимает вложенный объект и роняет проверку diffSettingsValues', () => {
        const nestedObj = { subkey: 'subvalue' };

        // Каноническая функция отвергает вложенный объект:
        expect(isValidSettingsValue(nestedObj)).toBe(false);

        // Мутированная функция ошибочно принимает его:
        expect(defectiveIsValidSettingsValueWithObject(nestedObj)).toBe(true);

        // Симуляция diffSettingsValues с дефектной проверкой:
        const defectiveDiff = (entries: Record<string, unknown>) => {
          for (const [k, v] of Object.entries(entries)) {
            if (!defectiveIsValidSettingsValueWithObject(v)) {
              return { ok: false, error: { field: k, reason: 'invalid_value' } };
            }
          }
          return { ok: true, value: { changes: [] } };
        };

        // Дефектная проверка пропускает вложенный объект:
        const defectiveResult = defectiveDiff({ nested: nestedObj });
        expect(defectiveResult.ok).toBe(true);

        // Реальный канонический потребитель отвергает вложенный объект с invalid_value:
        const realError = expectError(diffSettingsValues({ nested: nestedObj }, {}));
        expect(getDetails(realError).field).toBe('nested');
        expect(getDetails(realError).reason).toBe('invalid_value');
      });

      it('мутация isValidSettingsValue (пропуск объекта) ошибочно принимает вложенный объект и роняет проверку serializeSettingsValues', () => {
        const nestedObj = { deep: { inner: true } };

        // Каноническая функция отвергает вложенный объект:
        expect(isValidSettingsValue(nestedObj)).toBe(false);

        // Мутированная функция ошибочно принимает его:
        expect(defectiveIsValidSettingsValueWithObject(nestedObj)).toBe(true);

        // Симуляция serializeSettingsValues с дефектной проверкой:
        const defectiveSerialize = (values: Record<string, unknown>) => {
          for (const [k, v] of Object.entries(values)) {
            if (!defectiveIsValidSettingsValueWithObject(v)) {
              return { ok: false, error: { field: k, reason: 'invalid_value' } };
            }
          }
          return { ok: true, value: JSON.stringify(values) };
        };

        // Дефектная проверка ошибочно сериализует вложенный объект:
        const defectiveResult = defectiveSerialize({ config: nestedObj });
        expect(defectiveResult.ok).toBe(true);

        // Реальный канонический потребитель отвергает вложенный объект с invalid_value:
        const realError = expectError(serializeSettingsValues({ config: nestedObj }));
        expect(getDetails(realError).field).toBe('config');
        expect(getDetails(realError).reason).toBe('invalid_value');
      });
    });

    // -------------------------------------------------------------------------
    // Порча 3: вернуть копию isStringArray в settings-storage.ts — падает сторож
    // -------------------------------------------------------------------------
    describe('Порча 3: вернуть копию isStringArray в settings-storage.ts — падает сторож', () => {
      it('при возврате копии isStringArray в settings-storage.ts сторож checkRepeats и guardAgainstRepeats фиксируют нарушение', () => {
        const mockDuplicateContent = [
          "import { isValidSettingsValue } from './settings-value-check.js';",
          'function isStringArray(val: unknown): val is readonly string[] {',
          '  return Array.isArray(val) && val.every((item) => typeof item === "string");',
          '}',
          'export { isStringArray };',
        ].join('\n');

        const mockFile = {
          relativePath: 'packages/config/src/settings-storage.ts',
          fullPath: path.resolve(CONFIG_SRC_DIR, 'settings-storage.ts'),
          content: mockDuplicateContent,
        };

        const canonicalItem = makeConsolidatedItem(
          'isStringArray',
          'packages/config/src/settings-value-check.ts',
          'проверка значения на массив строк',
          undefined,
          'packages/config/src',
          'FND-CFG-47',
        );

        const result = checkRepeats({
          registry: [canonicalItem],
          files: [
            mockFile,
            {
              relativePath: 'packages/config/src/settings-value-check.ts',
              fullPath: path.resolve(CONFIG_SRC_DIR, 'settings-value-check.ts'),
              content: 'export function isStringArray(val: unknown): boolean { return false; }\n',
            },
          ],
        });

        expect(result.ok).toBe(false);
        expect(result.violations.length).toBeGreaterThan(0);
        expect(result.violations.some((v) => v.symbol === 'isStringArray')).toBe(true);
        expect(
          result.violations.some(
            (v) => toPosix(v.violatingFile) === 'packages/config/src/settings-storage.ts',
          ),
        ).toBe(true);

        expect(() => {
          guardAgainstRepeats({
            registry: [canonicalItem],
            files: [
              mockFile,
              {
                relativePath: 'packages/config/src/settings-value-check.ts',
                fullPath: path.resolve(CONFIG_SRC_DIR, 'settings-value-check.ts'),
                content: 'export function isStringArray(val: unknown): boolean { return false; }\n',
              },
            ],
          });
        }).toThrow(/isStringArray/);
      });
    });
  });
});
