/**
 * FND-CORE-79: Проверки сторожа на повторы (guard against repeats).
 *
 * Критерии:
 * - К1. Повтор ловится — для каждой записи реестра сторож падает при наличии
 *        второго определения и называет оба места (адресное сообщение).
 * - К2. Признак определения, а не имя — ловятся const/let/var, export function,
 *        export { y as x }, class.
 * - К3. Упоминание — не определение — вызовы, импорты, обычные реэкспорты,
 *        комментарии и строки не вызывают ложных срабатываний.
 * - К4. Перенос законен — при переносе и обновлении реестра сторож зелёный;
 *        если перенесено без обновления реестра — сторож падает.
 * - К5. Реестр не пуст — пустой реестр вызывает отказ.
 *
 * Порчи:
 * (а) вторая копия positiveLimit в новом файле сервера;
 * (б) вторая таблица CURRENCY_MINOR_UNITS в пакете настроек;
 * (в) опустошённый реестр.
 *
 * Правило 5: Единая нормализация путей к POSIX-формату одним местом на файл.
 * Правило 6: Соблюдение бюджета vitest (< 20 сек).
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CONSOLIDATED_REGISTRY,
  makeConsolidatedItem,
  checkRepeats,
  verifyNoRepeats,
  guardAgainstRepeats,
  findDefinitionsInFile,
  findDefinitions,
  type RepeatViolation,
} from './repeat-guard.js';
import {
  getRepoFiles,
  resetRepoCache,
  type RepoSourceFile,
} from './repo-walk.js';

/**
 * Правило 5: Единая функция нормализации путей к POSIX-формату для Windows и Linux.
 */
function toPosix(pathStr: string): string {
  return pathStr.replace(/\\/g, '/');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = toPosix(resolve(__dirname, '..'));

/**
 * Вспомогательная фабрика виртуального файла для проверок на изолированных входах.
 */
function createMockFile(relativePath: string, content: string): RepoSourceFile {
  const normRel = toPosix(relativePath).replace(/^\/+/, '');
  return {
    fullPath: toPosix(resolve(REPO_ROOT, normRel)),
    relativePath: normRel,
    repoRelativePath: `/${normRel}`,
    content,
    extension: `.${normRel.split('.').pop() ?? 'ts'}`,
  };
}

describe('FND-CORE-79: Сторож на повторы сведённого кода', () => {
  beforeEach(() => {
    resetRepoCache();
  });

  describe('К5. Реестр не пуст и содержит все сведённые вещи', () => {
    it('реестр экспортируется под единственным каноническим именем CONSOLIDATED_REGISTRY', () => {
      expect(Array.isArray(CONSOLIDATED_REGISTRY)).toBe(true);
      expect(CONSOLIDATED_REGISTRY.length).toBeGreaterThanOrEqual(8);
      // Сторож стережёт и собственное имя CONSOLIDATED_REGISTRY
      const selfItem = CONSOLIDATED_REGISTRY.find((item) => item.symbol === 'CONSOLIDATED_REGISTRY');
      expect(selfItem).toBeDefined();
      expect(toPosix(selfItem!.canonicalFile)).toBe('tests/repeat-guard.ts');
    });

    it('реестр содержит все 7 сведённых вещей из задания', () => {
      const symbols = new Set(CONSOLIDATED_REGISTRY.map((item) => item.symbol));
      expect(symbols.has('positiveLimit')).toBe(true);
      expect(symbols.has('CURRENCY_MINOR_UNITS')).toBe(true);
      expect(symbols.has('isUniqueViolation')).toBe(true);
      expect(symbols.has('parseQueryRows')).toBe(true);
      expect(symbols.has('BUILTIN_ROUTE_ROOTS')).toBe(true);
      expect(symbols.has('findTenantLoginPrincipal')).toBe(true);
      expect(symbols.has('getRepoFiles')).toBe(true);
    });

    it('каждая запись реестра указывает точный канонический POSIX-путь', () => {
      const canonicalMap = new Map(
        CONSOLIDATED_REGISTRY.map((item) => [item.symbol, toPosix(item.canonicalFile)]),
      );
      expect(canonicalMap.get('positiveLimit')).toBe('apps/api/src/pagination.ts');
      expect(canonicalMap.get('CURRENCY_MINOR_UNITS')).toBe('packages/core/src/currency-registry.ts');
      expect(canonicalMap.get('isUniqueViolation')).toBe('apps/api/src/db-errors.ts');
      expect(canonicalMap.get('parseQueryRows')).toBe('apps/worker/src/db-rows.ts');
      expect(canonicalMap.get('BUILTIN_ROUTE_ROOTS')).toBe('apps/api/src/caddy.ts');
      expect(canonicalMap.get('findTenantLoginPrincipal')).toBe('apps/api/src/login-principal.ts');
      expect(canonicalMap.get('getRepoFiles')).toBe('tests/repo-walk.ts');
      expect(canonicalMap.get('generateUlid')).toBe('packages/core/src/ulid.ts');
      expect(canonicalMap.get('isUlid')).toBe('packages/core/src/ulid.ts');
      expect(canonicalMap.get('deepFreeze')).toBe('packages/core/src/deep-freeze.ts');
      expect(canonicalMap.get('isValidDate')).toBe('packages/core/src/valid-date.ts');
      expect(canonicalMap.get('validation')).toBe('apps/api/src/validation-error.ts');
      expect(canonicalMap.get('errorMessage')).toBe('apps/worker/src/error-message.ts');
      expect(canonicalMap.get('isRecord')).toBe('packages/core/src/is-record.ts');
      expect(canonicalMap.get('timestamp')).toBe('apps/api/src/iso-timestamp.ts');
      expect(canonicalMap.get('parseStrictInt')).toBe('packages/config/src/strict-int.ts');
      expect(canonicalMap.get('fail')).toBe('packages/core/src/fail.ts');
      expect(canonicalMap.get('requiredText')).toBe('apps/api/src/required-text.ts');
      expect(canonicalMap.get('compareAsc')).toBe('apps/api/src/compare-asc.ts');
      expect(canonicalMap.get('isValidFieldType')).toBe('packages/core/src/valid-field-type.ts');
      expect(canonicalMap.get('parseQValue')).toBe('apps/api/src/header-params.ts');
      expect(canonicalMap.get('splitRespectingQuotes')).toBe('apps/api/src/header-params.ts');
      expect(canonicalMap.get('isPlainObject')).toBe('packages/config/src/plain-object.ts');
    });

    it('пустой реестр вызывает отказ (К5)', () => {
      const result = checkRepeats({
        registry: [],
        files: [createMockFile('apps/api/src/dummy.ts', 'export const x = 1;')],
      });
      expect(result.ok).toBe(false);
      expect(result.problems.length).toBeGreaterThan(0);
      expect(result.problems.some((p) => /пуст|empty/i.test(p))).toBe(true);

      expect(() => {
        guardAgainstRepeats({
          registry: [],
          files: [createMockFile('apps/api/src/dummy.ts', 'export const x = 1;')],
        });
      }).toThrow(/пуст|empty/i);
    });
  });

  describe('К1. Повтор ловится — адресные сообщения с обоими местами', () => {
    it('для каждой записи реестра дубликат в другом файле роняет проверку и называет оба места', () => {
      for (const item of CONSOLIDATED_REGISTRY) {
        const canonicalFile = createMockFile(
          item.canonicalFile,
          `export function ${item.symbol}() { return 1; }`,
        );
        const duplicatePath = item.scope
          ? `${item.scope}/duplicate-test.ts`
          : 'apps/api/src/duplicate-test.ts';
        const duplicateFile = createMockFile(
          duplicatePath,
          `// line 1\n// line 2\nexport function ${item.symbol}() { return 2; }\n`,
        );

        const result = checkRepeats({
          registry: [item],
          files: [canonicalFile, duplicateFile],
        });

        expect(result.ok).toBe(false);
        expect(result.violations.length).toBe(1);

        const v: RepeatViolation = result.violations[0];
        expect(v.symbol).toBe(item.symbol);
        expect(toPosix(v.canonicalFile)).toBe(toPosix(item.canonicalFile));
        expect(toPosix(v.violatingFile)).toBe(duplicatePath);
        expect(v.line).toBe(3);

        // Адресное сообщение должно содержать символ, файл со строкой нарушения и канонический дом
        expect(v.message).toMatch(new RegExp(item.symbol));
        expect(v.message).toMatch(new RegExp(`${duplicatePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:3`));
        expect(toPosix(v.message)).toMatch(new RegExp(toPosix(item.canonicalFile)));

        expect(() => {
          verifyNoRepeats({
            registry: [item],
            files: [canonicalFile, duplicateFile],
          });
        }).toThrow(new RegExp(item.symbol));
      }
    });

    it('формат адресного сообщения точно соответствует требованию задания', () => {
      const canonical = createMockFile('apps/api/src/pagination.ts', 'export function positiveLimit() {}');
      const second = createMockFile(
        'apps/api/src/new-route.ts',
        '// 13 lines of prelude\n'.repeat(13) + 'export function positiveLimit() {}\n',
      );

      const result = checkRepeats({
        registry: [makeConsolidatedItem('positiveLimit', 'apps/api/src/pagination.ts', 'лимит')],
        files: [canonical, second],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.length).toBe(1);

      const msg = result.violations[0].message;
      // «Второе определение positiveLimit в apps/api/src/new-route.ts:14, единственное место — apps/api/src/pagination.ts»
      expect(msg).toMatch(/positiveLimit/);
      expect(msg).toMatch(/apps\/api\/src\/new-route\.ts:14/);
      expect(msg).toMatch(/apps\/api\/src\/pagination\.ts/);
    });

    it('findDefinitions находит определение среди набора файлов', () => {
      const canonical = createMockFile('apps/api/src/pagination.ts', 'export function positiveLimit() {}');
      const defs = findDefinitions('positiveLimit', [canonical]);
      expect(defs.length).toBe(1);
      expect(defs[0].symbol).toBe('positiveLimit');
    });
  });

  describe('К2. Признак определения, а не имя — ловятся все виды определений', () => {
    const canonical = createMockFile('apps/api/src/pagination.ts', 'export function positiveLimit() {}');

    it('ловит объявление переменной через const', () => {
      const file = createMockFile(
        'apps/api/src/other.ts',
        'export const positiveLimit = (x: unknown) => 50;\n',
      );
      const result = checkRepeats({
        registry: [makeConsolidatedItem('positiveLimit', 'apps/api/src/pagination.ts', 'лимит')],
        files: [canonical, file],
      });
      expect(result.ok).toBe(false);
      expect(result.violations.length).toBe(1);
      expect(result.violations[0].line).toBe(1);
    });

    it('ловит объявление переменной через let и var', () => {
      const fileLet = createMockFile('apps/api/src/let.ts', 'let positiveLimit = 50;\n');
      const resultLet = checkRepeats({
        registry: [makeConsolidatedItem('positiveLimit', 'apps/api/src/pagination.ts', 'лимит')],
        files: [canonical, fileLet],
      });
      expect(resultLet.ok).toBe(false);
      expect(resultLet.violations.length).toBe(1);

      const fileVar = createMockFile('apps/api/src/var.ts', 'var positiveLimit = 50;\n');
      const resultVar = checkRepeats({
        registry: [makeConsolidatedItem('positiveLimit', 'apps/api/src/pagination.ts', 'лимит')],
        files: [canonical, fileVar],
      });
      expect(resultVar.ok).toBe(false);
      expect(resultVar.violations.length).toBe(1);
    });

    it('ловит объявление функции через export function и обычную function', () => {
      const fileExport = createMockFile(
        'apps/api/src/fn-exp.ts',
        'export function positiveLimit(raw: unknown) { return 1; }\n',
      );
      const resExp = checkRepeats({
        registry: [makeConsolidatedItem('positiveLimit', 'apps/api/src/pagination.ts', 'лимит')],
        files: [canonical, fileExport],
      });
      expect(resExp.ok).toBe(false);

      const filePlain = createMockFile(
        'apps/api/src/fn-plain.ts',
        'function positiveLimit(raw: unknown) { return 1; }\n',
      );
      const resPlain = checkRepeats({
        registry: [makeConsolidatedItem('positiveLimit', 'apps/api/src/pagination.ts', 'лимит')],
        files: [canonical, filePlain],
      });
      expect(resPlain.ok).toBe(false);
    });

    it('ловит переименованный вывоз export { y as x }', () => {
      const fileAlias = createMockFile(
        'apps/api/src/alias.ts',
        'const internalLimit = 10;\nexport { internalLimit as positiveLimit };\n',
      );
      const resultAlias = checkRepeats({
        registry: [makeConsolidatedItem('positiveLimit', 'apps/api/src/pagination.ts', 'лимит')],
        files: [canonical, fileAlias],
      });
      expect(resultAlias.ok).toBe(false);
      expect(resultAlias.violations.length).toBe(1);
      expect(resultAlias.violations[0].line).toBe(2);
    });

    it('ловит объявление класса class x {}', () => {
      const fileClass = createMockFile('apps/api/src/cls.ts', 'class positiveLimit {}\n');
      const resultClass = checkRepeats({
        registry: [makeConsolidatedItem('positiveLimit', 'apps/api/src/pagination.ts', 'лимит')],
        files: [canonical, fileClass],
      });
      expect(resultClass.ok).toBe(false);
      expect(resultClass.violations.length).toBe(1);
    });
  });

  describe('К3. Упоминание — не определение — нет ложных отказов', () => {
    const canonical = createMockFile('apps/api/src/pagination.ts', 'export function positiveLimit() {}');

    it('вызов функции positiveLimit(raw) не считается определением', () => {
      const file = createMockFile(
        'apps/api/src/caller.ts',
        'import { positiveLimit } from "./pagination.js";\n\nexport function handle(raw: unknown) {\n  return positiveLimit(raw);\n}\n',
      );
      const result = checkRepeats({
        registry: [makeConsolidatedItem('positiveLimit', 'apps/api/src/pagination.ts', 'лимит')],
        files: [canonical, file],
      });
      expect(result.ok).toBe(true);
      expect(result.violations.length).toBe(0);
    });

    it('импорт и обычный реэкспорт без переименования не считаются определением', () => {
      const fileImport = createMockFile(
        'apps/api/src/reexport.ts',
        'import { positiveLimit } from "./pagination.js";\nexport { positiveLimit } from "./pagination.js";\n',
      );
      const result = checkRepeats({
        registry: [makeConsolidatedItem('positiveLimit', 'apps/api/src/pagination.ts', 'лимит')],
        files: [canonical, fileImport],
      });
      expect(result.ok).toBe(true);
      expect(result.violations.length).toBe(0);
    });

    it('вывоз под другим именем export { positiveLimit as otherLimit } не определяет positiveLimit', () => {
      const fileOther = createMockFile(
        'apps/api/src/rename-out.ts',
        'import { positiveLimit } from "./pagination.js";\nexport { positiveLimit as otherLimit };\n',
      );
      const result = checkRepeats({
        registry: [makeConsolidatedItem('positiveLimit', 'apps/api/src/pagination.ts', 'лимит')],
        files: [canonical, fileOther],
      });
      expect(result.ok).toBe(true);
      expect(result.violations.length).toBe(0);
    });

    it('комментарии и строковые литералы с именем символа игнорируются', () => {
      const fileText = createMockFile(
        'apps/api/src/comments.ts',
        '// function positiveLimit(raw: unknown)\n/* const positiveLimit = 100; */\nconst msg = "function positiveLimit()";\n',
      );
      const result = checkRepeats({
        registry: [makeConsolidatedItem('positiveLimit', 'apps/api/src/pagination.ts', 'лимит')],
        files: [canonical, fileText],
      });
      expect(result.ok).toBe(true);
      expect(result.violations.length).toBe(0);
    });
  });

  describe('К4. Перенос законен — перенос с правкой реестра разрешён', () => {
    it('если определение перенесено в новый файл и реестр обновлён — сторож зелёный', () => {
      const oldFile = createMockFile('apps/api/src/pagination.ts', '// pagination moved\n');
      const newFile = createMockFile(
        'packages/core/src/pagination.ts',
        'export function positiveLimit(raw: unknown) { return 50; }\n',
      );

      const updatedRegistry = [
        makeConsolidatedItem('positiveLimit', 'packages/core/src/pagination.ts', 'перенесённый лимит'),
      ];

      const result = checkRepeats({
        registry: updatedRegistry,
        files: [oldFile, newFile],
      });

      expect(result.ok).toBe(true);
      expect(result.violations.length).toBe(0);
      expect(result.problems.length).toBe(0);
    });

    it('если определение перенесено, а реестр не обновлён — сторож падает', () => {
      const oldFile = createMockFile('apps/api/src/pagination.ts', '// empty now\n');
      const newFile = createMockFile(
        'packages/core/src/pagination.ts',
        'export function positiveLimit(raw: unknown) { return 50; }\n',
      );

      const staleRegistry = [
        makeConsolidatedItem('positiveLimit', 'apps/api/src/pagination.ts', 'старое место'),
      ];

      const result = checkRepeats({
        registry: staleRegistry,
        files: [oldFile, newFile],
      });

      expect(result.ok).toBe(false);
      expect(result.problems.length + result.violations.length).toBeGreaterThan(0);
      const allText = [
        ...result.problems,
        ...result.violations.map((v) => v.message),
      ].join(' ');
      expect(allText).toMatch(/positiveLimit/);
      expect(allText).toMatch(/pagination\.ts/);
    });
  });

  describe('Мутационные порчи', () => {
    it('Порча (а): вторая копия positiveLimit в новом файле сервера обязана ронять прогон', () => {
      const repoFiles = getRepoFiles();
      const duplicate = createMockFile(
        'apps/api/src/routes/rogue-pagination.ts',
        'export function positiveLimit(raw: unknown) { return 100; }\n',
      );

      const result = checkRepeats({
        registry: [makeConsolidatedItem('positiveLimit', 'apps/api/src/pagination.ts', 'лимит')],
        files: [...repoFiles, duplicate],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.some((v) => v.symbol === 'positiveLimit')).toBe(true);
      expect(
        result.violations.some(
          (v) => toPosix(v.violatingFile) === 'apps/api/src/routes/rogue-pagination.ts',
        ),
      ).toBe(true);

      expect(() => {
        guardAgainstRepeats({
          registry: [makeConsolidatedItem('positiveLimit', 'apps/api/src/pagination.ts', 'лимит')],
          files: [...repoFiles, duplicate],
        });
      }).toThrow(/positiveLimit/);
    });

    it('Порча (б): вторая таблица CURRENCY_MINOR_UNITS в пакете настроек обязана ронять прогон', () => {
      const repoFiles = getRepoFiles();
      const duplicate = createMockFile(
        'packages/settings/src/currency-copy.ts',
        'export const CURRENCY_MINOR_UNITS = Object.freeze({ RUB: 2, USD: 2 });\n',
      );

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'CURRENCY_MINOR_UNITS',
            'packages/core/src/currency-registry.ts',
            'шкала знаков валюты',
          ),
        ],
        files: [...repoFiles, duplicate],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.some((v) => v.symbol === 'CURRENCY_MINOR_UNITS')).toBe(true);
      expect(
        result.violations.some(
          (v) => toPosix(v.violatingFile) === 'packages/settings/src/currency-copy.ts',
        ),
      ).toBe(true);

      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem(
              'CURRENCY_MINOR_UNITS',
              'packages/core/src/currency-registry.ts',
              'шкала знаков валюты',
            ),
          ],
          files: [...repoFiles, duplicate],
        });
      }).toThrow(/CURRENCY_MINOR_UNITS/);
    });

    it('Порча (в): опустошить реестр — сторож обязан падать', () => {
      expect(() => {
        guardAgainstRepeats({ registry: [] });
      }).toThrow(/пуст|empty/i);
    });

    it('Порча (г, FND-API-84): второе определение generateUlid где-либо ещё обязано ронять прогон (К3)', () => {
      const repoFiles = getRepoFiles();
      const duplicate = createMockFile(
        'apps/api/src/rogue-ulid.ts',
        'export function generateUlid() { return "01J00000000000000000000000"; }\n',
      );

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem('generateUlid', 'packages/core/src/ulid.ts', 'генератор ULID'),
        ],
        files: [...repoFiles, duplicate],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.some((v) => v.symbol === 'generateUlid')).toBe(true);
      expect(
        result.violations.some(
          (v) => toPosix(v.violatingFile) === 'apps/api/src/rogue-ulid.ts',
        ),
      ).toBe(true);

      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem('generateUlid', 'packages/core/src/ulid.ts', 'генератор ULID'),
          ],
          files: [...repoFiles, duplicate],
        });
      }).toThrow(/generateUlid/);
    });

    it('Порча (д, FND-API-86): второе определение isUlid где-либо ещё обязано ронять прогон (К5)', () => {
      const repoFiles = getRepoFiles();
      const duplicate = createMockFile(
        'apps/api/src/rogue-is-ulid.ts',
        'export function isUlid(value: string) { return true; }\n',
      );

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem('isUlid', 'packages/core/src/ulid.ts', 'проверка формы ULID'),
        ],
        files: [...repoFiles, duplicate],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.some((v) => v.symbol === 'isUlid')).toBe(true);
      expect(
        result.violations.some(
          (v) => toPosix(v.violatingFile) === 'apps/api/src/rogue-is-ulid.ts',
        ),
      ).toBe(true);

      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem('isUlid', 'packages/core/src/ulid.ts', 'проверка формы ULID'),
          ],
          files: [...repoFiles, duplicate],
        });
      }).toThrow(/isUlid/);
    });

    it('Порча (е, FND-CORE-80): второе определение deepFreeze где-либо ещё обязано ронять прогон (К2)', () => {
      const repoFiles = getRepoFiles();
      const duplicate = createMockFile(
        'packages/core/src/rogue-deep-freeze.ts',
        'export function deepFreeze(val: unknown) { return val; }\n',
      );

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'deepFreeze',
            'packages/core/src/deep-freeze.ts',
            'глубокая заморозка объектов',
          ),
        ],
        files: [...repoFiles, duplicate],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.some((v) => v.symbol === 'deepFreeze')).toBe(true);
      expect(
        result.violations.some(
          (v) => toPosix(v.violatingFile) === 'packages/core/src/rogue-deep-freeze.ts',
        ),
      ).toBe(true);

      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem(
              'deepFreeze',
              'packages/core/src/deep-freeze.ts',
              'глубокая заморозка объектов',
            ),
          ],
          files: [...repoFiles, duplicate],
        });
      }).toThrow(/deepFreeze/);
    });

    it('Порча (ж, FND-CORE-81): второе определение isValidDate где-либо ещё в ядре обязано ронять прогон (К2)', () => {
      const repoFiles = getRepoFiles();
      const duplicate = createMockFile(
        'packages/core/src/rogue-valid-date.ts',
        'export function isValidDate(val: unknown): val is Date { return val instanceof Date; }\n',
      );

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'isValidDate',
            'packages/core/src/valid-date.ts',
            'проверка валидности даты в ядре',
            undefined,
            'packages/core/src',
          ),
        ],
        files: [...repoFiles, duplicate],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.some((v) => v.symbol === 'isValidDate')).toBe(true);
      expect(
        result.violations.some(
          (v) => toPosix(v.violatingFile) === 'packages/core/src/rogue-valid-date.ts',
        ),
      ).toBe(true);

      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem(
              'isValidDate',
              'packages/core/src/valid-date.ts',
              'проверка валидности даты в ядре',
              undefined,
              'packages/core/src',
            ),
          ],
          files: [...repoFiles, duplicate],
        });
      }).toThrow(/isValidDate/);
    });

    it('Порча (з, FND-API-91): второе определение validation где-либо ещё в apps/api/src обязано ронять прогон (К2)', () => {
      const repoFiles = getRepoFiles();
      const duplicate = createMockFile(
        'apps/api/src/rogue-validation.ts',
        'export function validation(field: string, reason: string) { return null; }\n',
      );

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'validation',
            'apps/api/src/validation-error.ts',
            'создание ошибки валидации в api',
            undefined,
            'apps/api/src',
          ),
        ],
        files: [...repoFiles, duplicate],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.some((v) => v.symbol === 'validation')).toBe(true);
      expect(
        result.violations.some(
          (v) => toPosix(v.violatingFile) === 'apps/api/src/rogue-validation.ts',
        ),
      ).toBe(true);

      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem(
              'validation',
              'apps/api/src/validation-error.ts',
              'создание ошибки валидации в api',
              undefined,
              'apps/api/src',
            ),
          ],
          files: [...repoFiles, duplicate],
        });
      }).toThrow(/validation/);
    });

    it('Порча (и, FND-CORE-82): второе определение isRecord где-либо ещё в ядре обязано ронять прогон (К2)', () => {
      const repoFiles = getRepoFiles();
      const duplicate = createMockFile(
        'packages/core/src/rogue-is-record.ts',
        'export function isRecord(val: unknown): val is Record<string, unknown> { return true; }\n',
      );

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'isRecord',
            'packages/core/src/is-record.ts',
            'проверка объекта-записи в ядре',
            undefined,
            'packages/core/src',
          ),
        ],
        files: [...repoFiles, duplicate],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.some((v) => v.symbol === 'isRecord')).toBe(true);
      expect(
        result.violations.some(
          (v) => toPosix(v.violatingFile) === 'packages/core/src/rogue-is-record.ts',
        ),
      ).toBe(true);

      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem(
              'isRecord',
              'packages/core/src/is-record.ts',
              'проверка объекта-записи в ядре',
              undefined,
              'packages/core/src',
            ),
          ],
          files: [...repoFiles, duplicate],
        });
      }).toThrow(/isRecord/);
    });

    it('Порча (к, FND-API-92): второе определение timestamp где-либо ещё в apps/api/src обязано ронять прогон (К2)', () => {
      const repoFiles = getRepoFiles();
      const duplicate = createMockFile(
        'apps/api/src/rogue-timestamp.ts',
        'export function timestamp(val: any) { return String(val); }\n',
      );

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'timestamp',
            'apps/api/src/iso-timestamp.ts',
            'преобразование даты в ISO-строку',
            undefined,
            'apps/api/src',
          ),
        ],
        files: [...repoFiles, duplicate],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.some((v) => v.symbol === 'timestamp')).toBe(true);
      expect(
        result.violations.some(
          (v) => toPosix(v.violatingFile) === 'apps/api/src/rogue-timestamp.ts',
        ),
      ).toBe(true);

      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem(
              'timestamp',
              'apps/api/src/iso-timestamp.ts',
              'преобразование даты в ISO-строку',
              undefined,
              'apps/api/src',
            ),
          ],
          files: [...repoFiles, duplicate],
        });
      }).toThrow(/timestamp/);
    });

    it('Порча (л, FND-CFG-41): второе определение parseStrictInt где-либо ещё обязано ронять прогон (К2)', () => {
      const repoFiles = getRepoFiles();
      const duplicate = createMockFile(
        'packages/config/src/rogue-strict-int.ts',
        'export function parseStrictInt(raw: unknown) { return 42; }\n',
      );

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'parseStrictInt',
            'packages/config/src/strict-int.ts',
            'разбор целого из окружения в пакете настроек',
          ),
        ],
        files: [...repoFiles, duplicate],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.some((v) => v.symbol === 'parseStrictInt')).toBe(true);
      expect(
        result.violations.some(
          (v) => toPosix(v.violatingFile) === 'packages/config/src/rogue-strict-int.ts',
        ),
      ).toBe(true);

      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem(
              'parseStrictInt',
              'packages/config/src/strict-int.ts',
              'разбор целого из окружения в пакете настроек',
            ),
          ],
          files: [...repoFiles, duplicate],
        });
      }).toThrow(/parseStrictInt/);
    });

    it('Порча (м, FND-CFG-42): второе определение isUnsafeKey где-либо ещё в packages/config/src обязано ронять прогон (К2)', () => {
      const repoFiles = getRepoFiles();
      const duplicate = createMockFile(
        'packages/config/src/rogue-unsafe-key.ts',
        'export function isUnsafeKey(key: string): boolean { return false; }\n',
      );

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'isUnsafeKey',
            'packages/config/src/unsafe-key.ts',
            'отсев опасных ключей в пакете настроек',
            undefined,
            'packages/config/src',
          ),
        ],
        files: [...repoFiles, duplicate],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.some((v) => v.symbol === 'isUnsafeKey')).toBe(true);
      expect(
        result.violations.some(
          (v) => toPosix(v.violatingFile) === 'packages/config/src/rogue-unsafe-key.ts',
        ),
      ).toBe(true);

      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem(
              'isUnsafeKey',
              'packages/config/src/unsafe-key.ts',
              'отсев опасных ключей в пакете настроек',
              undefined,
              'packages/config/src',
            ),
          ],
          files: [...repoFiles, duplicate],
        });
      }).toThrow(/isUnsafeKey/);
    });

    it('Порча (н, FND-CORE-83): второе определение fail где-либо ещё в ядре обязано ронять прогон (К2)', () => {
      const repoFiles = getRepoFiles();
      const duplicate = createMockFile(
        'packages/core/src/rogue-fail.ts',
        'export function fail(field: string, reason: string) { return null; }\n',
      );

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'fail',
            'packages/core/src/fail.ts',
            'функция создания ошибки валидации в ядре',
            undefined,
            'packages/core/src',
          ),
        ],
        files: [...repoFiles, duplicate],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.some((v) => v.symbol === 'fail')).toBe(true);
      expect(
        result.violations.some(
          (v) => toPosix(v.violatingFile) === 'packages/core/src/rogue-fail.ts',
        ),
      ).toBe(true);

      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem(
              'fail',
              'packages/core/src/fail.ts',
              'функция создания ошибки валидации в ядре',
              undefined,
              'packages/core/src',
            ),
          ],
          files: [...repoFiles, duplicate],
        });
      }).toThrow(/fail/);
    });

    it('Порча (я, FND-API-93): второе определение requiredText где-либо ещё в apps/api/src обязано ронять прогон (К2)', () => {
      const repoFiles = getRepoFiles();
      const duplicate = createMockFile(
        'apps/api/src/rogue-required-text.ts',
        'export function requiredText(val: any, field: string, max: number) { return String(val); }\n',
      );

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'requiredText',
            'apps/api/src/required-text.ts',
            'проверка обязательного текстового поля в api',
            undefined,
            'apps/api/src',
          ),
        ],
        files: [...repoFiles, duplicate],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.some((v) => v.symbol === 'requiredText')).toBe(true);
      expect(
        result.violations.some(
          (v) => toPosix(v.violatingFile) === 'apps/api/src/rogue-required-text.ts',
        ),
      ).toBe(true);

      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem(
              'requiredText',
              'apps/api/src/required-text.ts',
              'проверка обязательного текстового поля в api',
              undefined,
              'apps/api/src',
            ),
          ],
          files: [...repoFiles, duplicate],
        });
      }).toThrow(/requiredText/);
    });

    it('Порча (FND-CORE-84): второе определение isValidFieldType где-либо ещё в ядре обязано ронять прогон (К2)', () => {
      const repoFiles = getRepoFiles();
      const duplicate = createMockFile(
        'packages/core/src/rogue-valid-field-type.ts',
        'export function isValidFieldType(type: unknown): boolean { return false; }\n',
      );

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'isValidFieldType',
            'packages/core/src/valid-field-type.ts',
            'проверка допустимости вида поля в ядре',
            undefined,
            'packages/core/src',
          ),
        ],
        files: [...repoFiles, duplicate],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.some((v) => v.symbol === 'isValidFieldType')).toBe(true);
      expect(
        result.violations.some(
          (v) => toPosix(v.violatingFile) === 'packages/core/src/rogue-valid-field-type.ts',
        ),
      ).toBe(true);

      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem(
              'isValidFieldType',
              'packages/core/src/valid-field-type.ts',
              'проверка допустимости вида поля в ядре',
              undefined,
              'packages/core/src',
            ),
          ],
          files: [...repoFiles, duplicate],
        });
      }).toThrow(/isValidFieldType/);
    });

    it('Порча (FND-API-94): второе определение compareAsc где-либо ещё в apps/api/src обязано ронять прогон (К2)', () => {
      const repoFiles = getRepoFiles();
      const duplicate = createMockFile(
        'apps/api/src/rogue-compare-asc.ts',
        'export function compareAsc(a: string, b: string): number { return a < b ? -1 : 1; }\n',
      );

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
        files: [...repoFiles, duplicate],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.some((v) => v.symbol === 'compareAsc')).toBe(true);
      expect(
        result.violations.some(
          (v) => toPosix(v.violatingFile) === 'apps/api/src/rogue-compare-asc.ts',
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
          files: [...repoFiles, duplicate],
        });
      }).toThrow(/compareAsc/);
    });

    it('Порча (FND-API-95): возврат копии parseQValue в json-accept.ts роняет сторож повторов', () => {
      const repoFiles = getRepoFiles();
      const duplicate = createMockFile(
        'apps/api/src/json-accept.ts',
        'export function parseQValue(raw: string): number { return 1; }\n',
      );
      const canonical = createMockFile(
        'apps/api/src/header-params.ts',
        'export function parseQValue(raw: string): number { return 1; }\n',
      );

      const otherFiles = repoFiles.filter((f) => {
        const norm = toPosix(f.relativePath);
        return norm !== 'apps/api/src/json-accept.ts' && norm !== 'apps/api/src/header-params.ts';
      });

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'parseQValue',
            'apps/api/src/header-params.ts',
            'разбор q-значений в заголовках',
            undefined,
            'apps/api/src',
          ),
        ],
        files: [...otherFiles, canonical, duplicate],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.some((v) => v.symbol === 'parseQValue')).toBe(true);
      expect(
        result.violations.some(
          (v) => toPosix(v.violatingFile) === 'apps/api/src/json-accept.ts',
        ),
      ).toBe(true);

      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem(
              'parseQValue',
              'apps/api/src/header-params.ts',
              'разбор q-значений в заголовках',
              undefined,
              'apps/api/src',
            ),
          ],
          files: [...otherFiles, canonical, duplicate],
        });
      }).toThrow(/parseQValue/);
    });

    it('Порча (FND-API-95): возврат копии splitRespectingQuotes в accept-language.ts роняет сторож повторов', () => {
      const repoFiles = getRepoFiles();
      const duplicate = createMockFile(
        'apps/api/src/accept-language.ts',
        'export function splitRespectingQuotes(input: string, delimiter: string): string[] { return []; }\n',
      );
      const canonical = createMockFile(
        'apps/api/src/header-params.ts',
        'export function splitRespectingQuotes(input: string, delimiter: string): string[] { return []; }\n',
      );

      const otherFiles = repoFiles.filter((f) => {
        const norm = toPosix(f.relativePath);
        return norm !== 'apps/api/src/accept-language.ts' && norm !== 'apps/api/src/header-params.ts';
      });

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'splitRespectingQuotes',
            'apps/api/src/header-params.ts',
            'разделение параметров заголовков с учётом кавычек',
            undefined,
            'apps/api/src',
          ),
        ],
        files: [...otherFiles, canonical, duplicate],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.some((v) => v.symbol === 'splitRespectingQuotes')).toBe(true);
      expect(
        result.violations.some(
          (v) => toPosix(v.violatingFile) === 'apps/api/src/accept-language.ts',
        ),
      ).toBe(true);

      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem(
              'splitRespectingQuotes',
              'apps/api/src/header-params.ts',
              'разделение параметров заголовков с учётом кавычек',
              undefined,
              'apps/api/src',
            ),
          ],
          files: [...otherFiles, canonical, duplicate],
        });
      }).toThrow(/splitRespectingQuotes/);
    });

    it('Порча (FND-CFG-43): второе определение isPlainObject где-либо ещё в packages/config/src обязано ронять прогон (К2)', () => {
      const repoFiles = getRepoFiles();
      const duplicate = createMockFile(
        'packages/config/src/rogue-plain-object.ts',
        'export function isPlainObject(value: unknown): boolean { return true; }\n',
      );

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'isPlainObject',
            'packages/config/src/plain-object.ts',
            'проверка простого объекта в пакете настроек',
            undefined,
            'packages/config/src',
          ),
        ],
        files: [...repoFiles, duplicate],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.some((v) => v.symbol === 'isPlainObject')).toBe(true);
      expect(
        result.violations.some(
          (v) => toPosix(v.violatingFile) === 'packages/config/src/rogue-plain-object.ts',
        ),
      ).toBe(true);

      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem(
              'isPlainObject',
              'packages/config/src/plain-object.ts',
              'проверка простого объекта в пакете настроек',
              undefined,
              'packages/config/src',
            ),
          ],
          files: [...repoFiles, duplicate],
        });
      }).toThrow(/isPlainObject/);
    });

    it('Порча (FND-CORE-86): второе определение isValidDateString в packages/core/src/field-value-storage.ts обязано ронять сторож (К2)', () => {
      const repoFiles = getRepoFiles();
      const duplicate = createMockFile(
        'packages/core/src/field-value-storage.ts',
        'export function isValidDateString(val: unknown): boolean { return false; }\n',
      );

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'isValidDateString',
            'packages/core/src/field-date-string.ts',
            'проверка строки календарной даты в ядре',
            undefined,
            'packages/core/src',
          ),
        ],
        files: [...repoFiles, duplicate],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.some((v) => v.symbol === 'isValidDateString')).toBe(true);
      expect(
        result.violations.some(
          (v) => toPosix(v.violatingFile) === 'packages/core/src/field-value-storage.ts',
        ),
      ).toBe(true);

      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem(
              'isValidDateString',
              'packages/core/src/field-date-string.ts',
              'проверка строки календарной даты в ядре',
              undefined,
              'packages/core/src',
            ),
          ],
          files: [...repoFiles, duplicate],
        });
      }).toThrow(/isValidDateString/);
    });

    it('Порча (FND-CORE-86): второе определение isValidDateTimeString в packages/core/src/field-value-storage.ts обязано ронять сторож (К2)', () => {
      const repoFiles = getRepoFiles();
      const duplicate = createMockFile(
        'packages/core/src/field-value-storage.ts',
        'export function isValidDateTimeString(val: unknown): boolean { return false; }\n',
      );

      const result = checkRepeats({
        registry: [
          makeConsolidatedItem(
            'isValidDateTimeString',
            'packages/core/src/field-date-string.ts',
            'проверка строки даты-времени в ядре',
            undefined,
            'packages/core/src',
          ),
        ],
        files: [...repoFiles, duplicate],
      });

      expect(result.ok).toBe(false);
      expect(result.violations.some((v) => v.symbol === 'isValidDateTimeString')).toBe(true);
      expect(
        result.violations.some(
          (v) => toPosix(v.violatingFile) === 'packages/core/src/field-value-storage.ts',
        ),
      ).toBe(true);

      expect(() => {
        guardAgainstRepeats({
          registry: [
            makeConsolidatedItem(
              'isValidDateTimeString',
              'packages/core/src/field-date-string.ts',
              'проверка строки даты-времени в ядре',
              undefined,
              'packages/core/src',
            ),
          ],
          files: [...repoFiles, duplicate],
        });
      }).toThrow(/isValidDateTimeString/);
    });
  });

  describe('Проверка живого состояния хранилища (боевой прогон сторожа)', () => {
    it('боевой сторож проходит на текущем хранилище без нарушений и укладывается в бюджет', () => {
      const start = Date.now();
      const result = checkRepeats();
      const durationMs = Date.now() - start;

      // Правило 6: бюджет прогона vitest — менее 20 секунд
      expect(durationMs).toBeLessThan(10000);

      expect(result.checkedCount).toBeGreaterThanOrEqual(7);
      if (!result.ok) {
        const violations = result.violations.map((v) => v.message).join('\n');
        const problems = result.problems.join('\n');
        expect.fail(`Сторож повторов нашёл нарушения:\n${violations}\n${problems}`);
      }

      expect(result.ok).toBe(true);
      expect(result.violations).toEqual([]);
      expect(result.problems).toEqual([]);

      expect(() => guardAgainstRepeats()).not.toThrow();
    });

    it('для каждого из 7 символов определение реально присутствует в каноническом файле', () => {
      const files = getRepoFiles();
      const fileMap = new Map(files.map((f) => [toPosix(f.relativePath), f]));

      for (const item of CONSOLIDATED_REGISTRY) {
        const canonical = toPosix(item.canonicalFile);
        const sourceFile = fileMap.get(canonical);
        expect(sourceFile, `Канонический файл ${canonical} обязан существовать в репозитории`).toBeDefined();

        if (sourceFile) {
          const defs = findDefinitionsInFile(item.symbol, sourceFile);
          expect(
            defs.length,
            `В каноническом файле ${canonical} должно быть ровно одно определение ${item.symbol}`,
          ).toBe(1);
        }
      }
    });
  });
});
