/**
 * FND-API-91 — двенадцать копий validation(field, reason): свести к одной.
 *
 * Критерии:
 * - К1. Во всём apps/api/src ровно одно определение validation — в validation-error.ts.
 * - К2. validation занесён в реестр сторожа на повторы (tests/repeat-guard.ts,
 *   CONSOLIDATED_REGISTRY) с домом apps/api/src/validation-error.ts и областью apps/api/src.
 * - К3. Поведение: validation('limit', 'invalid_limit') — ValidationError с этими field и reason;
 *   хотя бы два потребителя (например, разбор страницы и разбор диапазона дат) на неверный ввод
 *   по-прежнему отдают отказ с прежними field и reason — проверить текст отказа, а не только факт.
 * - Весь прогон зелёный, eslint по всему хранилищу чистый.
 *
 * Правило 5: Единая нормализация путей к POSIX-формату одним местом на файл.
 * Правило 6: Соблюдение бюджета vitest (< 20 сек).
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

import { ValidationError, isErr, isOk } from '@krona/core';

import { validation } from '../src/validation-error.js';
import { parsePagination } from '../src/pagination.js';
import { parseDateRange } from '../src/date-range.js';
import { requireJsonContentType } from '../src/content-type.js';

import {
  CONSOLIDATED_REGISTRY,
  checkRepeats,
  guardAgainstRepeats,
  makeConsolidatedItem,
} from '../../../tests/repeat-guard.js';
import { getRepoFiles } from '../../../tests/repo-walk.js';

/**
 * Правило 5: Единая нормализация путей к POSIX-формату для Windows и Linux.
 */
function toPosix(pathStr: string): string {
  return pathStr.replace(/\\/g, '/');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = toPosix(path.resolve(__dirname, '../../..'));
const API_SRC_DIR = toPosix(path.resolve(__dirname, '../src'));

interface DefInfo {
  file: string;
  line: number;
  snippet: string;
}

function findValidationDefinitionsInFile(filePath: string): DefInfo[] {
  const content = fs.readFileSync(filePath, 'utf-8');
  const posixPath = toPosix(filePath);
  const relPath = toPosix(path.relative(REPO_ROOT, posixPath));
  const results: DefInfo[] = [];

  if (!content.includes('validation')) {
    return results;
  }

  const sf = ts.createSourceFile(relPath, content, ts.ScriptTarget.Latest, true);

  const visit = (node: ts.Node): void => {
    // 1. function validation(...) / export function validation(...)
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'validation') {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({
        file: relPath,
        line,
        snippet: node.getText(sf).slice(0, 100),
      });
    }
    // 2. const validation = ... / let validation = ...
    else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'validation'
    ) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({
        file: relPath,
        line,
        snippet: node.getText(sf).slice(0, 100),
      });
    }
    // 3. class validation
    else if (ts.isClassDeclaration(node) && node.name?.text === 'validation') {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({
        file: relPath,
        line,
        snippet: node.getText(sf).slice(0, 100),
      });
    }
    ts.forEachChild(node, visit);
  };

  visit(sf);
  return results;
}

describe('FND-API-91 — двенадцать копий validation(field, reason): свести к одной', () => {
  const TWELVE_FORMER_OWNERS = [
    'companies.ts',
    'contacts.ts',
    'content-type.ts',
    'dashboard.ts',
    'date-range.ts',
    'entity-records.ts',
    'history.ts',
    'invites.ts',
    'members.ts',
    'orders.ts',
    'pagination.ts',
    'roles.ts',
  ];

  describe('К1: Единое определение validation в apps/api/src/validation-error.ts', () => {
    it('во всём apps/api/src ровно одно определение validation — в validation-error.ts', () => {
      const entries = fs.readdirSync(API_SRC_DIR, { withFileTypes: true });
      const srcFiles = entries
        .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts'))
        .map((e) => toPosix(path.join(API_SRC_DIR, e.name)));

      const allDefinitions: DefInfo[] = [];
      for (const f of srcFiles) {
        const defs = findValidationDefinitionsInFile(f);
        allDefinitions.push(...defs);
      }

      expect(allDefinitions).toHaveLength(1);
      expect(allDefinitions[0]?.file).toBe('apps/api/src/validation-error.ts');
    });

    it('ни один из 12 прежних владельцев не содержит собственного определения validation', () => {
      for (const file of TWELVE_FORMER_OWNERS) {
        const filePath = toPosix(path.join(API_SRC_DIR, file));
        expect(fs.existsSync(filePath), `Файл ${file} обязан существовать`).toBe(true);

        const defs = findValidationDefinitionsInFile(filePath);
        expect(
          defs,
          `Файл ${file} не должен содержать локального определения validation: ${JSON.stringify(defs)}`,
        ).toHaveLength(0);
      }
    });

    it('все 12 прежних владельцев импортируют validation из единого модуля validation-error.js', () => {
      for (const file of TWELVE_FORMER_OWNERS) {
        const filePath = toPosix(path.join(API_SRC_DIR, file));
        const content = fs.readFileSync(filePath, 'utf-8');

        const hasImport =
          /import\s+{[^}]*\bvalidation\b[^}]*}\s+from\s+['"]\.\/validation-error\.js['"]/.test(
            content,
          );
        expect(
          hasImport,
          `Файл ${file} обязан импортировать validation из ./validation-error.js`,
        ).toBe(true);
      }
    });

    it('модуль validation-error.ts экспортирует функцию validation', () => {
      expect(typeof validation).toBe('function');
      const valErrorPath = toPosix(path.join(API_SRC_DIR, 'validation-error.ts'));
      const content = fs.readFileSync(valErrorPath, 'utf-8');
      expect(content).toMatch(/export\s+function\s+validation\s*\(/);
    });

    it('validation не выносится в публичный вход пакета apps/api/src/index.ts', () => {
      const indexPath = toPosix(path.join(API_SRC_DIR, 'index.ts'));
      const content = fs.readFileSync(indexPath, 'utf-8');
      expect(content).not.toMatch(/\bvalidation\b/);
      expect(content).not.toMatch(/validation-error/);
    });

    it('восемь функций timestamp в файлах не затрагивались (отдельная задача согласно заданию)', () => {
      const filesWithTimestamp = [
        'companies.ts',
        'contacts.ts',
        'dashboard.ts',
        'entity-records.ts',
        'invites.ts',
        'members.ts',
        'orders.ts',
        'roles.ts',
      ];
      expect(filesWithTimestamp).toHaveLength(8);
      for (const file of filesWithTimestamp) {
        const filePath = toPosix(path.join(API_SRC_DIR, file));
        const content = fs.readFileSync(filePath, 'utf-8');
        expect(
          content.includes('function timestamp('),
          `Функция timestamp в ${file} не должна быть удалена в рамках FND-API-91`,
        ).toBe(true);
      }
    });
  });

  describe('К2: Сторож на повторы (tests/repeat-guard.ts, CONSOLIDATED_REGISTRY)', () => {
    it('validation занесён в CONSOLIDATED_REGISTRY с каноническим домом apps/api/src/validation-error.ts и scope apps/api/src', () => {
      const item = CONSOLIDATED_REGISTRY.find((entry) => entry.symbol === 'validation');
      expect(item).toBeDefined();
      expect(toPosix(item?.canonicalFile ?? '')).toBe('apps/api/src/validation-error.ts');
      expect(item?.scope).toBe('apps/api/src');
    });

    it('боевой сторож повторов checkRepeats для validation проходит без нарушений на живом хранилище', () => {
      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'validation',
            'apps/api/src/validation-error.ts',
            'функция создания ValidationError',
            undefined,
            'apps/api/src',
          ),
        ],
      });

      expect(result.ok).toBe(true);
      expect(result.violations).toHaveLength(0);
      expect(result.problems).toHaveLength(0);
    });

    it('мутация: повторное определение validation в apps/api/src ловится сторожем и роняет проверку', () => {
      const repoFiles = getRepoFiles();
      const duplicate = {
        absolutePath: toPosix(path.join(REPO_ROOT, 'apps/api/src/duplicate-helper.ts')),
        relativePath: 'apps/api/src/duplicate-helper.ts',
        extension: '.ts',
        content:
          'export function validation(field: string, reason: string): any { return null; }\n',
      };

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'validation',
            'apps/api/src/validation-error.ts',
            'функция создания ValidationError',
            undefined,
            'apps/api/src',
          ),
        ],
        files: [...repoFiles, duplicate],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.length).toBeGreaterThan(0);
      const v = result.violations.find((viol) => viol.symbol === 'validation');
      expect(v).toBeDefined();
      expect(toPosix(v?.violatingFile ?? '')).toBe('apps/api/src/duplicate-helper.ts');
      expect(toPosix(v?.canonicalFile ?? '')).toBe('apps/api/src/validation-error.ts');

      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem(
              'validation',
              'apps/api/src/validation-error.ts',
              'функция создания ValidationError',
              undefined,
              'apps/api/src',
            ),
          ],
          files: [...repoFiles, duplicate],
        });
      }).toThrow(/validation/);
    });

    it('изоляция scope: определение validation вне apps/api/src не считается нарушением scoped-сторожа', () => {
      const repoFiles = getRepoFiles();
      const foreignFile = {
        absolutePath: toPosix(path.join(REPO_ROOT, 'packages/core/src/other-validation.ts')),
        relativePath: 'packages/core/src/other-validation.ts',
        extension: '.ts',
        content:
          'export function validation(field: string, reason: string): any { return null; }\n',
      };

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'validation',
            'apps/api/src/validation-error.ts',
            'функция создания ValidationError',
            undefined,
            'apps/api/src',
          ),
        ],
        files: [...repoFiles, foreignFile],
      });

      expect(result.ok).toBe(true);
      expect(result.violations).toHaveLength(0);
    });
  });

  describe('К3: Поведение единой функции validation и сохранение контрактов потребителей', () => {
    describe('Прямое поведение validation(field, reason)', () => {
      it('возвращает экземпляр ValidationError с ожидаемыми field и reason в details', () => {
        const err = validation('limit', 'invalid_limit');

        expect(err).toBeInstanceOf(ValidationError);
        expect(err.code).toBe('VALIDATION_ERROR');
        expect(err.details).toEqual({
          field: 'limit',
          reason: 'invalid_limit',
        });
        expect(err.details.field).toBe('limit');
        expect(err.details.reason).toBe('invalid_limit');
      });

      it('корректно формирует ValidationError для различных полей и причин с точным совпадением details', () => {
        const testPairs: [string, string][] = [
          ['offset', 'invalid_offset'],
          ['from', 'invalid_date'],
          ['to', 'invalid_date'],
          ['from', 'invalid_range'],
          ['dateRange', 'max_span_exceeded'],
          ['content-type', 'unsupported_media_type'],
          ['cursor', 'invalid_ulid'],
          ['tenant_id', 'mismatch'],
        ];

        for (const [field, reason] of testPairs) {
          const err = validation(field, reason);
          expect(err).toBeInstanceOf(ValidationError);
          expect(err.code).toBe('VALIDATION_ERROR');
          expect(err.details.field).toBe(field);
          expect(err.details.reason).toBe(reason);
          expect(err.details).toEqual({ field, reason });
        }
      });
    });

    describe('Потребитель 1: разбор параметров пагинации (pagination.ts)', () => {
      it('отрицательный limit возвращает ValidationError с field="limit" и reason="invalid_limit"', () => {
        const query = new URLSearchParams('limit=-5');
        const res = parsePagination(query);

        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.code).toBe('VALIDATION_ERROR');
          expect(res.error.details.field).toBe('limit');
          expect(res.error.details.reason).toBe('invalid_limit');
        }
      });

      it('нулевой limit возвращает ValidationError с field="limit" и reason="invalid_limit"', () => {
        const query = new URLSearchParams('limit=0');
        const res = parsePagination(query);

        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details.field).toBe('limit');
          expect(res.error.details.reason).toBe('invalid_limit');
        }
      });

      it('превышение maxLimit возвращает ValidationError с field="limit" и reason="invalid_limit"', () => {
        const query = new URLSearchParams('limit=500');
        const res = parsePagination(query);

        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details.field).toBe('limit');
          expect(res.error.details.reason).toBe('invalid_limit');
        }
      });

      it('нечисловой limit возвращает ValidationError с field="limit" и reason="invalid_limit"', () => {
        const query = new URLSearchParams('limit=not-a-number');
        const res = parsePagination(query);

        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details.field).toBe('limit');
          expect(res.error.details.reason).toBe('invalid_limit');
        }
      });

      it('отрицательный offset возвращает ValidationError с field="offset" и reason="invalid_offset"', () => {
        const query = new URLSearchParams('offset=-10');
        const res = parsePagination(query);

        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.code).toBe('VALIDATION_ERROR');
          expect(res.error.details.field).toBe('offset');
          expect(res.error.details.reason).toBe('invalid_offset');
        }
      });

      it('нечисловой offset возвращает ValidationError с field="offset" и reason="invalid_offset"', () => {
        const query = new URLSearchParams('offset=garbage');
        const res = parsePagination(query);

        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details.field).toBe('offset');
          expect(res.error.details.reason).toBe('invalid_offset');
        }
      });

      it('валидные параметры пагинации по-прежнему возвращают Ok', () => {
        const query = new URLSearchParams('limit=25&offset=50');
        const res = parsePagination(query);

        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value).toEqual({ limit: 25, offset: 50 });
        }
      });
    });

    describe('Потребитель 2: разбор диапазона дат (date-range.ts)', () => {
      it('невалидный from возвращает ValidationError с field="from" и reason="invalid_date"', () => {
        const query = new URLSearchParams('from=not-a-date&to=2026-05-15');
        const res = parseDateRange(query);

        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.code).toBe('VALIDATION_ERROR');
          expect(res.error.details.field).toBe('from');
          expect(res.error.details.reason).toBe('invalid_date');
        }
      });

      it('невалидный to возвращает ValidationError с field="to" и reason="invalid_date"', () => {
        const query = new URLSearchParams('from=2026-05-01&to=invalid-date');
        const res = parseDateRange(query);

        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details.field).toBe('to');
          expect(res.error.details.reason).toBe('invalid_date');
        }
      });

      it('перевёрнутый диапазон (from > to) возвращает ValidationError с field="from" и reason="invalid_range"', () => {
        const query = new URLSearchParams('from=2026-05-20&to=2026-05-10');
        const res = parseDateRange(query);

        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details.field).toBe('from');
          expect(res.error.details.reason).toBe('invalid_range');
        }
      });

      it('превышение максимального интервала возвращает ValidationError с field="dateRange" и reason="max_span_exceeded"', () => {
        const query = new URLSearchParams('from=2026-01-01&to=2026-06-01');
        const res = parseDateRange(query, { maxSpanDays: 30 });

        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details.field).toBe('dateRange');
          expect(res.error.details.reason).toBe('max_span_exceeded');
        }
      });

      it('валидный диапазон дат по-прежнему возвращает Ok', () => {
        const query = new URLSearchParams(
          'from=2026-05-01T00:00:00.000Z&to=2026-05-15T00:00:00.000Z',
        );
        const res = parseDateRange(query);

        expect(isOk(res)).toBe(true);
        if (isOk(res)) {
          expect(res.value.from).toBeInstanceOf(Date);
          expect(res.value.to).toBeInstanceOf(Date);
          expect(res.value.from.toISOString()).toBe('2026-05-01T00:00:00.000Z');
          expect(res.value.to.toISOString()).toBe('2026-05-15T00:00:00.000Z');
        }
      });
    });

    describe('Потребитель 3: проверка заголовка Content-Type (content-type.ts)', () => {
      it('неподдерживаемый Content-Type возвращает ValidationError с field="content-type" и reason="unsupported_media_type"', () => {
        const res = requireJsonContentType('text/html');

        expect(isErr(res)).toBe(true);
        if (isErr(res)) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.code).toBe('VALIDATION_ERROR');
          expect(res.error.details.field).toBe('content-type');
          expect(res.error.details.reason).toBe('unsupported_media_type');
        }
      });

      it('валидный application/json по-прежнему возвращает Ok(undefined)', () => {
        const res = requireJsonContentType('application/json');
        expect(isOk(res)).toBe(true);
      });
    });
  });
});
