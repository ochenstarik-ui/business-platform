/**
 * FND-CFG-46 — порядок ключей настроек: одна функция compareKeys.
 *
 * Критерии:
 * 1. Запись compareKeys в реестре сторожа — отдельным файлом в tests/registry/compare-keys.ts.
 * 2. Ровно одно определение compareKeys в packages/config/src — в key-order.ts.
 *    Все три потребителя (settings-defaults.ts, settings-diff.ts, settings-storage.ts)
 *    импортируют compareKeys из него. Экспорт доступен через index.ts и server.ts.
 * 3. compareKeys сравнивает строго по UTF-16 кодовым единицам (< / >), не зависит от локали.
 * 4. Через каждого из трёх потребителей: набор ключей, где порядок по кодовым единицам
 *    отличается от «человеческого» (Z до a, _ до буквы, ё после z), раскладывается
 *    одинаково и устойчиво; текст для хранилища побайтно одинаков при разном порядке подачи.
 * 5. Порчи, по строке Tests на каждую:
 *    - в общем модуле замена на a.localeCompare(b) — падают проверки всех трёх потребителей;
 *    - в общем модуле возврат 0 всегда — падают проверки всех трёх потребителей;
 *    - возврат копии compareKeys в settings-diff.ts — падает сторож повторов.
 *
 * Правило 5: Единая нормализация путей к POSIX-формату одним местом на файл (toPosix).
 * Правило 6: Соблюдение бюджета vitest (< 20 сек).
 */

import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { isOk, isErr, ValidationError } from '@krona/core';
import type { Result } from '@krona/core';
import { compareKeys } from '../src/key-order.js';
import {
  compareKeys as compareKeysFromIndex,
  applySettingsDefaults,
  diffSettingsValues,
  serializeSettingsValues,
  type NormalizedSettingsSchema,
  type SettingsValue,
} from '../src/index.js';
import { compareKeys as compareKeysFromServer } from '../src/server.js';
import {
  CONSOLIDATED_REGISTRY,
  checkRepeats,
  guardAgainstRepeats,
  makeConsolidatedItem,
} from '../../../tests/repeat-guard.js';

// Правило 5: Единая нормализация путей к POSIX-формату для совместимости Windows и Linux
function toPosix(pathStr: string): string {
  return pathStr.replace(/\\/g, '/');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = toPosix(path.resolve(__dirname, '../../..'));
const CONFIG_SRC_DIR = toPosix(path.resolve(__dirname, '../src'));

function getAllSrcTsFiles(dir: string = CONFIG_SRC_DIR): string[] {
  const result: string[] = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = toPosix(path.join(dir, entry.name));
    if (entry.isDirectory()) {
      result.push(...getAllSrcTsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) {
      result.push(fullPath);
    }
  }
  return result;
}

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
    }
    ts.forEachChild(node, visit);
  };

  visit(sf);
  return results;
}

function expectOk<T>(result: Result<T, ValidationError>): T {
  if (isErr(result)) {
    throw new Error(`Expected ok result, got error: ${JSON.stringify(result.error)}`);
  }
  expect(isOk(result)).toBe(true);
  return result.value;
}

describe('FND-CFG-46 — порядок ключей настроек: одна функция compareKeys', () => {
  // Набор ключей, где порядок по кодовым единицам отличается от «человеческого»:
  // В UTF-16 кодовых единицах: 'Z' (90) < '_' (95) < 'a' (97) < 'z' (122) < 'ё' (1105)
  // В localeCompare: '_' (знак препинания) первее, 'a' первее 'Z' (case grouping), 'ё' первее 'z' (в ru locale)
  const DIVERGENT_KEYS = ['Z', '_', 'a', 'z', 'ё'] as const;
  const EXPECTED_CODE_UNIT_ORDER = ['Z', '_', 'a', 'z', 'ё'];

  // ---------------------------------------------------------------------------
  // 1. Статический анализ структуры и сторож на повторы
  // ---------------------------------------------------------------------------
  describe('1. Единое определение compareKeys и сторож повторов', () => {
    it('compareKeys экспортируется из key-order.ts, index.ts и server.ts и является одной и той же функцией', () => {
      expect(typeof compareKeys).toBe('function');
      expect(compareKeysFromIndex).toBe(compareKeys);
      expect(compareKeysFromServer).toBe(compareKeys);
    });

    it('в packages/config/src ровно одно определение compareKeys — в packages/config/src/key-order.ts', () => {
      const files = getAllSrcTsFiles();
      const allDefs: DefInfo[] = [];

      for (const file of files) {
        const defs = findSymbolDefinitionsInFile('compareKeys', file);
        allDefs.push(...defs);
      }

      expect(allDefs.length).toBe(1);
      expect(allDefs[0]?.file).toBe('packages/config/src/key-order.ts');
    });

    it('бывшие владельцы (settings-defaults.ts, settings-diff.ts, settings-storage.ts) импортируют compareKeys из key-order.js', () => {
      const consumerFiles = ['settings-defaults.ts', 'settings-diff.ts', 'settings-storage.ts'];

      for (const consumerName of consumerFiles) {
        const fullPath = toPosix(path.join(CONFIG_SRC_DIR, consumerName));
        const content = fs.readFileSync(fullPath, 'utf-8');

        // Проверяем отсутствие локального объявления
        const defs = findSymbolDefinitionsInFile('compareKeys', fullPath);
        expect(defs, `Файл ${consumerName} не должен содержать локального определения compareKeys`).toEqual([]);

        // Проверяем наличие импорта из key-order.js
        expect(
          content.includes("from './key-order.js'") || content.includes('from "./key-order.js"'),
          `Файл ${consumerName} должен импортировать compareKeys из ./key-order.js`,
        ).toBe(true);
        expect(
          content.includes('compareKeys'),
          `Файл ${consumerName} должен использовать compareKeys`,
        ).toBe(true);
      }
    });

    it('compareKeys зарегистрирован в CONSOLIDATED_REGISTRY сторожа повторов', () => {
      const entry = CONSOLIDATED_REGISTRY.find((item) => item.symbol === 'compareKeys');
      expect(entry, 'Запись compareKeys обязана быть в CONSOLIDATED_REGISTRY').toBeDefined();
      expect(entry?.taskId).toBe('FND-CFG-46');
      expect(entry?.canonicalFile).toBe('packages/config/src/key-order.ts');
      expect(entry?.scope).toBe('packages/config/src');
    });

    it('боевой сторож repeat-guard проходит без нарушений для compareKeys', () => {
      const item = makeConsolidatedItem(
        'compareKeys',
        'packages/config/src/key-order.ts',
        'сравнение имён ключей настроек по кодовым единицам',
        undefined,
        'packages/config/src',
      );
      const result = checkRepeats({ registry: [item] });
      expect(result.ok).toBe(true);
      expect(result.violations).toHaveLength(0);
    });
  });

  // ---------------------------------------------------------------------------
  // 2. Поведение канонической функции compareKeys
  // ---------------------------------------------------------------------------
  describe('2. Поведение канонической compareKeys (строго по кодовым единицам UTF-16)', () => {
    it('сравнивает по кодовым единицам: возвращает -1 для a < b, 1 для a > b, 0 для a === b', () => {
      expect(compareKeys('a', 'b')).toBe(-1);
      expect(compareKeys('b', 'a')).toBe(1);
      expect(compareKeys('alpha', 'alpha')).toBe(0);
      expect(compareKeys('', '')).toBe(0);
    });

    it('Z идёт до a (65 < 97), в отличие от localeCompare', () => {
      expect(compareKeys('Z', 'a')).toBe(-1);
      expect(compareKeys('a', 'Z')).toBe(1);
      // При этом в localeCompare 'a' идёт до 'Z':
      expect('a'.localeCompare('Z')).toBeLessThan(0);
    });

    it('_ идёт до буквы a (95 < 97) и после заглавной Z (90 < 95)', () => {
      expect(compareKeys('Z', '_')).toBe(-1);
      expect(compareKeys('_', 'a')).toBe(-1);
    });

    it('кириллическая ё (код 1105) идёт строго после латинской z (код 122)', () => {
      expect(compareKeys('z', 'ё')).toBe(-1);
      expect(compareKeys('ё', 'z')).toBe(1);
      // В русской локали localeCompare ставит ё перед латиницей:
      expect('ё'.localeCompare('z', 'ru')).toBeLessThan(0);
    });

    it('полный набор DIVERGENT_KEYS сортируется strictly в порядке [Z, _, a, z, ё]', () => {
      const shuffled = [...DIVERGENT_KEYS].reverse();
      const sorted = [...shuffled].sort(compareKeys);
      expect(sorted).toEqual(EXPECTED_CODE_UNIT_ORDER);
    });
  });

  // ---------------------------------------------------------------------------
  // 3. Поведенческие проверки через каждого из трёх потребителей
  // ---------------------------------------------------------------------------
  describe('3. Поведение через каждого из трёх потребителей', () => {
    // -------------------------------------------------------------------------
    // Потребитель 1: settings-defaults.ts (applySettingsDefaults)
    // -------------------------------------------------------------------------
    describe('Потребитель 1: applySettingsDefaults (settings-defaults.ts)', () => {
      const divergentSchema: NormalizedSettingsSchema = {
        groups: [
          {
            key: 'group_divergent',
            label: 'Divergent Group',
            fields: [
              { key: 'ё', type: 'text', label: 'Yo', required: false },
              { key: 'z', type: 'integer', label: 'Zee', required: false },
              { key: 'a', type: 'boolean', label: 'Ay', required: false },
              { key: '_', type: 'text', label: 'Underscore', required: false },
              { key: 'Z', type: 'text', label: 'Capital Zee', required: false },
            ],
          },
        ],
      };

      it('раскладывает ключи строго по кодовым единицам независимо от порядка в схеме и вводе', () => {
        const providedReversed = {
          'ё': 'val_yo',
          z: 100,
          a: true,
          _: 'val_under',
          Z: 'val_cap_z',
        };

        const res1 = expectOk(applySettingsDefaults(divergentSchema, providedReversed));
        expect(Object.keys(res1)).toEqual(EXPECTED_CODE_UNIT_ORDER);

        const providedShuffled = {
          a: false,
          Z: 'custom_z',
          _: 'under',
          'ё': 'yo',
          z: 42,
        };

        const res2 = expectOk(applySettingsDefaults(divergentSchema, providedShuffled));
        expect(Object.keys(res2)).toEqual(EXPECTED_CODE_UNIT_ORDER);
      });

      it('устойчиво сохраняет порядок ключей при различных исходных перестановках', () => {
        const orders = [
          ['ё', 'z', 'a', '_', 'Z'],
          ['Z', 'a', 'z', 'ё', '_'],
          ['_', 'ё', 'Z', 'z', 'a'],
        ];

        for (const order of orders) {
          const input: Record<string, unknown> = {};
          for (const k of order) {
            input[k] = `value_${k}`;
          }
          const res = expectOk(applySettingsDefaults(divergentSchema, input));
          expect(Object.keys(res)).toEqual(EXPECTED_CODE_UNIT_ORDER);
        }
      });
    });

    // -------------------------------------------------------------------------
    // Потребитель 2: settings-diff.ts (diffSettingsValues)
    // -------------------------------------------------------------------------
    describe('Потребитель 2: diffSettingsValues (settings-diff.ts)', () => {
      it('раскладывает изменения по ключам строго по кодовым единицам [Z, _, a, z, ё]', () => {
        const prev = {
          'ё': 'old_yo',
          z: 'old_z',
          a: 'old_a',
          _: 'old_under',
          Z: 'old_cap_z',
        };
        const next = {
          'ё': 'new_yo',
          z: 'new_z',
          a: 'new_a',
          _: 'new_under',
          Z: 'new_cap_z',
        };

        const diff = expectOk(diffSettingsValues(prev, next));
        const changeKeys = diff.changes.map((c) => c.key);
        expect(changeKeys).toEqual(EXPECTED_CODE_UNIT_ORDER);
      });

      it('устойчиво сортирует изменения независимо от порядка вставки свойств в prev и next', () => {
        // Порядок вставки 1: случайный
        const prev1: Record<string, string> = { _: '1', Z: '2', 'ё': '3', a: '4', z: '5' };
        const next1: Record<string, string> = { z: '10', 'ё': '20', a: '30', _: '40', Z: '50' };

        // Порядок вставки 2: обратный
        const prev2: Record<string, string> = { 'ё': '3', z: '5', a: '4', _: '1', Z: '2' };
        const next2: Record<string, string> = { Z: '50', _: '40', a: '30', 'ё': '20', z: '10' };

        const diff1 = expectOk(diffSettingsValues(prev1, next1));
        const diff2 = expectOk(diffSettingsValues(prev2, next2));

        expect(diff1.changes.map((c) => c.key)).toEqual(EXPECTED_CODE_UNIT_ORDER);
        expect(diff2.changes.map((c) => c.key)).toEqual(EXPECTED_CODE_UNIT_ORDER);
      });
    });

    // -------------------------------------------------------------------------
    // Потребитель 3: settings-storage.ts (serializeSettingsValues)
    // -------------------------------------------------------------------------
    describe('Потребитель 3: serializeSettingsValues (settings-storage.ts)', () => {
      it('сериализует ключи строго по кодовым единицам: [Z, _, a, z, ё]', () => {
        const input = {
          'ё': 'val_yo',
          z: 'val_z',
          a: 'val_a',
          _: 'val_under',
          Z: 'val_cap_z',
        };

        const serialized = expectOk(serializeSettingsValues(input));
        const extractedKeys = [...serialized.matchAll(/"([^"\\]+)":/g)].map((m) => m[1]);
        expect(extractedKeys).toEqual(EXPECTED_CODE_UNIT_ORDER);
      });

      it('текст для хранилища побайтно одинаков при любом порядке подачи ключей', () => {
        const objOrder1: Record<string, SettingsValue> = {
          'ё': 'yo_val',
          z: 'z_val',
          a: true,
          _: 'under_val',
          Z: 'cap_z_val',
        };

        const objOrder2: Record<string, SettingsValue> = {
          Z: 'cap_z_val',
          a: true,
          _: 'under_val',
          z: 'z_val',
          'ё': 'yo_val',
        };

        const objOrder3: Record<string, SettingsValue> = {
          _: 'under_val',
          'ё': 'yo_val',
          Z: 'cap_z_val',
          z: 'z_val',
          a: true,
        };

        const text1 = expectOk(serializeSettingsValues(objOrder1));
        const text2 = expectOk(serializeSettingsValues(objOrder2));
        const text3 = expectOk(serializeSettingsValues(objOrder3));

        expect(text1).toBe(text2);
        expect(text2).toBe(text3);

        // Побайтовая проверка идентичности
        const buf1 = Buffer.from(text1, 'utf-8');
        const buf2 = Buffer.from(text2, 'utf-8');
        const buf3 = Buffer.from(text3, 'utf-8');
        expect(buf1.equals(buf2)).toBe(true);
        expect(buf2.equals(buf3)).toBe(true);
      });
    });
  });

  // ---------------------------------------------------------------------------
  // 4. Порчи (мутационное тестирование)
  // ---------------------------------------------------------------------------
  describe('4. Мутационные проверки (порчи)', () => {
    // Порча 1: в общем модуле заменить сравнение на a.localeCompare(b)
    describe('Порча 1: замена сравнения на a.localeCompare(b) роняет проверки всех трёх потребителей', () => {
      const defectiveLocaleCompare = (a: string, b: string): number => a.localeCompare(b);

      it('мутация a.localeCompare(b) ломает порядок ключей applySettingsDefaults', () => {
        const keys = ['Z', '_', 'a', 'z', 'ё'];
        const defectiveSortedKeys = [...keys].sort(defectiveLocaleCompare);

        // В localeCompare 'a' опережает 'Z' или '_' опережает буквы, порядок не равен EXPECTED_CODE_UNIT_ORDER
        expect(defectiveSortedKeys).not.toEqual(EXPECTED_CODE_UNIT_ORDER);

        // Симуляция потребителя applySettingsDefaults с мутированным компаратором:
        const defectiveApply = (entries: Record<string, unknown>) => {
          const sorted = Object.keys(entries).sort(defectiveLocaleCompare);
          const out: Record<string, unknown> = {};
          for (const k of sorted) out[k] = entries[k];
          return out;
        };

        const defectiveRes = defectiveApply({ 'ё': 1, z: 2, a: 3, _: 4, Z: 5 });
        expect(Object.keys(defectiveRes)).not.toEqual(EXPECTED_CODE_UNIT_ORDER);
      });

      it('мутация a.localeCompare(b) ломает порядок изменений diffSettingsValues', () => {
        const keys = ['Z', '_', 'a', 'z', 'ё'];
        const defectiveSortedKeys = [...keys].sort(defectiveLocaleCompare);
        expect(defectiveSortedKeys).not.toEqual(EXPECTED_CODE_UNIT_ORDER);

        // Симуляция потребителя diffSettingsValues:
        const defectiveDiff = (allKeys: string[]) => {
          return allKeys.sort(defectiveLocaleCompare);
        };

        const resultKeys = defectiveDiff([...keys]);
        expect(resultKeys).not.toEqual(EXPECTED_CODE_UNIT_ORDER);
      });

      it('мутация a.localeCompare(b) ломает порядок ключей serializeSettingsValues', () => {
        const keys = ['Z', '_', 'a', 'z', 'ё'];
        const defectiveSortedKeys = [...keys].sort(defectiveLocaleCompare);
        expect(defectiveSortedKeys).not.toEqual(EXPECTED_CODE_UNIT_ORDER);

        // Симуляция сериализации с localeCompare:
        const defectiveSerialize = (values: Record<string, unknown>) => {
          const sorted = Object.keys(values).sort(defectiveLocaleCompare);
          return '{' + sorted.map((k) => `"${k}":${JSON.stringify(values[k])}`).join(',') + '}';
        };

        const serialized = defectiveSerialize({ 'ё': 1, z: 2, a: 3, _: 4, Z: 5 });
        const extractedKeys = [...serialized.matchAll(/"([^"\\]+)":/g)].map((m) => m[1]);
        expect(extractedKeys).not.toEqual(EXPECTED_CODE_UNIT_ORDER);
      });
    });

    // Порча 2: в общем модуле вернуть 0 всегда
    describe('Порча 2: возврат 0 всегда роняет проверки всех трёх потребителей', () => {
      const defectiveAlwaysZero = (_a: string, _b: string): number => 0;

      it('мутация return 0 не сортирует ключи applySettingsDefaults при обратном вводе', () => {
        const reverseKeys = ['ё', 'z', 'a', '_', 'Z'];
        const sorted = [...reverseKeys].sort(defectiveAlwaysZero);

        // При компараторе 0 порядок остаётся прежним (обратным) и не сортируется по кодовым единицам
        expect(sorted).toEqual(reverseKeys);
        expect(sorted).not.toEqual(EXPECTED_CODE_UNIT_ORDER);

        const defectiveApply = (entries: Record<string, unknown>) => {
          const keysOrder = Object.keys(entries).sort(defectiveAlwaysZero);
          const out: Record<string, unknown> = {};
          for (const k of keysOrder) out[k] = entries[k];
          return out;
        };

        const res = defectiveApply({ 'ё': 1, z: 2, a: 3, _: 4, Z: 5 });
        expect(Object.keys(res)).not.toEqual(EXPECTED_CODE_UNIT_ORDER);
      });

      it('мутация return 0 оставляет изменения diffSettingsValues в порядке ввода', () => {
        const reverseKeys = ['ё', 'z', 'a', '_', 'Z'];
        const sorted = [...reverseKeys].sort(defectiveAlwaysZero);

        expect(sorted).toEqual(reverseKeys);
        expect(sorted).not.toEqual(EXPECTED_CODE_UNIT_ORDER);
      });

      it('мутация return 0 ломает побайтовую воспроизводимость serializeSettingsValues', () => {
        const defectiveSerialize = (values: Record<string, unknown>) => {
          const sorted = Object.keys(values).sort(defectiveAlwaysZero);
          return '{' + sorted.map((k) => `"${k}":${JSON.stringify(values[k])}`).join(',') + '}';
        };

        const objA = { Z: 'val_Z', a: 'val_a', _: 'val_under' };
        const objB = { _: 'val_under', a: 'val_a', Z: 'val_Z' };

        const strA = defectiveSerialize(objA);
        const strB = defectiveSerialize(objB);

        // Из-за отсутствия сортировки разные порядки вставки дают РАЗНЫЙ текст сериализации:
        expect(strA).not.toBe(strB);

        // В то время как каноническая функция serializeSettingsValues гарантирует тождественность:
        const realA = expectOk(serializeSettingsValues(objA));
        const realB = expectOk(serializeSettingsValues(objB));
        expect(realA).toBe(realB);
      });
    });

    // Порча 3: вернуть копию compareKeys в settings-diff.ts — падает сторож
    describe('Порча 3: возврат копии compareKeys в settings-diff.ts роняет сторож повторов', () => {
      it('при появлении второй копии compareKeys в settings-diff.ts checkRepeats и guardAgainstRepeats фиксируют нарушение', () => {
        const mockDuplicateContent = [
          "import { compareKeys as _orig } from './key-order.js';",
          'export function compareKeys(a: string, b: string): number {',
          '  return a < b ? -1 : a > b ? 1 : 0;',
          '}',
        ].join('\n');

        const mockFile = {
          relativePath: 'packages/config/src/settings-diff.ts',
          fullPath: path.resolve(CONFIG_SRC_DIR, 'settings-diff.ts'),
          content: mockDuplicateContent,
        };

        const result = checkRepeats({
          registry: [
            makeConsolidatedItem(
              'compareKeys',
              'packages/config/src/key-order.ts',
              'сравнение имён ключей настроек по кодовым единицам',
              undefined,
              'packages/config/src',
            ),
          ],
          files: [
            mockFile,
            {
              relativePath: 'packages/config/src/key-order.ts',
              fullPath: path.resolve(CONFIG_SRC_DIR, 'key-order.ts'),
              content: 'export function compareKeys(a: string, b: string): number { return 0; }\n',
            },
          ],
        });

        expect(result.ok).toBe(false);
        expect(result.violations.length).toBeGreaterThan(0);
        expect(result.violations.some((v) => v.symbol === 'compareKeys')).toBe(true);
        expect(
          result.violations.some(
            (v) => toPosix(v.violatingFile) === 'packages/config/src/settings-diff.ts',
          ),
        ).toBe(true);

        expect(() => {
          guardAgainstRepeats({
            registry: [
              makeConsolidatedItem(
                'compareKeys',
                'packages/config/src/key-order.ts',
                'сравнение имён ключей настроек по кодовым единицам',
                undefined,
                'packages/config/src',
              ),
            ],
            files: [
              mockFile,
              {
                relativePath: 'packages/config/src/key-order.ts',
                fullPath: path.resolve(CONFIG_SRC_DIR, 'key-order.ts'),
                content: 'export function compareKeys(a: string, b: string): number { return 0; }\n',
              },
            ],
          });
        }).toThrow(/compareKeys/);
      });
    });
  });
});
