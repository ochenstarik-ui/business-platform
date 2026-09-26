/**
 * FND-CORE-79: Сторож на повторы — сведённое к одному месту не должно размножиться обратно.
 *
 * Реестр сведённых определений и сторож обхода хранилища для выявления дубликатов.
 */

import ts from 'typescript';
import { getRepoFiles, type RepoSourceFile } from './repo-walk.js';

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
  /** Относительный POSIX-путь к файлу с единственным определением */
  readonly canonicalFile: string;
  /** Описание того, что сведено к одному месту */
  readonly description: string;
  /** Шаблоны устройства определения */
  readonly patterns?: readonly RegExp[];
  /** Ограничение области проверки (префикс пути), если сведение ограничено пакетом */
  readonly scope?: string;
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

/**
 * Нормализация пути к единому POSIX-формату (косые черты, без начального слеша).
 */
export function toPosix(pathStr: string): string {
  return pathStr.replace(/\\/g, '/');
}

export function normalizeRepoPath(pathStr: string, rootDir?: string): string {
  let p = toPosix(pathStr);
  if (rootDir) {
    const root = toPosix(rootDir).replace(/\/+$/, '');
    if (p === root) {
      p = '';
    } else if (p.startsWith(root + '/')) {
      p = p.slice(root.length + 1);
    }
  }
  return p.replace(/^\.?\/+/, '');
}

/**
 * Создаёт набор регулярных выражений, распознающих синтаксические конструкции определения символа.
 */
export function createDefinitionPatterns(symbol: string): readonly RegExp[] {
  return Object.freeze([
    // function, async function, export function, export default function
    new RegExp(`\\b(?:async\\s+)?function\\s*\\*?\\s*${symbol}\\b`),
    // const, let, var, export const/let/var
    new RegExp(`\\b(?:const|let|var)\\s+${symbol}\\b\\s*=`),
    // export { ... as symbol }
    new RegExp(`\\bexport\\s*\\{[^}]*\\bas\\s+${symbol}\\b[^}]*\\}`),
    // class, export class
    new RegExp(`\\bclass\\s+${symbol}\\b`),
  ]);
}

export function makeConsolidatedItem(
  symbol: string,
  canonicalFile: string,
  description: string,
  patterns?: readonly RegExp[],
  scope?: string,
): ConsolidatedItem {
  const canonical = normalizeRepoPath(canonicalFile);
  const pats = patterns ?? createDefinitionPatterns(symbol);
  return {
    symbol,
    canonicalFile: canonical,
    description,
    patterns: pats,
    ...(scope ? { scope: normalizeRepoPath(scope) } : {}),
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
  makeConsolidatedItem('CONSOLIDATED_REGISTRY', 'tests/repeat-guard.ts', 'реестр сведённых определений'),
  makeConsolidatedItem('generateUlid', 'packages/core/src/ulid.ts', 'генератор ULID'),
  makeConsolidatedItem('isUlid', 'packages/core/src/ulid.ts', 'проверка формы ULID'),
  makeConsolidatedItem(
    'deepFreeze',
    'packages/core/src/deep-freeze.ts',
    'глубокая заморозка объектов в ядре',
    undefined,
    'packages/core/src',
  ),
  makeConsolidatedItem(
    'isValidDate',
    'packages/core/src/valid-date.ts',
    'проверка валидности даты в ядре',
    undefined,
    'packages/core/src',
  ),
  makeConsolidatedItem(
    'validation',
    'apps/api/src/validation-error.ts',
    'функция создания ValidationError',
    undefined,
    'apps/api/src',
  ),
  makeConsolidatedItem(
    'timestamp',
    'apps/api/src/iso-timestamp.ts',
    'преобразование даты в ISO-строку',
    undefined,
    'apps/api/src',
  ),
  makeConsolidatedItem(
    'errorMessage',
    'apps/worker/src/error-message.ts',
    'извлечение текста ошибки в работнике',
    undefined,
    'apps/worker/src',
  ),
  makeConsolidatedItem(
    'isRecord',
    'packages/core/src/is-record.ts',
    'проверка объекта-записи в ядре',
    undefined,
    'packages/core/src',
  ),
  makeConsolidatedItem(
    'parseStrictInt',
    'packages/config/src/strict-int.ts',
    'разбор целого из окружения в пакете настроек',
  ),
  makeConsolidatedItem(
    'requiredText',
    'apps/api/src/required-text.ts',
    'проверка обязательного текстового поля в api',
    undefined,
    'apps/api/src',
  ),
  makeConsolidatedItem(
    'compareAsc',
    'apps/api/src/compare-asc.ts',
    'сравнение строк по возрастанию без localeCompare',
    undefined,
    'apps/api/src',
  ),
  makeConsolidatedItem(
    'fail',
    'packages/core/src/fail.ts',
    'функция создания ошибки валидации в ядре',
    undefined,
    'packages/core/src',
  ),
  makeConsolidatedItem(
    'isUnsafeKey',
    'packages/config/src/unsafe-key.ts',
    'отсев опасных ключей в пакете настроек',
    undefined,
    'packages/config/src',
  ),
  makeConsolidatedItem(
    'isValidFieldType',
    'packages/core/src/valid-field-type.ts',
    'проверка допустимости вида поля в ядре',
    undefined,
    'packages/core/src',
  ),
  makeConsolidatedItem(
    'isPlainObject',
    'packages/config/src/plain-object.ts',
    'проверка простого объекта в пакете настроек',
    undefined,
    'packages/config/src',
  ),
  makeConsolidatedItem(
    'snakeToCamel',
    'packages/db/src/name-case.ts',
    'преобразование змеиного регистра в верблюжий в базе',
    undefined,
    'packages/db/src',
  ),
  makeConsolidatedItem(
    'camelToSnake',
    'packages/db/src/name-case.ts',
    'преобразование верблюжьего регистра в змеиный в базе',
    undefined,
    'packages/db/src',
  ),
  makeConsolidatedItem(
    'parseQValue',
    'apps/api/src/header-params.ts',
    'разбор q-значений в заголовках',
    undefined,
    'apps/api/src',
  ),
  makeConsolidatedItem(
    'splitRespectingQuotes',
    'apps/api/src/header-params.ts',
    'разделение параметров заголовков с учётом кавычек',
    undefined,
    'apps/api/src',
  ),
  makeConsolidatedItem(
    'parseAllowedSet',
    'packages/db/src/column-allowlist.ts',
    'разбор набора разрешённых столбцов в базе',
    undefined,
    'packages/db/src',
  ),
  makeConsolidatedItem(
    'validateReturning',
    'packages/db/src/column-allowlist.ts',
    'валидация предложения RETURNING в базе',
    undefined,
    'packages/db/src',
  ),
  makeConsolidatedItem(
    'isValidDateString',
    'packages/core/src/field-date-string.ts',
    'проверка строки календарной даты в ядре',
    undefined,
    'packages/core/src',
  ),
  makeConsolidatedItem(
    'isValidDateTimeString',
    'packages/core/src/field-date-string.ts',
    'проверка строки даты-времени в ядре',
    undefined,
    'packages/core/src',
  ),
]);

/**
 * Проверяет, является ли файл боевым исходником, исключая тесты и артефакты сборки.
 */
function isSourceFile(file: RepoSourceFile): boolean {
  const ext = file.extension;
  if (!['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'].includes(ext)) {
    return false;
  }
  const rel = normalizeRepoPath(file.relativePath);
  if (rel.endsWith('.d.ts')) {
    return false;
  }
  const name = rel.split('/').pop() ?? '';
  if (name.includes('.test.') || name.includes('.spec.')) {
    return false;
  }
  return true;
}

/**
 * Извлекает строку текста по номеру (1-based) для сниппета.
 */
function getLineSnippet(content: string, line: number): string {
  const lines = content.split('\n');
  return (lines[line - 1] ?? '').trim();
}

/**
 * Поиск всех определений заданного символа в одном файле.
 */
export function findDefinitionsInFile(
  symbol: string,
  file: RepoSourceFile,
): readonly DefinitionOccurrence[] {
  const occurrences: DefinitionOccurrence[] = [];
  const relPath = normalizeRepoPath(file.relativePath);
  const content = file.content;

  if (!content.includes(symbol)) {
    return occurrences;
  }

  let sf: ts.SourceFile | null = null;
  try {
    sf = ts.createSourceFile(
      relPath,
      content,
      ts.ScriptTarget.Latest,
      true,
    );
  } catch {
    sf = null;
  }

  if (sf) {
    const seenLines = new Set<number>();

    const visit = (node: ts.Node): void => {
      // 1. FunctionDeclaration
      if (ts.isFunctionDeclaration(node) && node.name && node.name.text === symbol) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        if (!seenLines.has(line)) {
          seenLines.add(line);
          occurrences.push({
            symbol,
            file: relPath,
            line,
            kind: 'function',
            snippet: getLineSnippet(content, line),
          });
        }
      }
      // 2. ClassDeclaration
      else if (ts.isClassDeclaration(node) && node.name && node.name.text === symbol) {
        const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
        if (!seenLines.has(line)) {
          seenLines.add(line);
          occurrences.push({
            symbol,
            file: relPath,
            line,
            kind: 'class',
            snippet: getLineSnippet(content, line),
          });
        }
      }
      // 3. VariableDeclaration (только на уровне модуля или если значение — функция)
      else if (ts.isVariableDeclaration(node)) {
        const stmt = node.parent?.parent;
        const isTopLevel = stmt?.parent && (ts.isSourceFile(stmt.parent) || ts.isModuleBlock(stmt.parent));
        const isFnInit = node.initializer && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer));
        if (!isTopLevel && !isFnInit) {
          // Игнорируем локальные нефункциональные переменные внутри тел функций (например, const timestamp = now())
          ts.forEachChild(node, visit);
          return;
        }
        if (ts.isIdentifier(node.name) && node.name.text === symbol) {
          const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
          if (!seenLines.has(line)) {
            seenLines.add(line);
            occurrences.push({
              symbol,
              file: relPath,
              line,
              kind: 'variable',
              snippet: getLineSnippet(content, line),
            });
          }
        } else if (ts.isObjectBindingPattern(node.name) || ts.isArrayBindingPattern(node.name)) {
          for (const elem of node.name.elements) {
            if (ts.isBindingElement(elem) && ts.isIdentifier(elem.name) && elem.name.text === symbol) {
              const line = sf.getLineAndCharacterOfPosition(elem.getStart(sf)).line + 1;
              if (!seenLines.has(line)) {
                seenLines.add(line);
                occurrences.push({
                  symbol,
                  file: relPath,
                  line,
                  kind: 'variable',
                  snippet: getLineSnippet(content, line),
                });
              }
            }
          }
        }
      }
      // 4. ExportSpecifier (e.g. export { y as x })
      else if (ts.isExportSpecifier(node)) {
        // node.propertyName - исходный локальный символ (y)
        // node.name - экспортируемое имя (x)
        if (node.propertyName && node.name.text === symbol && node.propertyName.text !== symbol) {
          const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
          if (!seenLines.has(line)) {
            seenLines.add(line);
            occurrences.push({
              symbol,
              file: relPath,
              line,
              kind: 'export-alias',
              snippet: getLineSnippet(content, line),
            });
          }
        }
      }

      ts.forEachChild(node, visit);
    };

    visit(sf);
  }

  // Если AST не удалось построить (например, невалидный синтаксис фрагмента кода),
  // используем регулярные выражения по строкам без комментариев
  if (!sf) {
    const patterns = createDefinitionPatterns(symbol);
    const lines = content.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const lineText = lines[i];
      const trimmed = lineText.trim();
      if (trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) {
        continue;
      }
      for (const pat of patterns) {
        if (pat.test(lineText)) {
          occurrences.push({
            symbol,
            file: relPath,
            line: i + 1,
            kind: 'other',
            snippet: trimmed,
          });
          break;
        }
      }
    }
  }

  return occurrences;
}

/**
 * Поиск всех определений заданного символа во множестве файлов.
 */
export function findDefinitions(
  symbol: string,
  files: readonly RepoSourceFile[],
): readonly DefinitionOccurrence[] {
  const result: DefinitionOccurrence[] = [];
  for (const file of files) {
    const defs = findDefinitionsInFile(symbol, file);
    for (const d of defs) {
      result.push(d);
    }
  }
  return result;
}

/**
 * Проверка хранилища на отсутствие повторных определений сведённых вещей.
 */
export function checkRepeats(options?: RepeatGuardOptions): RepeatCheckResult {
  const registry = options?.registry ?? CONSOLIDATED_REGISTRY;
  const violations: RepeatViolation[] = [];
  const problems: string[] = [];

  // К5. Реестр не пуст. Пустой реестр — отказ, а не успех.
  if (registry.length === 0) {
    const emptyMsg = 'Реестр сведённого пуст: реестр обязан содержать хотя бы одну запись';
    problems.push(emptyMsg);
    if (options?.throwOnError) {
      throw new Error(emptyMsg);
    }
    return {
      ok: false,
      violations: [],
      problems,
      checkedCount: 0,
    };
  }

  const filesToCheck = options?.files
    ? options.files
    : getRepoFiles({ rootDir: options?.rootDir }).filter(isSourceFile);

  for (const item of registry) {
    const canonical = normalizeRepoPath(item.canonicalFile);
    const itemFiles = item.scope
      ? filesToCheck.filter((f) => {
          const norm = normalizeRepoPath(f.relativePath);
          return norm === item.scope || norm.startsWith(item.scope + '/');
        })
      : filesToCheck;
    const allOccurrences = findDefinitions(item.symbol, itemFiles);

    const canonicalOccurrences = allOccurrences.filter(
      (occ) => normalizeRepoPath(occ.file) === canonical,
    );
    const nonCanonicalOccurrences = allOccurrences.filter(
      (occ) => normalizeRepoPath(occ.file) !== canonical,
    );

    // К4. Перенос законен. Если перенесено, а реестр нет — сторож падает и говорит, что дом изменился.
    if (canonicalOccurrences.length === 0) {
      if (nonCanonicalOccurrences.length > 0) {
        const first = nonCanonicalOccurrences[0];
        const msg = `Определение \`${item.symbol}\` в \`${first.file}:${first.line}\`: дом изменился, в реестре указан \`${canonical}\``;
        problems.push(msg);
        violations.push({
          symbol: item.symbol,
          canonicalFile: canonical,
          violatingFile: first.file,
          line: first.line,
          kind: first.kind,
          message: msg,
        });
      } else {
        const msg = `Определение \`${item.symbol}\` отсутствует в \`${canonical}\`: дом изменился`;
        problems.push(msg);
        violations.push({
          symbol: item.symbol,
          canonicalFile: canonical,
          violatingFile: '',
          line: 0,
          kind: 'missing',
          message: msg,
        });
      }
    }

    // К1, К2. Повтор ловится, признак определения а не имя.
    // Сообщение адресное: «Второе определение positiveLimit в apps/api/src/new-route.ts:14, единственное место — apps/api/src/pagination.ts»
    for (const occ of nonCanonicalOccurrences) {
      // Если это не было уже учтено как перенос (когда канонического вообще нет)
      const existing = violations.find(
        (v) => v.symbol === item.symbol && v.violatingFile === occ.file && v.line === occ.line,
      );
      if (!existing) {
        const msg = `Второе определение \`${item.symbol}\` в \`${occ.file}:${occ.line}\`, единственное место — \`${canonical}\``;
        problems.push(msg);
        violations.push({
          symbol: item.symbol,
          canonicalFile: canonical,
          violatingFile: occ.file,
          line: occ.line,
          kind: occ.kind,
          message: msg,
        });
      }
    }
  }

  const ok = problems.length === 0 && violations.length === 0;

  if (!ok && options?.throwOnError) {
    throw new Error(problems.join('\n'));
  }

  return {
    ok,
    violations,
    problems,
    checkedCount: registry.length,
  };
}

/**
 * Проверка инварианта отсутствия повторов: выбрасывает ошибку при любом нарушении.
 */
export function verifyNoRepeats(options?: RepeatGuardOptions): void {
  const result = checkRepeats({ ...options, throwOnError: false });
  if (!result.ok) {
    throw new Error(result.problems.join('\n'));
  }
}

/**
 * Синоним verifyNoRepeats для совместимости.
 */
export function guardAgainstRepeats(options?: RepeatGuardOptions): void {
  verifyNoRepeats(options);
}
