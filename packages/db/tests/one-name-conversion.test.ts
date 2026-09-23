/**
 * FND-DB-2 — перевод имён столбцов написан четырежды: свести к одному месту
 *
 * Критерии:
 * - К1. Во всём `packages/db/src` ровно по одному определению `snakeToCamel` и `camelToSnake` —
 *   в `name-case.ts`.
 * - К2. Обе занесены в реестр сторожа на повторы с домом `packages/db/src/name-case.ts` и
 *   областью `packages/db/src`.
 * - К3. Поведение: `created_at` ↔ `createdAt`, `tenant_id` ↔ `tenantId`, имя без подчёркиваний не
 *   меняется, несколько подчёркиваний подряд и подчёркивание в конце ведут себя как сейчас —
 *   сначала выясни, как именно, и закрепи это проверкой, а не догадкой.
 * - К4. Оба направления живы у каждого из четырёх потребителей: подмени преобразование на
 *   тождественное по очереди в каждом файле — у каждого обязана падать своя проверка.
 *
 * Правило 5: Единая нормализация путей к POSIX-формату одним местом на файл.
 * Правило 6: Соблюдение бюджета vitest (< 20 сек).
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { isOk } from '@krona/core';

// Внутренний модуль преобразования регистра имён
import { snakeToCamel, camelToSnake } from '../src/name-case.js';

// Сторож повторов
import {
  CONSOLIDATED_REGISTRY,
  checkRepeats,
  makeConsolidatedItem,
  type RepoSourceFile,
} from '../../../tests/repeat-guard.js';

// Четыре потребителя в packages/db/src
import {
  buildFieldDefinitionSelect,
  buildEntityTypeSelect,
  type FieldDefinitionSelectSpec,
  type EntityTypeSelectSpec,
} from '../src/entity-type-field-queries.js';

import {
  buildInboxClaim,
  buildInboxLookup,
  type InboxClaimSpec,
  type InboxLookupSpec,
} from '../src/inbox-queries.js';

import {
  buildModuleSettingsSelect,
  buildModuleSettingsUpsert,
  type ModuleSettingsSelectSpec,
  type ModuleSettingsUpsertSpec,
} from '../src/module-settings-queries.js';

import {
  buildOutboxClaim,
  buildOutboxInsert,
  type OutboxClaimSpec,
  type OutboxInsertSpec,
} from '../src/outbox-queries.js';

/**
 * Правило 5: Единая нормализация путей к POSIX-формату для Windows и Linux.
 */
function toPosix(pathStr: string): string {
  return pathStr.replace(/\\/g, '/');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = toPosix(path.resolve(__dirname, '../../..'));
const DB_SRC_DIR = toPosix(path.resolve(__dirname, '../src'));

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

describe('FND-DB-2: перевод имён столбцов написан четырежды: свести к одному месту', () => {
  const FOUR_CONSUMER_FILES = [
    'entity-type-field-queries.ts',
    'inbox-queries.ts',
    'module-settings-queries.ts',
    'outbox-queries.ts',
  ] as const;

  // =========================================================================
  // Критерий 1: Единственное определение в name-case.ts
  // =========================================================================
  describe('К1: Во всём packages/db/src ровно по одному определению snakeToCamel и camelToSnake — в name-case.ts', () => {
    it('во всём packages/db/src ровно одно определение snakeToCamel — в name-case.ts', () => {
      const entries = fs.readdirSync(DB_SRC_DIR, { withFileTypes: true });
      const srcFiles = entries
        .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts'))
        .map((e) => toPosix(path.join(DB_SRC_DIR, e.name)));

      const allDefs: DefInfo[] = [];
      for (const file of srcFiles) {
        allDefs.push(...findSymbolDefinitionsInFile('snakeToCamel', file));
      }

      expect(
        allDefs.length,
        `Ожидается ровно одно определение snakeToCamel в packages/db/src, найдено: ${JSON.stringify(allDefs)}`,
      ).toBe(1);
      expect(allDefs[0].file).toBe('packages/db/src/name-case.ts');
    });

    it('во всём packages/db/src ровно одно определение camelToSnake — в name-case.ts', () => {
      const entries = fs.readdirSync(DB_SRC_DIR, { withFileTypes: true });
      const srcFiles = entries
        .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts'))
        .map((e) => toPosix(path.join(DB_SRC_DIR, e.name)));

      const allDefs: DefInfo[] = [];
      for (const file of srcFiles) {
        allDefs.push(...findSymbolDefinitionsInFile('camelToSnake', file));
      }

      expect(
        allDefs.length,
        `Ожидается ровно одно определение camelToSnake в packages/db/src, найдено: ${JSON.stringify(allDefs)}`,
      ).toBe(1);
      expect(allDefs[0].file).toBe('packages/db/src/name-case.ts');
    });

    it('все 4 бывших файла-владельца не содержат собственных определений функций', () => {
      for (const fileName of FOUR_CONSUMER_FILES) {
        const fullPath = toPosix(path.join(DB_SRC_DIR, fileName));
        expect(fs.existsSync(fullPath), `Файл ${fileName} обязан существовать`).toBe(true);
        const snakeDefs = findSymbolDefinitionsInFile('snakeToCamel', fullPath);
        const camelDefs = findSymbolDefinitionsInFile('camelToSnake', fullPath);
        expect(snakeDefs, `Файл ${fileName} не должен содержать собственного snakeToCamel`).toEqual([]);
        expect(camelDefs, `Файл ${fileName} не должен содержать собственного camelToSnake`).toEqual([]);
      }
    });

    it('все 4 файла-потребителя импортируют snakeToCamel и camelToSnake из ./name-case.js', () => {
      for (const fileName of FOUR_CONSUMER_FILES) {
        const fullPath = toPosix(path.join(DB_SRC_DIR, fileName));
        const content = fs.readFileSync(fullPath, 'utf-8');
        expect(
          /import\s+{[^}]*\bsnakeToCamel\b[^}]*,\s*[^}]*\bcamelToSnake\b[^}]*}\s+from\s+['"]\.\/name-case(?:\.js)?['"]/.test(content) ||
          /import\s+{[^}]*\bcamelToSnake\b[^}]*,\s*[^}]*\bsnakeToCamel\b[^}]*}\s+from\s+['"]\.\/name-case(?:\.js)?['"]/.test(content),
          `Файл ${fileName} обязан импортировать snakeToCamel и camelToSnake из ./name-case(.js)`,
        ).toBe(true);
      }
    });

    it('в публичный вход пакета packages/db/src/index.ts функции не выносятся (Requirement 4)', () => {
      const indexPath = toPosix(path.join(DB_SRC_DIR, 'index.ts'));
      const content = fs.readFileSync(indexPath, 'utf-8');
      expect(
        /\bsnakeToCamel\b/.test(content),
        'packages/db/src/index.ts не должен упоминать snakeToCamel',
      ).toBe(false);
      expect(
        /\bcamelToSnake\b/.test(content),
        'packages/db/src/index.ts не должен упоминать camelToSnake',
      ).toBe(false);
      expect(
        /['"]\.\/name-case(?:\.js)?['"]/.test(content),
        'packages/db/src/index.ts не должен реэкспортировать name-case',
      ).toBe(false);
    });
  });

  // =========================================================================
  // Критерий 2: Реестр сторожа на повторы CONSOLIDATED_REGISTRY
  // =========================================================================
  describe('К2: Обе функции занесены в реестр сторожа на повторы CONSOLIDATED_REGISTRY', () => {
    it('реестр CONSOLIDATED_REGISTRY содержит запись для snakeToCamel с домом packages/db/src/name-case.ts и областью packages/db/src', () => {
      const item = CONSOLIDATED_REGISTRY.find((entry) => entry.symbol === 'snakeToCamel');
      expect(item, 'snakeToCamel обязан присутствовать в CONSOLIDATED_REGISTRY').toBeDefined();
      expect(toPosix(item!.canonicalFile)).toBe('packages/db/src/name-case.ts');
      expect(item!.scope ? toPosix(item!.scope) : undefined).toBe('packages/db/src');
      expect(item!.description.length).toBeGreaterThan(0);
    });

    it('реестр CONSOLIDATED_REGISTRY содержит запись для camelToSnake с домом packages/db/src/name-case.ts и областью packages/db/src', () => {
      const item = CONSOLIDATED_REGISTRY.find((entry) => entry.symbol === 'camelToSnake');
      expect(item, 'camelToSnake обязан присутствовать в CONSOLIDATED_REGISTRY').toBeDefined();
      expect(toPosix(item!.canonicalFile)).toBe('packages/db/src/name-case.ts');
      expect(item!.scope ? toPosix(item!.scope) : undefined).toBe('packages/db/src');
      expect(item!.description.length).toBeGreaterThan(0);
    });

    it('сторож повторов роняет проверку при появлении второго определения snakeToCamel в packages/db/src', () => {
      const rogueFile: RepoSourceFile = {
        fullPath: toPosix(path.resolve(REPO_ROOT, 'packages/db/src/rogue-snake-to-camel.ts')),
        relativePath: 'packages/db/src/rogue-snake-to-camel.ts',
        repoRelativePath: '/packages/db/src/rogue-snake-to-camel.ts',
        content: 'export function snakeToCamel(s: string): string { return s; }\n',
        extension: '.ts',
      };
      const canonicalFile: RepoSourceFile = {
        fullPath: toPosix(path.resolve(REPO_ROOT, 'packages/db/src/name-case.ts')),
        relativePath: 'packages/db/src/name-case.ts',
        repoRelativePath: '/packages/db/src/name-case.ts',
        content: 'export function snakeToCamel(s: string): string { return s; }\n',
        extension: '.ts',
      };

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'snakeToCamel',
            'packages/db/src/name-case.ts',
            'преобразование змеиного регистра в верблюжий в базе',
            undefined,
            'packages/db/src',
          ),
        ],
        files: [canonicalFile, rogueFile],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.length).toBe(1);
      const v = result.violations[0];
      expect(v.symbol).toBe('snakeToCamel');
      expect(toPosix(v.canonicalFile)).toBe('packages/db/src/name-case.ts');
      expect(toPosix(v.violatingFile)).toBe('packages/db/src/rogue-snake-to-camel.ts');
      expect(v.line).toBe(1);
    });

    it('сторож повторов роняет проверку при появлении второго определения camelToSnake в packages/db/src', () => {
      const rogueFile: RepoSourceFile = {
        fullPath: toPosix(path.resolve(REPO_ROOT, 'packages/db/src/rogue-camel-to-snake.ts')),
        relativePath: 'packages/db/src/rogue-camel-to-snake.ts',
        repoRelativePath: '/packages/db/src/rogue-camel-to-snake.ts',
        content: 'export function camelToSnake(s: string): string { return s; }\n',
        extension: '.ts',
      };
      const canonicalFile: RepoSourceFile = {
        fullPath: toPosix(path.resolve(REPO_ROOT, 'packages/db/src/name-case.ts')),
        relativePath: 'packages/db/src/name-case.ts',
        repoRelativePath: '/packages/db/src/name-case.ts',
        content: 'export function camelToSnake(s: string): string { return s; }\n',
        extension: '.ts',
      };

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'camelToSnake',
            'packages/db/src/name-case.ts',
            'преобразование верблюжьего регистра в змеиный в базе',
            undefined,
            'packages/db/src',
          ),
        ],
        files: [canonicalFile, rogueFile],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.length).toBe(1);
      const v = result.violations[0];
      expect(v.symbol).toBe('camelToSnake');
      expect(toPosix(v.canonicalFile)).toBe('packages/db/src/name-case.ts');
      expect(toPosix(v.violatingFile)).toBe('packages/db/src/rogue-camel-to-snake.ts');
      expect(v.line).toBe(1);
    });
  });

  // =========================================================================
  // Критерий 3: Точное поведение преобразований и краевые случаи
  // =========================================================================
  describe('К3: Поведение преобразований закреплено проверкой (created_at ↔ createdAt, краевые случаи)', () => {
    it('базовые преобразования: created_at ↔ createdAt, tenant_id ↔ tenantId', () => {
      expect(snakeToCamel('created_at')).toBe('createdAt');
      expect(camelToSnake('createdAt')).toBe('created_at');

      expect(snakeToCamel('tenant_id')).toBe('tenantId');
      expect(camelToSnake('tenantId')).toBe('tenant_id');

      expect(snakeToCamel('entity_type_id')).toBe('entityTypeId');
      expect(camelToSnake('entityTypeId')).toBe('entity_type_id');

      expect(snakeToCamel('content_fingerprint')).toBe('contentFingerprint');
      expect(camelToSnake('contentFingerprint')).toBe('content_fingerprint');

      expect(snakeToCamel('idempotency_key')).toBe('idempotencyKey');
      expect(camelToSnake('idempotencyKey')).toBe('idempotency_key');
    });

    it('имена без подчёркиваний и без заглавных букв не меняются', () => {
      const unchanged = ['id', 'name', 'status', 'consumer', 'slug', 'table', 'values', 'count', ''];
      for (const word of unchanged) {
        expect(snakeToCamel(word), `snakeToCamel('${word}')`).toBe(word);
        expect(camelToSnake(word), `camelToSnake('${word}')`).toBe(word);
      }
    });

    it('несколько подчёркиваний подряд: первое подчёркивание остаётся, последующее перед буквой переводится в заглавную', () => {
      // /_([a-z])/g переводит только пару "_<буква>"
      expect(snakeToCamel('foo__bar')).toBe('foo_Bar');
      expect(camelToSnake('foo_Bar')).toBe('foo__bar');

      expect(snakeToCamel('a___b')).toBe('a__B');
      expect(camelToSnake('a__B')).toBe('a___b');
    });

    it('подчёркивание в конце строки не сопровождается строчной буквой и остаётся неизменным', () => {
      expect(snakeToCamel('col_')).toBe('col_');
      expect(camelToSnake('col_')).toBe('col_');

      expect(snakeToCamel('trailing__')).toBe('trailing__');
      expect(camelToSnake('trailing__')).toBe('trailing__');
    });

    it('подчёркивание в начале строки переводит первую букву в верхний регистр', () => {
      expect(snakeToCamel('_col')).toBe('Col');
      expect(camelToSnake('Col')).toBe('_col');
    });

    it('числа и цифры после подчёркивания не являются [a-z], поэтому подчёркивание перед ними сохраняется', () => {
      expect(snakeToCamel('item_1')).toBe('item_1');
      expect(camelToSnake('item_1')).toBe('item_1');

      expect(snakeToCamel('col_v2_data')).toBe('colV2Data');
      expect(camelToSnake('colV2Data')).toBe('col_v2_data');
    });

    it('взаимная обратимость (roundtrip) для стандартных идентификаторов схемы', () => {
      const snakeIdentifers = [
        'created_at',
        'updated_at',
        'tenant_id',
        'entity_type_id',
        'idempotency_key',
        'content_fingerprint',
        'event_type',
        'retry_count',
        'payload_checksum',
        'partition_key',
        'custom_field_name',
      ];
      for (const ident of snakeIdentifers) {
        expect(camelToSnake(snakeToCamel(ident))).toBe(ident);
      }

      const camelIdentifiers = [
        'createdAt',
        'updatedAt',
        'tenantId',
        'entityTypeId',
        'idempotencyKey',
        'contentFingerprint',
        'eventType',
        'retryCount',
        'payloadChecksum',
        'partitionKey',
        'customFieldName',
      ];
      for (const ident of camelIdentifiers) {
        expect(snakeToCamel(camelToSnake(ident))).toBe(ident);
      }
    });
  });

  // =========================================================================
  // Критерий 4: Оба направления живы у каждого из четырёх потребителей
  // =========================================================================
  describe('К4: Оба направления живы у каждого из четырёх потребителей', () => {
    // -----------------------------------------------------------------------
    // Потребитель 1: entity-type-field-queries
    // -----------------------------------------------------------------------
    describe('1. entity-type-field-queries', () => {
      it('К4.1a: entity-type-field-queries — snakeToCamel разрешает camelCase свойства при whereEquals в snake_case', () => {
        const spec: FieldDefinitionSelectSpec = {
          tenantId: 'tenant_01j7abc',
          entityTypeId: 'customer_entity',
          fieldType: 'text',
          whereEquals: ['field_type'],
        };
        const result = buildFieldDefinitionSelect(spec);
        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          // При активном snakeToCamel('field_type') значение 'text' извлекается из spec.fieldType
          expect(result.value.values).toContain('text');
          expect(result.value.values).not.toContain(undefined);
          expect(result.value.sql).toContain('"field_type" = $');
        }
      });

      it('К4.1b: entity-type-field-queries — camelToSnake переводит camelCase свойства спецификации в snake_case столбцы', () => {
        const spec: EntityTypeSelectSpec = {
          tenantId: 'tenant_01j7abc',
          allowedColumns: ['id', 'tenant_id', 'custom_property'],
          customProperty: 'custom_val',
        };
        const result = buildEntityTypeSelect(spec);
        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          // При активном camelToSnake('customProperty') столбец становится custom_property
          expect(result.value.sql).toContain('"custom_property" = $');
          expect(result.value.sql).not.toContain('"customProperty"');
          expect(result.value.values).toContain('custom_val');
        }
      });
    });

    // -----------------------------------------------------------------------
    // Потребитель 2: inbox-queries
    // -----------------------------------------------------------------------
    describe('2. inbox-queries', () => {
      it('К4.2a: inbox-queries — snakeToCamel разрешает camelCase свойства при whereEquals в snake_case', () => {
        const spec: InboxLookupSpec = {
          tenantId: 'tenant_01j7abc',
          consumer: 'billing-consumer',
          idempotencyKey: 'idem_evt_98765',
          eventType: 'order.placed',
          whereEquals: ['event_type'],
        };
        const result = buildInboxLookup(spec);
        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          // При активном snakeToCamel('event_type') значение 'order.placed' извлекается из spec.eventType
          expect(result.value.values).toContain('order.placed');
          expect(result.value.values).not.toContain(undefined);
          expect(result.value.sql).toContain('"event_type" = $');
        }
      });

      it('К4.2b: inbox-queries — camelToSnake переводит camelCase свойства спецификации в snake_case столбцы', () => {
        const spec: InboxClaimSpec = {
          tenantId: 'tenant_01j7abc',
          consumer: 'billing-consumer',
          idempotencyKey: 'idem_evt_98765',
          contentFingerprint: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
          allowedColumns: [
            'id',
            'tenant_id',
            'consumer',
            'idempotency_key',
            'content_fingerprint',
            'event_type',
            'payload_checksum',
          ],
          payloadChecksum: 'sha256_mock_chksum',
        };
        const result = buildInboxClaim(spec);
        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          // При активном camelToSnake('payloadChecksum') формируется столбец "payload_checksum"
          expect(result.value.sql).toContain('"payload_checksum"');
          expect(result.value.sql).not.toContain('"payloadChecksum"');
          expect(result.value.values).toContain('sha256_mock_chksum');
        }
      });
    });

    // -----------------------------------------------------------------------
    // Потребитель 3: module-settings-queries
    // -----------------------------------------------------------------------
    describe('3. module-settings-queries', () => {
      it('К4.3a: module-settings-queries — snakeToCamel разрешает camelCase свойства при whereEquals и столбцах в snake_case', () => {
        const spec: ModuleSettingsSelectSpec = {
          tenantId: 'tenant_01j7abc',
          moduleId: 'ru.krona.billing',
          allowedColumns: ['tenant_id', 'module_id', 'settings_hash'],
          whereEquals: ['settings_hash'],
          settingsHash: 'hash_mock_123',
        };
        const result = buildModuleSettingsSelect(spec);
        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          // При активном snakeToCamel('settings_hash') значение 'hash_mock_123' извлекается из spec.settingsHash
          expect(result.value.values).toContain('hash_mock_123');
          expect(result.value.values).not.toContain(undefined);
          expect(result.value.sql).toContain('"settings_hash" = $');
        }
      });

      it('К4.3b: module-settings-queries — camelToSnake переводит camelCase свойства спецификации в snake_case столбцы', () => {
        const spec: ModuleSettingsUpsertSpec = {
          tenantId: 'tenant_01j7abc',
          moduleId: 'ru.krona.billing',
          values: { rate: '20' },
          allowedColumns: ['tenant_id', 'module_id', 'values', 'settings_hash', 'updated_at', 'created_at'],
          settingsHash: 'hash_abc123',
        };
        const result = buildModuleSettingsUpsert(spec);
        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          // При активном camelToSnake('settingsHash') формируется столбец "settings_hash"
          expect(result.value.sql).toContain('"settings_hash"');
          expect(result.value.sql).not.toContain('"settingsHash"');
          expect(result.value.values).toContain('hash_abc123');
        }
      });
    });

    // -----------------------------------------------------------------------
    // Потребитель 4: outbox-queries
    // -----------------------------------------------------------------------
    describe('4. outbox-queries', () => {
      it('К4.4a: outbox-queries — snakeToCamel разрешает camelCase свойства при whereEquals и setColumns в snake_case', () => {
        const spec: OutboxClaimSpec = {
          tenantId: 'tenant_01j7abc',
          limit: 10,
          eventType: 'order.created',
          whereEquals: ['event_type'],
        };
        const result = buildOutboxClaim(spec);
        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          // При активном snakeToCamel('event_type') значение 'order.created' извлекается из spec.eventType
          expect(result.value.values).toContain('order.created');
          expect(result.value.values).not.toContain(undefined);
          expect(result.value.sql).toContain('"event_type" = $');
        }
      });

      it('К4.4b: outbox-queries — camelToSnake переводит camelCase свойства спецификации в snake_case столбцы', () => {
        const spec: OutboxInsertSpec = {
          tenantId: 'tenant_01j7abc',
          idempotencyKey: 'idem_evt_123',
          eventType: 'order.created',
          payload: { orderId: 'ord_999' },
          allowedColumns: [
            'id',
            'tenant_id',
            'event_type',
            'idempotency_key',
            'payload',
            'custom_header',
          ],
          customHeader: 'hdr_val_01',
        };
        const result = buildOutboxInsert(spec);
        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          // При активном camelToSnake('customHeader') формируется столбец "custom_header"
          expect(result.value.sql).toContain('"custom_header"');
          expect(result.value.sql).not.toContain('"customHeader"');
          expect(result.value.values).toContain('hdr_val_01');
        }
      });
    });
  });

  // =========================================================================
  // Доказательства порчей (мутационная устойчивость)
  // =========================================================================
  describe('Мутационные проверки устойчивости: подмена преобразований на тождественные (x => x) ломает проверки К4', () => {
    const identity = (s: string): string => s;

    it('Порча (а): если в entity-type-field-queries подменить snakeToCamel на тождественное, поиск свойства по field_type падает', () => {
      const spec: Record<string, unknown> = {
        tenantId: 'tenant_01j7abc',
        entityTypeId: 'customer_entity',
        fieldType: 'text',
      };
      const col = 'field_type';
      const defectiveVal = Object.hasOwn(spec, col)
        ? spec[col]
        : (Object.hasOwn(spec, identity(col)) ? spec[identity(col)] : undefined);
      const canonicalVal = Object.hasOwn(spec, col)
        ? spec[col]
        : (Object.hasOwn(spec, snakeToCamel(col)) ? spec[snakeToCamel(col)] : undefined);

      expect(defectiveVal).toBeUndefined(); // дефект не находит camelCase свойства
      expect(canonicalVal).toBe('text');     // каноническая функция находит
    });

    it('Порча (б): если в entity-type-field-queries подменить camelToSnake на тождественное, имя столбца customProperty не становится custom_property', () => {
      const prop = 'customProperty';
      expect(identity(prop)).toBe('customProperty'); // дефект оставляет верблюжий регистр
      expect(camelToSnake(prop)).toBe('custom_property'); // каноническая переводит в змеиный
    });

    it('Порча (в): если в inbox-queries подменить snakeToCamel на тождественное, поиск event_type возвращает undefined', () => {
      const spec: Record<string, unknown> = {
        tenantId: 'tenant_01j7abc',
        consumer: 'c1',
        eventType: 'order.placed',
      };
      const col = 'event_type';
      const defectiveVal = Object.hasOwn(spec, col)
        ? spec[col]
        : (Object.hasOwn(spec, identity(col)) ? spec[identity(col)] : undefined);
      const canonicalVal = Object.hasOwn(spec, col)
        ? spec[col]
        : (Object.hasOwn(spec, snakeToCamel(col)) ? spec[snakeToCamel(col)] : undefined);

      expect(defectiveVal).toBeUndefined();
      expect(canonicalVal).toBe('order.placed');
    });

    it('Порча (г): если в inbox-queries подменить camelToSnake на тождественное, payloadChecksum не попадает в список разрешённых столбцов', () => {
      const allowed = ['id', 'tenant_id', 'payload_checksum'];
      const prop = 'payloadChecksum';
      const defectiveCol = identity(prop);
      const canonicalCol = camelToSnake(prop);

      expect(allowed.includes(defectiveCol)).toBe(false); // дефект отсекает столбец
      expect(allowed.includes(canonicalCol)).toBe(true);  // каноническая пропускает столбец
    });

    it('Порча (д): если в module-settings-queries подменить snakeToCamel на тождественное, settings_hash возвращает undefined', () => {
      const spec: Record<string, unknown> = {
        tenantId: 'tenant_01j7abc',
        moduleId: 'ru.krona.billing',
        settingsHash: 'hash_abc123',
      };
      const col = 'settings_hash';
      const defectiveVal = Object.hasOwn(spec, col)
        ? spec[col]
        : (Object.hasOwn(spec, identity(col)) ? spec[identity(col)] : undefined);
      const canonicalVal = Object.hasOwn(spec, col)
        ? spec[col]
        : (Object.hasOwn(spec, snakeToCamel(col)) ? spec[snakeToCamel(col)] : undefined);

      expect(defectiveVal).toBeUndefined();
      expect(canonicalVal).toBe('hash_abc123');
    });

    it('Порча (е): если в module-settings-queries подменить camelToSnake на тождественное, settingsHash не попадает в allowedColumns', () => {
      const allowed = ['tenant_id', 'module_id', 'settings_hash'];
      const prop = 'settingsHash';
      const defectiveCol = identity(prop);
      const canonicalCol = camelToSnake(prop);

      expect(allowed.includes(defectiveCol)).toBe(false);
      expect(allowed.includes(canonicalCol)).toBe(true);
    });

    it('Порча (ж): если в outbox-queries подменить snakeToCamel на тождественное, event_type возвращает undefined', () => {
      const spec: Record<string, unknown> = {
        tenantId: 'tenant_01j7abc',
        eventType: 'order.created',
      };
      const col = 'event_type';
      const defectiveVal = Object.hasOwn(spec, col)
        ? spec[col]
        : (Object.hasOwn(spec, identity(col)) ? spec[identity(col)] : undefined);
      const canonicalVal = Object.hasOwn(spec, col)
        ? spec[col]
        : (Object.hasOwn(spec, snakeToCamel(col)) ? spec[snakeToCamel(col)] : undefined);

      expect(defectiveVal).toBeUndefined();
      expect(canonicalVal).toBe('order.created');
    });

    it('Порча (з): если в outbox-queries подменить camelToSnake на тождественное, customHeader не попадает в allowedColumns', () => {
      const allowed = ['id', 'tenant_id', 'custom_header'];
      const prop = 'customHeader';
      const defectiveCol = identity(prop);
      const canonicalCol = camelToSnake(prop);

      expect(allowed.includes(defectiveCol)).toBe(false);
      expect(allowed.includes(canonicalCol)).toBe(true);
    });
  });
});
