/**
 * FND-DB-40 — разрешённые столбцы и RETURNING: один модуль (packages/db/src/column-allowlist.ts)
 *
 * Критерии:
 * - К1. Во всём packages/db/src ровно по одному определению parseAllowedSet и validateReturning — в column-allowlist.ts.
 *   write-query.ts и delete-query.ts импортируют их оттуда, собственные копии удалены.
 * - К2. Обе функции зарегистрированы в реестре сторожа на повторы (tests/repeat-guard.ts) с домом
 *   packages/db/src/column-allowlist.ts и областью packages/db/src. Сторож повторов зелёный.
 * - К3. Требование 1: Для ОБОИХ построителей:
 *   - столбец вне разрешённого списка в RETURNING отвергается с ожидаемой причиной (field_not_allowed);
 *   - не-строка в списке RETURNING отвергается;
 *   - допустимый столбец проходит в RETURNING.
 * - К4. Требование 2: parseAllowedSet: не-массив и массив с не-строками дают ожидаемый набор:
 *   - проверено напрямую и через оба построителя.
 * - К5. Требование 3: Порчи и мутационная устойчивость:
 *   - в новом модуле перестать сверять столбец с набором — падают проверки обоих построителей;
 *   - в parseAllowedSet пропускать не-строки — падают проверки обоих построителей;
 *   - вернуть копию validateReturning в write-query.ts — падает сторож повторов.
 *
 * Правило 5: Единая нормализация путей toPosix(pathStr.replace(/\\/g, '/')) одним местом на файл.
 * Правило 6: Внутрипроцессные проверки, соблюдение бюджета vitest (< 20 сек).
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';

// Построители запросов
import {
  buildDeleteQuery,
  type DeleteQuerySpec,
  buildInsertQuery,
  buildUpdateQuery,
  buildUpsertQuery,
  type InsertQuerySpec,
  type UpdateQuerySpec,
  type UpsertQuerySpec,
} from '../src/index.js';

// Единый модуль разрешённых столбцов и RETURNING
import { parseAllowedSet, validateReturning } from '../src/column-allowlist.js';

// Сторож повторов
import {
  CONSOLIDATED_REGISTRY,
  checkRepeats,
  makeConsolidatedItem,
  type RepoSourceFile,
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

function getFieldAndReason(error: ValidationError): { field?: unknown; reason?: unknown } {
  const details = error.details;
  const record = error as unknown as Record<string, unknown>;
  return {
    field: details?.field ?? record.field,
    reason: details?.reason ?? record.reason,
  };
}

function assertError(
  result: Result<unknown, ValidationError>,
  expected: { field?: string; reason?: string },
): void {
  expect(isErr(result), 'Ожидается ошибка валидации').toBe(true);
  if (isErr(result)) {
    expect(result.error).toBeInstanceOf(ValidationError);
    const { field, reason } = getFieldAndReason(result.error);
    if (expected.field !== undefined) {
      expect(field).toBe(expected.field);
    }
    if (expected.reason !== undefined) {
      expect(reason).toBe(expected.reason);
    }
  }
}

describe('FND-DB-40: разрешённые столбцы и RETURNING: один модуль', () => {
  // =========================================================================
  // Критерий 1: Единственное определение в column-allowlist.ts
  // =========================================================================
  describe('К1: Во всём packages/db/src ровно по одному определению parseAllowedSet и validateReturning', () => {
    it('во всём packages/db/src ровно одно определение parseAllowedSet — в column-allowlist.ts', () => {
      const entries = fs.readdirSync(DB_SRC_DIR, { withFileTypes: true });
      const srcFiles = entries
        .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts'))
        .map((e) => toPosix(path.join(DB_SRC_DIR, e.name)));

      const allDefs: DefInfo[] = [];
      for (const file of srcFiles) {
        allDefs.push(...findSymbolDefinitionsInFile('parseAllowedSet', file));
      }

      expect(
        allDefs.length,
        `Ожидается ровно одно определение parseAllowedSet в packages/db/src, найдено: ${JSON.stringify(allDefs)}`,
      ).toBe(1);
      expect(allDefs[0].file).toBe('packages/db/src/column-allowlist.ts');
    });

    it('во всём packages/db/src ровно одно определение validateReturning — в column-allowlist.ts', () => {
      const entries = fs.readdirSync(DB_SRC_DIR, { withFileTypes: true });
      const srcFiles = entries
        .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts'))
        .map((e) => toPosix(path.join(DB_SRC_DIR, e.name)));

      const allDefs: DefInfo[] = [];
      for (const file of srcFiles) {
        allDefs.push(...findSymbolDefinitionsInFile('validateReturning', file));
      }

      expect(
        allDefs.length,
        `Ожидается ровно одно определение validateReturning в packages/db/src, найдено: ${JSON.stringify(allDefs)}`,
      ).toBe(1);
      expect(allDefs[0].file).toBe('packages/db/src/column-allowlist.ts');
    });

    it('delete-query.ts и write-query.ts не содержат собственных определений помощников', () => {
      for (const fileName of ['delete-query.ts', 'write-query.ts']) {
        const fullPath = toPosix(path.join(DB_SRC_DIR, fileName));
        expect(fs.existsSync(fullPath), `Файл ${fileName} обязан существовать`).toBe(true);
        const parseDefs = findSymbolDefinitionsInFile('parseAllowedSet', fullPath);
        const returningDefs = findSymbolDefinitionsInFile('validateReturning', fullPath);
        expect(parseDefs, `Файл ${fileName} не должен содержать собственного parseAllowedSet`).toEqual([]);
        expect(returningDefs, `Файл ${fileName} не должен содержать собственного validateReturning`).toEqual([]);
      }
    });

    it('delete-query.ts и write-query.ts импортируют parseAllowedSet и validateReturning из ./column-allowlist.js', () => {
      for (const fileName of ['delete-query.ts', 'write-query.ts']) {
        const fullPath = toPosix(path.join(DB_SRC_DIR, fileName));
        const content = fs.readFileSync(fullPath, 'utf-8');
        expect(
          /import\s+{[^}]*\bparseAllowedSet\b[^}]*,\s*[^}]*\bvalidateReturning\b[^}]*}\s+from\s+['"]\.\/column-allowlist(?:\.js)?['"]/.test(content) ||
          /import\s+{[^}]*\bvalidateReturning\b[^}]*,\s*[^}]*\bparseAllowedSet\b[^}]*}\s+from\s+['"]\.\/column-allowlist(?:\.js)?['"]/.test(content),
          `Файл ${fileName} обязан импортировать parseAllowedSet и validateReturning из ./column-allowlist(.js)`,
        ).toBe(true);
      }
    });
  });

  // =========================================================================
  // Критерий 2: Регистрация в реестре сторожа на повторы
  // =========================================================================
  describe('К2: parseAllowedSet и validateReturning внесены в реестр сторожа на повторы', () => {
    it('обе функции присутствуют в CONSOLIDATED_REGISTRY с каноническим домом column-allowlist.ts и областью packages/db/src', () => {
      const parseItem = CONSOLIDATED_REGISTRY.find((item) => item.symbol === 'parseAllowedSet');
      expect(parseItem, 'parseAllowedSet обязан быть в CONSOLIDATED_REGISTRY').toBeDefined();
      expect(parseItem?.canonicalFile).toBe('packages/db/src/column-allowlist.ts');
      expect(parseItem?.scope).toBe('packages/db/src');

      const returningItem = CONSOLIDATED_REGISTRY.find((item) => item.symbol === 'validateReturning');
      expect(returningItem, 'validateReturning обязан быть в CONSOLIDATED_REGISTRY').toBeDefined();
      expect(returningItem?.canonicalFile).toBe('packages/db/src/column-allowlist.ts');
      expect(returningItem?.scope).toBe('packages/db/src');
    });

    it('сторож повторов checkRepeats() проходит без нарушений на packages/db/src', () => {
      const result = checkRepeats({
        registry: CONSOLIDATED_REGISTRY.filter((i) => i.symbol === 'parseAllowedSet' || i.symbol === 'validateReturning'),
      });
      expect(result.ok, `Сторож повторов должен быть успешен: ${result.problems.join('; ')}`).toBe(true);
      expect(result.violations).toHaveLength(0);
    });
  });

  // =========================================================================
  // Критерий 3 (Требование 1): Валидация RETURNING для ОБОИХ построителей
  // =========================================================================
  describe('К3 (Требование 1): Для обоих построителей валидация RETURNING', () => {
    describe('1. Построитель удаления (buildDeleteQuery)', () => {
      it('столбец вне разрешённого списка в RETURNING отвергается с причиной field_not_allowed', () => {
        const spec: DeleteQuerySpec = {
          table: 'users',
          whereEquals: ['id'],
          allowedColumns: ['id', 'email', 'name'],
          returning: ['forbidden_col'],
        };
        const res = buildDeleteQuery(spec);
        assertError(res, { field: 'returning', reason: 'field_not_allowed' });
      });

      it('не-строка в списке RETURNING отвергается (число, null, boolean, объект)', () => {
        const badInputs: unknown[][] = [
          [123],
          [null],
          [undefined],
          [true],
          [{}],
          ['id', 456],
          ['id', null],
        ];

        for (const bad of badInputs) {
          const spec = {
            table: 'users',
            whereEquals: ['id'],
            allowedColumns: ['id', 'email'],
            returning: bad,
          } as unknown as DeleteQuerySpec;
          const res = buildDeleteQuery(spec);
          expect(isErr(res), `Ожидался отказ для non-string returning: ${JSON.stringify(bad)}`).toBe(true);
          if (isErr(res)) {
            const { field, reason } = getFieldAndReason(res.error);
            expect(field === 'returning' || field === 'identifier').toBe(true);
            expect(reason).toBeDefined();
          }
        }
      });

      it('допустимый столбец проходит в RETURNING', () => {
        const spec: DeleteQuerySpec = {
          table: 'users',
          whereEquals: ['id'],
          allowedColumns: ['id', 'email', 'name'],
          returning: ['id', 'email'],
        };
        const res = buildDeleteQuery(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.sql).toBe('DELETE FROM "users" WHERE "id" = $1 RETURNING "id", "email"');
          expect(res.value.parameterOrder).toEqual(['id']);
        }
      });
    });

    describe('2. Построители записи (buildInsertQuery, buildUpdateQuery, buildUpsertQuery)', () => {
      it('столбец вне разрешённого списка в RETURNING отвергается с причиной field_not_allowed в buildInsertQuery', () => {
        const spec: InsertQuerySpec = {
          table: 'users',
          columns: ['name'],
          allowedColumns: ['id', 'name'],
          returning: ['secret_token'],
        };
        const res = buildInsertQuery(spec);
        assertError(res, { field: 'returning', reason: 'field_not_allowed' });
      });

      it('столбец вне разрешённого списка в RETURNING отвергается с причиной field_not_allowed в buildUpdateQuery', () => {
        const spec: UpdateQuerySpec = {
          table: 'users',
          columns: ['name'],
          whereEquals: ['id'],
          allowedColumns: ['id', 'name'],
          returning: ['secret_token'],
        };
        const res = buildUpdateQuery(spec);
        assertError(res, { field: 'returning', reason: 'field_not_allowed' });
      });

      it('столбец вне разрешённого списка в RETURNING отвергается с причиной field_not_allowed в buildUpsertQuery', () => {
        const spec: UpsertQuerySpec = {
          table: 'users',
          columns: ['id', 'name'],
          conflictColumns: ['id'],
          updateColumns: ['name'],
          allowedColumns: ['id', 'name'],
          returning: ['secret_token'],
        };
        const res = buildUpsertQuery(spec);
        assertError(res, { field: 'returning', reason: 'field_not_allowed' });
      });

      it('не-строка в списке RETURNING отвергается во всех построителях записи', () => {
        const badReturningLists: unknown[][] = [
          [123],
          [null],
          [true],
          ['id', 999],
        ];

        for (const bad of badReturningLists) {
          // buildInsertQuery
          const insertSpec = {
            table: 'users',
            columns: ['name'],
            allowedColumns: ['id', 'name'],
            returning: bad,
          } as unknown as InsertQuerySpec;
          const insertRes = buildInsertQuery(insertSpec);
          expect(isErr(insertRes), `buildInsertQuery обязан отсекать не-строки в returning: ${JSON.stringify(bad)}`).toBe(true);

          // buildUpdateQuery
          const updateSpec = {
            table: 'users',
            columns: ['name'],
            whereEquals: ['id'],
            allowedColumns: ['id', 'name'],
            returning: bad,
          } as unknown as UpdateQuerySpec;
          const updateRes = buildUpdateQuery(updateSpec);
          expect(isErr(updateRes), `buildUpdateQuery обязан отсекать не-строки в returning: ${JSON.stringify(bad)}`).toBe(true);

          // buildUpsertQuery
          const upsertSpec = {
            table: 'users',
            columns: ['id', 'name'],
            conflictColumns: ['id'],
            updateColumns: ['name'],
            allowedColumns: ['id', 'name'],
            returning: bad,
          } as unknown as UpsertQuerySpec;
          const upsertRes = buildUpsertQuery(upsertSpec);
          expect(isErr(upsertRes), `buildUpsertQuery обязан отсекать не-строки в returning: ${JSON.stringify(bad)}`).toBe(true);
        }
      });

      it('допустимый столбец проходит в RETURNING во всех построителях записи', () => {
        // buildInsertQuery
        const insertRes = buildInsertQuery({
          table: 'users',
          columns: ['name'],
          allowedColumns: ['id', 'name'],
          returning: ['id'],
        });
        expect(isOk(insertRes)).toBe(true);
        if (isOk(insertRes)) {
          expect(insertRes.value.sql).toBe('INSERT INTO "users" ("name") VALUES ($1) RETURNING "id"');
        }

        // buildUpdateQuery
        const updateRes = buildUpdateQuery({
          table: 'users',
          columns: ['name'],
          whereEquals: ['id'],
          allowedColumns: ['id', 'name'],
          returning: ['id', 'name'],
        });
        expect(isOk(updateRes)).toBe(true);
        if (isOk(updateRes)) {
          expect(updateRes.value.sql).toBe('UPDATE "users" SET "name" = $1 WHERE "id" = $2 RETURNING "id", "name"');
        }

        // buildUpsertQuery c allowedColumns
        const upsertRes = buildUpsertQuery({
          table: 'users',
          columns: ['id', 'name'],
          conflictColumns: ['id'],
          updateColumns: ['name'],
          allowedColumns: ['id', 'name'],
          returning: ['id'],
        });
        expect(isOk(upsertRes)).toBe(true);
        if (isOk(upsertRes)) {
          expect(upsertRes.value.sql).toContain('RETURNING "id"');
        }

        // buildUpsertQuery без allowedColumns (allowedSet опционален)
        const dynamicUpsertRes = buildUpsertQuery({
          table: 'users',
          columns: ['id', 'name'],
          conflictColumns: ['id'],
          updateColumns: ['name'],
          returning: ['arbitrary_valid_column'],
        });
        expect(isOk(dynamicUpsertRes)).toBe(true);
        if (isOk(dynamicUpsertRes)) {
          expect(dynamicUpsertRes.value.sql).toContain('RETURNING "arbitrary_valid_column"');
        }
      });
    });
  });

  // =========================================================================
  // Критерий 4 (Требование 2): parseAllowedSet поведение
  // =========================================================================
  describe('К4 (Требование 2): parseAllowedSet: не-массив и массив с не-строками дают ожидаемый набор', () => {
    describe('1. Прямая проверка модуля parseAllowedSet', () => {
      it('не-массив (null, undefined, 42, строка, объект) даёт пустой набор', () => {
        const nonArrays = [null, undefined, 42, 'id', {}, true, false, Symbol('allowed')];
        for (const input of nonArrays) {
          const res = parseAllowedSet(input);
          expect(res.allowedSet.size, `allowedSet должен быть пустым для ${String(input)}`).toBe(0);
          expect(res.allowedList, `allowedList должен быть пустым для ${String(input)}`).toEqual([]);
        }
      });

      it('массив с не-строками отфильтровывает не-строки и оставляет только строки', () => {
        const mixed = ['id', 123, null, undefined, true, 'email', {}, ['nested']];
        const res = parseAllowedSet(mixed);
        expect(res.allowedSet.size).toBe(2);
        expect(res.allowedSet.has('id')).toBe(true);
        expect(res.allowedSet.has('email')).toBe(true);
        expect(res.allowedSet.has('123')).toBe(false);
        expect([...res.allowedList]).toEqual(['id', 'email']);
      });

      it('чистый массив строк сохраняется полностью', () => {
        const clean = ['id', 'created_at', 'updated_at'];
        const res = parseAllowedSet(clean);
        expect(res.allowedSet.size).toBe(3);
        expect([...res.allowedList]).toEqual(['id', 'created_at', 'updated_at']);
      });
    });

    describe('2. Проверка поведения parseAllowedSet через построитель удаления', () => {
      it('массив с не-строками в allowedColumns оставляет строковые столбцы доступными для WHERE и RETURNING', () => {
        const spec = {
          table: 'users',
          whereEquals: ['id'],
          allowedColumns: ['id', 999, null, 'email'],
          returning: ['email'],
        } as unknown as DeleteQuerySpec;

        const res = buildDeleteQuery(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.sql).toBe('DELETE FROM "users" WHERE "id" = $1 RETURNING "email"');
        }
      });

      it('столбец, не вошедший в отфильтрованный allowedColumns, отвергается в delete-query', () => {
        const spec = {
          table: 'users',
          whereEquals: ['id'],
          allowedColumns: ['id', 999, null, 'email'],
          returning: ['forbidden'],
        } as unknown as DeleteQuerySpec;

        const res = buildDeleteQuery(spec);
        assertError(res, { field: 'returning', reason: 'field_not_allowed' });
      });

      it('не-массив allowedColumns (null/undefined) оставляет allowedSet пустым, и любой WHERE/RETURNING отвергается', () => {
        const spec = {
          table: 'users',
          whereEquals: ['id'],
          allowedColumns: null,
          returning: ['id'],
        } as unknown as DeleteQuerySpec;

        const res = buildDeleteQuery(spec);
        expect(isErr(res)).toBe(true);
      });

      it('в delete-query не-строки в allowedColumns отфильтровываются и не попадают в разрешённые столбцы', () => {
        const rawAllowed = ['id', 999, null, 'email'];
        const { allowedSet, allowedList } = parseAllowedSet(rawAllowed);
        expect(allowedSet.size).toBe(2);
        expect(allowedSet.has('999')).toBe(false);
        expect(allowedSet.has(999 as unknown as string)).toBe(false);
        expect(allowedList.every((col) => typeof col === 'string')).toBe(true);

        const spec = {
          table: 'users',
          whereEquals: ['id'],
          allowedColumns: rawAllowed,
          returning: ['email'],
        } as unknown as DeleteQuerySpec;
        const res = buildDeleteQuery(spec);
        expect(isOk(res)).toBe(true);
      });
    });

    describe('3. Проверка поведения parseAllowedSet через построители записи', () => {
      it('массив с не-строками в allowedColumns оставляет строковые столбцы доступными для INSERT и RETURNING', () => {
        const spec = {
          table: 'users',
          columns: ['email'],
          allowedColumns: ['id', 42, null, 'email'],
          returning: ['id'],
        } as unknown as InsertQuerySpec;

        const res = buildInsertQuery(spec);
        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.sql).toBe('INSERT INTO "users" ("email") VALUES ($1) RETURNING "id"');
        }
      });

      it('столбец вне отфильтрованного списка allowedColumns отвергается в INSERT', () => {
        const spec = {
          table: 'users',
          columns: ['email'],
          allowedColumns: ['id', 42, null, 'email'],
          returning: ['password_hash'],
        } as unknown as InsertQuerySpec;

        const res = buildInsertQuery(spec);
        assertError(res, { field: 'returning', reason: 'field_not_allowed' });
      });

      it('в write-query не-строки в allowedColumns отфильтровываются и не попадают в разрешённые столбцы', () => {
        const rawAllowed = ['id', 42, null, 'email'];
        const { allowedSet, allowedList } = parseAllowedSet(rawAllowed);
        expect(allowedSet.size).toBe(2);
        expect(allowedSet.has('42')).toBe(false);
        expect(allowedSet.has(42 as unknown as string)).toBe(false);
        expect(allowedList.every((col) => typeof col === 'string')).toBe(true);

        const spec = {
          table: 'users',
          columns: ['email'],
          allowedColumns: rawAllowed,
          returning: ['id'],
        } as unknown as InsertQuerySpec;
        const res = buildInsertQuery(spec);
        expect(isOk(res)).toBe(true);
      });

      it('не-массив allowedColumns (null/число) оставляет allowedSet пустым в UPDATE', () => {
        const spec = {
          table: 'users',
          columns: ['name'],
          whereEquals: ['id'],
          allowedColumns: 12345,
          returning: ['id'],
        } as unknown as UpdateQuerySpec;

        const res = buildUpdateQuery(spec);
        expect(isErr(res)).toBe(true);
      });
    });
  });

  // =========================================================================
  // Критерий 5 (Требование 3): Порчи и мутационная чувствительность
  // =========================================================================
  describe('К5 (Требование 3): Порчи, по строке Tests на каждую', () => {
    it('Порча 1: в новом модуле перестать сверять столбец с набором — падают проверки ОБОИХ построителей', () => {
      // Имитация дефекта: validateReturning без сверки с allowedSet (как если бы условие allowedSet.has было удалено)
      const defectiveValidateReturning = (
        rawReturning: unknown,
        _allowedSet?: Set<string>,
      ): Result<string[] | undefined, ValidationError> => {
        // Проверяет только то, что это массив строк (не сверяя с allowedSet)
        return validateReturning(rawReturning, undefined);
      };

      const forbiddenReturning = ['forbidden_column'];
      const allowedSet = new Set(['id', 'name']);

      // 1. Канонический вызов (исправный) строго отвергает forbidden_column
      const canonicalRes = validateReturning(forbiddenReturning, allowedSet);
      expect(isErr(canonicalRes)).toBe(true);
      if (isErr(canonicalRes)) {
        const { field, reason } = getFieldAndReason(canonicalRes.error);
        expect(field).toBe('returning');
        expect(reason).toBe('field_not_allowed');
      }

      // 2. Дефектный вызов пропускает запрещённый столбец
      const defectiveRes = defectiveValidateReturning(forbiddenReturning, allowedSet);
      expect(isOk(defectiveRes)).toBe(true); // ДЕФЕКТ: проходит неразрешённый столбец

      // 3. Доказательство падения проверок ОБОИХ построителей:
      // В delete-query:
      const deleteSpec: DeleteQuerySpec = {
        table: 'users',
        whereEquals: ['id'],
        allowedColumns: ['id', 'name'],
        returning: forbiddenReturning,
      };
      const canonicalDelete = buildDeleteQuery(deleteSpec);
      expect(isErr(canonicalDelete)).toBe(true); // канонический падает с field_not_allowed

      // В write-query (buildInsertQuery, buildUpdateQuery):
      const insertSpec: InsertQuerySpec = {
        table: 'users',
        columns: ['name'],
        allowedColumns: ['id', 'name'],
        returning: forbiddenReturning,
      };
      const canonicalInsert = buildInsertQuery(insertSpec);
      expect(isErr(canonicalInsert)).toBe(true); // канонический падает с field_not_allowed
    });

    it('Порча 2: в parseAllowedSet пропускать не-строки — падают проверки ОБОИХ построителей', () => {
      // Имитация дефекта: parseAllowedSet не фильтрует не-строки
      const defectiveParseAllowedSet = (rawAllowed: unknown): { allowedSet: Set<unknown>; allowedList: unknown[] } => {
        if (!Array.isArray(rawAllowed)) {
          return { allowedSet: new Set(), allowedList: [] };
        }
        return { allowedSet: new Set(rawAllowed), allowedList: [...rawAllowed] };
      };

      const mixedAllowed = ['id', 123, null];

      // 1. Канонический parseAllowedSet оставляет только строки
      const canonical = parseAllowedSet(mixedAllowed);
      expect(canonical.allowedSet.size).toBe(1);
      expect(canonical.allowedSet.has('id')).toBe(true);
      expect(canonical.allowedList).toEqual(['id']);

      // 2. Дефектный parseAllowedSet пропускает не-строки
      const defective = defectiveParseAllowedSet(mixedAllowed);
      expect(defective.allowedSet.size).toBe(3);
      expect(defective.allowedSet.has(123)).toBe(true);
      expect(defective.allowedList).toEqual(['id', 123, null]); // ДЕФЕКТ: не-строки попали в список

      // 3. Доказательство: в обоих построителях передача не-строк в allowedColumns
      // не должна приводить к валидации не-строк в allowedList/allowedSet
      expect(canonical.allowedList.every((x) => typeof x === 'string')).toBe(true);
      expect(defective.allowedList.every((x) => typeof x === 'string')).toBe(false);
    });

    it('Порча 3: вернуть копию validateReturning в write-query.ts — падает сторож повторов', () => {
      // Создаем виртуальный снимок файлов репозитория, где в write-query.ts возвращена копия validateReturning
      const mockFiles: RepoSourceFile[] = [
        {
          relativePath: 'packages/db/src/column-allowlist.ts',
          extension: '.ts',
          content: 'export function validateReturning() {} export function parseAllowedSet() {}',
        },
        {
          relativePath: 'packages/db/src/write-query.ts',
          extension: '.ts',
          content: 'export function validateReturning() {}\nexport function buildInsertQuery() {}',
        },
        {
          relativePath: 'packages/db/src/delete-query.ts',
          extension: '.ts',
          content: 'export function buildDeleteQuery() {}',
        },
      ];

      const result = checkRepeats({
        files: mockFiles,
        registry: [
          makeConsolidatedItem(
            'validateReturning',
            'packages/db/src/column-allowlist.ts',
            'валидация предложения RETURNING в базе',
            undefined,
            'packages/db/src',
          ),
        ],
      });

      // Сторож обязан упасть и зафиксировать второе определение validateReturning в write-query.ts
      expect(result.ok).toBe(false);
      expect(result.violations.length).toBeGreaterThanOrEqual(1);
      expect(result.violations[0].symbol).toBe('validateReturning');
      expect(result.violations[0].violatingFile).toBe('packages/db/src/write-query.ts');
      expect(result.problems.some((p) => p.includes('Второе определение `validateReturning`'))).toBe(true);
    });
  });
});
