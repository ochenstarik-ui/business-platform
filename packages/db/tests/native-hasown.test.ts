import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

import { isErr, isOk, ValidationError } from '@krona/core';

import {
  buildEntityRecordCount,
  buildEntityRecordDelete,
  buildEntityRecordInsert,
  buildEntityRecordSelect,
  buildEntityRecordUpdate,
  buildEntityTypeSelect,
  buildFieldDefinitionInsert,
  buildFieldDefinitionSelect,
  buildFieldDefinitionUpdate,
  buildInboxClaim,
  buildInboxLookup,
  buildInstalledModuleDelete,
  buildInstalledModulesSelect,
  buildInstalledModuleSelect,
  buildInstalledModuleUpsert,
  buildModuleSettingsDelete,
  buildModuleSettingsSelect,
  buildModuleSettingsUpsert,
  buildOutboxClaim,
  buildOutboxInsert,
  buildOutboxUpdate,
  buildScopedCountQuery,
  buildScopedSelectQuery,
  type EntityRecordCountSpec,
  type EntityRecordDeleteSpec,
  type EntityRecordInsertSpec,
  type EntityRecordSelectSpec,
  type EntityRecordUpdateSpec,
  type EntityTypeSelectSpec,
  type FieldDefinitionInsertSpec,
  type FieldDefinitionSelectSpec,
  type FieldDefinitionUpdateSpec,
  type InboxClaimSpec,
  type InboxLookupSpec,
  type InstalledModuleDeleteSpec,
  type InstalledModulesSelectSpec,
  type InstalledModuleSelectSpec,
  type InstalledModuleUpsertSpec,
  type ModuleSettingsDeleteSpec,
  type ModuleSettingsSelectSpec,
  type ModuleSettingsUpsertSpec,
  type OutboxClaimSpec,
  type OutboxInsertSpec,
  type OutboxUpdateSpec,
  type ScopedSelectSpec,
} from '../src/index.js';

// Rule 5: Normalize all filesystem paths for cross-platform Windows / Linux compatibility
function normalizePath(p: string): string {
  return p.replace(/\\/g, '/');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DB_SRC_DIR = normalizePath(path.resolve(__dirname, '../src'));

function getAllSrcTsFiles(dir: string = DB_SRC_DIR): string[] {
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

const TARGET_TEN_FILES = [
  'entity-record-count-delete.ts',
  'entity-record-select.ts',
  'entity-record-write.ts',
  'entity-type-field-queries.ts',
  'inbox-queries.ts',
  'installed-module-queries.ts',
  'module-settings-queries.ts',
  'outbox-queries.ts',
  'scoped-count.ts',
  'scoped-select.ts',
] as const;

describe('FND-DB-1: замена hasOwn на нативный Object.hasOwn в packages/db', () => {
  const srcFiles = getAllSrcTsFiles();

  // ---------------------------------------------------------------------------
  // К1: Статический анализ файлов packages/db/src
  // ---------------------------------------------------------------------------
  describe('К1: Во всём packages/db/src нет определения функции hasOwn', () => {
    it('исходные файлы в packages/db/src успешно найдены', () => {
      expect(srcFiles.length).toBeGreaterThanOrEqual(10);
    });

    it('все 10 целевых файлов присутствуют в packages/db/src', () => {
      for (const targetName of TARGET_TEN_FILES) {
        const targetPath = normalizePath(path.join(DB_SRC_DIR, targetName));
        expect(fs.existsSync(targetPath), `Файл ${targetName} должен существовать`).toBe(true);
      }
    });

    it('ни в одном файле packages/db/src нет объявления функции или переменной hasOwn', () => {
      const allViolations: Violation[] = [];
      for (const file of srcFiles) {
        const content = fs.readFileSync(file, 'utf8');
        const violations = findHasOwnDefinitions(content, file);
        allViolations.push(...violations);
      }

      expect(
        allViolations,
        `Обнаружены локальные определения hasOwn в packages/db/src: ${JSON.stringify(allViolations, null, 2)}`,
      ).toEqual([]);
    });

    it('в 10 целевых файлах нет локальных определений hasOwn', () => {
      for (const targetName of TARGET_TEN_FILES) {
        const targetPath = normalizePath(path.join(DB_SRC_DIR, targetName));
        const content = fs.readFileSync(targetPath, 'utf8');
        const violations = findHasOwnDefinitions(content, targetPath);
        expect(violations, `Файл ${targetName} содержит определение hasOwn`).toEqual([]);
      }
    });

    it('мутационная проверка К1: локальное определение hasOwn корректно детектируется анализатором', () => {
      const fakeFunction = `
        function hasOwn(obj: object, prop: string): boolean {
          return Object.prototype.hasOwnProperty.call(obj, prop);
        }
      `;
      const violationsFunc = findHasOwnDefinitions(fakeFunction, 'dummy-func.ts');
      expect(violationsFunc.length).toBeGreaterThanOrEqual(1);
      expect(violationsFunc[0]?.snippet).toContain('function hasOwn');

      const fakeArrow = `
        const hasOwn = (x: object, k: string) => Object.hasOwn(x, k);
      `;
      const violationsArrow = findHasOwnDefinitions(fakeArrow, 'dummy-arrow.ts');
      expect(violationsArrow.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('К1: В packages/db/src нет вызовов Object.prototype.hasOwnProperty.call', () => {
    it('ни в одном файле packages/db/src нет вызова Object.prototype.hasOwnProperty.call', () => {
      const allViolations: Violation[] = [];
      for (const file of srcFiles) {
        const content = fs.readFileSync(file, 'utf8');
        const violations = findHasOwnPropertyCalls(content, file);
        allViolations.push(...violations);
      }

      expect(
        allViolations,
        `Обнаружены вызовы Object.prototype.hasOwnProperty в packages/db/src: ${JSON.stringify(allViolations, null, 2)}`,
      ).toEqual([]);
    });

    it('в 10 целевых файлах нет обращений к Object.prototype.hasOwnProperty', () => {
      for (const targetName of TARGET_TEN_FILES) {
        const targetPath = normalizePath(path.join(DB_SRC_DIR, targetName));
        const content = fs.readFileSync(targetPath, 'utf8');
        const violations = findHasOwnPropertyCalls(content, targetPath);
        expect(violations, `Файл ${targetName} содержит вызовы hasOwnProperty`).toEqual([]);
      }
    });

    it('мутационная проверка К1: вызов Object.prototype.hasOwnProperty.call детектируется анализатором', () => {
      const fakeCall = `
        const ok = Object.prototype.hasOwnProperty.call(target, key);
      `;
      const violations = findHasOwnPropertyCalls(fakeCall, 'dummy-call.ts');
      expect(violations.length).toBeGreaterThanOrEqual(1);
      expect(violations[0]?.snippet).toContain('hasOwnProperty');
    });
  });

  // ---------------------------------------------------------------------------
  // К2: Поведение через публичные функции: свойство из прототипа не принимается
  // за собственное. Проверены все 10 файлов из постановки задачи.
  // ---------------------------------------------------------------------------
  describe('К2: Поведение через публичные функции: свойство из прототипа не принимается за собственное', () => {
    // 1. scoped-count.ts (buildScopedCountQuery)
    describe('1. scoped-count.ts (buildScopedCountQuery)', () => {
      const validOwnProps: ScopedSelectSpec = {
        table: 'users',
        columns: ['id'],
        allowedColumns: ['id', 'tenant_id', 'deleted_at'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
      };

      it('отклоняет spec, где обязательные свойства находятся в прототипе', () => {
        const proto = { ...validOwnProps };
        const spec = Object.create(proto);
        const res = buildScopedCountQuery(spec);
        expect(isErr(res)).toBe(true);
      });

      it('отклоняет spec, где tenantColumn унаследован из прототипа', () => {
        const proto = { tenantColumn: 'tenant_id' };
        const spec = Object.create(proto);
        Object.assign(spec, {
          table: 'users',
          columns: ['id'],
          allowedColumns: ['id', 'tenant_id', 'deleted_at'],
          deletedAtColumn: 'deleted_at',
        });
        const res = buildScopedCountQuery(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details?.field).toBe('tenantColumn');
        }
      });

      it('игнорирует after: true из прототипа (запрос счёта успешно строится)', () => {
        const proto = { after: true };
        const spec = Object.create(proto);
        Object.assign(spec, validOwnProps);
        const res = buildScopedCountQuery(spec);
        expect(isOk(res)).toBe(true);
      });

      it('игнорирует includeDeleted: true из прототипа (условие deleted_at IS NULL сохраняется)', () => {
        const proto = { includeDeleted: true };
        const spec = Object.create(proto);
        Object.assign(spec, validOwnProps);
        const res = buildScopedCountQuery(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.sql).toContain('"deleted_at" IS NULL');
        }
      });

      it('корректно работает со спецификацией Object.create(null)', () => {
        const nullProtoSpec = Object.assign(Object.create(null), validOwnProps);
        const res = buildScopedCountQuery(nullProtoSpec);
        expect(isOk(res)).toBe(true);
      });
    });

    // 2. scoped-select.ts (buildScopedSelectQuery)
    describe('2. scoped-select.ts (buildScopedSelectQuery)', () => {
      const validOwnProps: ScopedSelectSpec = {
        table: 'orders',
        columns: ['id', 'total'],
        allowedColumns: ['id', 'total', 'tenant_id', 'deleted_at', 'status'],
        tenantColumn: 'tenant_id',
        deletedAtColumn: 'deleted_at',
      };

      it('отклоняет spec, где обязательное поле table унаследовано из прототипа', () => {
        const proto = { table: 'orders' };
        const spec = Object.create(proto);
        Object.assign(spec, {
          columns: ['id', 'total'],
          allowedColumns: ['id', 'total', 'tenant_id', 'deleted_at'],
          tenantColumn: 'tenant_id',
          deletedAtColumn: 'deleted_at',
        });
        const res = buildScopedSelectQuery(spec);
        expect(isErr(res)).toBe(true);
      });

      it('игнорирует whereEquals из прототипа (не добавляет условие в SQL)', () => {
        const proto = { whereEquals: ['status'] };
        const spec = Object.create(proto);
        Object.assign(spec, validOwnProps);
        const res = buildScopedSelectQuery(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.sql).not.toContain('"status" = $');
        }
      });

      it('игнорирует limit из прототипа', () => {
        const proto = { limit: 10 };
        const spec = Object.create(proto);
        Object.assign(spec, validOwnProps);
        const res = buildScopedSelectQuery(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.sql).not.toContain('LIMIT');
        }
      });

      it('корректно работает со спецификацией Object.create(null)', () => {
        const nullProtoSpec = Object.assign(Object.create(null), validOwnProps);
        const res = buildScopedSelectQuery(nullProtoSpec);
        expect(isOk(res)).toBe(true);
      });
    });

    // 3. entity-record-count-delete.ts (buildEntityRecordCount, buildEntityRecordDelete)
    describe('3. entity-record-count-delete.ts (buildEntityRecordCount & buildEntityRecordDelete)', () => {
      it('в buildEntityRecordCount: поле фильтра из прототипа не принимается за собственное', () => {
        const protoFilter = { field: 'status', op: 'eq', value: 'active' };
        const protoInheritedFilter = Object.create(protoFilter);
        const spec: EntityRecordCountSpec = {
          tenantId: 'tenant_abc',
          entityTypeId: 'customer',
          filters: [protoInheritedFilter],
        };
        const res = buildEntityRecordCount(spec);
        expect(isErr(res)).toBe(true);
      });

      it('в buildEntityRecordDelete: обязательный id из прототипа отклоняется', () => {
        const proto = { id: 'rec_123' };
        const spec: EntityRecordDeleteSpec = Object.assign(Object.create(proto), {
          tenantId: 'tenant_abc',
          entityTypeId: 'customer',
        });
        const res = buildEntityRecordDelete(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details?.field).toBe('id');
        }
      });

      it('в buildEntityRecordDelete: deletedAt из прототипа не переопределяет текущее время', () => {
        const proto = { deletedAt: 999999999 };
        const spec: EntityRecordDeleteSpec = Object.assign(Object.create(proto), {
          tenantId: 'tenant_abc',
          entityTypeId: 'customer',
          id: 'rec_123',
        });
        const res = buildEntityRecordDelete(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.values).not.toContain(999999999);
        }
      });

      it('корректно работает со спецификациями Object.create(null)', () => {
        const nullProtoDelete: EntityRecordDeleteSpec = Object.assign(Object.create(null), {
          tenantId: 'tenant_abc',
          entityTypeId: 'customer',
          id: 'rec_123',
        });
        expect(isOk(buildEntityRecordDelete(nullProtoDelete))).toBe(true);
      });
    });

    // 4. entity-record-select.ts (buildEntityRecordSelect)
    describe('4. entity-record-select.ts (buildEntityRecordSelect)', () => {
      const baseSelectSpec: EntityRecordSelectSpec = {
        tenantId: 'tenant_1',
        entityTypeId: 'customer',
        systemColumns: ['id', 'tenant_id', 'created_at'],
        customFieldKeys: ['age', 'status'],
      };

      it('отклоняет spec с tenantId из прототипа', () => {
        const proto = { tenantId: 'tenant_1' };
        const spec = Object.assign(Object.create(proto), {
          entityTypeId: 'customer',
          systemColumns: ['id', 'tenant_id'],
          customFieldKeys: [],
        });
        const res = buildEntityRecordSelect(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toBe('tenantId');
        }
      });

      it('фильтр со свойством fieldKey из прототипа отклоняется', () => {
        const protoFilter = { fieldKey: 'age', op: 'eq', value: 25 };
        const filter = Object.create(protoFilter);
        const spec: EntityRecordSelectSpec = {
          ...baseSelectSpec,
          filters: [filter],
        };
        const res = buildEntityRecordSelect(spec);
        expect(isErr(res)).toBe(true);
      });

      it('фильтр с оператором op из прототипа отклоняется', () => {
        const protoFilter = { op: 'eq' };
        const filter = Object.assign(Object.create(protoFilter), { fieldKey: 'age', value: 25 });
        const spec: EntityRecordSelectSpec = {
          ...baseSelectSpec,
          filters: [filter],
        };
        const res = buildEntityRecordSelect(spec);
        expect(isErr(res)).toBe(true);
      });

      it('корректно работает со спецификацией Object.create(null)', () => {
        const nullProtoSpec = Object.assign(Object.create(null), baseSelectSpec);
        expect(isOk(buildEntityRecordSelect(nullProtoSpec))).toBe(true);
      });
    });

    // 5. entity-record-write.ts (buildEntityRecordInsert & buildEntityRecordUpdate)
    describe('5. entity-record-write.ts (buildEntityRecordInsert & buildEntityRecordUpdate)', () => {
      it('в buildEntityRecordInsert: свойства из прототипа fields не попадают в значения', () => {
        const protoFields = { secretField: 'malicious' };
        const fields = Object.assign(Object.create(protoFields), { age: 30 });
        const spec: EntityRecordInsertSpec = {
          tenantId: 'tenant_1',
          entityTypeId: 'customer',
          fields,
        };
        const res = buildEntityRecordInsert(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          const fieldsParam = res.value.values.find(
            (v) => typeof v === 'object' && v !== null && !Array.isArray(v) && 'age' in v,
          ) as Record<string, unknown> | undefined;
          expect(fieldsParam).toBeDefined();
          expect(Object.hasOwn(fieldsParam!, 'age')).toBe(true);
          expect(Object.hasOwn(fieldsParam!, 'secretField')).toBe(false);
        }
      });

      it('в buildEntityRecordInsert: id из прототипа spec не принимается за явный id', () => {
        const proto = { id: 'custom_id_123' };
        const spec: EntityRecordInsertSpec = Object.assign(Object.create(proto), {
          tenantId: 'tenant_1',
          entityTypeId: 'customer',
          fields: { age: 30 },
        });
        const res = buildEntityRecordInsert(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.values).not.toContain('custom_id_123');
        }
      });

      it('в buildEntityRecordUpdate: обязательный id из прототипа отклоняется', () => {
        const proto = { id: 'rec_123' };
        const spec: EntityRecordUpdateSpec = Object.assign(Object.create(proto), {
          tenantId: 'tenant_1',
          entityTypeId: 'customer',
          fields: { age: 31 },
        });
        const res = buildEntityRecordUpdate(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toBe('id');
        }
      });

      it('в buildEntityRecordUpdate: свойства из прототипа fields не попадают в обновление', () => {
        const protoFields = { injectedField: 'bad' };
        const fields = Object.assign(Object.create(protoFields), { age: 35 });
        const spec: EntityRecordUpdateSpec = {
          tenantId: 'tenant_1',
          entityTypeId: 'customer',
          id: 'rec_123',
          fields,
        };
        const res = buildEntityRecordUpdate(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          const fieldsParam = res.value.values.find(
            (v) => typeof v === 'object' && v !== null && !Array.isArray(v) && 'age' in v,
          ) as Record<string, unknown> | undefined;
          expect(fieldsParam).toBeDefined();
          expect(Object.hasOwn(fieldsParam!, 'age')).toBe(true);
          expect(Object.hasOwn(fieldsParam!, 'injectedField')).toBe(false);
        }
      });

      it('корректно работает со спецификацией Object.create(null)', () => {
        const nullProtoInsert: EntityRecordInsertSpec = Object.assign(Object.create(null), {
          tenantId: 'tenant_1',
          entityTypeId: 'customer',
          fields: Object.assign(Object.create(null), { age: 30 }),
        });
        expect(isOk(buildEntityRecordInsert(nullProtoInsert))).toBe(true);
      });
    });

    // 6. entity-type-field-queries.ts (buildEntityTypeSelect, buildFieldDefinitionSelect, buildFieldDefinitionInsert, buildFieldDefinitionUpdate)
    describe('6. entity-type-field-queries.ts (Query Builders)', () => {
      it('в buildEntityTypeSelect: tenantId из прототипа отклоняется', () => {
        const proto = { tenantId: 'tenant_1' };
        const spec: EntityTypeSelectSpec = Object.assign(Object.create(proto), {
          columns: ['id'],
        });
        const res = buildEntityTypeSelect(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toBe('tenantId');
        }
      });

      it('в buildFieldDefinitionSelect: key из прототипа игнорируется (не добавляет key в WHERE)', () => {
        const proto = { key: 'email' };
        const spec: FieldDefinitionSelectSpec = Object.assign(Object.create(proto), {
          tenantId: 'tenant_1',
          entityTypeId: 'customer',
        });
        const res = buildFieldDefinitionSelect(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.sql).not.toContain('"key" = $');
        }
      });

      it('в buildFieldDefinitionInsert: обязательный key из прототипа отклоняется', () => {
        const proto = { key: 'email' };
        const spec: FieldDefinitionInsertSpec = Object.assign(Object.create(proto), {
          tenantId: 'tenant_1',
          entityTypeId: 'customer',
          fieldType: 'text',
          name: 'Email',
        });
        const res = buildFieldDefinitionInsert(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toBe('key');
        }
      });

      it('в buildFieldDefinitionUpdate: поля обновления из прототипа не обновляются (нет полей для обновления)', () => {
        const proto = { name: 'New Name', description: 'New Desc' };
        const spec: FieldDefinitionUpdateSpec = Object.assign(Object.create(proto), {
          tenantId: 'tenant_1',
          entityTypeId: 'customer',
          targetId: 'def_1',
        });
        const res = buildFieldDefinitionUpdate(spec);
        expect(isErr(res)).toBe(true);
      });

      it('корректно работает со спецификацией Object.create(null)', () => {
        const nullProtoSelect: FieldDefinitionSelectSpec = Object.assign(Object.create(null), {
          tenantId: 'tenant_1',
          entityTypeId: 'customer',
        });
        expect(isOk(buildFieldDefinitionSelect(nullProtoSelect))).toBe(true);
      });
    });

    // 7. inbox-queries.ts (buildInboxClaim & buildInboxLookup)
    describe('7. inbox-queries.ts (buildInboxClaim & buildInboxLookup)', () => {
      it('в buildInboxClaim: обязательный consumer из прототипа отклоняется', () => {
        const proto = { consumer: 'worker_1' };
        const spec: InboxClaimSpec = Object.assign(Object.create(proto), {
          tenantId: 'tenant_1',
          idempotencyKey: 'idem_1',
        });
        const res = buildInboxClaim(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toBe('consumer');
          expect(res.error.details?.reason).toBe('required');
        }
      });

      it('в buildInboxClaim: опциональный eventType из прототипа игнорируется в INSERT', () => {
        const proto = { eventType: 'user.created' };
        const spec: InboxClaimSpec = Object.assign(Object.create(proto), {
          tenantId: 'tenant_1',
          consumer: 'worker_1',
          idempotencyKey: 'idem_1',
        });
        const res = buildInboxClaim(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.sql).toMatch(/INSERT\s+INTO\s+"inbox"\s*\("tenant_id",\s*"consumer",\s*"idempotency_key"\)/);
          expect(res.value.values).not.toContain('user.created');
        }
      });

      it('в buildInboxLookup: обязательный idempotencyKey из прототипа отклоняется', () => {
        const proto = { idempotencyKey: 'idem_1' };
        const spec: InboxLookupSpec = Object.assign(Object.create(proto), {
          tenantId: 'tenant_1',
          consumer: 'worker_1',
        });
        const res = buildInboxLookup(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toBe('idempotencyKey');
        }
      });

      it('корректно работает со спецификацией Object.create(null)', () => {
        const nullProtoClaim: InboxClaimSpec = Object.assign(Object.create(null), {
          tenantId: 'tenant_1',
          consumer: 'worker_1',
          idempotencyKey: 'idem_1',
        });
        expect(isOk(buildInboxClaim(nullProtoClaim))).toBe(true);
      });
    });

    // 8. installed-module-queries.ts (buildInstalledModuleSelect, buildInstalledModulesSelect, buildInstalledModuleUpsert, buildInstalledModuleDelete)
    describe('8. installed-module-queries.ts (Installed Module Query Builders)', () => {
      it('в buildInstalledModuleSelect: обязательный module_id из прототипа отклоняется', () => {
        const proto = { module_id: 'mod_1' };
        const spec: InstalledModuleSelectSpec = Object.assign(Object.create(proto), {
          tenant_id: 'tenant_1',
        });
        const res = buildInstalledModuleSelect(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toBe('module_id');
        }
      });

      it('в buildInstalledModuleSelect: устаревшее camelCase tenantId на прототипе не триггерит ложный отказ', () => {
        const proto = { tenantId: 'tenant_legacy' };
        const spec: InstalledModuleSelectSpec = Object.assign(Object.create(proto), {
          tenant_id: 'tenant_1',
          module_id: 'mod_1',
        });
        const res = buildInstalledModuleSelect(spec);
        expect(isOk(res)).toBe(true);
      });

      it('в buildInstalledModuleUpsert: обязательный service_url из прототипа отклоняется', () => {
        const proto = { service_url: 'https://module.internal' };
        const spec: InstalledModuleUpsertSpec = Object.assign(Object.create(proto), {
          tenant_id: 'tenant_1',
          module_id: 'mod_1',
          manifest: {},
        });
        const res = buildInstalledModuleUpsert(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toBe('service_url');
        }
      });

      it('в buildInstalledModulesSelect: опциональный state из прототипа игнорируется (не добавляет state в WHERE)', () => {
        const proto = { state: 'installed' };
        const spec: InstalledModulesSelectSpec = Object.assign(Object.create(proto), {
          tenant_id: 'tenant_1',
        });
        const res = buildInstalledModulesSelect(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.sql).not.toContain('"state" = $');
        }
      });

      it('в buildInstalledModuleDelete: обязательный tenant_id из прототипа отклоняется', () => {
        const proto = { tenant_id: 'tenant_1' };
        const spec: InstalledModuleDeleteSpec = Object.assign(Object.create(proto), {
          module_id: 'mod_1',
        });
        const res = buildInstalledModuleDelete(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toBe('tenant_id');
        }
      });

      it('корректно работает со спецификацией Object.create(null)', () => {
        const nullProtoSelect: InstalledModuleSelectSpec = Object.assign(Object.create(null), {
          tenant_id: 'tenant_1',
          module_id: 'mod_1',
        });
        expect(isOk(buildInstalledModuleSelect(nullProtoSelect))).toBe(true);
      });
    });

    // 9. module-settings-queries.ts (buildModuleSettingsSelect, buildModuleSettingsUpsert, buildModuleSettingsDelete)
    describe('9. module-settings-queries.ts (Module Settings Query Builders)', () => {
      it('в buildModuleSettingsSelect: обязательный moduleId из прототипа отклоняется', () => {
        const proto = { moduleId: 'mod_1' };
        const spec: ModuleSettingsSelectSpec = Object.assign(Object.create(proto), {
          tenantId: 'tenant_1',
        });
        const res = buildModuleSettingsSelect(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toBe('moduleId');
        }
      });

      it('в buildModuleSettingsUpsert: обязательный values из прототипа отклоняется', () => {
        const proto = { values: { enabled: true } };
        const spec: ModuleSettingsUpsertSpec = Object.assign(Object.create(proto), {
          tenantId: 'tenant_1',
          moduleId: 'mod_1',
        });
        const res = buildModuleSettingsUpsert(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toBe('values');
        }
      });

      it('в buildModuleSettingsDelete: обязательный tenantId из прототипа отклоняется', () => {
        const proto = { tenantId: 'tenant_1' };
        const spec: ModuleSettingsDeleteSpec = Object.assign(Object.create(proto), {
          moduleId: 'mod_1',
        });
        const res = buildModuleSettingsDelete(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toBe('tenantId');
        }
      });

      it('корректно работает со спецификацией Object.create(null)', () => {
        const nullProtoSelect: ModuleSettingsSelectSpec = Object.assign(Object.create(null), {
          tenantId: 'tenant_1',
          moduleId: 'mod_1',
        });
        expect(isOk(buildModuleSettingsSelect(nullProtoSelect))).toBe(true);
      });
    });

    // 10. outbox-queries.ts (buildOutboxInsert, buildOutboxClaim, buildOutboxUpdate)
    describe('10. outbox-queries.ts (Outbox Query Builders)', () => {
      it('в buildOutboxInsert: обязательный idempotencyKey из прототипа отклоняется', () => {
        const proto = { idempotencyKey: 'idem_outbox_1' };
        const spec: OutboxInsertSpec = Object.assign(Object.create(proto), {
          tenantId: 'tenant_1',
          payload: { orderId: 'ord_1' },
        });
        const res = buildOutboxInsert(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toBe('idempotencyKey');
        }
      });

      it('в buildOutboxInsert: опциональный partitionKey из прототипа игнорируется', () => {
        const proto = { partitionKey: 'part_99' };
        const spec: OutboxInsertSpec = Object.assign(Object.create(proto), {
          tenantId: 'tenant_1',
          idempotencyKey: 'idem_outbox_1',
          payload: { orderId: 'ord_1' },
        });
        const res = buildOutboxInsert(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.values).not.toContain('part_99');
        }
      });

      it('в buildOutboxClaim: опциональный limit из прототипа игнорируется (сохраняется дефолтный LIMIT)', () => {
        const proto = { limit: 999 };
        const spec: OutboxClaimSpec = Object.assign(Object.create(proto), {
          tenantId: 'tenant_1',
        });
        const res = buildOutboxClaim(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.sql).not.toContain('LIMIT 999');
        }
      });

      it('в buildOutboxUpdate: обязательный id из прототипа отклоняется', () => {
        const proto = { id: 'outbox_rec_1' };
        const spec: OutboxUpdateSpec = Object.assign(Object.create(proto), {
          tenantId: 'tenant_1',
          state: 'sent',
        });
        const res = buildOutboxUpdate(spec);
        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error.details?.field).toBe('id');
        }
      });

      it('корректно работает со спецификацией Object.create(null)', () => {
        const nullProtoInsert: OutboxInsertSpec = Object.assign(Object.create(null), {
          tenantId: 'tenant_1',
          idempotencyKey: 'idem_outbox_1',
          payload: { orderId: 'ord_1' },
        });
        expect(isOk(buildOutboxInsert(nullProtoInsert))).toBe(true);
      });
    });
  });
});
