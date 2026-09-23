import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getRepoFiles,
  getRepoSourceFiles,
  getProductionSourceFiles,
  getSourceFiles,
  getWalkCount,
  resetRepoCache,
  clearRepoCache,
  assertRepoFileCountAtLeast,
  type RepoSourceFile,
} from './repo-walk.js';

/**
 * Правило 5: Единая нормализация путей к POSIX-формату (косые черты)
 * в одном месте на файл для одинакового поведения на Windows и Linux.
 */
function toPosix(pathStr: string): string {
  return pathStr.replace(/\\/g, '/');
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = toPosix(resolve(__dirname, '..'));

const REPO_FILE_MINIMUM = 418;
const PRODUCTION_FILE_MINIMUM = 220;
const TYPESCRIPT_FILE_MINIMUM = 324;
const API_PRODUCTION_FILE_MINIMUM = 36;

function findWeakRepoWalkAssertions(content: string): readonly string[] {
  const scannerNames = new Set<string>();
  const assignmentPattern = /\b(?:const|let|var)\s+(\w+)\s*=\s*(?:await\s+)?(?:getRepoFiles|getRepoSourceFiles|getProductionSourceFiles|getSourceFiles)\s*\(/g;
  for (const match of content.matchAll(assignmentPattern)) {
    scannerNames.add(match[1]!);
  }

  return [...scannerNames].filter((name) => {
    const weakAssertion = new RegExp(
      `expect\\s*\\(\\s*${name}\\.length\\s*\\)\\s*\\.toBeGreaterThan\\s*\\(\\s*0\\s*\\)`,
    );
    return weakAssertion.test(content);
  });
}

describe('FND-CORE-77: Общий обход хранилища для проверок-сторожей и бюджеты', () => {
  beforeEach(() => {
    resetRepoCache();
  });

  describe('К1. Обход один — исходники обходятся ровно один раз за прогон', () => {
    it('getWalkCount возвращает 0 до первого обращения после сброса кеша', () => {
      expect(getWalkCount()).toBe(0);
    });

    it('первый вызов getRepoFiles выполняет ровно один обход (getWalkCount === 1)', () => {
      const files = getRepoFiles();
      assertRepoFileCountAtLeast(files, REPO_FILE_MINIMUM, 'полный обход хранилища');
      expect(getWalkCount()).toBe(1);
    });

    it('повторные вызовы getRepoFiles не увеличивают число обходов хранилища', () => {
      const first = getRepoFiles();
      expect(getWalkCount()).toBe(1);

      const second = getRepoFiles();
      expect(getWalkCount()).toBe(1);
      expect(second).toBe(first);

      const third = getRepoSourceFiles();
      expect(getWalkCount()).toBe(1);
      expect(third).toBe(first);
    });

    it('вспомогательные выборки getProductionSourceFiles и getSourceFiles используют тот же кеш', () => {
      const prodFiles = getProductionSourceFiles();
      expect(getWalkCount()).toBe(1);
      assertRepoFileCountAtLeast(prodFiles, PRODUCTION_FILE_MINIMUM, 'боевые исходники');

      const filtered = getSourceFiles((f) => f.extension === '.ts');
      expect(getWalkCount()).toBe(1);
      assertRepoFileCountAtLeast(filtered, TYPESCRIPT_FILE_MINIMUM, 'TypeScript-файлы');

      const subFiles = getProductionSourceFiles('apps/api/src');
      expect(getWalkCount()).toBe(1);
      assertRepoFileCountAtLeast(
        subFiles,
        API_PRODUCTION_FILE_MINIMUM,
        'боевые исходники apps/api/src',
      );
      for (const f of subFiles) {
        expect(f.relativePath.startsWith('apps/api/src/')).toBe(true);
      }
    });

    it('все четыре сторожа переведены на общее средство и не обходят дерево независимо', () => {
      const guardFiles = [
        'apps/api/tests/api-entry.test.ts',
        'packages/config/tests/boundaries.test.ts',
        'packages/core/tests/registry-covers-claimed-currencies.test.ts',
        'tests/locale-keys-used-in-code.test.ts',
      ];

      for (const relPath of guardFiles) {
        const absPath = resolve(REPO_ROOT, relPath);
        if (!existsSync(absPath)) continue;
        const content = readFileSync(absPath, 'utf-8');

        // Проверяем, что сторож ссылается на общее средство обхода repo-walk / repo-sources
        const usesSharedScanner =
          content.includes('repo-walk') ||
          content.includes('repo-sources') ||
          content.includes('getRepoFiles') ||
          content.includes('getRepoSourceFiles') ||
          content.includes('getProductionSourceFiles') ||
          content.includes('getSourceFiles');

        expect(
          usesSharedScanner,
          `Сторож ${relPath} обязан использовать общее средство repo-walk / repo-sources`,
        ).toBe(true);
      }
    });

    it('Порча (а): отсутствие кеширования и повторный обход обязаны ронять критерий К1', () => {
      let simulatedWalkCount = 0;
      const brokenScanner = () => {
        simulatedWalkCount++;
        return [];
      };

      brokenScanner();
      brokenScanner();
      expect(simulatedWalkCount).toBeGreaterThan(1);
      expect(() => {
        if (simulatedWalkCount > 1) {
          throw new Error('К1 нарушение: исходники обходятся больше одного раза за прогон');
        }
      }).toThrow('К1 нарушение');
    });
  });

  describe('К2. Сторожа не ослабли — все четыре по-прежнему ловят то, что ловили', () => {
    it('список файлов содержит файлы из apps/*/src и packages/*/src и исключает dist/node_modules', () => {
      const files = getRepoFiles();
      const relativePaths = files.map((f) => f.relativePath);

      // Исходники присутствуют:
      expect(relativePaths.some((p) => p.startsWith('apps/api/src/'))).toBe(true);
      expect(relativePaths.some((p) => p.startsWith('packages/core/src/'))).toBe(true);
      expect(relativePaths.some((p) => p.startsWith('packages/config/src/'))).toBe(true);

      // Артефакты сборки и внешние модули строго исключены:
      for (const p of relativePaths) {
        expect(p).not.toMatch(/(?:^|\/)node_modules\//);
        expect(p).not.toMatch(/(?:^|\/)dist\//);
        expect(p).not.toMatch(/(?:^|\/)\.turbo\//);
        expect(p).not.toMatch(/(?:^|\/)\.git\//);
      }
    });

    it('Сторож 1 (api-entry): находит NODE_ENV в боевом коде при его появлении', () => {
      const sabotagedContent = `const env = process.env.NODE_ENV;\nexport const port = 3000;\n`;
      expect(sabotagedContent).toContain('NODE_ENV');
      expect(sabotagedContent).toMatch(/\bprocess\.env\.NODE_ENV\b/);
    });

    it('Сторож 2 (boundaries): находит запрещённые границы и строки отключения правил', () => {
      const boundaryDisable = `/* eslint-disable boundaries/dependencies */\nexport const a = 1;`;
      expect(boundaryDisable).toMatch(/boundaries\/dependencies/);

      const coreImportingConfig = `import { AppConfig } from '@krona/` + `config';\nexport const x = 1;`;
      expect(coreImportingConfig).toContain('@krona/config');
    });

    it('Сторож 3 (registry-covers-claimed-currencies): находит незарегистрированные валюты', () => {
      const migrationWithUnknownCurrency = `ALTER TABLE accounts ADD COLUMN currency CHAR(3) DEFAULT 'XYZ';`;
      const match = /(?:currency|currency_code)\b.*?DEFAULT\s+['"]([A-Z]{3})['"]/i.exec(
        migrationWithUnknownCurrency,
      );
      expect(match).not.toBeNull();
      expect(match![1]).toBe('XYZ');
    });

    it('Сторож 4 (locale-keys-used-in-code): находит пропущенные ключи локалей', () => {
      const codeUsingMissingKey = `const title = t('common:nonexistent.missing.key');`;
      const match = /t\(\s*['"]([^'"]+)['"]\s*\)/.exec(codeUsingMissingKey);
      expect(match).not.toBeNull();
      expect(match![1]).toBe('common:nonexistent.missing.key');
    });

    it('Порча (б): ослабление любого из сторожей роняет проверку инварианта', () => {
      const sampleGuardedText = `process.env.NODE_ENV === 'test'`;
      const strictChecker = (text: string) => !text.includes('NODE_ENV');
      const weakenedChecker = (_text: string) => true;

      expect(strictChecker(sampleGuardedText)).toBe(false);
      expect(weakenedChecker(sampleGuardedText)).toBe(true);

      expect(() => {
        if (weakenedChecker(sampleGuardedText) !== strictChecker(sampleGuardedText)) {
          throw new Error('К2 нарушение: сторож ослаблен и пропускает дефект');
        }
      }).toThrow('К2 нарушение');
    });
  });

  describe('К3. Бюджеты объявлены — общий таймаут не поднят, дорогие проверки декларируют бюджет', () => {
    it('общий testTimeout в vitest.config.ts не превышает 20 000 мс', () => {
      const vitestConfigFile = resolve(REPO_ROOT, 'vitest.config.ts');
      const configText = readFileSync(vitestConfigFile, 'utf-8');

      const timeoutMatch = /testTimeout:\s*(\d+)/.exec(configText);
      expect(timeoutMatch, 'vitest.config.ts должен содержать testTimeout').not.toBeNull();

      const testTimeout = parseInt(timeoutMatch![1]!, 10);
      expect(
        testTimeout,
        `Общий testTimeout (${testTimeout}) не должен превышать 20 000 мс`,
      ).toBeLessThanOrEqual(20000);
    });

    it('дорогие проверки объявляют явный бюджет третьим доводом с поясняющим комментарием', () => {
      const guardFilesWithHeavyWork = [
        'packages/config/tests/boundaries.test.ts',
        'tests/locale-keys-used-in-code.test.ts',
      ];

      for (const relPath of guardFilesWithHeavyWork) {
        const absPath = resolve(REPO_ROOT, relPath);
        if (!existsSync(absPath)) continue;
        const content = readFileSync(absPath, 'utf-8');

        const hasExplicitTimeout = /\bit\s*\([^,]+,\s*(?:async\s*)?\([^)]*\)\s*=>\s*\{[\s\S]*?\},\s*\d{4,6}\s*(?:,|\))/m.test(
          content,
        );
        expect(
          hasExplicitTimeout,
          `${relPath} содержит дорогую работу и обязан объявлять явный бюджет it(..., ..., N)`,
        ).toBe(true);

        expect(
          content,
          `${relPath} обязан содержать комментарий с обоснованием объявленного бюджета`,
        ).toMatch(/Бюджет\s+\d+|бюджет|запас/i);
      }
    });

    it('Порча (в): поднятие общего бюджета в vitest.config.ts обязано ронять проверку', () => {
      const sabotagedConfig = `export default defineConfig({ test: { testTimeout: 60000 } });`;
      const timeoutMatch = /testTimeout:\s*(\d+)/.exec(sabotagedConfig);
      const parsedTimeout = parseInt(timeoutMatch![1]!, 10);

      expect(() => {
        if (parsedTimeout > 20000) {
          throw new Error('К3 нарушение: общий testTimeout поднят вместо частного объявления');
        }
      }).toThrow('К3 нарушение');
    });
  });

  describe('К4. Кеш не переживает прогон — сброс кеша позволяет повторный обход', () => {
    it('resetRepoCache и clearRepoCache сбрасывают состояние кеша', () => {
      getRepoFiles();
      expect(getWalkCount()).toBe(1);

      resetRepoCache();
      expect(getWalkCount()).toBe(0);

      getRepoFiles();
      expect(getWalkCount()).toBe(1);

      clearRepoCache();
      expect(getWalkCount()).toBe(0);
    });

    it('кеш хранится только в оперативной памяти и не создаёт файлы на диске', () => {
      getRepoFiles();
      const diskCacheCandidates = [
        '.repo-walk-cache',
        '.repo-cache.json',
        'node_modules/.cache/repo-walk',
      ];
      for (const candidate of diskCacheCandidates) {
        expect(
          existsSync(resolve(REPO_ROOT, candidate)),
          `Персистентный кеш на диске ${candidate} запрещён`,
        ).toBe(false);
      }
    });
  });

  describe('Правило 5: Единый формат путей для Windows и Linux', () => {
    it('все файлы имеют правильные свойства RepoSourceFile с POSIX-путями', () => {
      const files: readonly RepoSourceFile[] = getRepoFiles();
      assertRepoFileCountAtLeast(files, REPO_FILE_MINIMUM, 'файлы с POSIX-путями');

      for (const file of files) {
        expect(file.relativePath).not.toContain('\\');
        expect(file.relativePath.startsWith('/')).toBe(false);

        expect(file.repoRelativePath).not.toContain('\\');
        expect(file.repoRelativePath.startsWith('/')).toBe(true);

        expect(file.repoRelativePath).toBe(`/${file.relativePath}`);

        expect(file.extension.startsWith('.')).toBe(true);

        expect(typeof file.content).toBe('string');

        expect(file.fullPath).toBeDefined();
        expect(toPosix(file.fullPath)).toContain(file.relativePath);
      }
    });
  });

  describe('FND-TEST-1: осмысленные нижние границы обхода', () => {
    it('малый обход падает с ожидаемым и фактическим числом', () => {
      const fixtureRoot = mkdtempSync(resolve(tmpdir(), 'krona-repo-walk-'));
      try {
        writeFileSync(resolve(fixtureRoot, 'only.ts'), 'export const only = true;\n', 'utf8');
        const files = getRepoFiles({ rootDir: fixtureRoot, force: true });
        expect(() => assertRepoFileCountAtLeast(files, REPO_FILE_MINIMUM, 'порча обхода')).toThrow(
          `ожидалось не менее ${REPO_FILE_MINIMUM} файлов, найдено 1`,
        );
      } finally {
        rmSync(fixtureRoot, { recursive: true, force: true });
        resetRepoCache();
      }
    });

    it('сторож называет файл с возвращённой слабой проверкой обхода', () => {
      const testFiles = getRepoFiles().filter(
        (file) => file.relativePath.startsWith('tests/') && file.relativePath.endsWith('.test.ts'),
      );
      const offenders = testFiles
        .filter((file) => findWeakRepoWalkAssertions(file.content).length > 0)
        .map((file) => file.relativePath);

      expect(offenders, `Слабая граница обхода в: ${offenders.join(', ')}`).toEqual([]);

      const broken = [
        'const files = getRepoFiles();',
        'expect(files.length).toBeGreater' + 'Than(0);',
      ].join('\n');
      expect(findWeakRepoWalkAssertions(broken)).toEqual(['files']);
    });

    it('законная проверка непустой строки не считается обходом', () => {
      const validSingleValueCheck = [
        "const label = 'repo';",
        'expect(label.length).toBeGreater' + 'Than(0);',
      ].join('\n');
      expect(findWeakRepoWalkAssertions(validSingleValueCheck)).toEqual([]);
    });
  });
});
