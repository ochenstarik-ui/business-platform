import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

import { isErr, isOk, ValidationError, type Result } from '@krona/core';

import {
  applySettingsDefaults,
  diffSettingsValues,
  migrateSettingsValues,
  normalizeSettingsSchema,
  serializeSettingsValues,
  validateSettingsValues,
  type NormalizedSettingsSchema,
} from '../src/index.js';

// Rule 5: Normalize all filesystem paths for cross-platform Windows / Linux compatibility
function normalizePath(p: string): string {
  return p.replace(/\\/g, '/');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CONFIG_SRC_DIR = normalizePath(path.resolve(__dirname, '../src'));

function getAllSrcTsFiles(dir: string = CONFIG_SRC_DIR): string[] {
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

interface Violation {
  readonly file: string;
  readonly line: number;
  readonly snippet: string;
}

function findHasOwnDefinitions(sourceCode: string, filePath: string): Violation[] {
  const normalizedFile = normalizePath(filePath);
  const violations: Violation[] = [];
  const sourceFile = ts.createSourceFile(
    normalizedFile,
    sourceCode,
    ts.ScriptTarget.Latest,
    true,
  );

  function walk(node: ts.Node): void {
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'hasOwn') {
      const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
      violations.push({
        file: normalizedFile,
        line: line + 1,
        snippet: node.getText(sourceFile).slice(0, 100),
      });
    } else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'hasOwn'
    ) {
      const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
      violations.push({
        file: normalizedFile,
        line: line + 1,
        snippet: node.getText(sourceFile).slice(0, 100),
      });
    }
    ts.forEachChild(node, walk);
  }

  walk(sourceFile);
  return violations;
}

function findHasOwnPropertyCalls(sourceCode: string, filePath: string): Violation[] {
  const normalizedFile = normalizePath(filePath);
  const violations: Violation[] = [];
  const sourceFile = ts.createSourceFile(
    normalizedFile,
    sourceCode,
    ts.ScriptTarget.Latest,
    true,
  );

  function walk(node: ts.Node): void {
    if (ts.isCallExpression(node)) {
      const exprText = node.expression.getText(sourceFile);
      if (
        exprText.includes('hasOwnProperty') &&
        (exprText.endsWith('.call') || exprText.endsWith('.apply') || exprText.endsWith('.bind'))
      ) {
        const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
        violations.push({
          file: normalizedFile,
          line: line + 1,
          snippet: node.getText(sourceFile).slice(0, 100),
        });
      }
    } else if (ts.isPropertyAccessExpression(node)) {
      const fullText = node.getText(sourceFile);
      if (fullText.includes('Object.prototype.hasOwnProperty')) {
        const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
        violations.push({
          file: normalizedFile,
          line: line + 1,
          snippet: fullText.slice(0, 100),
        });
      }
    }
    ts.forEachChild(node, walk);
  }

  walk(sourceFile);
  return violations;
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

const TARGET_SIX_FILES = [
  'settings-defaults.ts',
  'settings-diff.ts',
  'settings-migrate.ts',
  'settings-schema.ts',
  'settings-storage.ts',
  'settings-values.ts',
] as const;

describe('FND-CFG-45: замена hasOwn на нативный Object.hasOwn в packages/config', () => {
  const srcFiles = getAllSrcTsFiles();

  // ---------------------------------------------------------------------------
  // К1: Статический анализ файлов packages/config/src
  // ---------------------------------------------------------------------------
  describe('К1: Во всём packages/config/src нет определения функции hasOwn', () => {
    it('исходные файлы в packages/config/src успешно найдены', () => {
      expect(srcFiles.length).toBeGreaterThanOrEqual(10);
    });

    it('все 6 целевых файлов присутствуют в packages/config/src', () => {
      for (const targetName of TARGET_SIX_FILES) {
        const targetPath = normalizePath(path.join(CONFIG_SRC_DIR, targetName));
        expect(fs.existsSync(targetPath), `Файл ${targetName} должен существовать`).toBe(true);
      }
    });

    it('ни в одном файле packages/config/src нет объявления функции или переменной hasOwn', () => {
      const allViolations: Violation[] = [];
      for (const file of srcFiles) {
        const content = fs.readFileSync(file, 'utf8');
        const violations = findHasOwnDefinitions(content, file);
        allViolations.push(...violations);
      }

      expect(
        allViolations,
        `Обнаружены локальные определения hasOwn в packages/config/src: ${JSON.stringify(allViolations, null, 2)}`,
      ).toEqual([]);
    });

    it('в 6 целевых файлах нет локальных определений hasOwn', () => {
      for (const targetName of TARGET_SIX_FILES) {
        const targetPath = normalizePath(path.join(CONFIG_SRC_DIR, targetName));
        const content = fs.readFileSync(targetPath, 'utf8');
        const violations = findHasOwnDefinitions(content, targetPath);
        expect(violations, `Файл ${targetName} содержит определение hasOwn`).toEqual([]);
      }
    });

    it('мутационная проверка К1: локальное определение hasOwn корректно детектируется анализатором с именем файла', () => {
      const fakeFunction = `
        function hasOwn(obj: object, prop: string): boolean {
          return Object.prototype.hasOwnProperty.call(obj, prop);
        }
      `;
      const violationsFunc = findHasOwnDefinitions(fakeFunction, 'packages/config/src/dummy-func.ts');
      expect(violationsFunc.length).toBeGreaterThanOrEqual(1);
      expect(violationsFunc[0]?.file).toBe('packages/config/src/dummy-func.ts');
      expect(violationsFunc[0]?.snippet).toContain('function hasOwn');

      const fakeArrow = `
        const hasOwn = (x: object, k: string) => Object.hasOwn(x, k);
      `;
      const violationsArrow = findHasOwnDefinitions(fakeArrow, 'packages/config/src/dummy-arrow.ts');
      expect(violationsArrow.length).toBeGreaterThanOrEqual(1);
      expect(violationsArrow[0]?.file).toBe('packages/config/src/dummy-arrow.ts');
    });

    it('мутационная проверка К1: возврат определения hasOwn в settings-schema.ts роняет проверку с именем файла', () => {
      const restoredDefinition = `
        import { isSettingsRecord } from './settings-record.js';
        function hasOwn(obj: object, prop: string): boolean {
          return Object.prototype.hasOwnProperty.call(obj, prop);
        }
        export function normalizeSettingsSchema() {}
      `;
      const targetPath = normalizePath(path.join(CONFIG_SRC_DIR, 'settings-schema.ts'));
      const violations = findHasOwnDefinitions(restoredDefinition, targetPath);
      expect(violations.length).toBeGreaterThanOrEqual(1);
      expect(violations[0]?.file).toContain('settings-schema.ts');
      expect(violations[0]?.snippet).toContain('function hasOwn');
    });
  });

  describe('К1: В целевых файлах packages/config/src используется нативный Object.hasOwn', () => {
    // В FND-CFG-46 избыточный фильтр .filter((k) => Object.hasOwn(values, k)) в settings-storage.ts
    // был снят (Object.keys и так возвращает только собственные ключи), поэтому файлов с Object.hasOwn — 5.
    const FILES_USING_HASOWN = TARGET_SIX_FILES.filter((f) => f !== 'settings-storage.ts');

    it('целевые файлы используют нативный Object.hasOwn', () => {
      for (const targetName of FILES_USING_HASOWN) {
        const targetPath = normalizePath(path.join(CONFIG_SRC_DIR, targetName));
        const content = fs.readFileSync(targetPath, 'utf8');
        expect(
          content.includes('Object.hasOwn('),
          `Файл ${targetName} обязан использовать нативный Object.hasOwn`,
        ).toBe(true);
      }
    });

    it('в 6 целевых файлах packages/config/src нет вызовов Object.prototype.hasOwnProperty.call', () => {
      for (const targetName of TARGET_SIX_FILES) {
        const targetPath = normalizePath(path.join(CONFIG_SRC_DIR, targetName));
        const content = fs.readFileSync(targetPath, 'utf8');
        const violations = findHasOwnPropertyCalls(content, targetPath);
        expect(violations, `Файл ${targetName} содержит вызовы hasOwnProperty`).toEqual([]);
      }
    });
  });

  // ---------------------------------------------------------------------------
  // К2: Поведенческие проверки через каждого из шести потребителей
  // ---------------------------------------------------------------------------
  describe('К2: Поведенческие проверки через каждого из шести потребителей', () => {
    // -------------------------------------------------------------------------
    // 1. settings-defaults.ts (applySettingsDefaults)
    // -------------------------------------------------------------------------
    describe('1. settings-defaults.ts (applySettingsDefaults)', () => {
      const sampleSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'general',
            label: 'General',
            fields: [
              { key: 'app_title', type: 'text', label: 'App Title', required: false },
              { key: 'max_retries', type: 'integer', label: 'Max Retries', required: false },
            ],
          },
        ],
      };

      it('ключ, унаследованный через прототип, не считается собственным: применяется дефолт', () => {
        const proto = { app_title: 'Inherited Title', max_retries: '99' };
        const provided = Object.create(proto) as Record<string, unknown>;

        const result = expectOk(applySettingsDefaults(sampleSchema, provided));
        // app_title не является собственным свойством, поэтому применяется значение по умолчанию ('')
        expect(result.app_title).toBe('');
        // max_retries не является собственным свойством, применяется default (0)
        expect(result.max_retries).toBe('0');
      });

      it('собственное свойство переопределяет унаследованное свойство прототипа', () => {
        const proto = { app_title: 'Inherited Title' };
        const provided = Object.create(proto) as Record<string, unknown>;
        provided.app_title = 'Own Title';

        const result = expectOk(applySettingsDefaults(sampleSchema, provided));
        expect(result.app_title).toBe('Own Title');
      });

      it('корректно работает со словарём Object.create(null)', () => {
        const cleanProvided = Object.create(null) as Record<string, unknown>;
        cleanProvided.app_title = 'Clean Title';

        const result = expectOk(applySettingsDefaults(sampleSchema, cleanProvided));
        expect(result.app_title).toBe('Clean Title');
        expect(result.max_retries).toBe('0');
      });

      it('ключи __proto__ и constructor в прототипе игнорируются, а собственные проверяются по схеме', () => {
        // В прототипе: игнорируются
        const proto = { constructor: 'custom', evil: 'malicious' };
        const provided = Object.create(proto) as Record<string, unknown>;
        provided.app_title = 'Safe Title';

        const result = expectOk(applySettingsDefaults(sampleSchema, provided));
        expect(result.app_title).toBe('Safe Title');
        expect((Object.prototype as Record<string, unknown>).app_title).toBeUndefined();

        // Собственные опасные/неизвестные ключи: отвергаются
        const ownConstructorProvided: Record<string, unknown> = {
          app_title: 'Custom Title',
          constructor: 'bad',
        };
        const err = expectError(applySettingsDefaults(sampleSchema, ownConstructorProvided));
        const details = (err.details ?? err) as Record<string, unknown>;
        expect(details.field).toBe('constructor');
      });
    });

    // -------------------------------------------------------------------------
    // 2. settings-diff.ts (diffSettingsValues)
    // -------------------------------------------------------------------------
    describe('2. settings-diff.ts (diffSettingsValues)', () => {
      it('ключ в next, унаследованный через прототип, не считается собственным (фиксируется removed)', () => {
        const prev = { app_title: 'Old Title' };
        const proto = { app_title: 'Old Title' };
        // next не содержит собственного ключа app_title, только прототипный
        const next = Object.create(proto) as Record<string, unknown>;

        const diff = expectOk(diffSettingsValues(prev, next));
        expect(diff.changes).toEqual([{ key: 'app_title', change: 'removed' }]);
      });

      it('ключ в next, унаследованный через прототип, не считается добавленным при пустом prev', () => {
        const prev = {};
        const proto = { app_title: 'Inherited Title' };
        const next = Object.create(proto) as Record<string, unknown>;

        const diff = expectOk(diffSettingsValues(prev, next));
        expect(diff.changes).toEqual([]);
      });

      it('ключ в prev, унаследованный через прототип, не считается собственным при пустом next', () => {
        const proto = { app_title: 'Inherited Title' };
        const prev = Object.create(proto) as Record<string, unknown>;
        const next = {};

        const diff = expectOk(diffSettingsValues(prev, next));
        expect(diff.changes).toEqual([]);
      });

      it('корректно сравнивает объекты Object.create(null)', () => {
        const prev = Object.create(null) as Record<string, unknown>;
        prev.k = 'v1';
        const next = Object.create(null) as Record<string, unknown>;
        next.k = 'v2';

        const diff = expectOk(diffSettingsValues(prev, next));
        expect(diff.changes).toEqual([{ key: 'k', change: 'changed' }]);
      });

      it('ключи __proto__ и constructor в собственных данных обрабатываются корректно', () => {
        const prev = { constructor: 'v1' };
        const next = { constructor: 'v2' };

        const diff = expectOk(diffSettingsValues(prev, next));
        expect(diff.changes).toEqual([{ key: 'constructor', change: 'changed' }]);
      });
    });

    // -------------------------------------------------------------------------
    // 3. settings-migrate.ts (migrateSettingsValues)
    // -------------------------------------------------------------------------
    describe('3. settings-migrate.ts (migrateSettingsValues)', () => {
      const migrateSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'general',
            label: 'General',
            fields: [
              { key: 'own_key', type: 'text', label: 'Own', required: false },
              { key: 'inherited_key', type: 'text', label: 'Inherited', required: false },
            ],
          },
        ],
      };

      it('ключ в previousValues, унаследованный через прототип, не переносится в carried', () => {
        const proto = { inherited_key: 'malicious_data' };
        const prevValues = Object.create(proto) as Record<string, unknown>;
        prevValues.own_key = 'own_value';

        const res = expectOk(migrateSettingsValues(prevValues, migrateSchema, migrateSchema));
        expect(res.values.own_key).toBe('own_value');
        expect(res.carried).toEqual(['own_key']);
        expect(res.carried).not.toContain('inherited_key');
      });

      it('корректно мигрирует значения на базе Object.create(null)', () => {
        const cleanValues = Object.create(null) as Record<string, unknown>;
        cleanValues.own_key = 'clean_value';

        const res = expectOk(migrateSettingsValues(cleanValues, migrateSchema, migrateSchema));
        expect(res.values.own_key).toBe('clean_value');
        expect(res.carried).toContain('own_key');
      });

      it('ключи __proto__ и constructor в собственных данных обрабатываются безопасно', () => {
        const values = {
          own_key: 'val',
          constructor: 'safe_val',
        };
        const res = expectOk(migrateSettingsValues(values, migrateSchema, migrateSchema));
        expect(res.values.own_key).toBe('val');
        expect((Object.prototype as Record<string, unknown>).own_key).toBeUndefined();
      });
    });

    // -------------------------------------------------------------------------
    // 4. settings-schema.ts (normalizeSettingsSchema)
    // -------------------------------------------------------------------------
    describe('4. settings-schema.ts (normalizeSettingsSchema)', () => {
      it('отклоняет схему, где свойства поля находятся в прототипе', () => {
        const protoField = {
          key: 'inherited_field',
          type: 'text',
          label: 'Inherited Field',
        };
        const fieldWithProto = Object.create(protoField);
        const schema = {
          groups: [
            {
              key: 'g1',
              label: 'Group 1',
              fields: [fieldWithProto],
            },
          ],
        };

        const res = normalizeSettingsSchema(schema);
        expect(isErr(res)).toBe(true);
      });

      it('отклоняет схему, где свойства группы находятся в прототипе', () => {
        const protoGroup = {
          key: 'inherited_group',
          label: 'Inherited Group',
          fields: [],
        };
        const groupWithProto = Object.create(protoGroup);
        const schema = {
          groups: [groupWithProto],
        };

        const res = normalizeSettingsSchema(schema);
        expect(isErr(res)).toBe(true);
      });

      it('корректно нормализует схему, собранную на Object.create(null)', () => {
        const nullField = Object.create(null);
        nullField.key = 'safe_field';
        nullField.type = 'text';
        nullField.label = 'Safe Field';

        const nullGroup = Object.create(null);
        nullGroup.key = 'safe_group';
        nullGroup.label = 'Safe Group';
        nullGroup.fields = [nullField];

        const nullSchema = Object.create(null);
        nullSchema.groups = [nullGroup];

        const val = expectOk(normalizeSettingsSchema(nullSchema));
        expect(val.groups[0]?.key).toBe('safe_group');
        expect(val.groups[0]?.fields[0]?.key).toBe('safe_field');
      });

      it('безопасно обрабатывает объекты с переопределённым hasOwnProperty', () => {
        const schemaWithBadHasOwn = {
          hasOwnProperty: 'not_a_function',
          groups: [
            {
              hasOwnProperty: 12345,
              key: 'g1',
              label: 'G1',
              fields: [
                {
                  hasOwnProperty: null,
                  key: 'f1',
                  type: 'text',
                  label: 'F1',
                },
              ],
            },
          ],
        };

        const val = expectOk(normalizeSettingsSchema(schemaWithBadHasOwn));
        expect(val.groups[0]?.key).toBe('g1');
        expect(val.groups[0]?.fields[0]?.key).toBe('f1');
      });
    });

    // -------------------------------------------------------------------------
    // 5. settings-storage.ts (serializeSettingsValues)
    // -------------------------------------------------------------------------
    describe('5. settings-storage.ts (serializeSettingsValues)', () => {
      it('игнорирует свойства из прототипа: сериализуются только собственные ключи', () => {
        const proto = {
          inherited_key: 'should_not_be_serialized',
          inherited_flag: true,
        };
        const input = Object.create(proto) as Record<string, unknown>;
        input.own_key = 'own_value';

        const serialized = expectOk(serializeSettingsValues(input));
        const parsed = JSON.parse(serialized) as Record<string, unknown>;

        expect(parsed).toHaveProperty('own_key', 'own_value');
        expect(parsed).not.toHaveProperty('inherited_key');
        expect(parsed).not.toHaveProperty('inherited_flag');
      });

      it('корректно сериализует значения Object.create(null)', () => {
        const nullObj = Object.create(null) as Record<string, unknown>;
        nullObj.setting_a = 'val_a';
        nullObj.setting_b = false;

        const serialized = expectOk(serializeSettingsValues(nullObj));
        const parsed = JSON.parse(serialized) as Record<string, unknown>;
        expect(parsed).toEqual({ setting_a: 'val_a', setting_b: false });
      });

      it('ключи __proto__ и constructor в прототипе игнорируются, а собственные отвергаются как unsafe_key', () => {
        // В прототипе: игнорируются, сериализация успешна
        const proto = { constructor: 'custom', __proto__: {} };
        const input = Object.create(proto) as Record<string, unknown>;
        input.app_title = 'Title';

        const serialized = expectOk(serializeSettingsValues(input));
        const parsed = JSON.parse(serialized) as Record<string, unknown>;
        expect(parsed).toHaveProperty('app_title', 'Title');
        expect(parsed).not.toHaveProperty('constructor');

        // Собственные опасные ключи: отвергаются
        const ownUnsafeInput = {
          app_title: 'Title',
          constructor: 'custom_constructor',
        };
        const err = expectError(serializeSettingsValues(ownUnsafeInput));
        const details = (err.details ?? err) as Record<string, unknown>;
        expect(details.field).toBe('constructor');
        expect(details.reason).toBe('unsafe_key');
      });
    });

    // -------------------------------------------------------------------------
    // 6. settings-values.ts (validateSettingsValues)
    // -------------------------------------------------------------------------
    describe('6. settings-values.ts (validateSettingsValues)', () => {
      const sampleSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'main',
            label: 'Main',
            fields: [
              { key: 'mandatory_field', type: 'text', label: 'Mandatory', required: true },
              { key: 'optional_field', type: 'text', label: 'Optional', required: false },
            ],
          },
        ],
      };

      it('обязательное поле из прототипа не принимается за собственное: ошибка валидации', () => {
        const proto = { mandatory_field: 'present_on_proto' };
        const input = Object.create(proto) as Record<string, unknown>;
        input.optional_field = 'opt_val';

        const err = expectError(validateSettingsValues(sampleSchema, input));
        const details = (err.details ?? err) as Record<string, unknown>;
        expect(details.field).toBe('mandatory_field');
        expect(details.reason).toBe('required');
      });

      it('неизвестное свойство из прототипа не включается в результат валидации', () => {
        const proto = { unknown_proto_field: 'polluted' };
        const input = Object.create(proto) as Record<string, unknown>;
        input.mandatory_field = 'safe_val';
        input.optional_field = 'opt_val';

        const result = expectOk(validateSettingsValues(sampleSchema, input));
        expect(result.values.mandatory_field).toBe('safe_val');
        expect((result.values as Record<string, unknown>).unknown_proto_field).toBeUndefined();
      });

      it('корректно валидирует объект Object.create(null)', () => {
        const cleanInput = Object.create(null) as Record<string, unknown>;
        cleanInput.mandatory_field = 'clean_val';

        const result = expectOk(validateSettingsValues(sampleSchema, cleanInput));
        expect(result.values.mandatory_field).toBe('clean_val');
      });

      it('ключи __proto__ и constructor в собственных данных валидируются корректно', () => {
        const input = {
          mandatory_field: 'val',
          constructor: 'custom_constructor',
        };
        const err = expectError(validateSettingsValues(sampleSchema, input));
        const details = (err.details ?? err) as Record<string, unknown>;
        // constructor не описан в схеме, поэтому отвергается как неизвестный ключ
        expect(details.field).toBe('constructor');
        expect(details.reason).toBe('unknown_key');
      });
    });
  });
});
