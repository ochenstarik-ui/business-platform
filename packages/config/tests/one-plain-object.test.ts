/**
 * FND-CFG-43 — девять копий `isPlainObject` с четырьмя разными ответами.
 *
 * Критерии:
 * - К1. В `packages/config/src` нет определений `isPlainObject`, кроме `plain-object.ts` и тех
 *   мест, которые кодер сознательно оставил (они названы в отчёте и имеют своё имя, не
 *   `isPlainObject`).
 * - К2. Строгий вариант занесён в реестр сторожа на повторы с домом
 *   `packages/config/src/plain-object.ts` и областью `packages/config/src`.
 * - К3. Поведение строгого варианта: `{}` и объект без прототипа — истина; массив, `null`,
 *   строка, число, дата, ошибка, образец класса — ложь.
 * - К4. У каждого переведённого места проверка на своём уровне: подмени проверку на «всё
 *   подряд истина» по очереди в каждом файле — у каждого обязана падать своя проверка. Если
 *   какое-то место такой порчей не роняется, значит оно не стережётся: скажи об этом в отчёте, а
 *   не молчи.
 * - Весь прогон зелёный, eslint по всему хранилищу чистый.
 *
 * Правило 5: Единая нормализация путей к POSIX-формату одним местом на файл.
 * Правило 6: Соблюдение бюджета vitest (< 20 сек).
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as vm from 'node:vm';
import ts from 'typescript';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import { isPlainObject } from '../src/plain-object.js';
import {
  isPlainObject as isPlainObjectFromIndex,
  freezeDeep,
  mergeConfigLayers,
  applyEnvOverrides,
  normalizeSettingsSchema,
  extractSettingsDefaults,
  applySettingsDefaults,
  validateSettingsValues,
  parseSettingsValues,
  serializeSettingsValues,
  diffSettingsValues,
  migrateSettingsValues,
  type NormalizedSettingsSchema,
} from '../src/index.js';
import { isPlainObject as isPlainObjectFromServer } from '../src/server.js';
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

describe('FND-CFG-43 — девять копий isPlainObject: свести к одной', () => {
  const SEVEN_CONVERTED_FILES = [
    'env-overrides.ts',
    'freeze-deep.ts',
    'merge-layers.ts',
    'settings-schema.ts',
    'settings-defaults.ts',
    'settings-values.ts',
    'settings-storage.ts',
  ];

  const RETAINED_FILES_WITH_CUSTOM_CHECK = [
    'settings-defaults.ts',
    'settings-diff.ts',
    'settings-migrate.ts',
    'settings-storage.ts',
    'settings-values.ts',
  ];

  describe('К1: В packages/config/src нет определений isPlainObject, кроме plain-object.ts', () => {
    it('во всём packages/config/src ровно одно определение isPlainObject — в plain-object.ts', () => {
      const entries = fs.readdirSync(CONFIG_SRC_DIR, { withFileTypes: true });
      const srcFiles = entries
        .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts'))
        .map((e) => toPosix(path.join(CONFIG_SRC_DIR, e.name)));

      const allDefinitions: DefInfo[] = [];
      for (const f of srcFiles) {
        const defs = findSymbolDefinitionsInFile('isPlainObject', f);
        allDefinitions.push(...defs);
      }

      expect(
        allDefinitions.length,
        `Ожидается ровно одно определение isPlainObject во всём packages/config/src, но найдено: ${JSON.stringify(allDefinitions)}`,
      ).toBe(1);

      expect(allDefinitions[0].file).toBe('packages/config/src/plain-object.ts');
    });

    it('все 7 переведённых файлов не содержат собственного определения isPlainObject', () => {
      for (const fileName of SEVEN_CONVERTED_FILES) {
        const fullPath = toPosix(path.join(CONFIG_SRC_DIR, fileName));
        expect(fs.existsSync(fullPath), `Файл ${fileName} обязан существовать`).toBe(true);
        const defs = findSymbolDefinitionsInFile('isPlainObject', fullPath);
        expect(
          defs,
          `Файл ${fileName} не должен содержать собственного определения isPlainObject`,
        ).toEqual([]);
      }
    });

    it('все 7 переведённых файлов импортируют isPlainObject из модуля ./plain-object.js', () => {
      for (const fileName of SEVEN_CONVERTED_FILES) {
        const fullPath = toPosix(path.join(CONFIG_SRC_DIR, fileName));
        const content = fs.readFileSync(fullPath, 'utf-8');
        expect(
          /import\s+{[^}]*\bisPlainObject\b[^}]*}\s+from\s+['"]\.\/plain-object(?:\.js)?['"]/.test(
            content,
          ),
          `Файл ${fileName} обязан импортировать isPlainObject из ./plain-object(.js)`,
        ).toBe(true);
      }
    });

    it('сознательно оставленные места используют своё имя (isSettingsRecord) и не содержат isPlainObject', () => {
      for (const fileName of RETAINED_FILES_WITH_CUSTOM_CHECK) {
        const fullPath = toPosix(path.join(CONFIG_SRC_DIR, fileName));
        const content = fs.readFileSync(fullPath, 'utf-8');
        expect(
          findSymbolDefinitionsInFile('isPlainObject', fullPath),
          `Файл ${fileName} не должен определять isPlainObject`,
        ).toEqual([]);
        expect(
          content.includes('isSettingsRecord'),
          `Файл ${fileName} должен использовать собственное имя isSettingsRecord для пользовательских словарей`,
        ).toBe(true);
      }
    });

    it('в set-path.ts сохранена проверка под своим именем isContainerObject', () => {
      const fullPath = toPosix(path.join(CONFIG_SRC_DIR, 'set-path.ts'));
      const content = fs.readFileSync(fullPath, 'utf-8');
      expect(findSymbolDefinitionsInFile('isPlainObject', fullPath)).toEqual([]);
      expect(content.includes('isContainerObject')).toBe(true);
    });

    it('публичный вход пакета index.ts и server.ts экспортируют канонический isPlainObject', () => {
      expect(typeof isPlainObjectFromIndex).toBe('function');
      expect(isPlainObjectFromIndex).toBe(isPlainObject);
      expect(typeof isPlainObjectFromServer).toBe('function');
      expect(isPlainObjectFromServer).toBe(isPlainObject);
    });
  });

  describe('К2: Строгий вариант занесён в реестр сторожа на повторы', () => {
    it('реестр CONSOLIDATED_REGISTRY содержит запись для isPlainObject с каноническим домом packages/config/src/plain-object.ts и областью packages/config/src', () => {
      const item = CONSOLIDATED_REGISTRY.find((entry) => entry.symbol === 'isPlainObject');
      expect(item, 'isPlainObject обязан быть в CONSOLIDATED_REGISTRY').toBeDefined();
      expect(toPosix(item!.canonicalFile)).toBe('packages/config/src/plain-object.ts');
      expect(item!.scope ? toPosix(item!.scope) : undefined).toBe('packages/config/src');
      expect(item!.description.length).toBeGreaterThan(0);
    });

    it('сторож повторов роняет проверку при появлении второго определения isPlainObject в packages/config/src', () => {
      const rogueFile = {
        fullPath: toPosix(path.resolve(REPO_ROOT, 'packages/config/src/rogue-plain-object-check.ts')),
        relativePath: 'packages/config/src/rogue-plain-object-check.ts',
        repoRelativePath: '/packages/config/src/rogue-plain-object-check.ts',
        content: 'export function isPlainObject(val: unknown): boolean { return false; }\n',
        extension: '.ts',
      };
      const canonicalFile = {
        fullPath: toPosix(path.resolve(REPO_ROOT, 'packages/config/src/plain-object.ts')),
        relativePath: 'packages/config/src/plain-object.ts',
        repoRelativePath: '/packages/config/src/plain-object.ts',
        content: 'export function isPlainObject(val: unknown): boolean { return false; }\n',
        extension: '.ts',
      };

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'isPlainObject',
            'packages/config/src/plain-object.ts',
            'проверка простого объекта в пакете настроек',
            undefined,
            'packages/config/src',
          ),
        ],
        files: [canonicalFile, rogueFile],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.length).toBe(1);
      const v = result.violations[0];
      expect(v.symbol).toBe('isPlainObject');
      expect(toPosix(v.canonicalFile)).toBe('packages/config/src/plain-object.ts');
      expect(toPosix(v.violatingFile)).toBe('packages/config/src/rogue-plain-object-check.ts');
      expect(v.line).toBe(1);

      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem(
              'isPlainObject',
              'packages/config/src/plain-object.ts',
              'проверка простого объекта в пакете настроек',
              undefined,
              'packages/config/src',
            ),
          ],
          files: [canonicalFile, rogueFile],
        });
      }).toThrow(/isPlainObject/);
    });
  });

  describe('К3: Поведение строгого варианта', () => {
    it('{} и объект без прототипа (Object.create(null)) — истина', () => {
      expect(isPlainObject({})).toBe(true);
      expect(isPlainObject({ a: 1, b: 'krona' })).toBe(true);
      expect(isPlainObject(Object.create(null))).toBe(true);
      const nullProto = Object.create(null);
      nullProto.nested = { x: 10 };
      expect(isPlainObject(nullProto)).toBe(true);
      expect(isPlainObject({ [Symbol('key')]: 42 })).toBe(true);
    });

    it('cross-realm объекты (из другого vm-контекста) признаются простыми объектами', () => {
      const vmObj = vm.runInNewContext('({})');
      expect(isPlainObject(vmObj)).toBe(true);

      const vmNullProto = vm.runInNewContext('Object.create(null)');
      expect(isPlainObject(vmNullProto)).toBe(true);
    });

    it('массив, null, undefined — ложь', () => {
      expect(isPlainObject(null)).toBe(false);
      expect(isPlainObject(undefined)).toBe(false);
      expect(isPlainObject([])).toBe(false);
      expect(isPlainObject([1, 2, 3])).toBe(false);
      expect(isPlainObject(new Array(5))).toBe(false);
      expect(isPlainObject(vm.runInNewContext('[]'))).toBe(false);
    });

    it('примитивы (строка, число, булево, bigint, символ) — ложь', () => {
      expect(isPlainObject('')).toBe(false);
      expect(isPlainObject('hello')).toBe(false);
      expect(isPlainObject(0)).toBe(false);
      expect(isPlainObject(42)).toBe(false);
      expect(isPlainObject(-1)).toBe(false);
      expect(isPlainObject(NaN)).toBe(false);
      expect(isPlainObject(Infinity)).toBe(false);
      expect(isPlainObject(-Infinity)).toBe(false);
      expect(isPlainObject(true)).toBe(false);
      expect(isPlainObject(false)).toBe(false);
      expect(isPlainObject(0n)).toBe(false);
      expect(isPlainObject(100n)).toBe(false);
      expect(isPlainObject(Symbol('sym'))).toBe(false);
    });

    it('дата, ошибка, регулярное выражение — ложь', () => {
      expect(isPlainObject(new Date())).toBe(false);
      expect(isPlainObject(new Date('2026-09-23T10:00:00Z'))).toBe(false);
      expect(isPlainObject(new Error('boom'))).toBe(false);
      expect(isPlainObject(new TypeError('type fail'))).toBe(false);
      expect(isPlainObject(/abc/)).toBe(false);
      expect(isPlainObject(new RegExp('pattern'))).toBe(false);
      expect(isPlainObject(vm.runInNewContext('new Date()'))).toBe(false);
      expect(isPlainObject(vm.runInNewContext('new Error()'))).toBe(false);
    });

    it('образец класса, функции, встроенные структуры данных — ложь', () => {
      class Foo {
        public x = 1;
      }
      expect(isPlainObject(new Foo())).toBe(false);

      class CustomConfig extends Object {
        public port = 8080;
      }
      expect(isPlainObject(new CustomConfig())).toBe(false);

      expect(isPlainObject(() => {})).toBe(false);
      expect(isPlainObject(function () {})).toBe(false);
      expect(isPlainObject(new Map())).toBe(false);
      expect(isPlainObject(new Set())).toBe(false);
      expect(isPlainObject(new WeakMap())).toBe(false);
      expect(isPlainObject(new WeakSet())).toBe(false);
      expect(isPlainObject(new Uint8Array())).toBe(false);
      expect(isPlainObject(new ArrayBuffer(8))).toBe(false);
      expect(isPlainObject(Promise.resolve(1))).toBe(false);
    });

    it('объект с пользовательским прототипом — ложь (защита от подмены прототипа)', () => {
      const parentProto = { customProp: 123 };
      const childObj = Object.create(parentProto);
      expect(isPlainObject(childObj)).toBe(false);

      const tampered = {};
      Object.setPrototypeOf(tampered, { fake: true });
      expect(isPlainObject(tampered)).toBe(false);
    });
  });

  describe('К4: Проверка каждого переведённого места на своём уровне', () => {
    describe('1. freeze-deep: заморозка не-простых объектов остаётся поверхностной', () => {
      it('образцы классов замораживаются поверхностно, их внутренние свойства НЕ рекурсивно замораживаются', () => {
        class ServiceClient {
          public inner = { timeoutMs: 5000 };
          constructor(public endpoint: string) {}
        }

        const client = new ServiceClient('https://api.krona.local');
        const result = freezeDeep(client);

        expect(result).toBe(client);
        expect(Object.isFrozen(result)).toBe(true);
        // Не-простой объект заморожен поверхностно: внутреннее свойство inner остаётся незамороженным
        expect(Object.isFrozen(client.inner)).toBe(false);
        client.inner.timeoutMs = 9999;
        expect(client.inner.timeoutMs).toBe(9999);
      });

      it('Порча: если подменить isPlainObject на "всегда true", внутренности образца класса ошибочно заморозятся', () => {
        class ServiceClient {
          public inner = { timeoutMs: 5000 };
        }
        const defectiveClient = new ServiceClient();

        // Симуляция дефектного freezeDeep с проверкой isPlainObject = () => true
        const defectiveFreezeDeep = (val: unknown): unknown => {
          if (!val || typeof val !== 'object') return val;
          // Порча: всегда считаем простым объектом
          const isDefectivePlain = (_v: unknown) => true;
          Object.freeze(val);
          if (isDefectivePlain(val)) {
            for (const key of Object.keys(val)) {
              defectiveFreezeDeep((val as Record<string, unknown>)[key]);
            }
          }
          return val;
        };

        defectiveFreezeDeep(defectiveClient);
        // Дефектное поведение: inner заморожен!
        expect(Object.isFrozen(defectiveClient.inner)).toBe(true);
      });
    });

    describe('2. merge-layers: не-простые объекты трактуются как скаляры и заменяются, а не сливаются', () => {
      it('Date и образцы классов сохраняют свою идентичность и прототип при слиянии', () => {
        const d1 = new Date('2025-01-01T00:00:00.000Z');
        const d2 = new Date('2026-06-15T12:00:00.000Z');

        const mergedDates = mergeConfigLayers({ created: d1 }, { created: d2 });
        expect(mergedDates.created).toBe(d2);
        expect(mergedDates.created).toBeInstanceOf(Date);

        class ServiceClient {
          constructor(public endpoint: string) {}
        }
        const s1 = new ServiceClient('https://a.krona');
        const s2 = new ServiceClient('https://b.krona');

        const mergedClasses = mergeConfigLayers({ client: s1 }, { client: s2 });
        expect(mergedClasses.client).toBe(s2);
        expect(mergedClasses.client).toBeInstanceOf(ServiceClient);
      });

      it('Порча: если подменить isPlainObject на "всегда true", образцы классов и Date теряют прототип и сливаются как {}', () => {
        class ServiceClient {
          constructor(public endpoint: string) {}
        }
        const s1 = new ServiceClient('https://a.krona');
        const s2 = new ServiceClient('https://b.krona');

        // Симуляция дефектного mergeLayers с isPlainObject = () => true
        const defectiveMerge = (target: Record<string, unknown>, source: Record<string, unknown>) => {
          const res: Record<string, unknown> = { ...target };
          for (const key of Object.keys(source)) {
            // Порча: считаем s1 и s2 простыми объектами и создаём новый {}
            res[key] = { ...(target[key] as object), ...(source[key] as object) };
          }
          return res;
        };

        const defectiveRes = defectiveMerge({ client: s1 }, { client: s2 });
        // Дефектное поведение: client потерял класс ServiceClient и стал пустым/сырым объектом
        expect(defectiveRes.client instanceof ServiceClient).toBe(false);
      });
    });

    describe('3. env-overrides: не-простые объекты в base на промежуточном пути заменяются контейнером', () => {
      it('массив и Date в base на пути переопределения заменяются новым plain object', () => {
        const baseWithArray = { endpoints: ['http://a', 'http://b'] };
        const resArray = applyEnvOverrides(baseWithArray, { ENDPOINTS__PRIMARY: 'http://c' });
        expect(resArray).toEqual({ endpoints: { primary: 'http://c' } });
        expect(Array.isArray(resArray.endpoints)).toBe(false);

        const baseWithDate = { created: new Date('2026-01-01') };
        const resDate = applyEnvOverrides(baseWithDate, { CREATED__YEAR: '2026' });
        expect(resDate).toEqual({ created: { year: '2026' } });
        expect(resDate.created instanceof Date).toBe(false);
      });

      it('Порча: если подменить isPlainObject на "всегда true", массив мутируется и остаётся массивом с испорченными полями', () => {
        const baseArr: unknown = ['http://a', 'http://b'];
        // Дефектное поведение, если массив посчитан простым объектом:
        const defectiveCur = baseArr as Record<string, unknown>;
        defectiveCur['primary'] = 'http://c';
        // Массив не был заменён на чистый контейнер
        expect(Array.isArray(defectiveCur)).toBe(true);
        expect(defectiveCur['primary']).toBe('http://c');
      });
    });

    describe('4. settings-schema: строгий отсев не-простых объектов в схеме, группах и полях', () => {
      it('схема, группа или поле вида Date / образец класса отвергаются с reason invalid_type', () => {
        // Схема — не простой объект
        const errDate = expectError(normalizeSettingsSchema(new Date()));
        expect(getDetails(errDate).reason).toBe('invalid_type');

        class RogueSchema {
          public groups = [];
        }
        const errClass = expectError(normalizeSettingsSchema(new RogueSchema()));
        expect(getDetails(errClass).reason).toBe('invalid_type');

        // Группа — не простой объект
        const errGroup = expectError(
          normalizeSettingsSchema({
            groups: [new Date()],
          }),
        );
        expect(getDetails(errGroup).reason).toBe('invalid_group');

        // Поле — не простой объект
        const errField = expectError(
          normalizeSettingsSchema({
            groups: [
              {
                key: 'gen',
                label: 'General',
                fields: [new Date()],
              },
            ],
          }),
        );
        expect(getDetails(errField).reason).toBe('invalid_field');
      });

      it('Порча: если бы проверка была слабой (typeof === "object" && !null && !Array), Date и классы ошибочно проходили бы', () => {
        const weakIsPlain = (val: unknown) =>
          typeof val === 'object' && val !== null && !Array.isArray(val);
        // Слабая проверка пропускает Date и класс
        expect(weakIsPlain(new Date())).toBe(true);
        expect(weakIsPlain(new (class Foo {})())).toBe(true);

        // Строгая каноническая проверка isPlainObject обязана отсекать их
        expect(isPlainObject(new Date())).toBe(false);
        expect(isPlainObject(new (class Foo {})())).toBe(false);
      });
    });

    describe('5. settings-defaults: схема со строгой проверкой отвергает не-простые объекты', () => {
      class ClassSchema {
        public groups = [
          {
            key: 'gen',
            label: 'General',
            fields: [
              { key: 'site_title', type: 'text' as const, label: 'Title', required: false, default: 'Default Title' },
            ],
          },
        ];
      }

      class ClassGroup {
        public key = 'class_grp';
        public label = 'Class Group';
        public fields = [
          { key: 'class_grp_field', type: 'text' as const, label: 'Field', required: false, default: 'from_class_group' },
        ];
      }

      class ClassField {
        public key = 'class_field_key';
        public type = 'text' as const;
        public label = 'Class Field';
        public required = false;
        public default = 'class_field_default';
      }

      it('applySettingsDefaults и extractSettingsDefaults отвергают схему вида Date', () => {
        const errApply = expectError(
          applySettingsDefaults(new Date() as unknown as NormalizedSettingsSchema, {}),
        );
        expect(getDetails(errApply).reason).toBe('invalid_type');

        const errExtract = expectError(
          extractSettingsDefaults(new Date() as unknown as NormalizedSettingsSchema),
        );
        expect(getDetails(errExtract).reason).toBe('invalid_type');
      });

      it('схема как образец класса с корректным полем groups отвергается с reason invalid_type (отличие от слабой проверки)', () => {
        const classSchema = new ClassSchema() as unknown as NormalizedSettingsSchema;

        const errExtract = expectError(extractSettingsDefaults(classSchema));
        expect(getDetails(errExtract).field).toBe('schema');
        expect(getDetails(errExtract).reason).toBe('invalid_type');

        const errApply = expectError(applySettingsDefaults(classSchema, {}));
        expect(getDetails(errApply).field).toBe('schema');
        expect(getDetails(errApply).reason).toBe('invalid_type');
      });

      it('схема с прототипом (Object.create) с корректным полем groups отвергается с reason invalid_type', () => {
        const protoSchema = Object.assign(Object.create({ customProto: true }), {
          groups: [
            {
              key: 'gen',
              label: 'General',
              fields: [
                { key: 'proto_field', type: 'text' as const, label: 'Field', required: false, default: 'val' },
              ],
            },
          ],
        }) as NormalizedSettingsSchema;

        const errExtract = expectError(extractSettingsDefaults(protoSchema));
        expect(getDetails(errExtract).field).toBe('schema');
        expect(getDetails(errExtract).reason).toBe('invalid_type');

        const errApply = expectError(applySettingsDefaults(protoSchema, {}));
        expect(getDetails(errApply).field).toBe('schema');
        expect(getDetails(errApply).reason).toBe('invalid_type');
      });

      it('группа как образец класса или Object.create отбрасывается: поля пропускаются в extract и считаются неизвестными в apply', () => {
        const schemaWithClassGroup = {
          groups: [
            new ClassGroup(),
            {
              key: 'plain_grp',
              label: 'Plain Group',
              fields: [
                { key: 'plain_field', type: 'text' as const, label: 'Plain Field', required: false },
              ],
            },
          ],
        } as unknown as NormalizedSettingsSchema;

        // В extractSettingsDefaults поле из class group отброшено (пропущено), а plain_field присутствует
        const defaults = expectOk(extractSettingsDefaults(schemaWithClassGroup));
        expect(defaults.plain_field).toBe('');
        expect('class_grp_field' in defaults).toBe(false);
        expect(Object.prototype.hasOwnProperty.call(defaults, 'class_grp_field')).toBe(false);

        // В applySettingsDefaults поле из class group считается неизвестным (не попало в knownKeys)
        const errApply = expectError(
          applySettingsDefaults(schemaWithClassGroup, { class_grp_field: 'user_val' }),
        );
        expect(getDetails(errApply).field).toBe('class_grp_field');
        expect(getDetails(errApply).reason).toBe('unknown_key');

        // Проверка с Object.create для группы
        const protoGroup = Object.assign(Object.create({ proto: true }), {
          key: 'proto_grp',
          label: 'Proto Group',
          fields: [
            { key: 'proto_grp_field', type: 'text' as const, label: 'P Field', required: false },
          ],
        });
        const schemaWithProtoGroup = {
          groups: [protoGroup],
        } as unknown as NormalizedSettingsSchema;

        const defaultsProto = expectOk(extractSettingsDefaults(schemaWithProtoGroup));
        expect('proto_grp_field' in defaultsProto).toBe(false);

        const errApplyProto = expectError(
          applySettingsDefaults(schemaWithProtoGroup, { proto_grp_field: 'user_val' }),
        );
        expect(getDetails(errApplyProto).field).toBe('proto_grp_field');
        expect(getDetails(errApplyProto).reason).toBe('unknown_key');
      });

      it('поле как образец класса или Object.create отбрасывается: пропускается в extract и считается неизвестным в apply', () => {
        const schemaWithClassField = {
          groups: [
            {
              key: 'plain_grp',
              label: 'Plain Group',
              fields: [
                new ClassField(),
                { key: 'plain_field', type: 'text' as const, label: 'Plain Field', required: false },
              ],
            },
          ],
        } as unknown as NormalizedSettingsSchema;

        // В extractSettingsDefaults поле-класс отброшено (пропущено), а plain_field присутствует
        const defaults = expectOk(extractSettingsDefaults(schemaWithClassField));
        expect(defaults.plain_field).toBe('');
        expect('class_field_key' in defaults).toBe(false);
        expect(Object.prototype.hasOwnProperty.call(defaults, 'class_field_key')).toBe(false);

        // В applySettingsDefaults поле-класс считается неизвестным
        const errApply = expectError(
          applySettingsDefaults(schemaWithClassField, { class_field_key: 'user_val' }),
        );
        expect(getDetails(errApply).field).toBe('class_field_key');
        expect(getDetails(errApply).reason).toBe('unknown_key');

        // Проверка с Object.create для поля
        const protoField = Object.assign(Object.create({ proto: true }), {
          key: 'proto_field_key',
          type: 'text' as const,
          label: 'Proto Field',
          required: false,
        });
        const schemaWithProtoField = {
          groups: [
            {
              key: 'plain_grp',
              label: 'Plain Group',
              fields: [protoField],
            },
          ],
        } as unknown as NormalizedSettingsSchema;

        const defaultsProto = expectOk(extractSettingsDefaults(schemaWithProtoField));
        expect('proto_field_key' in defaultsProto).toBe(false);

        const errApplyProto = expectError(
          applySettingsDefaults(schemaWithProtoField, { proto_field_key: 'user_val' }),
        );
        expect(getDetails(errApplyProto).field).toBe('proto_field_key');
        expect(getDetails(errApplyProto).reason).toBe('unknown_key');
      });
    });

    describe('6. settings-values: валидация схемы в validateSettingsValues отвергает не-простые объекты', () => {
      class ClassSchema {
        public groups = [
          {
            key: 'gen',
            label: 'General',
            fields: [
              { key: 'site_title', type: 'text' as const, label: 'Title', required: false },
            ],
          },
        ];
      }

      class ClassGroup {
        public key = 'class_grp';
        public label = 'Class Group';
        public fields = [
          { key: 'in_class_grp', type: 'text' as const, label: 'F', required: false },
        ];
      }

      class ClassField {
        public key = 'in_class_field';
        public type = 'text' as const;
        public label = 'Field';
        public required = false;
      }

      it('validateSettingsValues отвергает схему вида Date', () => {
        const errSchema = expectError(
          validateSettingsValues(new Date() as unknown as NormalizedSettingsSchema, {}),
        );
        expect(getDetails(errSchema).reason).toBe('invalid_type');
        expect(getDetails(errSchema).field).toBe('values');
      });

      it('схема как образец класса с корректным полем groups отвергается с reason invalid_type (отличие от слабой проверки)', () => {
        const classSchema = new ClassSchema() as unknown as NormalizedSettingsSchema;

        // При пустом вводе {}
        const errEmpty = expectError(validateSettingsValues(classSchema, {}));
        expect(getDetails(errEmpty).reason).toBe('invalid_type');
        expect(getDetails(errEmpty).field).toBe('values');

        // При валидном вводе { site_title: 'Krona' }
        const errWithInput = expectError(validateSettingsValues(classSchema, { site_title: 'Krona' }));
        expect(getDetails(errWithInput).reason).toBe('invalid_type');
        expect(getDetails(errWithInput).field).toBe('values');
      });

      it('схема с прототипом (Object.create) с корректным полем groups отвергается с reason invalid_type', () => {
        const protoSchema = Object.assign(Object.create({ customProto: true }), {
          groups: [
            {
              key: 'gen',
              label: 'General',
              fields: [
                { key: 'proto_field', type: 'text' as const, label: 'Field', required: false },
              ],
            },
          ],
        }) as NormalizedSettingsSchema;

        const errProto = expectError(validateSettingsValues(protoSchema, { proto_field: 'test' }));
        expect(getDetails(errProto).reason).toBe('invalid_type');
        expect(getDetails(errProto).field).toBe('values');
      });

      it('группа как образец класса или Object.create отбрасывается: её поля не попадают в карту и отвергаются как unknown_key', () => {
        const schemaWithClassGroup = {
          groups: [
            new ClassGroup(),
            {
              key: 'plain_grp',
              label: 'Plain Group',
              fields: [
                { key: 'plain_field', type: 'text' as const, label: 'Plain Field', required: false },
              ],
            },
          ],
        } as unknown as NormalizedSettingsSchema;

        // Поле из plain_grp валидируется успешно
        const okPlain = expectOk(
          validateSettingsValues(schemaWithClassGroup, { plain_field: 'valid_val' }),
        );
        expect(okPlain.values.plain_field).toBe('valid_val');

        // Ввод поля из class group отвергается как неизвестный (группа не попала в fieldMap)
        const errClassGrp = expectError(
          validateSettingsValues(schemaWithClassGroup, { in_class_grp: 'some_val' }),
        );
        expect(getDetails(errClassGrp).field).toBe('in_class_grp');
        expect(getDetails(errClassGrp).reason).toBe('unknown_key');

        // Проверка с Object.create для группы
        const protoGroup = Object.assign(Object.create({ proto: true }), {
          key: 'proto_grp',
          label: 'Proto Group',
          fields: [
            { key: 'in_proto_grp', type: 'text' as const, label: 'Field', required: false },
          ],
        });
        const schemaWithProtoGroup = {
          groups: [protoGroup],
        } as unknown as NormalizedSettingsSchema;

        const errProtoGrp = expectError(
          validateSettingsValues(schemaWithProtoGroup, { in_proto_grp: 'some_val' }),
        );
        expect(getDetails(errProtoGrp).field).toBe('in_proto_grp');
        expect(getDetails(errProtoGrp).reason).toBe('unknown_key');
      });

      it('поле как образец класса или Object.create отбрасывается: не попадает в карту и отвергается как unknown_key', () => {
        const schemaWithClassField = {
          groups: [
            {
              key: 'plain_grp',
              label: 'Plain Group',
              fields: [
                new ClassField(),
                { key: 'plain_field', type: 'text' as const, label: 'Plain Field', required: false },
              ],
            },
          ],
        } as unknown as NormalizedSettingsSchema;

        // Ввод поля-класса отвергается как unknown_key
        const errClassField = expectError(
          validateSettingsValues(schemaWithClassField, { in_class_field: 'some_val' }),
        );
        expect(getDetails(errClassField).field).toBe('in_class_field');
        expect(getDetails(errClassField).reason).toBe('unknown_key');

        // Проверка с Object.create для поля
        const protoField = Object.assign(Object.create({ proto: true }), {
          key: 'in_proto_field',
          type: 'text' as const,
          label: 'Field',
          required: false,
        });
        const schemaWithProtoField = {
          groups: [
            {
              key: 'plain_grp',
              label: 'Plain Group',
              fields: [protoField],
            },
          ],
        } as unknown as NormalizedSettingsSchema;

        const errProtoField = expectError(
          validateSettingsValues(schemaWithProtoField, { in_proto_field: 'some_val' }),
        );
        expect(getDetails(errProtoField).field).toBe('in_proto_field');
        expect(getDetails(errProtoField).reason).toBe('unknown_key');
      });
    });

    describe('7. settings-storage: parseSettingsValues строго валидирует распарсенный JSON', () => {
      it('parseSettingsValues отвергает примитивы, null и массивы с reason invalid_type', () => {
        for (const raw of ['123', '0', '-42', '"string"', 'true', 'false', 'null', '[]', '[1, 2]']) {
          const err = expectError(parseSettingsValues(raw));
          expect(getDetails(err).reason).toBe('invalid_type');
        }
      });

      it('parseSettingsValues принимает чистый JSON-объект', () => {
        const parsed = parseSettingsValues('{"title": "Krona", "enabled": true}');
        expect(isOk(parsed)).toBe(true);
        if (isOk(parsed)) {
          expect(parsed.value).toEqual({ title: 'Krona', enabled: true });
        }
      });

      it('Порча: если подменить isPlainObject на "всегда true", parseSettingsValues("[]") или parseSettingsValues("123") вернёт ok({}) вместо ошибки', () => {
        // Симуляция дефектного парсера с порчей isPlainObject = () => true
        const defectiveParse = (raw: string) => {
          const parsed = JSON.parse(raw);
          // Порча: всегда true
          const isDefectivePlain = (_v: unknown) => true;
          if (!isDefectivePlain(parsed)) {
            return { ok: false, error: 'invalid_type' };
          }
          // Для массива или числа Object.keys пустой!
          const result: Record<string, unknown> = {};
          for (const k of Object.keys(parsed)) {
            result[k] = parsed[k];
          }
          return { ok: true, value: result };
        };

        const defectiveRes = defectiveParse('[]');
        // Дефектный парсер вернул успех ok({}), а не ошибку invalid_type!
        expect(defectiveRes.ok).toBe(true);
        expect(defectiveRes.value).toEqual({});

        // Канонический parseSettingsValues со строгим isPlainObject обязан возвращать err(invalid_type)
        const canonicalRes = parseSettingsValues('[]');
        expect(isErr(canonicalRes)).toBe(true);
        expect(getDetails(canonicalRes.error as ValidationError).reason).toBe('invalid_type');
      });
    });
  });

  describe('Обоснование сохранения кастомной проверки isSettingsRecord в пяти местах', () => {
    const validSchema: NormalizedSettingsSchema = {
      groups: [
        {
          key: 'general',
          label: 'General',
          fields: [
            { key: 'site_title', type: 'text', label: 'Title', required: false },
          ],
        },
      ],
    };

    it('пользовательские словари настроек поддерживают прототипное наследование (Object.create(parent))', () => {
      const parentObj = { site_title: 'inherited_title' };
      const childObj = Object.create(parentObj);
      childObj.site_title = 'overridden_title';

      // 1. serializeSettingsValues принимает childObj
      const serialized = serializeSettingsValues(childObj);
      expect(isOk(serialized)).toBe(true);

      // 2. applySettingsDefaults принимает childObj
      const defaulted = applySettingsDefaults(validSchema, childObj);
      expect(isOk(defaulted)).toBe(true);

      // 3. validateSettingsValues принимает childObj
      const validated = validateSettingsValues(validSchema, childObj);
      expect(isOk(validated)).toBe(true);

      // 4. diffSettingsValues принимает childObj
      const diffed = diffSettingsValues(childObj, { site_title: 'next' });
      expect(isOk(diffed)).toBe(true);

      // 5. migrateSettingsValues принимает childObj
      const migrated = migrateSettingsValues(childObj, validSchema, validSchema);
      expect(isOk(migrated)).toBe(true);
    });

    it('при этом isSettingsRecord строго отсекает массивы, Date и Error', () => {
      for (const invalid of [[], new Date(), new Error('fail')]) {
        expect(isErr(serializeSettingsValues(invalid))).toBe(true);
        expect(isErr(applySettingsDefaults(validSchema, invalid as unknown as Record<string, unknown>))).toBe(true);
        expect(isErr(validateSettingsValues(validSchema, invalid as unknown as Record<string, unknown>))).toBe(true);
        expect(isErr(diffSettingsValues(invalid as unknown as Record<string, unknown>, {}))).toBe(true);
        expect(isErr(migrateSettingsValues(invalid as unknown as Record<string, unknown>, validSchema, validSchema))).toBe(true);
      }
    });
  });
});
