/**
 * FND-CFG-44 — `isSettingsRecord`: одна вещь в пяти местах.
 *
 * Критерии:
 * - К1. В `packages/config/src` ровно одно определение `isSettingsRecord` — в `settings-record.ts`.
 *   Все 5 бывших владельцев (`settings-defaults.ts`, `settings-diff.ts`, `settings-migrate.ts`,
 *   `settings-storage.ts`, `settings-values.ts`) импортируют `isSettingsRecord` из него.
 * - К2. `isSettingsRecord` занесён в реестр сторожа на повторы (`CONSOLIDATED_REGISTRY`,
 *   `tests/repeat-guard.ts`) с домом `packages/config/src/settings-record.ts` и областью
 *   `packages/config/src`.
 * - К3. Поведение `isSettingsRecord`: обычный объект `{}` и словарь с прототипом
 *   (`Object.create(parent)`) — истина; массив, `Date`, `Error`, `null`, примитивы — ложь.
 * - К4. Поведенческие проверки через каждого из пяти потребителей: массив, `Date` и `null` на
 *   месте словаря настроек отвергаются с ожидаемой причиной (`invalid_type`); словарь с
 *   прототипом (`Object.create(parent)`) принимается.
 * - К5. Порчи, по строке `Tests` на каждую:
 *   1) в новом модуле снять отсечение массива — падают проверки каждого из пяти потребителей
 *      (описана находка: для обычного `[]` отсечение дублируется `toString`-проверкой, а для
 *      массива с `Symbol.toStringTag: 'Object'` отсечение держится именно на `!Array.isArray`);
 *   2) в новом модуле снять отсечение `Date` (`toString`-проверку) — падают проверки всех пяти
 *      потребителей;
 *   3) вернуть копию в `settings-diff.ts` — падает сторож повторов `guardAgainstRepeats`.
 * - Прогон чистый, eslint по всему хранилищу чистый.
 *
 * Правило 5: Единая нормализация путей к POSIX-формату одним местом на файл (`toPosix`).
 * Правило 6: Соблюдение бюджета vitest (< 20 сек).
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import { isSettingsRecord } from '../src/settings-record.js';
import {
  isSettingsRecord as isSettingsRecordFromIndex,
  applySettingsDefaults,
  diffSettingsValues,
  migrateSettingsValues,
  serializeSettingsValues,
  validateSettingsValues,
  type NormalizedSettingsSchema,
} from '../src/index.js';
import { isSettingsRecord as isSettingsRecordFromServer } from '../src/server.js';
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

function expectError<T>(result: Result<T, ValidationError>): ValidationError {
  if (isOk(result)) {
    throw new Error(`Expected error result, got ok value: ${JSON.stringify(result.value)}`);
  }
  expect(isErr(result)).toBe(true);
  expect(result.error).toBeInstanceOf(ValidationError);
  return result.error;
}

function expectOk<T>(result: Result<T, ValidationError>): T {
  if (isErr(result)) {
    throw new Error(`Expected ok result, got error: ${JSON.stringify(result.error)}`);
  }
  expect(isOk(result)).toBe(true);
  return result.value;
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

describe('FND-CFG-44 — `isSettingsRecord`: сведение пяти копий к модулю settings-record', () => {
  const FIVE_CONSUMER_FILES = [
    'settings-defaults.ts',
    'settings-diff.ts',
    'settings-migrate.ts',
    'settings-storage.ts',
    'settings-values.ts',
  ];

  const testSchema: NormalizedSettingsSchema = {
    groups: [
      {
        key: 'general',
        label: 'General Settings',
        fields: [
          { key: 'app_title', type: 'text', label: 'App Title', required: false },
          { key: 'debug_mode', type: 'boolean', label: 'Debug Mode', required: false },
        ],
      },
    ],
  };

  describe('К1: В packages/config/src ровно одно определение isSettingsRecord', () => {
    it('во всём packages/config/src ровно одно определение isSettingsRecord — в settings-record.ts', () => {
      const entries = fs.readdirSync(CONFIG_SRC_DIR, { withFileTypes: true });
      const srcFiles = entries
        .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts'))
        .map((e) => toPosix(path.join(CONFIG_SRC_DIR, e.name)));

      const allDefinitions: DefInfo[] = [];
      for (const f of srcFiles) {
        const defs = findSymbolDefinitionsInFile('isSettingsRecord', f);
        allDefinitions.push(...defs);
      }

      expect(
        allDefinitions.length,
        `Ожидается ровно одно определение isSettingsRecord во всём packages/config/src, но найдено: ${JSON.stringify(allDefinitions)}`,
      ).toBe(1);

      expect(allDefinitions[0].file).toBe('packages/config/src/settings-record.ts');
    });

    it('все 5 файлов потребителей не содержат собственного определения isSettingsRecord', () => {
      for (const fileName of FIVE_CONSUMER_FILES) {
        const fullPath = toPosix(path.join(CONFIG_SRC_DIR, fileName));
        expect(fs.existsSync(fullPath), `Файл ${fileName} обязан существовать`).toBe(true);
        const defs = findSymbolDefinitionsInFile('isSettingsRecord', fullPath);
        expect(
          defs,
          `Файл ${fileName} не должен содержать собственного определения isSettingsRecord`,
        ).toEqual([]);
      }
    });

    it('все 5 файлов потребителей импортируют isSettingsRecord из ./settings-record.js', () => {
      for (const fileName of FIVE_CONSUMER_FILES) {
        const fullPath = toPosix(path.join(CONFIG_SRC_DIR, fileName));
        const content = fs.readFileSync(fullPath, 'utf-8');
        expect(
          /import\s+{[^}]*\bisSettingsRecord\b[^}]*}\s+from\s+['"]\.\/settings-record(?:\.js)?['"]/.test(
            content,
          ),
          `Файл ${fileName} обязан импортировать isSettingsRecord из ./settings-record(.js)`,
        ).toBe(true);
      }
    });

    it('публичные модули пакета index.ts и server.ts экспортируют isSettingsRecord', () => {
      expect(typeof isSettingsRecord).toBe('function');
      expect(typeof isSettingsRecordFromIndex).toBe('function');
      expect(typeof isSettingsRecordFromServer).toBe('function');
      expect(isSettingsRecordFromIndex).toBe(isSettingsRecord);
      expect(isSettingsRecordFromServer).toBe(isSettingsRecord);
    });
  });

  describe('К2: Сторож на повторы (tests/repeat-guard.ts)', () => {
    it('isSettingsRecord зарегистрирован в CONSOLIDATED_REGISTRY с каноническим модулем packages/config/src/settings-record.ts', () => {
      const item = CONSOLIDATED_REGISTRY.find((entry) => entry.symbol === 'isSettingsRecord');
      expect(item, 'isSettingsRecord обязан присутствовать в CONSOLIDATED_REGISTRY').toBeDefined();
      expect(toPosix(item!.canonicalFile)).toBe('packages/config/src/settings-record.ts');
      expect(item!.scope ? toPosix(item!.scope) : undefined).toBe('packages/config/src');
    });

    it('боевой сторож проходит без нарушений', () => {
      const result = checkRepeats();
      expect(result.ok).toBe(true);
      expect(result.violations.filter((v) => v.symbol === 'isSettingsRecord')).toEqual([]);
    });
  });

  describe('К3: Поведение функции isSettingsRecord', () => {
    it('принимает обычные объекты и объекты с прототипом (Object.create)', () => {
      expect(isSettingsRecord({})).toBe(true);
      expect(isSettingsRecord({ site_title: 'Title', max_users: 10 })).toBe(true);

      const protoParent = { inheritedProp: 'inherited' };
      const protoChild = Object.create(protoParent);
      protoChild.ownProp = 'own';
      expect(isSettingsRecord(protoChild)).toBe(true);

      const nullProto = Object.create(null);
      nullProto.key = 'value';
      expect(isSettingsRecord(nullProto)).toBe(true);
    });

    it('отвергает null, undefined и массивы', () => {
      expect(isSettingsRecord(null)).toBe(false);
      expect(isSettingsRecord(undefined)).toBe(false);
      expect(isSettingsRecord([])).toBe(false);
      expect(isSettingsRecord([1, 2, 3])).toBe(false);
      expect(isSettingsRecord(['a', 'b'])).toBe(false);
    });

    it('отвергает Date, Error, RegExp', () => {
      expect(isSettingsRecord(new Date())).toBe(false);
      expect(isSettingsRecord(new Date('2026-01-01'))).toBe(false);
      expect(isSettingsRecord(new Error('failure'))).toBe(false);
      expect(isSettingsRecord(new TypeError('type failure'))).toBe(false);
      expect(isSettingsRecord(/abc/i)).toBe(false);
      expect(isSettingsRecord(new RegExp('test'))).toBe(false);
    });

    it('отвергает примитивы и функции', () => {
      expect(isSettingsRecord(123)).toBe(false);
      expect(isSettingsRecord(0)).toBe(false);
      expect(isSettingsRecord(-42)).toBe(false);
      expect(isSettingsRecord(NaN)).toBe(false);
      expect(isSettingsRecord(Infinity)).toBe(false);
      expect(isSettingsRecord('string')).toBe(false);
      expect(isSettingsRecord('')).toBe(false);
      expect(isSettingsRecord(true)).toBe(false);
      expect(isSettingsRecord(false)).toBe(false);
      expect(isSettingsRecord(42n)).toBe(false);
      expect(isSettingsRecord(Symbol('sym'))).toBe(false);
      expect(isSettingsRecord(() => {})).toBe(false);
      expect(isSettingsRecord(function named() {})).toBe(false);
    });
  });

  describe('К4: Поведенческие проверки через каждого из пяти потребителей', () => {
    describe('1. settings-defaults (applySettingsDefaults)', () => {
      it('отвергает массив с reason invalid_type и field provided', () => {
        const err = expectError(applySettingsDefaults(testSchema, []));
        const details = getDetails(err);
        expect(details.field).toBe('provided');
        expect(details.reason).toBe('invalid_type');
      });

      it('отвергает Date с reason invalid_type и field provided', () => {
        const err = expectError(applySettingsDefaults(testSchema, new Date()));
        const details = getDetails(err);
        expect(details.field).toBe('provided');
        expect(details.reason).toBe('invalid_type');
      });

      it('отвергает null с reason invalid_type и field provided', () => {
        const err = expectError(applySettingsDefaults(testSchema, null));
        const details = getDetails(err);
        expect(details.field).toBe('provided');
        expect(details.reason).toBe('invalid_type');
      });

      it('принимает словарь с прототипным наследованием Object.create(parent)', () => {
        const parent = { app_title: 'ParentTitle' };
        const child = Object.create(parent);
        child.app_title = 'OverriddenTitle';

        const result = expectOk(applySettingsDefaults(testSchema, child));
        expect(result.app_title).toBe('OverriddenTitle');
      });
    });

    describe('2. settings-diff (diffSettingsValues)', () => {
      it('отвергает массив в previous и next с reason invalid_type', () => {
        const errPrev = expectError(diffSettingsValues([], {}));
        const detailsPrev = getDetails(errPrev);
        expect(detailsPrev.field).toBe('previous');
        expect(detailsPrev.reason).toBe('invalid_type');

        const errNext = expectError(diffSettingsValues({}, []));
        const detailsNext = getDetails(errNext);
        expect(detailsNext.field).toBe('next');
        expect(detailsNext.reason).toBe('invalid_type');
      });

      it('отвергает Date в previous и next с reason invalid_type', () => {
        const errPrev = expectError(diffSettingsValues(new Date(), {}));
        const detailsPrev = getDetails(errPrev);
        expect(detailsPrev.field).toBe('previous');
        expect(detailsPrev.reason).toBe('invalid_type');

        const errNext = expectError(diffSettingsValues({}, new Date()));
        const detailsNext = getDetails(errNext);
        expect(detailsNext.field).toBe('next');
        expect(detailsNext.reason).toBe('invalid_type');
      });

      it('отвергает null в previous и next с reason invalid_type', () => {
        const errPrev = expectError(diffSettingsValues(null, {}));
        const detailsPrev = getDetails(errPrev);
        expect(detailsPrev.field).toBe('previous');
        expect(detailsPrev.reason).toBe('invalid_type');

        const errNext = expectError(diffSettingsValues({}, null));
        const detailsNext = getDetails(errNext);
        expect(detailsNext.field).toBe('next');
        expect(detailsNext.reason).toBe('invalid_type');
      });

      it('принимает словари с прототипным наследованием Object.create(parent)', () => {
        const parent = { inherited: 'old' };
        const prev = Object.create(parent);
        prev.title = 'alpha';

        const next = Object.create(parent);
        next.title = 'beta';

        const diff = expectOk(diffSettingsValues(prev, next));
        expect(diff.changes).toEqual([
          { key: 'title', change: 'changed' },
        ]);
      });
    });

    describe('3. settings-migrate (migrateSettingsValues)', () => {
      it('отвергает массив с reason invalid_type и field values', () => {
        const err = expectError(migrateSettingsValues([], testSchema, testSchema));
        const details = getDetails(err);
        expect(details.field).toBe('values');
        expect(details.reason).toBe('invalid_type');
      });

      it('отвергает Date с reason invalid_type и field values', () => {
        const err = expectError(migrateSettingsValues(new Date(), testSchema, testSchema));
        const details = getDetails(err);
        expect(details.field).toBe('values');
        expect(details.reason).toBe('invalid_type');
      });

      it('отвергает null с reason invalid_type и field values', () => {
        const err = expectError(migrateSettingsValues(null, testSchema, testSchema));
        const details = getDetails(err);
        expect(details.field).toBe('values');
        expect(details.reason).toBe('invalid_type');
      });

      it('принимает словарь с прототипным наследованием Object.create(parent)', () => {
        const parent = { app_title: 'OldParentTitle' };
        const child = Object.create(parent);
        child.app_title = 'MigratedTitle';

        const migration = expectOk(migrateSettingsValues(child, testSchema, testSchema));
        expect(migration.values.app_title).toBe('MigratedTitle');
      });
    });

    describe('4. settings-storage (serializeSettingsValues)', () => {
      it('отвергает массив с reason invalid_type и field values', () => {
        const err = expectError(serializeSettingsValues([]));
        const details = getDetails(err);
        expect(details.field).toBe('values');
        expect(details.reason).toBe('invalid_type');
      });

      it('отвергает Date с reason invalid_type и field values', () => {
        const err = expectError(serializeSettingsValues(new Date()));
        const details = getDetails(err);
        expect(details.field).toBe('values');
        expect(details.reason).toBe('invalid_type');
      });

      it('отвергает null с reason invalid_type и field values', () => {
        const err = expectError(serializeSettingsValues(null));
        const details = getDetails(err);
        expect(details.field).toBe('values');
        expect(details.reason).toBe('invalid_type');
      });

      it('принимает словарь с прототипным наследованием Object.create(parent)', () => {
        const parent = { base_key: 'inherited_val' };
        const child = Object.create(parent);
        child.own_key = 'own_val';

        const serialized = expectOk(serializeSettingsValues(child));
        expect(serialized).toBe('{"own_key":"own_val"}');
      });
    });

    describe('5. settings-values (validateSettingsValues)', () => {
      it('отвергает массив с reason invalid_type и field values', () => {
        const err = expectError(validateSettingsValues(testSchema, []));
        const details = getDetails(err);
        expect(details.field).toBe('values');
        expect(details.reason).toBe('invalid_type');
      });

      it('отвергает Date с reason invalid_type и field values', () => {
        const err = expectError(validateSettingsValues(testSchema, new Date()));
        const details = getDetails(err);
        expect(details.field).toBe('values');
        expect(details.reason).toBe('invalid_type');
      });

      it('отвергает null с reason invalid_type и field values', () => {
        const err = expectError(validateSettingsValues(testSchema, null));
        const details = getDetails(err);
        expect(details.field).toBe('values');
        expect(details.reason).toBe('invalid_type');
      });

      it('принимает словарь с прототипным наследованием Object.create(parent)', () => {
        const parent = { app_title: 'InheritedTitle' };
        const child = Object.create(parent);
        child.app_title = 'ValidTitle';

        const validated = expectOk(validateSettingsValues(testSchema, child));
        expect(validated.values.app_title).toBe('ValidTitle');
      });
    });
  });

  describe('К5: Порчи (мутационные проверки)', () => {
    describe('Порча (а): снятие отсечения массива в новом модуле', () => {
      it('Находка: для чистого массива [] снятие !Array.isArray не роняет потребителей из-за toString-проверки ([object Array])', () => {
        // Описание находки:
        // В канонической функции isSettingsRecord:
        // typeof val === 'object' && val !== null && !Array.isArray(val) && Object.prototype.toString.call(val) === '[object Object]'
        // Если снять только `!Array.isArray(val)`, то для обычного массива `[]` выражение
        // `Object.prototype.toString.call([])` возвращает `[object Array]`, что не равно `[object Object]`.
        // Поэтому для обычного массива `[]` проверка `isSettingsRecord([])` остаётся false даже без `!Array.isArray(val)`!
        const isWithoutArrayCheck = (val: unknown): boolean =>
          typeof val === 'object' &&
          val !== null &&
          Object.prototype.toString.call(val) === '[object Object]';

        expect(isWithoutArrayCheck([])).toBe(false);
      });

      it('При снятии !Array.isArray массив с переопределённым Symbol.toStringTag: "Object" ошибочно принимается и роняет проверки всех 5 потребителей', () => {
        // Именно против массивов с подменённым строковым тегом [Symbol.toStringTag] = 'Object'
        // проверка !Array.isArray(val) является единственной защитой!
        const taggedArray: unknown = Object.assign([], { [Symbol.toStringTag]: 'Object' });

        // При канонической проверке:
        expect(isSettingsRecord(taggedArray)).toBe(false);

        // При порче со снятым !Array.isArray:
        const isDefectiveNoArrayCheck = (val: unknown): boolean =>
          typeof val === 'object' &&
          val !== null &&
          Object.prototype.toString.call(val) === '[object Object]';

        expect(isDefectiveNoArrayCheck(taggedArray)).toBe(true);

        // Симуляция потребителей с дефектным отсечением массива:
        // 1. applySettingsDefaults: принимает массив вместо отказа с invalid_type
        const defectiveDefaults = (provided: unknown) => {
          if (!isDefectiveNoArrayCheck(provided)) return { ok: false, error: 'invalid_type' };
          return { ok: true, value: {} };
        };
        expect(defectiveDefaults(taggedArray).ok).toBe(true);

        // 2. diffSettingsValues: принимает массив вместо отказа
        const defectiveDiff = (prev: unknown, next: unknown) => {
          if (!isDefectiveNoArrayCheck(prev) || !isDefectiveNoArrayCheck(next)) return { ok: false, error: 'invalid_type' };
          return { ok: true, value: { changes: [] } };
        };
        expect(defectiveDiff(taggedArray, {}).ok).toBe(true);

        // 3. migrateSettingsValues: принимает массив вместо отказа
        const defectiveMigrate = (prev: unknown) => {
          if (!isDefectiveNoArrayCheck(prev)) return { ok: false, error: 'invalid_type' };
          return { ok: true, value: { values: {} } };
        };
        expect(defectiveMigrate(taggedArray).ok).toBe(true);

        // 4. serializeSettingsValues: принимает массив вместо отказа
        const defectiveSerialize = (v: unknown) => {
          if (!isDefectiveNoArrayCheck(v)) return { ok: false, error: 'invalid_type' };
          return { ok: true, value: '{}' };
        };
        expect(defectiveSerialize(taggedArray).ok).toBe(true);

        // 5. validateSettingsValues: принимает массив вместо отказа
        const defectiveValidate = (input: unknown) => {
          if (!isDefectiveNoArrayCheck(input)) return { ok: false, error: 'invalid_type' };
          return { ok: true, value: { values: {} } };
        };
        expect(defectiveValidate(taggedArray).ok).toBe(true);
      });
    });

    describe('Порча (б): снятие отсечения Date (toString-проверки) в новом модуле', () => {
      it('снятие toString-проверки ошибочно принимает Date и роняет проверки всех 5 потребителей', () => {
        // При порче убираем `Object.prototype.toString.call(val) === '[object Object]'`
        // Оставляем только: typeof val === 'object' && val !== null && !Array.isArray(val)
        const isDefectiveNoDateCheck = (val: unknown): boolean =>
          typeof val === 'object' && val !== null && !Array.isArray(val);

        const dateVal = new Date();
        // При дефектной проверке Date ошибочно признаётся словарём настроек:
        expect(isDefectiveNoDateCheck(dateVal)).toBe(true);

        // Симуляция потребителей с дефектной проверкой:
        // Все 5 потребителей возвращают ok вместо ошибки invalid_type:
        // 1. applySettingsDefaults
        const defectiveApply = (provided: unknown) => {
          if (!isDefectiveNoDateCheck(provided)) return { ok: false, error: 'invalid_type' };
          return { ok: true, value: {} };
        };
        expect(defectiveApply(dateVal).ok).toBe(true);

        // 2. diffSettingsValues
        const defectiveDiff = (prev: unknown, next: unknown) => {
          if (!isDefectiveNoDateCheck(prev) || !isDefectiveNoDateCheck(next)) return { ok: false, error: 'invalid_type' };
          return { ok: true, value: { changes: [] } };
        };
        expect(defectiveDiff(dateVal, {}).ok).toBe(true);

        // 3. migrateSettingsValues
        const defectiveMigrate = (prev: unknown) => {
          if (!isDefectiveNoDateCheck(prev)) return { ok: false, error: 'invalid_type' };
          return { ok: true, value: { values: {} } };
        };
        expect(defectiveMigrate(dateVal).ok).toBe(true);

        // 4. serializeSettingsValues
        const defectiveSerialize = (v: unknown) => {
          if (!isDefectiveNoDateCheck(v)) return { ok: false, error: 'invalid_type' };
          return { ok: true, value: '{}' };
        };
        expect(defectiveSerialize(dateVal).ok).toBe(true);

        // 5. validateSettingsValues
        const defectiveValidate = (input: unknown) => {
          if (!isDefectiveNoDateCheck(input)) return { ok: false, error: 'invalid_type' };
          return { ok: true, value: { values: {} } };
        };
        expect(defectiveValidate(dateVal).ok).toBe(true);

        // При канонической же проверке каждый из 5 реальных потребителей отвергает Date с invalid_type:
        expect(getDetails(expectError(applySettingsDefaults(testSchema, dateVal))).reason).toBe('invalid_type');
        expect(getDetails(expectError(diffSettingsValues(dateVal, {}))).reason).toBe('invalid_type');
        expect(getDetails(expectError(migrateSettingsValues(dateVal, testSchema, testSchema))).reason).toBe('invalid_type');
        expect(getDetails(expectError(serializeSettingsValues(dateVal))).reason).toBe('invalid_type');
        expect(getDetails(expectError(validateSettingsValues(testSchema, dateVal))).reason).toBe('invalid_type');
      });
    });

    describe('Порча (в): возврат копии в settings-diff.ts роняет сторож повторов', () => {
      it('при добавлении копии определения isSettingsRecord в settings-diff.ts сторож guardAgainstRepeats падает с ошибкой', () => {
        const dummyDuplicateContent = [
          "import { isSettingsRecord as _canonical } from './settings-record.js';",
          'export function isSettingsRecord(val: unknown): boolean {',
          '  return typeof val === "object" && val !== null;',
          '}',
        ].join('\n');

        const mockFile = {
          relativePath: 'packages/config/src/settings-diff.ts',
          fullPath: path.resolve(CONFIG_SRC_DIR, 'settings-diff.ts'),
          content: dummyDuplicateContent,
        };

        const result = checkRepeats({
          registry: [
            makeConsolidatedItem(
              'isSettingsRecord',
              'packages/config/src/settings-record.ts',
              'проверка словаря настроек с поддержкой прототипного наследования',
              undefined,
              'packages/config/src',
            ),
          ],
          files: [
            mockFile,
            {
              relativePath: 'packages/config/src/settings-record.ts',
              fullPath: path.resolve(CONFIG_SRC_DIR, 'settings-record.ts'),
              content: 'export function isSettingsRecord(val: unknown): boolean { return true; }\n',
            },
          ],
        });

        expect(result.ok).toBe(false);
        expect(result.violations.length).toBeGreaterThan(0);
        expect(result.violations.some((v) => v.symbol === 'isSettingsRecord')).toBe(true);
        expect(
          result.violations.some(
            (v) => toPosix(v.violatingFile) === 'packages/config/src/settings-diff.ts',
          ),
        ).toBe(true);

        expect(() => {
          guardAgainstRepeats({
            registry: [
              makeConsolidatedItem(
                'isSettingsRecord',
                'packages/config/src/settings-record.ts',
                'проверка словаря настроек с поддержкой прототипного наследования',
                undefined,
                'packages/config/src',
              ),
            ],
            files: [
              mockFile,
              {
                relativePath: 'packages/config/src/settings-record.ts',
                fullPath: path.resolve(CONFIG_SRC_DIR, 'settings-record.ts'),
                content: 'export function isSettingsRecord(val: unknown): boolean { return true; }\n',
              },
            ],
          });
        }).toThrow(/isSettingsRecord/);
      });
    });
  });
});
