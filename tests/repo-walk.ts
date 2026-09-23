/**
 * FND-CORE-77: Общее средство обхода хранилища для проверок-сторожей.
 *
 * Выполняет обход исходников ровно один раз за тестовый прогон и кеширует
 * список файлов с содержимым. Сторожа читают данные отсюда, не обходя дерево повторно.
 */

import {
  readdirSync,
  readFileSync,
} from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface RepoSourceFile {
  /** Абсолютный путь к файлу */
  readonly fullPath: string;
  /** Относительный POSIX-путь от корня хранилища без начального слэша (e.g. 'packages/core/src/index.ts') */
  readonly relativePath: string;
  /** Относительный POSIX-путь от корня хранилища с начальным слэшем (e.g. '/packages/core/src/index.ts') */
  readonly repoRelativePath: string;
  /** Содержимое файла в кодировке utf-8 */
  readonly content: string;
  /** Расширение файла с точкой (e.g. '.ts', '.tsx', '.sql') */
  readonly extension: string;
}

export interface RepoWalkOptions {
  /** Корень хранилища (по умолчанию определяется автоматически) */
  readonly rootDir?: string;
  /** Принудительный сброс кеша перед обходом */
  readonly force?: boolean;
}

/** Проверяет, что обход вернул не меньше ожидаемого числа файлов. */
export function assertRepoFileCountAtLeast(
  files: readonly RepoSourceFile[],
  minimum: number,
  label: string,
): void {
  if (files.length < minimum) {
    throw new Error(`${label}: ожидалось не менее ${minimum} файлов, найдено ${files.length}`);
  }
}

const currentDir = dirname(fileURLToPath(import.meta.url));
const defaultRepoRoot = resolve(currentDir, '..');

const IGNORE_DIRS = new Set([
  'node_modules',
  'dist',
  '.git',
  '.turbo',
  'coverage',
  '.gemini',
  'scratch',
  'agents',
  '.next',
  '.cache',
]);

const SOURCE_EXTS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.sql',
]);

function toPosix(pathStr: string): string {
  return pathStr.replace(/\\/g, '/');
}

const GLOBAL_CACHE_KEY = Symbol.for('krona.repo-walk.cache');
const GLOBAL_COUNT_KEY = Symbol.for('krona.repo-walk.walkCount');

interface RepoWalkGlobalState {
  [GLOBAL_CACHE_KEY]?: readonly RepoSourceFile[] | null;
  [GLOBAL_COUNT_KEY]?: number;
}

const globalState = globalThis as unknown as RepoWalkGlobalState;

function walkDirectory(dir: string, repoRoot: string, result: RepoSourceFile[]): void {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (IGNORE_DIRS.has(entry.name) || entry.name.startsWith('.trash_')) {
        continue;
      }
      walkDirectory(join(dir, entry.name), repoRoot, result);
    } else if (entry.isFile()) {
      const ext = extname(entry.name);
      if (SOURCE_EXTS.has(ext) && !entry.name.endsWith('.d.ts')) {
        const fullPath = resolve(dir, entry.name);
        const rel = toPosix(relative(repoRoot, fullPath));
        const repoRel = rel.startsWith('/') ? rel : `/${rel}`;
        try {
          const content = readFileSync(fullPath, 'utf8');
          result.push({
            fullPath,
            relativePath: rel,
            repoRelativePath: repoRel,
            content,
            extension: ext,
          });
        } catch {
          // ignore unreadable file
        }
      }
    }
  }
}

/**
 * Возвращает список всех файлов исходного кода хранилища с содержимым.
 * Обход файловой системы выполняется ровно один раз за тестовый прогон,
 * результат кешируется в оперативной памяти в пределах текущего прогона.
 */
export function getRepoFiles(options?: RepoWalkOptions): readonly RepoSourceFile[] {
  if (options?.force) {
    resetRepoCache();
  }

  const cached = globalState[GLOBAL_CACHE_KEY];
  if (cached) {
    return cached;
  }

  const root = options?.rootDir ? resolve(options.rootDir) : defaultRepoRoot;
  const files: RepoSourceFile[] = [];
  walkDirectory(root, root, files);

  globalState[GLOBAL_COUNT_KEY] = (globalState[GLOBAL_COUNT_KEY] ?? 0) + 1;
  globalState[GLOBAL_CACHE_KEY] = files;

  return files;
}

/**
 * Синоним getRepoFiles для совместимости.
 */
export function getRepoSourceFiles(options?: RepoWalkOptions): readonly RepoSourceFile[] {
  return getRepoFiles(options);
}

/**
 * Возвращает боевые файлы исходников (ts/tsx без .test., .spec., .d.ts).
 * Если указан subDir (например, 'apps/api/src' или 'packages'), фильтрует по этому каталогу.
 */
export function getProductionSourceFiles(subDir?: string): readonly RepoSourceFile[] {
  const all = getRepoFiles();
  const normSubDir = subDir ? toPosix(subDir).replace(/^\/+|\/+$/g, '') : null;
  return all.filter((file) => {
    if (normSubDir) {
      if (!file.relativePath.startsWith(`${normSubDir}/`) && file.relativePath !== normSubDir) {
        return false;
      }
    }
    const ext = file.extension;
    if (ext !== '.ts' && ext !== '.tsx') {
      return false;
    }
    const name = file.relativePath.split('/').pop() ?? '';
    if (name.includes('.test.') || name.includes('.spec.') || name.endsWith('.d.ts')) {
      return false;
    }
    if (file.relativePath.includes('/tests/') || file.relativePath.includes('/__tests__/')) {
      return false;
    }
    return true;
  });
}

/**
 * Возвращает исходные файлы по предикату или подстроке пути.
 */
export function getSourceFiles(
  filter?: string | ((file: RepoSourceFile) => boolean),
): readonly RepoSourceFile[] {
  const all = getRepoFiles();
  if (!filter) return all;
  if (typeof filter === 'function') {
    return all.filter(filter);
  }
  const norm = toPosix(filter).replace(/^\/+|\/+$/g, '');
  return all.filter((file) => file.relativePath.startsWith(`${norm}/`) || file.relativePath === norm);
}

/**
 * Возвращает количество выполненных обходов хранилища в текущем прогоне.
 */
export function getWalkCount(): number {
  return globalState[GLOBAL_COUNT_KEY] ?? 0;
}

/**
 * Сбрасывает кеш обхода хранилища (для изоляции тестов кеширования).
 */
export function resetRepoCache(): void {
  globalState[GLOBAL_CACHE_KEY] = null;
  globalState[GLOBAL_COUNT_KEY] = 0;
}

/**
 * Синоним resetRepoCache.
 */
export function clearRepoCache(): void {
  resetRepoCache();
}
