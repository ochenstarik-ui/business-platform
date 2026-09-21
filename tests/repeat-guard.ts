/**
 * FND-CORE-79: Сторож на повторы — сведённое к одному месту не должно размножиться обратно.
 *
 * Поверхность реестра сведённых определений и сторожа обхода хранилища.
 */

import type { RepoSourceFile } from './repo-walk.js';

export interface DefinitionOccurrence {
  /** Имя символа / идентификатора */
  readonly symbol: string;
  /** Относительный POSIX-путь к файлу */
  readonly file: string;
  /** Номер строки (1-based) */
  readonly line: number;
  /** Вид определения */
  readonly kind: 'function' | 'variable' | 'class' | 'export-alias' | 'other';
  /** Фрагмент строки с определением */
  readonly snippet?: string;
}

export interface ConsolidatedItem {
  /** Имя символа / идентификатора (например, 'positiveLimit') */
  readonly symbol: string;
  /** Псевдоним имени символа для совместимости */
  readonly name: string;
  /** Относительный POSIX-путь к файлу с единственным определением */
  readonly canonicalFile: string;
  /** Псевдоним канонического пути для совместимости */
  readonly canonicalPath: string;
  /** Псевдоним канонического пути для совместимости */
  readonly file: string;
  /** Описание того, что сведено к одному месту */
  readonly description: string;
  /** Шаблоны устройства определения */
  readonly patterns?: readonly RegExp[];
}

export interface RepeatViolation {
  /** Имя символа */
  readonly symbol: string;
  /** Относительный POSIX-путь к каноническому файлу */
  readonly canonicalFile: string;
  /** Относительный POSIX-путь к файлу со вторым определением */
  readonly violatingFile: string;
  /** Номер строки второго определения */
  readonly line: number;
  /** Вид определения */
  readonly kind: string;
  /** Адресное сообщение об ошибке */
  readonly message: string;
}

export interface RepeatCheckResult {
  /** Признак отсутствия нарушений */
  readonly ok: boolean;
  /** Список обнаруженных нарушений */
  readonly violations: readonly RepeatViolation[];
  /** Текстовые сообщения об ошибках / проблемах */
  readonly problems: readonly string[];
  /** Число проверенных записей реестра */
  readonly checkedCount: number;
}

export interface RepeatGuardOptions {
  /** Корень репозитория (по умолчанию определяется автоматически) */
  readonly rootDir?: string;
  /** Набор файлов для проверки (по умолчанию все исходники через repo-walk) */
  readonly files?: readonly RepoSourceFile[];
  /** Реестр сведённого (по умолчанию CONSOLIDATED_REGISTRY) */
  readonly registry?: readonly ConsolidatedItem[];
  /** Выбрасывать ли ошибку при наличии нарушений */
  readonly throwOnError?: boolean;
}

export function makeConsolidatedItem(
  symbol: string,
  canonicalFile: string,
  description: string,
  patterns?: readonly RegExp[],
): ConsolidatedItem {
  return {
    symbol,
    name: symbol,
    canonicalFile,
    canonicalPath: canonicalFile,
    file: canonicalFile,
    description,
    patterns,
  };
}

export const CONSOLIDATED_REGISTRY: readonly ConsolidatedItem[] = Object.freeze([
  makeConsolidatedItem('positiveLimit', 'apps/api/src/pagination.ts', 'ограничение размера страницы'),
  makeConsolidatedItem('CURRENCY_MINOR_UNITS', 'packages/core/src/currency-registry.ts', 'шкала знаков валюты'),
  makeConsolidatedItem('isUniqueViolation', 'apps/api/src/db-errors.ts', 'опознание ошибки уникальности'),
  makeConsolidatedItem('parseQueryRows', 'apps/worker/src/db-rows.ts', 'разбор ответа базы у работника'),
  makeConsolidatedItem('BUILTIN_ROUTE_ROOTS', 'apps/api/src/caddy.ts', 'список встроенных маршрутов'),
  makeConsolidatedItem('findTenantLoginPrincipal', 'apps/api/src/login-principal.ts', 'запрос о входе'),
  makeConsolidatedItem('getRepoFiles', 'tests/repo-walk.ts', 'обход хранилища для сторожей'),
]);

export const REPEATS_REGISTRY = CONSOLIDATED_REGISTRY;
export const DEDUP_REGISTRY = CONSOLIDATED_REGISTRY;

export function createConsolidatedItem(_input: {
  symbol: string;
  canonicalFile: string;
  description: string;
  patterns?: readonly RegExp[];
}): ConsolidatedItem {
  throw new Error('не реализовано: createConsolidatedItem');
}

export function createDefinitionPatterns(_symbol: string): readonly RegExp[] {
  throw new Error('не реализовано: createDefinitionPatterns');
}

export function findDefinitionsInFile(
  _symbol: string,
  _file: RepoSourceFile,
): readonly DefinitionOccurrence[] {
  throw new Error('не реализовано: findDefinitionsInFile');
}

export function findDefinitions(
  _symbol: string,
  _files: readonly RepoSourceFile[],
): readonly DefinitionOccurrence[] {
  throw new Error('не реализовано: findDefinitions');
}

export function checkRepeats(_options?: RepeatGuardOptions): RepeatCheckResult {
  throw new Error('не реализовано: checkRepeats');
}

export function verifyNoRepeats(_options?: RepeatGuardOptions): void {
  throw new Error('не реализовано: verifyNoRepeats');
}

export function guardAgainstRepeats(_options?: RepeatGuardOptions): void {
  throw new Error('не реализовано: guardAgainstRepeats');
}
