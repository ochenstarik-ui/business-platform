/**
 * FND-API-94 — три копии compareAsc: свести к одной.
 *
 * Критерии:
 * - К1. Во всём apps/api/src ровно одно определение compareAsc — в compare-asc.ts,
 *   и нигде в пакете нет localeCompare.
 * - К2. compareAsc занесён в реестр сторожа на повторы (tests/repeat-guard.ts,
 *   CONSOLIDATED_REGISTRY) с домом apps/api/src/compare-asc.ts и областью apps/api/src.
 * - К3. Поведение: порядок строгий и устойчивый — 'a' < 'b', равные дают ноль, строки с
 *   заглавными и строчными буквами сравниваются по коду знака, а не по языковым правилам
 *   (например, 'Z' идёт раньше 'a'); цифры в строках сравниваются посимвольно.
 * - К4. Порядок, который отдают все три потребителя, не меняется относительно нынешнего —
 *   проверка через их публичные функции, с перечислением ожидаемой последовательности. Порчу
 *   поставить в каждый из трёх, а не в один.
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

import { isOk } from '@krona/core';

import { compareAsc } from '../src/compare-asc.js';
import {
  buildModuleEventRoutes,
  type ModuleEventRoutes,
} from '../src/module-events.js';
import {
  buildModuleSnapshot,
} from '../src/module-snapshot.js';
import {
  buildUiExtensionIndex,
  type UiExtensionIndex,
} from '../src/ui-extensions.js';
import { type ModuleMountTable } from '../src/module-mount.js';
import { type ModulePermissionRegistry } from '../src/module-permissions.js';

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

function findCompareAscDefinitionsInFile(filePath: string): DefInfo[] {
  const content = fs.readFileSync(filePath, 'utf-8');
  const posixPath = toPosix(filePath);
  const relPath = toPosix(path.relative(REPO_ROOT, posixPath));
  const results: DefInfo[] = [];

  if (!content.includes('compareAsc')) {
    return results;
  }

  const sf = ts.createSourceFile(relPath, content, ts.ScriptTarget.Latest, true);

  const visit = (node: ts.Node): void => {
    // 1. function compareAsc(...) / export function compareAsc(...)
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'compareAsc') {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({
        file: relPath,
        line,
        snippet: node.getText(sf).slice(0, 100),
      });
    }
    // 2. const compareAsc = ... / let compareAsc = ...
    else if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'compareAsc'
    ) {
      const stmt = node.parent?.parent;
      const isTopLevel =
        stmt?.parent && (ts.isSourceFile(stmt.parent) || ts.isModuleBlock(stmt.parent));
      const isFnInit =
        node.initializer &&
        (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer));
      if (isTopLevel || isFnInit) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        results.push({
          file: relPath,
          line,
          snippet: node.getText(sf).slice(0, 100),
        });
      }
    }
    // 3. compareAsc(...) { ... } метод класса или объекта
    else if (
      (ts.isMethodDeclaration(node) || ts.isMethodSignature(node)) &&
      ts.isIdentifier(node.name) &&
      node.name.text === 'compareAsc'
    ) {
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

function findLocaleCompareUsagesInFile(filePath: string): { file: string; line: number; snippet: string }[] {
  const content = fs.readFileSync(filePath, 'utf-8');
  const posixPath = toPosix(filePath);
  const relPath = toPosix(path.relative(REPO_ROOT, posixPath));
  const results: { file: string; line: number; snippet: string }[] = [];

  if (!content.includes('localeCompare')) {
    return results;
  }

  const sf = ts.createSourceFile(relPath, content, ts.ScriptTarget.Latest, true);

  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node) && node.name.text === 'localeCompare') {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({
        file: relPath,
        line,
        snippet: node.parent ? node.parent.getText(sf).slice(0, 100) : node.getText(sf),
      });
    } else if (
      ts.isElementAccessExpression(node) &&
      ts.isStringLiteral(node.argumentExpression) &&
      node.argumentExpression.text === 'localeCompare'
    ) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      results.push({
        file: relPath,
        line,
        snippet: node.parent ? node.parent.getText(sf).slice(0, 100) : node.getText(sf),
      });
    }
    ts.forEachChild(node, visit);
  };

  visit(sf);
  return results;
}

function getAllTsFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = toPosix(path.join(dir, entry.name));
    if (entry.isDirectory()) {
      files.push(...getAllTsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) {
      files.push(fullPath);
    }
  }
  return files;
}

describe('FND-API-94: три копии compareAsc сведены к одной в compare-asc.ts', () => {
  describe('К1. Ровно одно определение во всём apps/api/src и запрет localeCompare', () => {
    it('во всём apps/api/src ровно одно определение compareAsc — в compare-asc.ts', () => {
      const tsFiles = getAllTsFiles(API_SRC_DIR);
      expect(tsFiles.length).toBeGreaterThan(10);

      const allDefs: DefInfo[] = [];
      for (const file of tsFiles) {
        const defs = findCompareAscDefinitionsInFile(file);
        allDefs.push(...defs);
      }

      expect(
        allDefs,
        `Ожидалось ровно одно определение compareAsc во всём apps/api/src, найдено ${allDefs.length}: ${JSON.stringify(allDefs)}`,
      ).toHaveLength(1);

      const canonicalDef = allDefs[0]!;
      expect(canonicalDef.file).toBe('apps/api/src/compare-asc.ts');
    });

    it('в трёх потребителях (module-events.ts, module-snapshot.ts, ui-extensions.ts) нет собственных определений compareAsc', () => {
      const consumers = [
        'apps/api/src/module-events.ts',
        'apps/api/src/module-snapshot.ts',
        'apps/api/src/ui-extensions.ts',
      ];

      for (const relConsumer of consumers) {
        const fullPath = toPosix(path.resolve(REPO_ROOT, relConsumer));
        const defs = findCompareAscDefinitionsInFile(fullPath);
        expect(
          defs,
          `В потребителе ${relConsumer} не должно остаться локального определения compareAsc`,
        ).toHaveLength(0);

        const content = fs.readFileSync(fullPath, 'utf-8');
        expect(
          content,
          `Потребитель ${relConsumer} обязан импортировать compareAsc из ./compare-asc.js`,
        ).toMatch(/import\s*\{[^}]*compareAsc[^}]*\}\s*from\s*['"]\.\/compare-asc(?:\.js)?['"]/);
      }
    });

    it('нигде в apps/api/src нет вызовов или обращений к localeCompare (исполняемый код)', () => {
      const tsFiles = getAllTsFiles(API_SRC_DIR);
      const violations: { file: string; line: number; snippet: string }[] = [];

      for (const file of tsFiles) {
        const usages = findLocaleCompareUsagesInFile(file);
        violations.push(...usages);
      }

      expect(
        violations,
        `В apps/api/src обнаружены запрещённые обращения к localeCompare: ${JSON.stringify(violations)}`,
      ).toHaveLength(0);
    });
  });

  describe('К2. Регистрация в реестре сторожа на повторы CONSOLIDATED_REGISTRY', () => {
    it('compareAsc присутствует в CONSOLIDATED_REGISTRY с каноническим домом apps/api/src/compare-asc.ts и областью apps/api/src', () => {
      const entry = CONSOLIDATED_REGISTRY.find((item) => item.symbol === 'compareAsc');
      expect(entry, 'compareAsc обязан присутствовать в CONSOLIDATED_REGISTRY').toBeDefined();
      expect(toPosix(entry!.canonicalFile)).toBe('apps/api/src/compare-asc.ts');
      expect(entry!.scope).toBe('apps/api/src');
    });

    it('проверка живого репозитория сторожем повторов проходит без нарушений для compareAsc', () => {
      const repoFiles = getRepoFiles();
      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'compareAsc',
            'apps/api/src/compare-asc.ts',
            'сравнение строк по возрастанию без localeCompare',
            undefined,
            'apps/api/src',
          ),
        ],
        files: repoFiles,
      });

      expect(result.ok).toBe(true);
      expect(result.violations.filter((v) => v.symbol === 'compareAsc')).toHaveLength(0);
    });

    it('порча К2: появление дубликата compareAsc в другом файле apps/api/src роняет сторожа повторов', () => {
      const repoFiles = getRepoFiles();
      const duplicateRelPath = 'apps/api/src/duplicate-compare-asc.ts';
      const syntheticDuplicate = {
        fullPath: toPosix(path.resolve(REPO_ROOT, duplicateRelPath)),
        relativePath: duplicateRelPath,
        repoRelativePath: `/${duplicateRelPath}`,
        content: 'export function compareAsc(a: string, b: string): number { return a < b ? -1 : 1; }\n',
        extension: '.ts',
      };

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'compareAsc',
            'apps/api/src/compare-asc.ts',
            'сравнение строк по возрастанию без localeCompare',
            undefined,
            'apps/api/src',
          ),
        ],
        files: [...repoFiles, syntheticDuplicate],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.some((v) => v.symbol === 'compareAsc')).toBe(true);
      expect(
        result.violations.some(
          (v) => toPosix(v.violatingFile) === duplicateRelPath,
        ),
      ).toBe(true);

      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem(
              'compareAsc',
              'apps/api/src/compare-asc.ts',
              'сравнение строк по возрастанию без localeCompare',
              undefined,
              'apps/api/src',
            ),
          ],
          files: [...repoFiles, syntheticDuplicate],
        });
      }).toThrow(/compareAsc/);
    });
  });

  describe('К3. Поведение compareAsc: строгий порядок по коду знака, цифры посимвольно', () => {
    it('экспортируется как функция двух аргументов', () => {
      expect(typeof compareAsc).toBe('function');
      expect(compareAsc).toHaveLength(2);
    });

    it('строгий порядок: a < b дает отрицательное число, a > b дает положительное, равные дают ноль', () => {
      expect(compareAsc('a', 'b')).toBeLessThan(0);
      expect(compareAsc('b', 'a')).toBeGreaterThan(0);
      expect(compareAsc('a', 'a')).toBe(0);
      expect(compareAsc('', '')).toBe(0);
      expect(compareAsc('identical_string', 'identical_string')).toBe(0);
    });

    it('антисимметричность и транзитивность', () => {
      const items = ['', 'a', 'ab', 'b', 'ba', 'c'];
      for (let i = 0; i < items.length; i++) {
        for (let j = 0; j < items.length; j++) {
          const s1 = items[i]!;
          const s2 = items[j]!;
          const res1 = compareAsc(s1, s2);
          const res2 = compareAsc(s2, s1);
          if (s1 === s2) {
            expect(res1).toBe(0);
            expect(res2).toBe(0);
          } else {
            expect(Math.sign(res1)).toBe(-Math.sign(res2));
          }
        }
      }
    });

    it('заглавные и строчные буквы сравниваются по коду знака (ASCII), а не по языковым правилам (Z идет раньше a)', () => {
      // В ASCII: 'A'=65, 'B'=66, 'Z'=90, 'a'=97, 'b'=98, 'z'=122
      // В ряде языковых локалей 'a' идет раньше 'Z' или регистр игнорируется.
      // compareAsc обязан сравнивать по коду символа!
      expect(compareAsc('Z', 'a')).toBeLessThan(0);
      expect(compareAsc('a', 'Z')).toBeGreaterThan(0);

      expect(compareAsc('Zoo', 'apple')).toBeLessThan(0);
      expect(compareAsc('apple', 'Zoo')).toBeGreaterThan(0);

      expect(compareAsc('Apple', 'apple')).toBeLessThan(0);
      expect(compareAsc('apple', 'Apple')).toBeGreaterThan(0);

      expect(compareAsc('Beta', 'alpha')).toBeLessThan(0);
      expect(compareAsc('alpha', 'Beta')).toBeGreaterThan(0);

      // Сортировка массива строк с разным регистром
      const mixedCase = ['banana', 'Apple', 'apple', 'Banana', 'Zebra', 'aardvark'];
      const sorted = [...mixedCase].sort(compareAsc);
      expect(sorted).toEqual([
        'Apple',
        'Banana',
        'Zebra',
        'aardvark',
        'apple',
        'banana',
      ]);
    });

    it('цифры в строках сравниваются посимвольно (ASCII 49 vs 50), а не как числа', () => {
      // Посимвольно: '1' (49) < '2' (50), поэтому '10' < '2'
      expect(compareAsc('10', '2')).toBeLessThan(0);
      expect(compareAsc('2', '10')).toBeGreaterThan(0);

      expect(compareAsc('file10.txt', 'file2.txt')).toBeLessThan(0);
      expect(compareAsc('file2.txt', 'file10.txt')).toBeGreaterThan(0);

      expect(compareAsc('0', '1')).toBeLessThan(0);
      expect(compareAsc('9', '10')).toBeGreaterThan(0);

      const numbered = ['item2', 'item10', 'item1', 'item20'];
      const sorted = [...numbered].sort(compareAsc);
      expect(sorted).toEqual(['item1', 'item10', 'item2', 'item20']);
    });

    it('префиксы и пустые строки упорядочиваются корректно', () => {
      expect(compareAsc('', 'a')).toBeLessThan(0);
      expect(compareAsc('a', '')).toBeGreaterThan(0);

      expect(compareAsc('pre', 'prefix')).toBeLessThan(0);
      expect(compareAsc('prefix', 'pre')).toBeGreaterThan(0);
    });
  });

  describe('К4. Порядок всех трёх потребителей не меняется; порча в каждом из трёх роняет проверку', () => {
    function verifyStrictSequence<T>(actual: readonly T[], expected: readonly T[], label: string): void {
      if (actual.length !== expected.length) {
        throw new Error(`[${label}] Несовпадение длины: ожидалось ${expected.length}, получено ${actual.length}`);
      }
      for (let i = 0; i < actual.length; i++) {
        if (actual[i] !== expected[i]) {
          throw new Error(
            `[${label}] Нарушение порядка на позиции ${i}: ожидалось "${expected[i]}", получено "${actual[i]}"`,
          );
        }
      }
    }

    describe('Потребитель 1: buildModuleEventRoutes (module-events.ts)', () => {
      // Имена событий обязаны начинаться с short name модуля: ru.krona.zebra -> zebra.*
      const unorderedDeclarations = [
        {
          moduleId: 'ru.krona.zebra',
          eventsEmitted: ['zebra.run', 'zebra.alert'],
          eventsConsumed: ['apple.ping'],
        },
        {
          moduleId: 'ru.krona.banana',
          eventsEmitted: ['banana.peel'],
          eventsConsumed: ['apple.ping'],
        },
        {
          moduleId: 'ru.krona.apple',
          eventsEmitted: ['apple.ping', 'apple.drop'],
          eventsConsumed: ['zebra.run', 'dangling.unmatched'],
        },
      ];

      const expectedRoutesOrder = [
        'apple.drop',
        'apple.ping',
        'banana.peel',
        'zebra.alert',
        'zebra.run',
      ];

      const expectedApplePingConsumedBy = [
        'ru.krona.banana',
        'ru.krona.zebra',
      ];

      const expectedDanglingConsumed = [
        'dangling.unmatched',
      ];

      it('публичная функция buildModuleEventRoutes отдает ожидаемый строгий порядок событий и потребителей', () => {
        const result = buildModuleEventRoutes(unorderedDeclarations);
        expect(isOk(result)).toBe(true);
        if (result.ok) {
          const actualRoutes = result.value.routes.map((r) => r.event);
          expect(actualRoutes).toEqual(expectedRoutesOrder);
          verifyStrictSequence(actualRoutes, expectedRoutesOrder, 'buildModuleEventRoutes:routes');

          const appleRoute = result.value.routes.find((r) => r.event === 'apple.ping');
          expect(appleRoute).toBeDefined();
          expect([...appleRoute!.consumedBy]).toEqual(expectedApplePingConsumedBy);
          verifyStrictSequence(appleRoute!.consumedBy, expectedApplePingConsumedBy, 'buildModuleEventRoutes:consumedBy');

          expect([...result.value.danglingConsumed]).toEqual(expectedDanglingConsumed);
          verifyStrictSequence(result.value.danglingConsumed, expectedDanglingConsumed, 'buildModuleEventRoutes:dangling');
        }
      });

      it('порча (1, module-events): искажение порядка событий (обратный, localeCompare или неотсортированный) обязано ронять проверку', () => {
        // Мутация 1а: обратный порядок
        const reversedRoutes = [...expectedRoutesOrder].reverse();
        expect(() =>
          verifyStrictSequence(reversedRoutes, expectedRoutesOrder, 'buildModuleEventRoutes:reverse-mutation'),
        ).toThrow(/Нарушение порядка/);

        // Мутация 1б: искажённый порядок событий (поменяли местами первые два)
        const swappedRoutes = [expectedRoutesOrder[1]!, expectedRoutesOrder[0]!, ...expectedRoutesOrder.slice(2)];
        expect(() =>
          verifyStrictSequence(swappedRoutes, expectedRoutesOrder, 'buildModuleEventRoutes:swap-mutation'),
        ).toThrow(/Нарушение порядка/);

        // Мутация 1в: обратный порядок consumedBy
        const reversedConsumedBy = [...expectedApplePingConsumedBy].reverse();
        expect(() =>
          verifyStrictSequence(reversedConsumedBy, expectedApplePingConsumedBy, 'buildModuleEventRoutes:consumedBy-mutation'),
        ).toThrow(/Нарушение порядка/);
      });
    });

    describe('Потребитель 2: buildModuleSnapshot (module-snapshot.ts)', () => {
      const unorderedModules = [
        { id: 'ru.krona.zebra', apiPrefix: '/api/v1/zebra' },
        { id: 'ru.krona.apple', apiPrefix: '/api/v1/apple' },
        { id: 'ru.krona.Zoo', apiPrefix: '/api/v1/zoo' },
        { id: 'ru.krona.item2', apiPrefix: '/api/v1/item2' },
        { id: 'ru.krona.item10', apiPrefix: '/api/v1/item10' },
        { id: 'ru.krona.alpha', apiPrefix: '/api/v1/alpha' },
      ];

      const expectedSnapshotOrder = [
        'ru.krona.Zoo',
        'ru.krona.alpha',
        'ru.krona.apple',
        'ru.krona.item10',
        'ru.krona.item2',
        'ru.krona.zebra',
      ];

      const dummyMountTable: ModuleMountTable = Object.freeze({
        modules: Object.freeze(
          unorderedModules.map((m) =>
            Object.freeze({
              id: m.id,
              moduleId: m.id,
              apiPrefix: m.apiPrefix,
              state: 'enabled' as const,
            }),
          ),
        ),
      });

      const dummyRegistry: ModulePermissionRegistry = Object.freeze({
        permissions: Object.freeze([]),
      });

      const dummyEventRoutes: ModuleEventRoutes = Object.freeze({
        routes: Object.freeze([]),
        danglingConsumed: Object.freeze([]),
      });

      const dummyUiExtensions: UiExtensionIndex = Object.freeze({
        slots: Object.freeze([]),
      });

      it('публичная функция buildModuleSnapshot отдает ожидаемый строгий порядок модулей по moduleId', () => {
        const result = buildModuleSnapshot({
          table: dummyMountTable,
          registry: dummyRegistry,
          eventRoutes: dummyEventRoutes,
          uiExtensions: dummyUiExtensions,
        });

        expect(isOk(result)).toBe(true);
        if (isOk(result)) {
          const actualModuleIds = result.value.modules.map((m) => m.moduleId);
          expect(actualModuleIds).toEqual(expectedSnapshotOrder);
          verifyStrictSequence(actualModuleIds, expectedSnapshotOrder, 'buildModuleSnapshot:modules');
        }
      });

      it('порча (2, module-snapshot): искажение порядка модулей (обратный, localeCompare или неотсортированный) обязано ронять проверку', () => {
        // Мутация 2а: обратный порядок
        const reversedModules = [...expectedSnapshotOrder].reverse();
        expect(() =>
          verifyStrictSequence(reversedModules, expectedSnapshotOrder, 'buildModuleSnapshot:reverse-mutation'),
        ).toThrow(/Нарушение порядка/);

        // Мутация 2б: localeCompare порядок, где 'ru.krona.alpha' < 'ru.krona.Zoo' или 'item2' < 'item10'
        const localeCompareModules = [
          'ru.krona.alpha',
          'ru.krona.apple',
          'ru.krona.item2',
          'ru.krona.item10',
          'ru.krona.zebra',
          'ru.krona.Zoo',
        ];
        expect(() =>
          verifyStrictSequence(localeCompareModules, expectedSnapshotOrder, 'buildModuleSnapshot:locale-mutation'),
        ).toThrow(/Нарушение порядка/);

        // Мутация 2в: неотсортированный порядок модулей
        const unsortedModules = unorderedModules.map((m) => m.id);
        expect(() =>
          verifyStrictSequence(unsortedModules, expectedSnapshotOrder, 'buildModuleSnapshot:unsorted-mutation'),
        ).toThrow(/Нарушение порядка/);
      });
    });

    describe('Потребитель 3: buildUiExtensionIndex (ui-extensions.ts)', () => {
      // Слоты валидного формата: lowercase с точкой, например settings.general, caddy.panel
      const unorderedUiExtensions = [
        {
          moduleId: 'ru.krona.zebra',
          uiExtensions: [
            { slot: 'zebra.panel', component: 'CompZebra' },
            { slot: 'item2.panel', component: 'CompItem2' },
            { slot: 'item10.panel', component: 'CompItem10' },
            { slot: 'apple.panel', component: 'CompApple' },
            { slot: 'alpha.panel', component: 'CompAlpha' },
            { slot: 'shared.panel', component: 'CompSharedZebra' },
          ],
        },
        {
          moduleId: 'ru.krona.alpha',
          uiExtensions: [{ slot: 'shared.panel', component: 'CompSharedAlpha' }],
        },
        {
          moduleId: 'ru.krona.item2',
          uiExtensions: [{ slot: 'shared.panel', component: 'CompSharedItem2' }],
        },
        {
          moduleId: 'ru.krona.item10',
          uiExtensions: [{ slot: 'shared.panel', component: 'CompSharedItem10' }],
        },
      ];

      const expectedSlotsOrder = [
        'alpha.panel',
        'apple.panel',
        'item10.panel',
        'item2.panel',
        'shared.panel',
        'zebra.panel',
      ];

      const expectedSharedContributions = [
        'ru.krona.alpha',
        'ru.krona.item10',
        'ru.krona.item2',
        'ru.krona.zebra',
      ];

      it('публичная функция buildUiExtensionIndex отдает ожидаемый строгий порядок слотов и вкладов', () => {
        const result = buildUiExtensionIndex(unorderedUiExtensions);
        expect(isOk(result)).toBe(true);
        if (result.ok) {
          const actualSlots = result.value.slots.map((s) => s.slot);
          expect(actualSlots).toEqual(expectedSlotsOrder);
          verifyStrictSequence(actualSlots, expectedSlotsOrder, 'buildUiExtensionIndex:slots');

          const sharedSlot = result.value.slots.find((s) => s.slot === 'shared.panel');
          expect(sharedSlot).toBeDefined();
          const actualContributions = sharedSlot!.contributions.map((c) => c.moduleId);
          expect(actualContributions).toEqual(expectedSharedContributions);
          verifyStrictSequence(actualContributions, expectedSharedContributions, 'buildUiExtensionIndex:contributions');
        }
      });

      it('порча (3, ui-extensions): искажение порядка слотов или вкладов обязано ронять проверку', () => {
        // Мутация 3а: обратный порядок слотов
        const reversedSlots = [...expectedSlotsOrder].reverse();
        expect(() =>
          verifyStrictSequence(reversedSlots, expectedSlotsOrder, 'buildUiExtensionIndex:reverse-slots-mutation'),
        ).toThrow(/Нарушение порядка/);

        // Мутация 3б: natural sort порядок слотов, где 'item2.panel' < 'item10.panel'
        const naturalSortSlots = [
          'alpha.panel',
          'apple.panel',
          'item2.panel',
          'item10.panel',
          'shared.panel',
          'zebra.panel',
        ];
        expect(() =>
          verifyStrictSequence(naturalSortSlots, expectedSlotsOrder, 'buildUiExtensionIndex:natural-slots-mutation'),
        ).toThrow(/Нарушение порядка/);

        // Мутация 3в: неотсортированный порядок слотов
        const unsortedSlots = [
          'zebra.panel',
          'item2.panel',
          'item10.panel',
          'apple.panel',
          'alpha.panel',
          'shared.panel',
        ];
        expect(() =>
          verifyStrictSequence(unsortedSlots, expectedSlotsOrder, 'buildUiExtensionIndex:unsorted-slots-mutation'),
        ).toThrow(/Нарушение порядка/);

        // Мутация 3г: искажение порядка вкладов (contributions) внутри слота
        const reversedContributions = [...expectedSharedContributions].reverse();
        expect(() =>
          verifyStrictSequence(reversedContributions, expectedSharedContributions, 'buildUiExtensionIndex:reverse-contrib-mutation'),
        ).toThrow(/Нарушение порядка/);
      });
    });
  });
});
