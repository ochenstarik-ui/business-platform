/**
 * FND-CORE-83 — шестнадцать копий `fail(field, reason)` в ядре: свести к одной.
 *
 * Критерии:
 * - К1. Во всём `packages/core/src` ровно одно определение `fail` — в `fail.ts`.
 * - К2. `fail` занесён в реестр сторожа на повторы (`tests/repeat-guard.ts`,
 *   `CONSOLIDATED_REGISTRY`) с домом `packages/core/src/fail.ts` и областью `packages/core/src`.
 * - К3. Поведение: `fail('name', 'required')` — отказ с этими `field` и `reason`.
 * - К4. Отказы четырёх потребителей разных вариантов (`field-coerce`, `field-definition`,
 *   `field-format` и любой из тринадцати) по-прежнему приходят с прежними `field` и `reason` —
 *   проверка через их публичные функции, с текстом отказа.
 *
 * Правило 5: Единая нормализация путей к POSIX-формату одним местом на файл.
 * Правило 6: Соблюдение бюджета vitest (< 20 сек).
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { fail } from '../src/fail.js';
import {
  coerceFieldValue,
  validateFieldDefinition,
  formatFieldValue,
  buildEntitySchema,
  validateEntityRecord,
  ValidationError,
  isErr,
  isOk,
  type CoreFieldType,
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
  readonly file: string;
  readonly line: number;
}

function findFailDefinitionsInFile(filePath: string): DefInfo[] {
  const content = fs.readFileSync(filePath, 'utf-8');
  const posixPath = toPosix(filePath);
  const relPath = toPosix(path.relative(REPO_ROOT, posixPath));
  const results: DefInfo[] = [];

  if (!content.includes('fail')) {
    return results;
  }

  const sf = ts.createSourceFile(relPath, content, ts.ScriptTarget.Latest, true);

  const visit = (node: ts.Node): void => {
    // 1. Function declaration: function fail(...)
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'fail') {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({ file: relPath, line });
    }
    // 2. Variable declaration: const/let/var fail = ...
    else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'fail'
    ) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({ file: relPath, line });
    }
    // 3. Class declaration: class fail ...
    else if (
      ts.isClassDeclaration(node) &&
      node.name &&
      node.name.text === 'fail'
    ) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({ file: relPath, line });
    }
    // 4. Export specifier renaming to fail: export { ... as fail }
    else if (
      ts.isExportSpecifier(node) &&
      node.propertyName &&
      node.name.text === 'fail' &&
      node.propertyName.text !== 'fail'
    ) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({ file: relPath, line });
    }

    ts.forEachChild(node, visit);
  };

  visit(sf);
  return results;
}

describe('FND-CORE-83 — сведение шестнадцати копий fail к одному модулю packages/core/src/fail.ts', () => {
  const SIXTEEN_FORMER_OWNERS = [
    'delivery-batch.ts',
    'entity-record-migrate.ts',
    'entity-record.ts',
    'entity-schema-allowed-fields.ts',
    'entity-schema-diff.ts',
    'entity-schema.ts',
    'entity-type-registry.ts',
    'field-coerce.ts',
    'field-definition.ts',
    'field-format.ts',
    'field-validation-rules.ts',
    'field-value-storage.ts',
    'module-entity-plan.ts',
    'module-field-plan.ts',
    'module-install-summary.ts',
    'partition.ts',
  ] as const;

  describe('К1: Единое определение fail во всём packages/core/src', () => {
    it('во всём packages/core/src ровно одно определение fail — в fail.ts', () => {
      const entries = fs.readdirSync(CORE_SRC_DIR, { withFileTypes: true });
      const srcFiles = entries
        .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts'))
        .map((e) => toPosix(path.join(CORE_SRC_DIR, e.name)));

      const allDefinitions: DefInfo[] = [];
      for (const f of srcFiles) {
        const defs = findFailDefinitionsInFile(f);
        allDefinitions.push(...defs);
      }

      expect(
        allDefinitions.length,
        `Ожидается ровно одно определение fail во всём core/src, но найдено: ${JSON.stringify(allDefinitions)}`,
      ).toBe(1);

      expect(allDefinitions[0].file).toBe('packages/core/src/fail.ts');
    });

    it('все 16 бывших владельцев копий не имеют собственного определения fail', () => {
      for (const fileName of SIXTEEN_FORMER_OWNERS) {
        const fullPath = toPosix(path.join(CORE_SRC_DIR, fileName));
        expect(fs.existsSync(fullPath), `Файл ${fileName} обязан существовать`).toBe(true);
        const defs = findFailDefinitionsInFile(fullPath);
        expect(
          defs,
          `Файл ${fileName} не должен содержать собственного определения fail`,
        ).toEqual([]);
      }
    });

    it('все 16 файлов импортируют fail из модуля fail', () => {
      for (const fileName of SIXTEEN_FORMER_OWNERS) {
        const fullPath = toPosix(path.join(CORE_SRC_DIR, fileName));
        const content = fs.readFileSync(fullPath, 'utf-8');
        expect(
          /import\s+{[^}]*\bfail\b[^}]*}\s+from\s+['"]\.\/fail(?:\.js)?['"]/.test(content),
          `Файл ${fileName} должен импортировать fail из ./fail(.js)`,
        ).toBe(true);
      }
    });

    it('публичный вход ядра packages/core/src/index.ts НЕ экспортирует fail (внутреннее средство)', () => {
      const indexPath = toPosix(path.join(CORE_SRC_DIR, 'index.ts'));
      const indexContent = fs.readFileSync(indexPath, 'utf-8');
      expect(
        /(?:export\s+{[^}]*\bfail\b|export\s+\*\s+from\s+['"]\.\/fail)/.test(indexContent),
        'packages/core/src/index.ts не должен экспортировать fail',
      ).toBe(false);
      expect(indexContent.includes('fail.js')).toBe(false);
      expect(indexContent.includes('./fail')).toBe(false);
    });
  });

  describe('К2: fail занесён в реестр сторожа на повторы CONSOLIDATED_REGISTRY', () => {
    it('реестр CONSOLIDATED_REGISTRY содержит запись для fail с домом packages/core/src/fail.ts и областью packages/core/src', () => {
      const item = CONSOLIDATED_REGISTRY.find((entry) => entry.symbol === 'fail');
      expect(item, 'fail обязан быть в CONSOLIDATED_REGISTRY').toBeDefined();
      expect(toPosix(item!.canonicalFile)).toBe('packages/core/src/fail.ts');
      expect(item!.scope).toBe('packages/core/src');
      expect(item!.description.length).toBeGreaterThan(0);
    });
  });

  describe('К3: Поведение функции fail', () => {
    it('fail("name", "required") возвращает отказ ValidationError с указанными field и reason', () => {
      const res = fail('name', 'required');
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({
          field: 'name',
          reason: 'required',
        });
        expect(typeof res.error.message).toBe('string');
        expect(res.error.message).toBe('VALIDATION_ERROR');
      }
    });

    it('fail корректно формирует отказ для произвольных field и reason', () => {
      const cases = [
        { field: 'tenant_id', reason: 'missing' },
        { field: 'amount', reason: 'invalid_integer' },
        { field: 'definition', reason: 'invalid_type' },
        { field: 'type', reason: 'unknown_type' },
      ];

      for (const tc of cases) {
        const res = fail(tc.field, tc.reason);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({
            field: tc.field,
            reason: tc.reason,
          });
          expect(res.error.message).toBe('VALIDATION_ERROR');
        }
      }
    });

    it('fail не присваивает и не подменяет message (остаётся технический VALIDATION_ERROR по контракту ядра)', () => {
      const failFilePath = toPosix(path.join(CORE_SRC_DIR, 'fail.ts'));
      const failContent = fs.readFileSync(failFilePath, 'utf-8');

      // Проверка критерия ревьюера: в fail.ts нет присваивания message
      expect(failContent.includes('.message =')).toBe(false);
      expect(failContent.includes('message:')).toBe(false);

      const res = fail('test_field', 'test_reason');
      expect(isErr(res)).toBe(true);
      if (isErr(res)) {
        expect(res.error.message).toBe('VALIDATION_ERROR');
        expect(res.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('fail поддерживает третий необязательный параметр extra и сохраняет приоритет явных field и reason', () => {
      const resWithExtra = fail('value', 'rule_violated', {
        rule: 'min_length',
        field: 'should_be_overridden_by_arg',
        reason: 'should_be_overridden_by_arg',
      });
      expect(isErr(resWithExtra)).toBe(true);
      if (isErr(resWithExtra)) {
        expect(resWithExtra.error).toBeInstanceOf(ValidationError);
        expect(resWithExtra.error.message).toBe('VALIDATION_ERROR');
        expect(resWithExtra.error.details).toEqual({
          rule: 'min_length',
          field: 'value',
          reason: 'rule_violated',
        });
      }
    });
  });

  describe('К4: Отказы четырёх потребителей разных вариантов приходят с прежними field и reason', () => {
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

    it('Потребитель 1 (field-coerce): coerceFieldValue возвращает отказ с правильными field, reason и сообщением', () => {
      // 1. Неизвестный тип
      const resUnknown = coerceFieldValue('x', 'unknown_type_val' as CoreFieldType);
      expect(isErr(resUnknown)).toBe(true);
      if (isErr(resUnknown)) {
        expect(resUnknown.error).toBeInstanceOf(ValidationError);
        expect(resUnknown.error.details).toEqual({
          field: 'type',
          reason: 'unknown_type',
        });
        expect(resUnknown.error.message.length).toBeGreaterThan(0);
      }

      // 2. Невалидный integer
      const resInt = coerceFieldValue('1.5', 'integer');
      expect(isErr(resInt)).toBe(true);
      if (isErr(resInt)) {
        expect(resInt.error).toBeInstanceOf(ValidationError);
        expect(resInt.error.details).toEqual({
          field: 'value',
          reason: 'invalid_integer',
        });
        expect(resInt.error.message.length).toBeGreaterThan(0);
      }

      // 3. Пустое значение для integer
      const resEmpty = coerceFieldValue('', 'integer');
      expect(isErr(resEmpty)).toBe(true);
      if (isErr(resEmpty)) {
        expect(resEmpty.error).toBeInstanceOf(ValidationError);
        expect(resEmpty.error.details).toEqual({
          field: 'value',
          reason: 'empty',
        });
        expect(resEmpty.error.message.length).toBeGreaterThan(0);
      }
    });

    it('Потребитель 2 (field-definition): validateFieldDefinition возвращает отказ с правильными field, reason и сообщением', () => {
      // 1. null на месте определения
      const resNull = validateFieldDefinition(null);
      expect(isErr(resNull)).toBe(true);
      if (isErr(resNull)) {
        expect(resNull.error).toBeInstanceOf(ValidationError);
        expect(resNull.error.details).toEqual({
          field: 'definition',
          reason: 'invalid_type',
        });
        expect(resNull.error.message.length).toBeGreaterThan(0);
      }

      // 2. Невалидный ключ (пустой)
      const resKey = validateFieldDefinition({ key: '', type: 'text', label: 'Label' });
      expect(isErr(resKey)).toBe(true);
      if (isErr(resKey)) {
        expect(resKey.error).toBeInstanceOf(ValidationError);
        expect(resKey.error.details).toEqual({
          field: 'key',
          reason: 'invalid_key',
        });
        expect(resKey.error.message.length).toBeGreaterThan(0);
      }
    });

    it('Потребитель 3 (field-format): formatFieldValue возвращает отказ с правильными field, reason и сообщением', () => {
      // 1. Неизвестный тип поля
      const resUnknownType = formatFieldValue('test', 'unknown_type_val' as CoreFieldType);
      expect(isErr(resUnknownType)).toBe(true);
      if (isErr(resUnknownType)) {
        expect(resUnknownType.error).toBeInstanceOf(ValidationError);
        expect(resUnknownType.error.details).toEqual({
          field: 'type',
          reason: 'unknown_type',
        });
        expect(resUnknownType.error.message.length).toBeGreaterThan(0);
      }

      // 2. Невалидный тип для money (строка вместо bigint)
      const resMoney = formatFieldValue('100', 'money');
      expect(isErr(resMoney)).toBe(true);
      if (isErr(resMoney)) {
        expect(resMoney.error).toBeInstanceOf(ValidationError);
        expect(resMoney.error.details).toEqual({
          field: 'value',
          reason: 'invalid_type',
        });
        expect(resMoney.error.message.length).toBeGreaterThan(0);
      }
    });

    it('Потребитель 4 из тринадцати (entity-record): validateEntityRecord возвращает отказ с правильными field, reason и сообщением', () => {
      const validSchema = buildSchemaHelper();

      // 1. Массив вместо объекта на входе
      const resArray = validateEntityRecord(validSchema, ['invalid']);
      expect(isErr(resArray)).toBe(true);
      if (isErr(resArray)) {
        expect(resArray.error).toBeInstanceOf(ValidationError);
        expect(resArray.error.details).toEqual({
          field: 'input',
          reason: 'invalid_type',
        });
        expect(resArray.error.message.length).toBeGreaterThan(0);
      }

      // 2. Отсутствие обязательного системного поля sys_id
      const resMissingSysId = validateEntityRecord(validSchema, { name: 'Acme' });
      expect(isErr(resMissingSysId)).toBe(true);
      if (isErr(resMissingSysId)) {
        expect(resMissingSysId.error).toBeInstanceOf(ValidationError);
        expect(resMissingSysId.error.details).toEqual({
          field: 'input',
          reason: 'required_field_missing',
        });
        expect(resMissingSysId.error.message.length).toBeGreaterThan(0);
      }
    });

    it('Потребитель 5 из тринадцати (entity-schema): buildEntitySchema возвращает отказ с правильными field, reason и сообщением', () => {
      // Пустое имя сущности
      const resEmpty = buildEntitySchema('', [], []);
      expect(isErr(resEmpty)).toBe(true);
      if (isErr(resEmpty)) {
        expect(resEmpty.error).toBeInstanceOf(ValidationError);
        expect(resEmpty.error.details).toEqual({
          field: 'entity',
          reason: 'invalid_value',
        });
        expect(resEmpty.error.message.length).toBeGreaterThan(0);
      }
    });
  });
});
