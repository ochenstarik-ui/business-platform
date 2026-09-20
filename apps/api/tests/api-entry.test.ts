import { readdir, readFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

import { isEntryModule as coreIsEntryModule } from '@krona/core';
import * as apiIndex from '../src/index.js';
import { isEntryModule } from '../src/index.js';

const currentDir = dirname(fileURLToPath(import.meta.url));
const apiDir = resolve(currentDir, '..');
const repoRoot = resolve(apiDir, '../..');
const apiSrcDir = resolve(apiDir, 'src');
const apiIndexFile = resolve(apiSrcDir, 'index.ts');

interface SourceFile {
  readonly fullPath: string;
  readonly repoRelativePath: string;
}

/**
 * Приводит любой путь к файлу (Windows или POSIX) к относительному POSIX-пути
 * от корня хранилища, начинающемуся со слэша (например, '/packages/core/src/entry.ts').
 * Заменяет обратные косые черты на прямые и отрезает корень хранилища.
 */
function toRepoRelativePath(filePath: string): string {
  const normFile = filePath.replaceAll('\\', '/');
  const normRoot = repoRoot.replaceAll('\\', '/');
  let rel = normFile;
  if (rel.toLowerCase().startsWith(normRoot.toLowerCase())) {
    rel = rel.slice(normRoot.length);
  } else {
    rel = normFile.replace(normRoot, '');
  }
  return rel.startsWith('/') ? rel : `/${rel}`;
}

async function getProductionSourceFiles(dir: string): Promise<SourceFile[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  return entries
    .filter(
      (entry) =>
        entry.isFile() &&
        (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) &&
        !entry.name.endsWith('.d.ts') &&
        !entry.name.endsWith('.test.ts') &&
        !entry.name.endsWith('.spec.ts'),
    )
    .map((entry) => {
      const fullPath = resolve(entry.parentPath || dir, entry.name);
      return {
        fullPath,
        repoRelativePath: toRepoRelativePath(fullPath),
      };
    });
}

describe('FND-API-80: боевой код апи не узнаёт испытательное окружение', () => {
  describe('Критерий 1 и 2: отсутствие NODE_ENV в боевом коде и самопадающая проверка', () => {
    it('поиск по apps/api/src не находит NODE_ENV в боевом коде', async () => {
      const apiFiles = await getProductionSourceFiles(apiSrcDir);
      expect(apiFiles.length).toBeGreaterThan(0);

      const violations: string[] = [];
      for (const file of apiFiles) {
        const text = await readFile(file.fullPath, 'utf-8');
        if (text.includes('NODE_ENV')) {
          violations.push(file.repoRelativePath);
        }
      }

      expect(
        violations,
        `Обнаружено обращение к NODE_ENV в боевом коде apps/api: ${violations.join(', ')}`,
      ).toEqual([]);
    });

    it('поиск по packages/*/src не находит NODE_ENV в боевом коде', async () => {
      const packagesDir = resolve(repoRoot, 'packages');
      const entries = await readdir(packagesDir, { withFileTypes: true });
      const pkgSrcDirs = entries
        .filter((e) => e.isDirectory())
        .map((e) => resolve(packagesDir, e.name, 'src'));

      const allFiles: SourceFile[] = [];
      for (const srcDir of pkgSrcDirs) {
        try {
          const files = await getProductionSourceFiles(srcDir);
          allFiles.push(...files);
        } catch {
          // у некоторых пакетов может не быть src
        }
      }

      expect(allFiles.length).toBeGreaterThan(0);

      const violations: string[] = [];
      for (const file of allFiles) {
        const text = await readFile(file.fullPath, 'utf-8');
        if (text.includes('NODE_ENV')) {
          violations.push(file.repoRelativePath);
        }
      }

      expect(
        violations,
        `Обнаружено обращение к NODE_ENV в боевом коде packages/**: ${violations.join(', ')}`,
      ).toEqual([]);
    });

    it('проверка сама падает, если обращение к имени окружения вернётся в apps/api/src/index.ts', async () => {
      const content = await readFile(apiIndexFile, 'utf-8');
      expect(content, 'index.ts содержит NODE_ENV').not.toContain('NODE_ENV');
      expect(content, 'index.ts обращается к process.env.NODE_ENV').not.toMatch(/\bprocess\.env\.NODE_ENV\b/);
    });
  });

  describe('Критерий 3 — Порча 1: условие запуска снова смотрит на имя окружения', () => {
    it('условие прямого запуска в apps/api/src/index.ts использует только isEntryModule(import.meta.url, process.argv)', async () => {
      const content = await readFile(apiIndexFile, 'utf-8');
      expect(content).toMatch(/if\s*\(\s*isEntryModule\(import\.meta\.url,\s*process\.argv\)\s*\)/);
      expect(content).not.toMatch(/NODE_ENV\s*!==?\s*['"]test['"]/);
    });

    it('isEntryModule не меняет поведение при разных значениях NODE_ENV', () => {
      const originalEnv = process.env.NODE_ENV;
      const script = resolve(apiDir, 'dist/index.js');
      const url = pathToFileURL(script).href;

      try {
        process.env.NODE_ENV = 'test';
        expect(isEntryModule(url, ['node', script])).toBe(true);

        process.env.NODE_ENV = 'production';
        expect(isEntryModule(url, ['node', script])).toBe(true);

        delete process.env.NODE_ENV;
        expect(isEntryModule(url, ['node', script])).toBe(true);
      } finally {
        process.env.NODE_ENV = originalEnv;
      }
    });
  });

  describe('Критерий 3 — Порча 2: адрес собирается склейкой строк и ломается на путях с косыми чертами', () => {
    it('apps/api/src/index.ts не использует строковую склейку file://${...}', async () => {
      const content = await readFile(apiIndexFile, 'utf-8');
      expect(content).not.toMatch(/file:\/\/\$\{/);
    });

    it('isEntryModule корректно распознаёт относительный путь, на котором строковая склейка даёт сбой', () => {
      const script = resolve(process.cwd(), 'apps/api/dist/index.js');
      const relativeScript = 'apps/api/dist/index.js';
      const url = pathToFileURL(script).href;

      // Нормальное сравнение адресов через isEntryModule разрешает относительный путь
      expect(isEntryModule(url, ['node', relativeScript])).toBe(true);
      expect(isEntryModule(url, ['node', `./${relativeScript}`])).toBe(true);

      // Проверка строковой склейки: 'file://${argv[1]}' дала бы 'file://apps/api/dist/index.js',
      // что не равно url 'file:///...'
      const naiveStringConcat = `file://${relativeScript}`;
      expect(url).not.toBe(naiveStringConcat);
    });

    it('isEntryModule корректно работает с системным разделителем путей этой системы', () => {
      const script = resolve(process.cwd(), 'apps/api/dist/index.js');
      const url = pathToFileURL(script).href;
      const scriptWithSep = script.split('/').join(sep);
      expect(isEntryModule(url, ['node', scriptWithSep])).toBe(true);
    });
  });

  describe('Критерий 3 — Порча 3: при ввозе пакета апи самозапуск не срабатывает', () => {
    it('isEntryModule возвращает false для адреса модуля апи при вызове с process.argv текущего процесса', () => {
      const apiModuleTsUrl = new URL('../src/index.ts', import.meta.url).href;
      const apiModuleJsUrl = new URL('../src/index.js', import.meta.url).href;

      expect(isEntryModule(apiModuleTsUrl, process.argv)).toBe(false);
      expect(isEntryModule(apiModuleJsUrl, process.argv)).toBe(false);
    });

    it('ввоз пакета апи экспортирует функцию isEntryModule на своей поверхности', () => {
      expect(typeof apiIndex.isEntryModule).toBe('function');
      expect(apiIndex.isEntryModule).toBe(isEntryModule);
    });

    it('в текущем тестовом процессе самозапуск апи не был вызван', () => {
      const entryUrl = new URL('../src/index.ts', import.meta.url).href;
      expect(isEntryModule(entryUrl, process.argv)).toBe(false);
    });

    it('при самозапуске на ввозе (порча 3) проверка прямого запуска роняет прогон', () => {
      const importedUrl = new URL('../src/index.ts', import.meta.url).href;
      const isDirectRun = isEntryModule(importedUrl, process.argv);
      expect(isDirectRun, 'модуль апи не должен считаться точкой прямого запуска при импорте').toBe(false);
    });
  });

  describe('Критерий замечания приёмки: единственная реализация в репозитории', () => {
    it('нормализует пути к posix-виду при разделителях Windows и Linux', () => {
      expect(toRepoRelativePath(`${repoRoot}/packages/core/src/entry.ts`)).toBe(
        '/packages/core/src/entry.ts',
      );
      // Стиль обратных косых черт Windows:
      const winRepoRoot = repoRoot.replaceAll('/', '\\');
      const winFilePath = `${winRepoRoot}\\packages\\core\\src\\entry.ts`;
      expect(toRepoRelativePath(winFilePath)).toBe('/packages/core/src/entry.ts');
    });

    it('поиск по хранилищу находит ровно одну реализацию опознания запуска (в packages/core)', async () => {
      const appsDir = resolve(repoRoot, 'apps');
      const packagesDir = resolve(repoRoot, 'packages');
      const appsEntries = await readdir(appsDir, { withFileTypes: true });
      const pkgEntries = await readdir(packagesDir, { withFileTypes: true });
      const allSrcDirs = [
        ...appsEntries.filter((e) => e.isDirectory()).map((e) => resolve(appsDir, e.name, 'src')),
        ...pkgEntries.filter((e) => e.isDirectory()).map((e) => resolve(packagesDir, e.name, 'src')),
      ];
      const allFiles: SourceFile[] = [];
      for (const d of allSrcDirs) {
        try {
          const files = await getProductionSourceFiles(d);
          allFiles.push(...files);
        } catch {
          // у некоторых пакетов может не быть src
        }
      }

      const entryImplFiles: string[] = [];
      for (const file of allFiles) {
        const text = await readFile(file.fullPath, 'utf-8');
        if (/\bfunction\s+isEntryModule\b/.test(text)) {
          entryImplFiles.push(file.repoRelativePath);
        }
      }

      expect(entryImplFiles).toEqual(['/packages/core/src/entry.ts']);
    });

    it('копия у работника отсутствует (apps/worker/src/entry.ts удалён)', async () => {
      const { existsSync } = await import('node:fs');
      const workerEntryFile = resolve(repoRoot, 'apps/worker/src/entry.ts');
      expect(existsSync(workerEntryFile), 'apps/worker/src/entry.ts не должен существовать').toBe(false);
    });

    it('апи вывозит ту же каноническую функцию isEntryModule из ядра @krona/core', () => {
      expect(apiIndex.isEntryModule).toBe(coreIsEntryModule);
    });
  });
});
