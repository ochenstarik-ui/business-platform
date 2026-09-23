/**
 * FND-CORE-84 — три копии `isValidFieldType`: свести к одной.
 *
 * Критерии:
 * - К1. Во всём `packages/core/src` ровно одно определение `isValidFieldType` — в `valid-field-type.ts`.
 * - К2. `isValidFieldType` занесён в реестр сторожа на повторы (`tests/repeat-guard.ts`,
 *   `CONSOLIDATED_REGISTRY`) с домом `packages/core/src/valid-field-type.ts` и областью
 *   `packages/core/src`.
 * - К3. Поведение: каждый из настоящих видов поля даёт истину; неизвестная строка, пустая строка,
 *   не строка (null, число, объект) — ложь.
 * - К4. Все три потребителя ведут себя как прежде: реестр типов сущностей, правила проверки
 *   значений и хранение значения поля по-прежнему отвергают неизвестный вид.
 *
 * Правило 5: Единая нормализация путей к POSIX-формату одним местом на файл.
 * Правило 6: Соблюдение бюджета vitest (< 20 сек).
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { isValidFieldType } from '../src/valid-field-type.js';
import {
  buildSchemaFromFieldRows,
  applyFieldValidationRules,
  fieldValueToStorage,
  fieldValueFromStorage,
  ValidationError,
  isOk,
  isErr,
  type CoreFieldType,
} from '../src/index.js';
import { CONSOLIDATED_REGISTRY } from '../../../tests/repeat-guard.js';

/**
 * Правило 5: Единая нормализация путей к POSIX-формату для Windows и Linux.
 */
function toPosix(pathStr: string): string {
  return pathStr.replace(/\\/g, '/');
}

function safeString(val: unknown): string {
  if (typeof val === 'symbol') return val.toString();
  if (typeof val === 'bigint') return `${val}n`;
  try {
    return JSON.stringify(val) ?? String(val);
  } catch {
    return Object.prototype.toString.call(val);
  }
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = toPosix(path.resolve(__dirname, '../../..'));
const CORE_SRC_DIR = toPosix(path.resolve(__dirname, '../src'));

const THREE_FORMER_OWNERS = [
  'entity-type-registry.ts',
  'field-validation-rules.ts',
  'field-value-storage.ts',
] as const;

const VALID_FIELD_TYPES: readonly CoreFieldType[] = [
  'text',
  'integer',
  'boolean',
  'date',
  'datetime',
  'money',
  'json',
];

interface DefInfo {
  readonly file: string;
  readonly line: number;
}

function findIsValidFieldTypeDefinitionsInFile(filePath: string): DefInfo[] {
  const content = fs.readFileSync(filePath, 'utf-8');
  const posixPath = toPosix(filePath);
  const relPath = toPosix(path.relative(REPO_ROOT, posixPath));
  const results: DefInfo[] = [];

  if (!content.includes('isValidFieldType')) {
    return results;
  }

  const sf = ts.createSourceFile(relPath, content, ts.ScriptTarget.Latest, true);

  const visit = (node: ts.Node): void => {
    // 1. Function declaration: function isValidFieldType(...)
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'isValidFieldType') {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({ file: relPath, line });
    }
    // 2. Variable declaration: const/let/var isValidFieldType = ...
    else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'isValidFieldType'
    ) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({ file: relPath, line });
    }
    // 3. Class declaration: class isValidFieldType ...
    else if (
      ts.isClassDeclaration(node) &&
      node.name &&
      node.name.text === 'isValidFieldType'
    ) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({ file: relPath, line });
    }
    // 4. Export specifier renaming to isValidFieldType: export { ... as isValidFieldType }
    else if (
      ts.isExportSpecifier(node) &&
      node.propertyName &&
      node.name.text === 'isValidFieldType' &&
      node.propertyName.text !== 'isValidFieldType'
    ) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({ file: relPath, line });
    }

    ts.forEachChild(node, visit);
  };

  visit(sf);
  return results;
}

describe('FND-CORE-84 — сведение трёх копий isValidFieldType к одному модулю valid-field-type.ts', () => {
  describe('К1: Единое определение isValidFieldType во всём packages/core/src', () => {
    it('во всём packages/core/src ровно одно определение isValidFieldType — в valid-field-type.ts', () => {
      const entries = fs.readdirSync(CORE_SRC_DIR, { withFileTypes: true });
      const srcFiles = entries
        .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts'))
        .map((e) => toPosix(path.join(CORE_SRC_DIR, e.name)));

      const allDefinitions: DefInfo[] = [];
      for (const f of srcFiles) {
        const defs = findIsValidFieldTypeDefinitionsInFile(f);
        allDefinitions.push(...defs);
      }

      expect(
        allDefinitions.length,
        `Ожидается ровно одно определение isValidFieldType во всём core/src, но найдено: ${JSON.stringify(allDefinitions)}`,
      ).toBe(1);

      expect(allDefinitions[0].file).toBe('packages/core/src/valid-field-type.ts');
    });

    it('все три бывших владельца копий не имеют собственного определения isValidFieldType', () => {
      for (const fileName of THREE_FORMER_OWNERS) {
        const fullPath = toPosix(path.join(CORE_SRC_DIR, fileName));
        expect(fs.existsSync(fullPath), `Файл ${fileName} обязан существовать`).toBe(true);
        const defs = findIsValidFieldTypeDefinitionsInFile(fullPath);
        expect(
          defs,
          `Файл ${fileName} не должен содержать собственного определения isValidFieldType`,
        ).toEqual([]);
      }
    });

    it('все три файла импортируют isValidFieldType из модуля valid-field-type', () => {
      for (const fileName of THREE_FORMER_OWNERS) {
        const fullPath = toPosix(path.join(CORE_SRC_DIR, fileName));
        const content = fs.readFileSync(fullPath, 'utf-8');
        expect(
          /import\s+{[^}]*\bisValidFieldType\b[^}]*}\s+from\s+['"]\.\/valid-field-type(?:\.js)?['"]/.test(
            content,
          ),
          `Файл ${fileName} должен импортировать isValidFieldType из ./valid-field-type(.js)`,
        ).toBe(true);
      }
    });

    it('публичный вход ядра packages/core/src/index.ts НЕ экспортирует isValidFieldType (внутреннее средство)', () => {
      const indexPath = toPosix(path.join(CORE_SRC_DIR, 'index.ts'));
      const indexContent = fs.readFileSync(indexPath, 'utf-8');
      expect(
        /(?:export\s+{[^}]*\bisValidFieldType\b|export\s+\*\s+from\s+['"]\.\/valid-field-type)/.test(
          indexContent,
        ),
        'packages/core/src/index.ts не должен экспортировать isValidFieldType',
      ).toBe(false);
      expect(indexContent.includes('valid-field-type')).toBe(false);
    });
  });

  describe('К2: isValidFieldType занесён в реестр сторожа на повторы CONSOLIDATED_REGISTRY', () => {
    it('реестр CONSOLIDATED_REGISTRY содержит запись для isValidFieldType с домом packages/core/src/valid-field-type.ts и областью packages/core/src', () => {
      const item = CONSOLIDATED_REGISTRY.find((entry) => entry.symbol === 'isValidFieldType');
      expect(item, 'isValidFieldType обязан быть в CONSOLIDATED_REGISTRY').toBeDefined();
      expect(toPosix(item!.canonicalFile)).toBe('packages/core/src/valid-field-type.ts');
      expect(item!.scope).toBe('packages/core/src');
      expect(item!.description.length).toBeGreaterThan(0);
    });
  });

  describe('К3: Поведение функции isValidFieldType', () => {
    it('каждый из настоящих видов поля даёт истину (true)', () => {
      for (const type of VALID_FIELD_TYPES) {
        expect(isValidFieldType(type), `Вид поля ${type} обязан быть валидным`).toBe(true);
      }
    });

    it('неизвестная строка даёт ложь (false)', () => {
      const unknownStrings = [
        'float',
        'decimal',
        'number',
        'string',
        'bigint',
        'array',
        'object',
        'custom',
        'TEXT',
        'Integer',
        'Boolean',
        'MONEY',
        'Json',
        'unknown_type',
        'random_field_type',
      ];

      for (const str of unknownStrings) {
        expect(isValidFieldType(str), `Строка "${str}" должна давать false`).toBe(false);
      }
    });

    it('пустая строка и строка из пробелов дают ложь (false)', () => {
      expect(isValidFieldType('')).toBe(false);
      expect(isValidFieldType(' ')).toBe(false);
      expect(isValidFieldType('\t\n')).toBe(false);
    });

    it('не строка (null, число, объект, массив, символ, функция, логическое) даёт ложь (false)', () => {
      const nonStrings: unknown[] = [
        null,
        undefined,
        0,
        1,
        -1,
        42,
        3.14,
        NaN,
        Infinity,
        -Infinity,
        true,
        false,
        {},
        { key: 'test' },
        Object.create(null),
        [],
        ['text'],
        [1, 2, 3],
        () => {},
        () => 'text',
        Symbol('text'),
        100n,
      ];

      for (const val of nonStrings) {
        expect(isValidFieldType(val), `Значение ${safeString(val)} должно давать false`).toBe(false);
      }
    });

    it('выполняет сужение типа (type guard: type is CoreFieldType)', () => {
      const candidate: unknown = 'money';
      if (isValidFieldType(candidate)) {
        const verifiedType: CoreFieldType = candidate;
        expect(verifiedType).toBe('money');
      } else {
        expect.fail('candidate обязан пройти проверку типов');
      }
    });
  });

  describe('К4: Все три потребителя ведут себя как прежде и отвергают неизвестный вид', () => {
    describe('Потребитель 1 (entity-type-registry.ts): buildSchemaFromFieldRows', () => {
      const systemFields = [
        {
          key: 'title',
          type: 'text' as const,
          label: 'Title',
          required: true,
        },
      ];

      it('отвергает неизвестный вид поля в строке с ошибкой field_type / invalid_field_type', () => {
        const invalidTypes: unknown[] = [
          'unknown_kind',
          'float',
          'number',
          'string',
          'bigint',
          'TEXT',
          'Integer',
          '',
          ' ',
          null,
          123,
          true,
          false,
          {},
          [],
        ];

        for (const badType of invalidTypes) {
          const res = buildSchemaFromFieldRows(
            'order',
            systemFields,
            [{ key: 'custom_f', field_type: badType as unknown as string, is_required: false }],
          );
          expect(isErr(res), `Ожидается отказ для field_type=${safeString(badType)}`).toBe(true);
          if (isErr(res)) {
            expect(res.error).toBeInstanceOf(ValidationError);
            expect(res.error.details).toEqual({
              field: 'field_type',
              reason: 'invalid_field_type',
            });
          }
        }
      });

      it('принимает все 7 настоящих видов поля', () => {
        for (const validType of VALID_FIELD_TYPES) {
          const res = buildSchemaFromFieldRows(
            'order',
            systemFields,
            [{ key: `f_${validType}`, field_type: validType, is_required: false }],
          );
          expect(isOk(res), `Ожидается успех для field_type=${validType}`).toBe(true);
        }
      });
    });

    describe('Потребитель 2 (field-validation-rules.ts): applyFieldValidationRules', () => {
      it('отвергает неизвестный вид поля с ошибкой type / unknown_type', () => {
        const invalidTypes: unknown[] = [
          'unknown_kind',
          'float',
          'number',
          'string',
          'bigint',
          'TEXT',
          'Integer',
          '',
          ' ',
          null,
          undefined,
          123,
          true,
          false,
          {},
          [],
        ];

        for (const badType of invalidTypes) {
          const res = applyFieldValidationRules('sample_value', badType as unknown as CoreFieldType, {});
          expect(isErr(res), `Ожидается отказ для type=${safeString(badType)}`).toBe(true);
          if (isErr(res)) {
            expect(res.error).toBeInstanceOf(ValidationError);
            expect(res.error.details).toEqual({
              field: 'type',
              reason: 'unknown_type',
            });
          }
        }
      });

      it('принимает все 7 настоящих видов поля', () => {
        const sampleValues: Record<CoreFieldType, unknown> = {
          text: 'hello',
          integer: 42n,
          boolean: true,
          date: '2026-09-23',
          datetime: '2026-09-23T10:00:00Z',
          money: 10000n,
          json: '{"ok":true}',
        };

        for (const validType of VALID_FIELD_TYPES) {
          const res = applyFieldValidationRules(sampleValues[validType], validType, {});
          expect(isOk(res), `Ожидается успех для type=${validType}`).toBe(true);
        }
      });
    });

    describe('Потребитель 3 (field-value-storage.ts): fieldValueToStorage и fieldValueFromStorage', () => {
      it('fieldValueToStorage отвергает неизвестный вид поля с ошибкой type / invalid_field_type', () => {
        const invalidTypes: unknown[] = [
          'unknown_kind',
          'float',
          'number',
          'string',
          'bigint',
          'TEXT',
          'Integer',
          '',
          ' ',
          null,
          undefined,
          123,
          true,
          false,
          {},
          [],
        ];

        for (const badType of invalidTypes) {
          const res = fieldValueToStorage('sample_value', badType as unknown as CoreFieldType);
          expect(isErr(res), `Ожидается отказ для type=${safeString(badType)}`).toBe(true);
          if (isErr(res)) {
            expect(res.error).toBeInstanceOf(ValidationError);
            expect(res.error.details).toEqual({
              field: 'type',
              reason: 'invalid_field_type',
            });
          }
        }
      });

      it('fieldValueFromStorage отвергает неизвестный вид поля с ошибкой type / invalid_field_type', () => {
        const invalidTypes: unknown[] = [
          'unknown_kind',
          'float',
          'number',
          'string',
          'bigint',
          'TEXT',
          'Integer',
          '',
          ' ',
          null,
          undefined,
          123,
          true,
          false,
          {},
          [],
        ];

        for (const badType of invalidTypes) {
          const res = fieldValueFromStorage('sample_value', badType as unknown as CoreFieldType);
          expect(isErr(res), `Ожидается отказ для type=${safeString(badType)}`).toBe(true);
          if (isErr(res)) {
            expect(res.error).toBeInstanceOf(ValidationError);
            expect(res.error.details).toEqual({
              field: 'type',
              reason: 'invalid_field_type',
            });
          }
        }
      });

      it('fieldValueToStorage и fieldValueFromStorage принимают все 7 настоящих видов поля', () => {
        const sampleRawValues: Record<CoreFieldType, unknown> = {
          text: 'hello',
          integer: 42n,
          boolean: true,
          date: '2026-09-23',
          datetime: '2026-09-23T10:00:00.000Z',
          money: 10000n,
          json: '{"ok":true}',
        };

        for (const validType of VALID_FIELD_TYPES) {
          const raw = sampleRawValues[validType];
          const resTo = fieldValueToStorage(raw, validType);
          expect(isOk(resTo), `fieldValueToStorage: ожидается успех для type=${validType}`).toBe(
            true,
          );
          if (isOk(resTo)) {
            const resFrom = fieldValueFromStorage(resTo.value, validType);
            expect(
              isOk(resFrom),
              `fieldValueFromStorage: ожидается успех для type=${validType}`,
            ).toBe(true);
          }
        }
      });
    });
  });
});
