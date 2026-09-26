/**
 * FND-CORE-86 — проверка строк даты и даты-времени полей: один модуль.
 *
 * Требования задания:
 * 1. Проверка, что в packages/core/src нет определений isValidDateString,
 *    isValidDateTimeString, DATE_RE, DATETIME_RE вне нового модуля; внести обе функции
 *    в реестр сторожа на повторы.
 * 2. Поведенческие проверки через каждого потребителя (правила проверки полей,
 *    хранение значений полей, приведение, форматирование): 30 февраля, 31 апреля, 29 февраля
 *    невисокосного года, 24:00:00 в дате-времени отвергаются; 29 февраля високосного года
 *    принимается. Сверять причину отказа, а не голый отказ.
 * 3. Порчи, по строке Tests на каждую:
 *    - в новом модуле снять проверку дня месяца (Date.UTC-пробу) — падают проверки
 *      каждого из четырёх потребителей;
 *    - в isValidDateTimeString снять проверку часов (h > 23) — падают проверки
 *      потребителей даты-времени;
 *    - вернуть копию isValidDateString в field-value-storage.ts — падает сторож.
 *
 * Правило 5: Единая нормализация путей к POSIX-формату одним местом на файл.
 * Правило 6: Быстрые проверки в процессе, соблюдение общего бюджета 20 сек.
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import {
  DATE_RE,
  DATETIME_RE,
  isValidDateString,
  isValidDateTimeString,
  applyFieldValidationRules,
  fieldValueToStorage,
  fieldValueFromStorage,
  coerceFieldValue,
  formatFieldValue,
  ValidationError,
  isOk,
  isErr,
  type Result,
} from '../src/index.js';

/**
 * Правило 5: Единая нормализация путей к POSIX-формату для совместимости Windows и Linux.
 */
function toPosix(pathStr: string): string {
  return pathStr.replace(/\\/g, '/');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = toPosix(path.resolve(__dirname, '../../..'));
const CORE_SRC_DIR = toPosix(path.resolve(__dirname, '../src'));

interface DefOccurrence {
  readonly symbol: string;
  readonly file: string;
  readonly line: number;
  readonly kind: string;
}

const TARGET_SYMBOLS = [
  'isValidDateString',
  'isValidDateTimeString',
  'DATE_RE',
  'DATETIME_RE',
] as const;

function findTargetDefinitionsInFile(filePath: string): DefOccurrence[] {
  const content = fs.readFileSync(filePath, 'utf-8');
  const posixPath = toPosix(filePath);
  const relPath = toPosix(path.relative(REPO_ROOT, posixPath));
  const results: DefOccurrence[] = [];

  const foundAny = TARGET_SYMBOLS.some((sym) => content.includes(sym));
  if (!foundAny) {
    return results;
  }

  const sf = ts.createSourceFile(relPath, content, ts.ScriptTarget.Latest, true);

  const checkSymbol = (name: string, node: ts.Node, kind: string): void => {
    if (TARGET_SYMBOLS.includes(name as (typeof TARGET_SYMBOLS)[number])) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({ symbol: name, file: relPath, line, kind });
    }
  };

  const visit = (node: ts.Node): void => {
    // 1. Function declaration
    if (ts.isFunctionDeclaration(node) && node.name) {
      checkSymbol(node.name.text, node, 'function');
    }
    // 2. Class declaration
    else if (ts.isClassDeclaration(node) && node.name) {
      checkSymbol(node.name.text, node, 'class');
    }
    // 3. Variable declaration (top-level or function-init)
    else if (ts.isVariableDeclaration(node)) {
      const stmt = node.parent?.parent;
      const isTopLevel = stmt?.parent && (ts.isSourceFile(stmt.parent) || ts.isModuleBlock(stmt.parent));
      if (isTopLevel) {
        if (ts.isIdentifier(node.name)) {
          checkSymbol(node.name.text, node, 'variable');
        } else if (ts.isObjectBindingPattern(node.name) || ts.isArrayBindingPattern(node.name)) {
          for (const elem of node.name.elements) {
            if (ts.isBindingElement(elem) && ts.isIdentifier(elem.name)) {
              checkSymbol(elem.name.text, elem, 'variable');
            }
          }
        }
      }
    }
    // 4. Export alias
    else if (ts.isExportSpecifier(node)) {
      if (node.propertyName && node.name) {
        checkSymbol(node.name.text, node, 'export-alias');
      }
    }

    ts.forEachChild(node, visit);
  };

  visit(sf);
  return results;
}

function expectValError(
  result: Result<unknown, ValidationError>,
  expectedField: string,
  expectedReason: string,
): void {
  expect(isErr(result), `Ожидалась ошибка валидации, но получен успех: ${JSON.stringify(result)}`).toBe(true);
  if (isErr(result)) {
    expect(result.error).toBeInstanceOf(ValidationError);
    expect(result.error.details.field).toBe(expectedField);
    expect(result.error.details.reason).toBe(expectedReason);
  }
}

describe('FND-CORE-86 — проверка строк даты и даты-времени полей: один модуль', () => {
  const CONSUMER_FILES = [
    'field-validation-rules.ts',
    'field-value-storage.ts',
    'field-coerce.ts',
    'field-format.ts',
  ] as const;

  describe('Требование 1: Отсутствие дублирующих определений и канонический модуль', () => {
    it('новый модуль field-date-string.ts существует и экспортирует все 4 символа', () => {
      const canonicalPath = toPosix(path.join(CORE_SRC_DIR, 'field-date-string.ts'));
      expect(fs.existsSync(canonicalPath), 'packages/core/src/field-date-string.ts обязан существовать').toBe(true);

      const content = fs.readFileSync(canonicalPath, 'utf-8');
      expect(content).toMatch(/export\s+(?:const|let)\s+DATE_RE\b/);
      expect(content).toMatch(/export\s+(?:const|let)\s+DATETIME_RE\b/);
      expect(content).toMatch(/export\s+function\s+isValidDateString\b/);
      expect(content).toMatch(/export\s+function\s+isValidDateTimeString\b/);

      expect(DATE_RE).toBeInstanceOf(RegExp);
      expect(DATETIME_RE).toBeInstanceOf(RegExp);
      expect(typeof isValidDateString).toBe('function');
      expect(typeof isValidDateTimeString).toBe('function');
    });

    it('в packages/core/src нет ни одного определения isValidDateString, isValidDateTimeString, DATE_RE, DATETIME_RE вне field-date-string.ts', () => {
      const entries = fs.readdirSync(CORE_SRC_DIR, { withFileTypes: true });
      const srcFiles = entries
        .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts') && e.name !== 'field-date-string.ts')
        .map((e) => toPosix(path.join(CORE_SRC_DIR, e.name)));

      const violations: DefOccurrence[] = [];
      for (const f of srcFiles) {
        const defs = findTargetDefinitionsInFile(f);
        violations.push(...defs);
      }

      expect(
        violations,
        `Обнаружены дублирующие определения вне field-date-string.ts: ${JSON.stringify(violations, null, 2)}`,
      ).toEqual([]);
    });

    it('все 4 файла-потребителя импортируют символы из ./field-date-string.js', () => {
      for (const file of CONSUMER_FILES) {
        const fullPath = toPosix(path.join(CORE_SRC_DIR, file));
        expect(fs.existsSync(fullPath), `Файл ${file} обязан существовать`).toBe(true);
        const content = fs.readFileSync(fullPath, 'utf-8');

        expect(
          /import\s+{[^}]*}\s+from\s+['"]\.\/field-date-string(?:\.js)?['"]/.test(content),
          `Файл ${file} обязан импортировать символы из ./field-date-string(.js)`,
        ).toBe(true);
      }
    });
  });

  describe('Требование 2: Прямые проверки функций isValidDateString и isValidDateTimeString', () => {
    describe('isValidDateString', () => {
      it('принимает 29 февраля високосного года (2024-02-29)', () => {
        expect(isValidDateString('2024-02-29')).toBe(true);
        expect(isValidDateString('2000-02-29')).toBe(true);
      });

      it('отвергает 30 февраля (2026-02-30, 2024-02-30)', () => {
        expect(isValidDateString('2026-02-30')).toBe(false);
        expect(isValidDateString('2024-02-30')).toBe(false);
      });

      it('отвергает 31 апреля (2026-04-31, 2024-04-31)', () => {
        expect(isValidDateString('2026-04-31')).toBe(false);
        expect(isValidDateString('2024-04-31')).toBe(false);
      });

      it('отвергает 29 февраля невисокосного года (2025-02-29, 1900-02-29)', () => {
        expect(isValidDateString('2025-02-29')).toBe(false);
        expect(isValidDateString('1900-02-29')).toBe(false);
      });

      it('отсекает не-строки (null, undefined, number, boolean, object, array)', () => {
        expect(isValidDateString(null)).toBe(false);
        expect(isValidDateString(undefined)).toBe(false);
        expect(isValidDateString(20260228)).toBe(false);
        expect(isValidDateString(true)).toBe(false);
        expect(isValidDateString({})).toBe(false);
        expect(isValidDateString([])).toBe(false);
      });
    });

    describe('isValidDateTimeString', () => {
      it('принимает 29 февраля високосного года в дате-времени (2024-02-29T12:00:00Z)', () => {
        expect(isValidDateTimeString('2024-02-29T12:00:00Z')).toBe(true);
        expect(isValidDateTimeString('2024-02-29T23:59:59.999Z')).toBe(true);
        expect(isValidDateTimeString('2024-02-29T15:00:00+03:00')).toBe(true);
      });

      it('отвергает 30 февраля в дате-времени (2026-02-30T10:00:00Z)', () => {
        expect(isValidDateTimeString('2026-02-30T10:00:00Z')).toBe(false);
      });

      it('отвергает 31 апреля в дате-времени (2026-04-31T10:00:00Z)', () => {
        expect(isValidDateTimeString('2026-04-31T10:00:00Z')).toBe(false);
      });

      it('отвергает 29 февраля невисокосного года в дате-времени (2025-02-29T10:00:00Z)', () => {
        expect(isValidDateTimeString('2025-02-29T10:00:00Z')).toBe(false);
      });

      it('отвергает 24:00:00 в дате-времени (2026-05-01T24:00:00Z, 2024-02-29T24:00:00Z)', () => {
        expect(isValidDateTimeString('2026-05-01T24:00:00Z')).toBe(false);
        expect(isValidDateTimeString('2024-02-29T24:00:00Z')).toBe(false);
        expect(isValidDateTimeString('2026-01-01T24:00:00.000Z')).toBe(false);
      });

      it('отсекает не-строки (null, undefined, number, boolean, object, array)', () => {
        expect(isValidDateTimeString(null)).toBe(false);
        expect(isValidDateTimeString(undefined)).toBe(false);
        expect(isValidDateTimeString(1234567890)).toBe(false);
        expect(isValidDateTimeString(false)).toBe(false);
        expect(isValidDateTimeString({})).toBe(false);
        expect(isValidDateTimeString([])).toBe(false);
      });
    });
  });

  describe('Требование 2: Поведенческие проверки через каждого потребителя', () => {
    describe('Потребитель 1: applyFieldValidationRules (field-validation-rules)', () => {
      it('для date: 30 февраля, 31 апреля, 29 февраля невисокосного года отвергаются с причиной rules/invalid_rule', () => {
        // 30 февраля
        expectValError(
          applyFieldValidationRules('2026-05-01', 'date', { min: '2026-02-30' }),
          'rules',
          'invalid_rule',
        );
        expectValError(
          applyFieldValidationRules('2026-01-01', 'date', { max: '2026-02-30' }),
          'rules',
          'invalid_rule',
        );

        // 31 апреля
        expectValError(
          applyFieldValidationRules('2026-05-01', 'date', { min: '2026-04-31' }),
          'rules',
          'invalid_rule',
        );
        expectValError(
          applyFieldValidationRules('2026-01-01', 'date', { max: '2026-04-31' }),
          'rules',
          'invalid_rule',
        );

        // 29 февраля невисокосного года
        expectValError(
          applyFieldValidationRules('2026-05-01', 'date', { min: '2025-02-29' }),
          'rules',
          'invalid_rule',
        );
        expectValError(
          applyFieldValidationRules('2026-01-01', 'date', { max: '2025-02-29' }),
          'rules',
          'invalid_rule',
        );
      });

      it('для date: 29 февраля високосного года (2024-02-29) принимается', () => {
        const resMin = applyFieldValidationRules('2024-05-01', 'date', { min: '2024-02-29' });
        expect(isOk(resMin)).toBe(true);
        if (isOk(resMin)) expect(resMin.value).toBe(true);

        const resMax = applyFieldValidationRules('2024-01-01', 'date', { max: '2024-02-29' });
        expect(isOk(resMax)).toBe(true);
        if (isOk(resMax)) expect(resMax.value).toBe(true);
      });

      it('для datetime: 30 февраля, 31 апреля, 29 февраля невисокосного года и 24:00:00 отвергаются с причиной rules/invalid_rule', () => {
        // 30 февраля
        expectValError(
          applyFieldValidationRules('2026-05-01T12:00:00Z', 'datetime', { min: '2026-02-30T10:00:00Z' }),
          'rules',
          'invalid_rule',
        );

        // 31 апреля
        expectValError(
          applyFieldValidationRules('2026-05-01T12:00:00Z', 'datetime', { min: '2026-04-31T10:00:00Z' }),
          'rules',
          'invalid_rule',
        );

        // 29 февраля невисокосного года
        expectValError(
          applyFieldValidationRules('2026-05-01T12:00:00Z', 'datetime', { min: '2025-02-29T10:00:00Z' }),
          'rules',
          'invalid_rule',
        );

        // 24:00:00 в дате-времени
        expectValError(
          applyFieldValidationRules('2026-05-01T12:00:00Z', 'datetime', { min: '2026-05-01T24:00:00Z' }),
          'rules',
          'invalid_rule',
        );
      });

      it('для datetime: 29 февраля високосного года (2024-02-29T12:00:00Z) принимается', () => {
        const res = applyFieldValidationRules('2024-05-01T12:00:00Z', 'datetime', {
          min: '2024-02-29T12:00:00Z',
        });
        expect(isOk(res)).toBe(true);
        if (isOk(res)) expect(res.value).toBe(true);
      });
    });

    describe('Потребитель 2: fieldValueToStorage и fieldValueFromStorage (field-value-storage)', () => {
      it('для date: 30 февраля, 31 апреля, 29 февраля невисокосного года отвергаются с причиной value/invalid_value', () => {
        const badDates = ['2026-02-30', '2026-04-31', '2025-02-29'];
        for (const bad of badDates) {
          expectValError(fieldValueToStorage(bad, 'date'), 'value', 'invalid_value');
          expectValError(fieldValueFromStorage(bad, 'date'), 'value', 'invalid_value');
        }
      });

      it('для date: 29 февраля високосного года (2024-02-29) принимается', () => {
        const toRes = fieldValueToStorage('2024-02-29', 'date');
        expect(isOk(toRes)).toBe(true);
        if (isOk(toRes)) expect(toRes.value).toBe('2024-02-29');

        const fromRes = fieldValueFromStorage('2024-02-29', 'date');
        expect(isOk(fromRes)).toBe(true);
        if (isOk(fromRes)) expect(fromRes.value).toBe('2024-02-29');
      });

      it('для datetime: 30 февраля, 31 апреля, 29 февраля невисокосного года и 24:00:00 отвергаются с причиной value/invalid_value', () => {
        const badDateTimes = [
          '2026-02-30T10:00:00Z',
          '2026-04-31T10:00:00Z',
          '2025-02-29T10:00:00Z',
          '2026-05-01T24:00:00Z',
        ];
        for (const bad of badDateTimes) {
          expectValError(fieldValueToStorage(bad, 'datetime'), 'value', 'invalid_value');
          expectValError(fieldValueFromStorage(bad, 'datetime'), 'value', 'invalid_value');
        }
      });

      it('для datetime: 29 февраля високосного года (2024-02-29T12:00:00Z) принимается', () => {
        const toRes = fieldValueToStorage('2024-02-29T12:00:00Z', 'datetime');
        expect(isOk(toRes)).toBe(true);
        if (isOk(toRes)) expect(toRes.value).toBe('2024-02-29T12:00:00Z');

        const fromRes = fieldValueFromStorage('2024-02-29T12:00:00Z', 'datetime');
        expect(isOk(fromRes)).toBe(true);
        if (isOk(fromRes)) expect(fromRes.value).toBe('2024-02-29T12:00:00Z');
      });
    });

    describe('Потребитель 3: coerceFieldValue (field-coerce)', () => {
      it('для date: 30 февраля, 31 апреля, 29 февраля невисокосного года отвергаются с причиной value/invalid_date', () => {
        expectValError(coerceFieldValue('2026-02-30', 'date'), 'value', 'invalid_date');
        expectValError(coerceFieldValue('2026-04-31', 'date'), 'value', 'invalid_date');
        expectValError(coerceFieldValue('2025-02-29', 'date'), 'value', 'invalid_date');
      });

      it('для date: 29 февраля високосного года (2024-02-29) принимается и нормализуется', () => {
        const res = coerceFieldValue('2024-02-29', 'date');
        expect(isOk(res)).toBe(true);
        if (isOk(res)) expect(res.value).toBe('2024-02-29');
      });

      it('для datetime: 30 февраля, 31 апреля, 29 февраля невисокосного года и 24:00:00 отвергаются с причиной value/invalid_datetime', () => {
        expectValError(coerceFieldValue('2026-02-30T10:00:00Z', 'datetime'), 'value', 'invalid_datetime');
        expectValError(coerceFieldValue('2026-04-31T10:00:00Z', 'datetime'), 'value', 'invalid_datetime');
        expectValError(coerceFieldValue('2025-02-29T10:00:00Z', 'datetime'), 'value', 'invalid_datetime');
        expectValError(coerceFieldValue('2026-05-01T24:00:00Z', 'datetime'), 'value', 'invalid_datetime');
      });

      it('для datetime: 29 февраля високосного года (2024-02-29T12:00:00Z) принимается', () => {
        const res = coerceFieldValue('2024-02-29T12:00:00Z', 'datetime');
        expect(isOk(res)).toBe(true);
        if (isOk(res)) expect(res.value).toBe('2024-02-29T12:00:00.000Z');
      });
    });

    describe('Потребитель 4: formatFieldValue (field-format)', () => {
      it('для date: 30 февраля, 31 апреля, 29 февраля невисокосного года отвергаются с причиной value/invalid_date', () => {
        expectValError(formatFieldValue('2026-02-30', 'date'), 'value', 'invalid_date');
        expectValError(formatFieldValue('2026-04-31', 'date'), 'value', 'invalid_date');
        expectValError(formatFieldValue('2025-02-29', 'date'), 'value', 'invalid_date');
      });

      it('для date: 29 февраля високосного года (2024-02-29) принимается', () => {
        const res = formatFieldValue('2024-02-29', 'date');
        expect(isOk(res)).toBe(true);
        if (isOk(res)) expect(res.value).toBe('2024-02-29');
      });

      it('для datetime: 30 февраля, 31 апреля, 29 февраля невисокосного года и 24:00:00 отвергаются с причиной value/invalid_datetime', () => {
        expectValError(formatFieldValue('2026-02-30T10:00:00Z', 'datetime'), 'value', 'invalid_datetime');
        expectValError(formatFieldValue('2026-04-31T10:00:00Z', 'datetime'), 'value', 'invalid_datetime');
        expectValError(formatFieldValue('2025-02-29T10:00:00Z', 'datetime'), 'value', 'invalid_datetime');
        expectValError(formatFieldValue('2026-05-01T24:00:00Z', 'datetime'), 'value', 'invalid_datetime');
      });

      it('для datetime: 29 февраля високосного года (2024-02-29T12:00:00Z) принимается', () => {
        const res = formatFieldValue('2024-02-29T12:00:00Z', 'datetime');
        expect(isOk(res)).toBe(true);
        if (isOk(res)) expect(res.value).toBe('2024-02-29T12:00:00Z');
      });
    });
  });
});
