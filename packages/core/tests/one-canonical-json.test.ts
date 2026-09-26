/**
 * FND-CORE-87 — каноническая форма значения: одна функция.
 *
 * Требования задания:
 * 1. Запись в реестре сторожа на повторы — отдельным файлом в tests/registry/
 *    (FND-TEST-2 влит, общий файл реестра больше не правится).
 *    Проверка, что canonicalize экспортируется из packages/core/src/canonical-value.ts,
 *    а в packages/core/src нет дублирующих определений canonicalize вне канонического файла;
 *    оба потребителя (audit-trail.ts и events.ts) импортируют canonicalize из ./canonical-value.js.
 * 2. Через каждого потребителя:
 *    - журнал аудита (fieldPresenceEquals / audit-trail): два значения с одинаковыми
 *      ключами в разном порядке (в том числе во вложенном объекте и в объекте внутри массива)
 *      считаются равными; значения, отличающиеся порядком элементов массива, — разными;
 *    - события (contentFingerprint / events): отпечаток (канонический текст) события не зависит
 *      от порядка ключей данных, включая вложенные; различается при разном порядке элементов массива.
 * 3. Порчи, по строке Tests на каждую:
 *    - в общем модуле перестать сортировать ключи — падают проверки обоих потребителей;
 *    - перестать спускаться во вложенные объекты (возвращать объект как есть) — падают проверки обоих;
 *    - вернуть копию canonicalize в events.ts — падает сторож.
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
  fieldPresenceEquals,
  fieldValue,
  contentFingerprint,
} from '../src/index.js';
import { canonicalize } from '../src/canonical-value.js';
import {
  CONSOLIDATED_REGISTRY,
  checkRepeats,
  type RepoSourceFile,
} from '../../../tests/repeat-guard.js';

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

function findCanonicalizeDefinitionsInFile(filePath: string): DefOccurrence[] {
  const content = fs.readFileSync(filePath, 'utf-8');
  const posixPath = toPosix(filePath);
  const relPath = toPosix(path.relative(REPO_ROOT, posixPath));
  const results: DefOccurrence[] = [];

  if (!content.includes('canonicalize')) {
    return results;
  }

  const sf = ts.createSourceFile(relPath, content, ts.ScriptTarget.Latest, true);

  const checkSymbol = (name: string, node: ts.Node, kind: string): void => {
    if (name === 'canonicalize') {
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
    // 4. Export alias: export { x as canonicalize }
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

function mockRepoFile(relativePath: string, content: string): RepoSourceFile {
  const normRel = toPosix(relativePath).replace(/^\/+/, '');
  return {
    fullPath: toPosix(path.resolve(REPO_ROOT, normRel)),
    relativePath: normRel,
    repoRelativePath: `/${normRel}`,
    content,
    extension: `.${normRel.split('.').pop() ?? 'ts'}`,
  };
}

describe('FND-CORE-87 — каноническая форма значения: одна функция', () => {
  const CONSUMER_FILES = [
    'audit-trail.ts',
    'events.ts',
  ] as const;

  describe('Требование 1: Канонический модуль и отсутствие дублирующих определений', () => {
    it('новый модуль canonical-value.ts существует и экспортирует canonicalize', () => {
      const canonicalPath = toPosix(path.join(CORE_SRC_DIR, 'canonical-value.ts'));
      expect(fs.existsSync(canonicalPath), 'packages/core/src/canonical-value.ts обязан существовать').toBe(true);

      const content = fs.readFileSync(canonicalPath, 'utf-8');
      expect(content).toMatch(/export\s+function\s+canonicalize\b/);
      expect(typeof canonicalize).toBe('function');
    });

    it('в packages/core/src нет ни одного определения canonicalize вне canonical-value.ts', () => {
      const entries = fs.readdirSync(CORE_SRC_DIR, { withFileTypes: true });
      const srcFiles = entries
        .filter((e) => e.isFile() && e.name.endsWith('.ts') && !e.name.endsWith('.d.ts') && e.name !== 'canonical-value.ts')
        .map((e) => toPosix(path.join(CORE_SRC_DIR, e.name)));

      const violations: DefOccurrence[] = [];
      for (const f of srcFiles) {
        const defs = findCanonicalizeDefinitionsInFile(f);
        violations.push(...defs);
      }

      expect(
        violations,
        `Обнаружены дублирующие определения canonicalize вне canonical-value.ts: ${JSON.stringify(violations, null, 2)}`,
      ).toEqual([]);
    });

    it('оба файла-потребителя импортируют canonicalize из ./canonical-value.js', () => {
      for (const file of CONSUMER_FILES) {
        const fullPath = toPosix(path.join(CORE_SRC_DIR, file));
        expect(fs.existsSync(fullPath), `Файл ${file} обязан существовать`).toBe(true);
        const content = fs.readFileSync(fullPath, 'utf-8');

        expect(
          /import\s+{[^}]*\bcanonicalize\b[^}]*}\s+from\s+['"]\.\/canonical-value(?:\.js)?['"]/.test(content),
          `Файл ${file} обязан импортировать canonicalize из ./canonical-value(.js)`,
        ).toBe(true);
      }
    });

    it('запись canonicalize присутствует в CONSOLIDATED_REGISTRY и сторож ловит дубликат в events.ts', () => {
      const item = CONSOLIDATED_REGISTRY.find((entry) => entry.symbol === 'canonicalize');
      expect(item, 'canonicalize обязан присутствовать в реестре сведённых определений').toBeDefined();
      expect(toPosix(item!.canonicalFile)).toBe('packages/core/src/canonical-value.ts');
      expect(item!.scope).toBe('packages/core/src');
      expect(item!.taskId).toBe('FND-CORE-87');

      // Проверка сторожа: если вернуть копию canonicalize в events.ts — сторож падает
      const canonicalFile = mockRepoFile(
        'packages/core/src/canonical-value.ts',
        'export function canonicalize(val: unknown): unknown { return val; }',
      );
      const duplicateInEvents = mockRepoFile(
        'packages/core/src/events.ts',
        '// header\nexport function canonicalize(val: unknown): unknown { return val; }\n',
      );

      const result = checkRepeats({
        registry: [item!],
        files: [canonicalFile, duplicateInEvents],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.length).toBe(1);
      expect(result.violations[0].symbol).toBe('canonicalize');
      expect(toPosix(result.violations[0].violatingFile)).toBe('packages/core/src/events.ts');
      expect(toPosix(result.violations[0].canonicalFile)).toBe('packages/core/src/canonical-value.ts');
      expect(result.violations[0].line).toBe(2);
    });
  });

  describe('Требование 2: Поведенческие проверки через каждого потребителя', () => {
    describe('Потребитель 1: Журнал аудита (audit-trail -> fieldPresenceEquals)', () => {
      it('два значения с одинаковыми ключами в разном порядке считаются равными (верхний уровень)', () => {
        const valA = { b: 1, a: 2 };
        const valB = { a: 2, b: 1 };
        expect(fieldPresenceEquals(fieldValue(valA), fieldValue(valB))).toBe(true);

        const valMultiA = { z: 'end', a: 'start', m: 50, c: true };
        const valMultiB = { a: 'start', c: true, m: 50, z: 'end' };
        expect(fieldPresenceEquals(fieldValue(valMultiA), fieldValue(valMultiB))).toBe(true);
      });

      it('два значения с одинаковыми ключами во вложенных объектах в разном порядке считаются равными', () => {
        const valA = { meta: { b: 2, a: 1 }, title: 'test' };
        const valB = { title: 'test', meta: { a: 1, b: 2 } };
        expect(fieldPresenceEquals(fieldValue(valA), fieldValue(valB))).toBe(true);

        const deepA = {
          level1: {
            level2: {
              z: 9,
              y: 8,
              x: 7,
            },
            flag: true,
          },
        };
        const deepB = {
          level1: {
            flag: true,
            level2: {
              x: 7,
              z: 9,
              y: 8,
            },
          },
        };
        expect(fieldPresenceEquals(fieldValue(deepA), fieldValue(deepB))).toBe(true);
      });

      it('объекты внутри массива с одинаковыми ключами в разном порядке считаются равными', () => {
        const arrObjA = [{ b: 2, a: 1 }];
        const arrObjB = [{ a: 1, b: 2 }];
        expect(fieldPresenceEquals(fieldValue(arrObjA), fieldValue(arrObjB))).toBe(true);

        const nestedInArrA = {
          items: [
            { id: 1, details: { secondary: 's', primary: 'p' } },
            { id: 2, details: { secondary: '2s', primary: '2p' } },
          ],
        };
        const nestedInArrB = {
          items: [
            { details: { primary: 'p', secondary: 's' }, id: 1 },
            { id: 2, details: { primary: '2p', secondary: '2s' } },
          ],
        };
        expect(fieldPresenceEquals(fieldValue(nestedInArrA), fieldValue(nestedInArrB))).toBe(true);
      });

      it('значения, отличающиеся порядком элементов массива, считаются РАЗНЫМИ', () => {
        // Плоские массивы
        expect(fieldPresenceEquals(fieldValue([1, 2]), fieldValue([2, 1]))).toBe(false);
        expect(fieldPresenceEquals(fieldValue(['alpha', 'beta']), fieldValue(['beta', 'alpha']))).toBe(false);

        // Массивы объектов: порядок элементов массива имеет значение
        const arrA = [{ a: 1 }, { b: 2 }];
        const arrB = [{ b: 2 }, { a: 1 }];
        expect(fieldPresenceEquals(fieldValue(arrA), fieldValue(arrB))).toBe(false);

        // Массив внутри объекта
        const objArrA = { tags: [1, 2, 3] };
        const objArrB = { tags: [1, 3, 2] };
        expect(fieldPresenceEquals(fieldValue(objArrA), fieldValue(objArrB))).toBe(false);

        // Вложенные массивы (матрицы)
        const matrixA = [[1, 2], [3, 4]];
        const matrixB = [[2, 1], [3, 4]];
        const matrixC = [[3, 4], [1, 2]];
        expect(fieldPresenceEquals(fieldValue(matrixA), fieldValue(matrixB))).toBe(false);
        expect(fieldPresenceEquals(fieldValue(matrixA), fieldValue(matrixC))).toBe(false);
      });
    });

    describe('Потребитель 2: События (events -> contentFingerprint)', () => {
      it('отпечаток (канонический текст) события не зависит от порядка ключей данных верхнего уровня', () => {
        const dataA = { b: 2, a: 1 };
        const dataB = { a: 1, b: 2 };
        expect(contentFingerprint(dataA)).toBe(contentFingerprint(dataB));

        const wideA = { z: 'last', a: 'first', m: 50, d: [1, 2] };
        const wideB = { a: 'first', d: [1, 2], m: 50, z: 'last' };
        expect(contentFingerprint(wideA)).toBe(contentFingerprint(wideB));
      });

      it('отпечаток события не зависит от порядка ключей во вложенных объектах', () => {
        const nestedA = {
          header: { ver: 1, code: 'OK' },
          payload: { y: 200, x: 100 },
        };
        const nestedB = {
          payload: { x: 100, y: 200 },
          header: { code: 'OK', ver: 1 },
        };
        expect(contentFingerprint(nestedA)).toBe(contentFingerprint(nestedB));

        const deepA = { a: { b: { c: { d: 4, e: 5 } } } };
        const deepB = { a: { b: { c: { e: 5, d: 4 } } } };
        expect(contentFingerprint(deepA)).toBe(contentFingerprint(deepB));
      });

      it('отпечаток события не зависит от порядка ключей объектов внутри массива', () => {
        const arrA = [{ b: 2, a: 1 }, { d: 4, c: 3 }];
        const arrB = [{ a: 1, b: 2 }, { c: 3, d: 4 }];
        expect(contentFingerprint(arrA)).toBe(contentFingerprint(arrB));

        const objWithArrA = { list: [{ k2: 'v2', k1: 'v1' }] };
        const objWithArrB = { list: [{ k1: 'v1', k2: 'v2' }] };
        expect(contentFingerprint(objWithArrA)).toBe(contentFingerprint(objWithArrB));
      });

      it('отпечаток события РАЗЛИЧАЕТСЯ при разном порядке элементов массива', () => {
        expect(contentFingerprint([1, 2])).not.toBe(contentFingerprint([2, 1]));
        expect(contentFingerprint(['x', 'y'])).not.toBe(contentFingerprint(['y', 'x']));

        const objArrA = { items: [1, 2] };
        const objArrB = { items: [2, 1] };
        expect(contentFingerprint(objArrA)).not.toBe(contentFingerprint(objArrB));

        const arrOfObjsA = [{ id: 1 }, { id: 2 }];
        const arrOfObjsB = [{ id: 2 }, { id: 1 }];
        expect(contentFingerprint(arrOfObjsA)).not.toBe(contentFingerprint(arrOfObjsB));

        const matrixA = { grid: [[1, 2], [3, 4]] };
        const matrixB = { grid: [[2, 1], [3, 4]] };
        expect(contentFingerprint(matrixA)).not.toBe(contentFingerprint(matrixB));
      });
    });
  });

  describe('Требование 2 (прямые проверки): Свойства функции canonicalize', () => {
    it('примитивы (числа, строки, булевы, null, undefined) возвращаются без изменений', () => {
      expect(canonicalize(null)).toBe(null);
      expect(canonicalize(undefined)).toBe(undefined);
      expect(canonicalize(42)).toBe(42);
      expect(canonicalize('hello')).toBe('hello');
      expect(canonicalize(true)).toBe(true);
      expect(canonicalize(false)).toBe(false);
    });

    it('сортирует ключи объекта по кодовым единицам UTF-16 (обычный Array.prototype.sort())', () => {
      const obj = { b: 1, a: 2, c: 3 };
      const canon = canonicalize(obj) as Record<string, unknown>;
      expect(Object.keys(canon)).toEqual(['a', 'b', 'c']);

      // UTF-16 code units: '1' (0x31) < 'A' (0x41) < '_' (0x5F) < 'a' (0x61)
      const mixed = { a: 1, _: 2, A: 3, 1: 4 };
      const canonMixed = canonicalize(mixed) as Record<string, unknown>;
      // Note: JavaScript object numeric keys are placed first by engines, but standard keys sort as code units
      expect(JSON.stringify(canonMixed)).toBe(JSON.stringify({ 1: 4, A: 3, _: 2, a: 1 }));
    });

    it('сохраняет исходный порядок элементов массива, канонизируя их содержимое', () => {
      const arr = [{ b: 2, a: 1 }, { d: 4, c: 3 }];
      const canon = canonicalize(arr) as Array<Record<string, unknown>>;
      expect(Array.isArray(canon)).toBe(true);
      expect(canon).toHaveLength(2);
      expect(Object.keys(canon[0])).toEqual(['a', 'b']);
      expect(Object.keys(canon[1])).toEqual(['c', 'd']);
    });

    it('рекурсивно упорядочивает ключи во вложенных объектах любой глубины', () => {
      const deep = {
        z: {
          b: 2,
          a: {
            d: 4,
            c: 3,
          },
        },
      };
      const canon = canonicalize(deep) as Record<string, unknown>;
      expect(JSON.stringify(canon)).toBe('{"z":{"a":{"c":3,"d":4},"b":2}}');
    });
  });
});
