/**
 * FND-CORE-77: Общее средство обхода хранилища для проверок-сторожей.
 *
 * Выполняет обход исходников ровно один раз за тестовый прогон и кеширует
 * список файлов с содержимым. Сторожа читают данные отсюда, не обходя дерево повторно.
 */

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

/**
 * Возвращает список всех файлов исходного кода хранилища с содержимым.
 * Обход файловой системы выполняется ровно один раз за тестовый прогон,
 * результат кешируется в пределах текущего прогона.
 */
export function getRepoFiles(_options?: RepoWalkOptions): readonly RepoSourceFile[] {
  throw new Error('не реализовано');
}

/**
 * Синоним getRepoFiles для совместимости.
 */
export function getRepoSourceFiles(_options?: RepoWalkOptions): readonly RepoSourceFile[] {
  throw new Error('не реализовано');
}

/**
 * Возвращает боевые файлы исходников (ts/tsx без .test., .spec., .d.ts).
 * Если указан subDir (например, 'apps/api/src' или 'packages'), фильтрует по этому каталогу.
 */
export function getProductionSourceFiles(_subDir?: string): readonly RepoSourceFile[] {
  throw new Error('не реализовано');
}

/**
 * Возвращает исходные файлы по предикату или подстроке пути.
 */
export function getSourceFiles(
  _filter?: string | ((file: RepoSourceFile) => boolean),
): readonly RepoSourceFile[] {
  throw new Error('не реализовано');
}

/**
 * Возвращает количество выполненных обходов хранилища в текущем прогоне.
 */
export function getWalkCount(): number {
  throw new Error('не реализовано');
}

/**
 * Сбрасывает кеш обхода хранилища (для изоляции тестов кеширования).
 */
export function resetRepoCache(): void {
  throw new Error('не реализовано');
}

/**
 * Синоним resetRepoCache.
 */
export function clearRepoCache(): void {
  throw new Error('не реализовано');
}
