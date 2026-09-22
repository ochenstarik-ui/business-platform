/**
 * FND-CORE-82 — четыре копии `isRecord` в ядре: свести к одной.
 *
 * Критерии:
 * - К1. Во всём `packages/core/src` ровно одно определение `isRecord` — в `is-record.ts`.
 * - К2. `isRecord` занесён в реестр сторожа на повторы (`tests/repeat-guard.ts`,
 *   `CONSOLIDATED_REGISTRY`) с домом `packages/core/src/is-record.ts` и областью
 *   `packages/core/src`.
 * - К3. Поведение: `{}` и `Object.create(null)` — `true`; `null`, массив, строка, число,
 *   `undefined` — `false`.
 * - К4. Хотя бы один потребитель (например, разбор записи сущности) по-прежнему отвергает массив
 *   на месте объекта — проверка через его публичную функцию, с текстом отказа.
 *
 * Правило 5: Единая нормализация путей к POSIX-формату одним местом на файл.
 * Правило 6: Соблюдение бюджета vitest (< 20 сек).
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { isRecord } from '../src/is-record.js';
import {
  buildEntitySchema,
  validateEntityRecord,
  diffEntitySchema,
  migrateEntityRecord,
  ValidationError,
  isErr,
  isOk,
  type EntitySchema,
} from '../src/index.js';
import { CONSOLIDATED_REGISTRY } from '../../../tests/repeat-guard.js';

/**
 * Правило 5: Единая нормализация путей к POSIX-формату для Windows и Linux.
 */
function toPosix(pathStr: string): string {
  return pathStr.replace(/\\/g, '/');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = toPosix(path.resolve(__dirname, '../../..'));
const CORE_SRC_DIR = toPosix(path.resolve(__dirname, '../src'));

interface DefInfo {
  file: string;
  line: number;
}

function findIsRecordDefinitionsInFile(filePath: string): DefInfo[] {
  const content = fs.readFileSync(filePath, 'utf-8');
  const posixPath = toPosix(filePath);
  const relPath = toPosix(path.relative(REPO_ROOT, posixPath));
  const results: DefInfo[] = [];

  if (!content.includes('isRecord')) {
    return results;
  }

  const sf = ts.createSourceFile(relPath, content, ts.ScriptTarget.Latest, true);

  const visit = (node: ts.Node): void => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'isRecord') {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({ file: relPath, line });
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'isRecord'
    ) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({ file: relPath, line });
    } else if (
      ts.isClassDeclaration(node) &&
      node.name &&
      node.name.text === 'isRecord'
    ) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({ file: relPath, line });
    }
    ts.forEachChild(node, visit);
  };

  visit(sf);
  return results;
}

describe('FND-CORE-82 — сведение isRecord к одному модулю packages/core/src/is-record.ts', () => {
  const FOUR_FORMER_OWNERS = [
    'entity-record.ts',
    'entity-record-migrate.ts',
    'entity-schema-allowed-fields.ts',
    'entity-schema-diff.ts',
  ];

  describe('К1: Единое определение isRecord в packages/core/src', () => {
    it('во всём packages/core/src ровно одно определение isRecord — в is-record.ts', () => {
      const entries = fs.readdirSync(CORE_SRC_DIR, { withFileTypes: true });
      const srcFiles = entries
        .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts'))
        .map((e) => toPosix(path.join(CORE_SRC_DIR, e.name)));

      const allDefinitions: DefInfo[] = [];
      for (const f of srcFiles) {
        const defs = findIsRecordDefinitionsInFile(f);
        allDefinitions.push(...defs);
      }

      expect(
        allDefinitions.length,
        `Ожидается ровно одно определение isRecord во всём core/src, но найдено: ${JSON.stringify(allDefinitions)}`,
      ).toBe(1);

      expect(allDefinitions[0].file).toBe('packages/core/src/is-record.ts');
    });

    it('все четыре бывших владельца копий не имеют собственного определения isRecord', () => {
      for (const fileName of FOUR_FORMER_OWNERS) {
        const fullPath = toPosix(path.join(CORE_SRC_DIR, fileName));
        expect(fs.existsSync(fullPath), `Файл ${fileName} обязан существовать`).toBe(true);
        const defs = findIsRecordDefinitionsInFile(fullPath);
        expect(
          defs,
          `Файл ${fileName} не должен содержать собственного определения isRecord`,
        ).toEqual([]);
      }
    });

    it('все четыре файла импортируют isRecord из модуля is-record', () => {
      for (const fileName of FOUR_FORMER_OWNERS) {
        const fullPath = toPosix(path.join(CORE_SRC_DIR, fileName));
        const content = fs.readFileSync(fullPath, 'utf-8');
        expect(
          /import\s+{[^}]*\bisRecord\b[^}]*}\s+from\s+['"]\.\/is-record(?:\.js)?['"]/.test(
            content,
          ),
          `Файл ${fileName} должен импортировать isRecord из ./is-record(.js)`,
        ).toBe(true);
      }
    });

    it('публичный вход ядра packages/core/src/index.ts НЕ экспортирует isRecord (внутреннее средство)', () => {
      const indexPath = toPosix(path.join(CORE_SRC_DIR, 'index.ts'));
      const indexContent = fs.readFileSync(indexPath, 'utf-8');
      expect(indexContent.includes('isRecord')).toBe(false);
    });
  });

  describe('К2: isRecord занесён в реестр сторожа на повторы CONSOLIDATED_REGISTRY', () => {
    it('реестр CONSOLIDATED_REGISTRY содержит запись для isRecord с домом packages/core/src/is-record.ts и областью packages/core/src', () => {
      const item = CONSOLIDATED_REGISTRY.find((entry) => entry.symbol === 'isRecord');
      expect(item, 'isRecord обязан быть в CONSOLIDATED_REGISTRY').toBeDefined();
      expect(toPosix(item!.canonicalFile)).toBe('packages/core/src/is-record.ts');
      expect(item!.scope).toBe('packages/core/src');
      expect(item!.description.length).toBeGreaterThan(0);
    });
  });

  describe('К3: Поведение функции isRecord', () => {
    it('{} и Object.create(null) возвращают true', () => {
      expect(isRecord({})).toBe(true);
      expect(isRecord(Object.create(null))).toBe(true);
    });

    it('обычные объекты со свойствами возвращают true', () => {
      expect(isRecord({ a: 1 })).toBe(true);
      expect(isRecord({ foo: 'bar', count: 42 })).toBe(true);
      expect(isRecord({ nested: { deep: true } })).toBe(true);
      expect(isRecord(Object.freeze({}))).toBe(true);
      expect(isRecord(Object.seal({ x: 1 }))).toBe(true);
      expect(isRecord(Object.preventExtensions({}))).toBe(true);
    });

    it('null возвращает false', () => {
      expect(isRecord(null)).toBe(false);
    });

    it('undefined возвращает false', () => {
      expect(isRecord(undefined)).toBe(false);
    });

    it('массивы возвращают false', () => {
      expect(isRecord([])).toBe(false);
      expect(isRecord([1, 2, 3])).toBe(false);
      expect(isRecord(['a', 'b'])).toBe(false);
      expect(isRecord([{}])).toBe(false);
      expect(isRecord(new Array(5))).toBe(false);
    });

    it('строки возвращают false', () => {
      expect(isRecord('')).toBe(false);
      expect(isRecord('hello')).toBe(false);
      expect(isRecord('{}')).toBe(false);
      expect(isRecord('true')).toBe(false);
    });

    it('числа возвращают false', () => {
      expect(isRecord(0)).toBe(false);
      expect(isRecord(42)).toBe(false);
      expect(isRecord(-1)).toBe(false);
      expect(isRecord(3.14159)).toBe(false);
      expect(isRecord(NaN)).toBe(false);
      expect(isRecord(Infinity)).toBe(false);
      expect(isRecord(-Infinity)).toBe(false);
    });

    it('булевы значения, bigint и symbol возвращают false', () => {
      expect(isRecord(true)).toBe(false);
      expect(isRecord(false)).toBe(false);
      expect(isRecord(0n)).toBe(false);
      expect(isRecord(100n)).toBe(false);
      expect(isRecord(Symbol('record'))).toBe(false);
    });

    it('функции возвращают false', () => {
      expect(isRecord(() => {})).toBe(false);
      expect(isRecord(function () {})).toBe(false);
      expect(isRecord(class {})).toBe(false);
    });

    it('сужает тип (type guard: val is Record<string, unknown>)', () => {
      const val: unknown = { name: 'Krona', priority: 1 };
      if (isRecord(val)) {
        const nameVal: unknown = val.name;
        expect(nameVal).toBe('Krona');
      } else {
        expect.unreachable('Должен был распознать как Record');
      }
    });
  });

  describe('К4: Потребители отвергают массив на месте объекта с текстом отказа', () => {
    const buildSchemaHelper = (entity = 'customer'): EntitySchema => {
      const res = buildEntitySchema(
        entity,
        [{ key: 'sys_id', type: 'text', label: 'System ID', required: true }],
        [
          { key: 'name', type: 'text', label: 'Customer Name', required: true },
          { key: 'email', type: 'text', label: 'Email', required: false },
        ],
      );
      if (!isOk(res)) {
        throw new Error(`Failed to build schema: ${JSON.stringify(res.error.details)}`);
      }
      return res.value;
    };

    it('validateEntityRecord (разбор записи сущности): отвергает массив на месте input с текстом отказа', () => {
      const validSchema = buildSchemaHelper();
      const invalidInput = ['name', 'Acme Corporation'];
      const res = validateEntityRecord(validSchema, invalidInput);

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'input',
          reason: 'invalid_type',
        });
        expect(typeof res.error.message).toBe('string');
        expect(res.error.message.length).toBeGreaterThan(0);
      }
    });

    it('validateEntityRecord: отвергает пустой массив [] на месте input', () => {
      const validSchema = buildSchemaHelper();
      const res = validateEntityRecord(validSchema, []);

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'input',
          reason: 'invalid_type',
        });
      }
    });

    it('validateEntityRecord: отвергает массив на месте schema', () => {
      const res = validateEntityRecord([] as unknown as EntitySchema, { name: 'Acme' });

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'schema',
          reason: 'invalid_type',
        });
      }
    });

    it('diffEntitySchema: отвергает массив на месте previous schema', () => {
      const validSchema = buildSchemaHelper();
      const res = diffEntitySchema([] as unknown as EntitySchema, validSchema);

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'previous',
          reason: 'invalid_type',
        });
      }
    });

    it('migrateEntityRecord: отвергает массив на месте values', () => {
      const prevSchema = buildSchemaHelper('customer');
      const nextRes = buildEntitySchema(
        'customer',
        [{ key: 'sys_id', type: 'text', label: 'System ID', required: true }],
        [
          { key: 'name', type: 'text', label: 'Customer Name', required: true },
          { key: 'notes', type: 'text', label: 'Notes', required: false },
        ],
      );
      expect(isOk(nextRes)).toBe(true);
      if (!isOk(nextRes)) return;

      const res = migrateEntityRecord(
        prevSchema,
        nextRes.value,
        ['not', 'an', 'object'] as unknown as Record<string, unknown>,
      );

      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'values',
          reason: 'invalid_type',
        });
      }
    });
  });
});
