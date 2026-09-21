import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';

/**
 * Нормализация путей файловой системы:
 * приведение к POSIX-стилю (прямые слеши) в одном месте на файл
 * для одинакового поведения на Windows и Linux.
 */
const normalizePath = (p: string): string => p.replace(/\\/g, '/');

const ROOT = normalizePath(resolve('.'));
const LOCALES_DIR = join(ROOT, 'locales');
const CYRILLIC_REGEX = /[\u0400-\u04FF]/;
const PLACEHOLDER_REGEX = /\{\{\s*([^}]+?)\s*\}\}/g;
const PLURAL_FORM_RE = /^(.*)_(zero|one|two|few|many|other)$/;
const STUB_VALUES = new Set(['TODO', 'FIXME']);

interface CodeKeyUsage {
  file: string;
  line: number;
  key: string;
  namespace: string;
  path: string;
  hasColon: boolean;
}

/**
 * Рекурсивно собрать плоские ключи: path -> value
 */
function flattenJson(
  node: unknown,
  prefix = '',
  out = new Map<string, string>(),
): Map<string, string> {
  if (node !== null && typeof node === 'object' && !Array.isArray(node)) {
    for (const [key, child] of Object.entries(node as Record<string, unknown>)) {
      const path = prefix ? `${prefix}.${key}` : key;
      flattenJson(child, path, out);
    }
    return out;
  }
  if (typeof node === 'string') {
    out.set(prefix, node);
  }
  return out;
}

/**
 * Разбить плоские ключи на обычные пути и плюрал-группы (как в scripts/check-locales.mjs)
 */
function partitionKeys(flat: Map<string, string>): {
  regular: Set<string>;
  groups: Map<string, Map<string, string>>;
} {
  const regular = new Set<string>();
  const groups = new Map<string, Map<string, string>>();

  for (const path of flat.keys()) {
    const match = path.match(PLURAL_FORM_RE);
    if (!match) {
      regular.add(path);
      continue;
    }
    const base = match[1];
    const category = match[2];
    let forms = groups.get(base);
    if (!forms) {
      forms = new Map();
      groups.set(base, forms);
    }
    forms.set(category, path);
  }
  return { regular, groups };
}

/**
 * Загрузка всех JSON-файлов для заданной локали.
 * Возвращает Map: namespace -> (path -> string)
 */
function loadLocales(locale: 'ru' | 'en', baseDir = LOCALES_DIR): Map<string, Map<string, string>> {
  const dir = join(baseDir, locale);
  const result = new Map<string, Map<string, string>>();
  if (!existsSync(dir)) return result;

  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.json')) continue;
    const ns = name.slice(0, -5);
    try {
      const content = readFileSync(join(dir, name), 'utf8');
      const data = JSON.parse(content) as unknown;
      result.set(ns, flattenJson(data));
    } catch {
      // Игнорируем синтаксические ошибки при повреждённых файлах
    }
  }
  return result;
}

/**
 * Находит все файлы исходного кода в apps and packages (папки src).
 */
function findSourceFiles(rootDir = ROOT): string[] {
  const result: string[] = [];
  const searchDirs = ['apps', 'packages']
    .map((d) => join(rootDir, d))
    .filter((d) => existsSync(d));

  function walk(dir: string, inSrc = false) {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (
        entry.name === 'node_modules' ||
        entry.name === 'dist' ||
        entry.name === '.turbo' ||
        entry.name === '.git' ||
        entry.name === '.next' ||
        entry.name === 'tests' ||
        entry.name === '__tests__'
      ) {
        continue;
      }
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, inSrc || entry.name === 'src');
      } else if (entry.isFile()) {
        const normDir = normalizePath(dir);
        const isSrcFile = inSrc || normDir.includes('/src');
        if (
          isSrcFile &&
          /\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name) &&
          !/\.(test|spec)\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name) &&
          !entry.name.endsWith('.d.ts')
        ) {
          result.push(normalizePath(fullPath));
        }
      }
    }
  }

  for (const d of searchDirs) {
    const norm = normalizePath(d);
    walk(d, norm.endsWith('/src') || norm.includes('/src/'));
  }
  return result.sort();
}

/**
 * Парсит вызовы t(...) и i18n.t(...) из файлов исходников.
 */
function collectCodeKeys(
  files: string[],
  rootDir = ROOT,
): { staticKeys: CodeKeyUsage[]; dynamicCount: number } {
  const staticKeys: CodeKeyUsage[] = [];
  let dynamicCount = 0;

  for (const filePath of files) {
    let content: string;
    try {
      content = readFileSync(filePath, 'utf8');
    } catch {
      continue;
    }

    const fileRel = normalizePath(relative(rootDir, filePath));
    let fileDefaultNs = 'common';
    const nsMatch = content.match(/useTranslation\(\s*(?:\[\s*)?['"`]([^'"`]+)['"`]/);
    if (nsMatch) {
      fileDefaultNs = nsMatch[1];
    }

    const callRegex = /(?:^|[^a-zA-Z0-9_$])(?:i18n\.)?t\s*\(/g;
    let match: RegExpExecArray | null;
    while ((match = callRegex.exec(content)) !== null) {
      const parenIndex = match.index + match[0].lastIndexOf('(');
      const lineNumber = content.slice(0, parenIndex).split('\n').length;

      let i = parenIndex + 1;
      let parenDepth = 1;
      let braceDepth = 0;
      let bracketDepth = 0;
      let firstArgEnd = -1;
      let inString: string | null = null;
      let inInterpolation = 0;
      let isEscape = false;

      while (i < content.length && parenDepth > 0) {
        const ch = content[i];
        const next = content[i + 1];

        if (inString !== null) {
          if (isEscape) {
            isEscape = false;
          } else if (ch === '\\') {
            isEscape = true;
          } else if (inString === '`' && ch === '$' && next === '{') {
            inInterpolation++;
            i++;
          } else if (ch === inString && inInterpolation === 0) {
            inString = null;
          }
        } else {
          if (ch === "'" || ch === '"' || ch === '`') {
            inString = ch;
          } else if (ch === '(') {
            parenDepth++;
          } else if (ch === ')') {
            parenDepth--;
            if (parenDepth === 0 && firstArgEnd === -1) {
              firstArgEnd = i;
            }
          } else if (ch === '{') {
            braceDepth++;
          } else if (ch === '}') {
            if (inInterpolation > 0) {
              inInterpolation--;
            } else {
              braceDepth--;
            }
          } else if (ch === '[') {
            bracketDepth++;
          } else if (ch === ']') {
            bracketDepth--;
          } else if (
            ch === ',' &&
            parenDepth === 1 &&
            braceDepth === 0 &&
            bracketDepth === 0 &&
            inInterpolation === 0
          ) {
            if (firstArgEnd === -1) {
              firstArgEnd = i;
            }
          }
        }
        i++;
      }

      if (firstArgEnd === -1) continue;
      const firstArg = content.slice(parenIndex + 1, firstArgEnd).trim();

      const singleQuoteMatch = firstArg.match(/^'([^']*)'$/);
      const doubleQuoteMatch = firstArg.match(/^"([^"]*)"$/);
      const templateLiteralMatch = firstArg.match(/^`([^`$]*)`$/);

      const literal = singleQuoteMatch
        ? singleQuoteMatch[1]
        : doubleQuoteMatch
          ? doubleQuoteMatch[1]
          : templateLiteralMatch
            ? templateLiteralMatch[1]
            : null;

      if (literal !== null) {
        const colonIdx = literal.indexOf(':');
        const hasColon = colonIdx !== -1;
        const namespace = hasColon ? literal.slice(0, colonIdx) : fileDefaultNs;
        const path = hasColon ? literal.slice(colonIdx + 1) : literal;
        staticKeys.push({
          file: fileRel,
          line: lineNumber,
          key: literal,
          namespace,
          path,
          hasColon,
        });
      } else if (firstArg.length > 0) {
        dynamicCount++;
      }
    }
  }

  return { staticKeys, dynamicCount };
}

/**
 * Проверяет наличие статических ключей кода в дереве локалей.
 */
function findMissingKeysInTree(
  keys: CodeKeyUsage[],
  tree: Map<string, Map<string, string>>,
): Array<{ key: string; file: string; line: number; reason: string }> {
  const missing: Array<{ key: string; file: string; line: number; reason: string }> = [];
  const PLURAL_CATS = ['zero', 'one', 'two', 'few', 'many', 'other'];

  for (const item of keys) {
    const nsTree = tree.get(item.namespace);
    if (!nsTree) {
      if (item.hasColon) {
        missing.push({
          key: item.key,
          file: item.file,
          line: item.line,
          reason: `пространство «${item.namespace}» отсутствует`,
        });
      }
      continue;
    }

    let exists = nsTree.has(item.path);
    if (!exists) {
      for (const cat of PLURAL_CATS) {
        if (nsTree.has(`${item.path}_${cat}`)) {
          exists = true;
          break;
        }
      }
    }

    if (!exists) {
      missing.push({
        key: item.key,
        file: item.file,
        line: item.line,
        reason: `ключ «${item.path}» отсутствует в пространстве «${item.namespace}»`,
      });
    }
  }
  return missing;
}

function extractPlaceholders(text: string): Set<string> {
  const found = new Set<string>();
  for (const match of text.matchAll(PLACEHOLDER_REGEX)) {
    found.add(match[1].trim());
  }
  return found;
}

describe('FND-CORE-76: закрыть 45 дыр в переводах, найденных сторожем', () => {
  const EXPECTED_ORDERS_KEYS = [
    'title',
    'subtitle',
    'columns.number',
    'columns.customer',
    'columns.date',
    'columns.status',
    'columns.amount',
    'details.backToList',
    'details.title',
    'details.items',
    'details.item',
    'details.quantity',
    'details.price',
    'details.total',
    'details.grandTotal',
    'empty.title',
    'empty.description',
    'error.title',
    'error.retry',
    'search.label',
    'search.placeholder',
    'pagination.loadMore',
  ];

  describe('К1: Дыр не осталось', () => {
    it(
      'скрипт scripts/check-locales.mjs завершается чисто с кодом 0',
      () => {
        const run = spawnSync(process.execPath, ['scripts/check-locales.mjs'], {
          cwd: ROOT,
          encoding: 'utf8',
        });
        const out = normalizePath(run.stdout + run.stderr);
        expect(run.status).toBe(0);
        expect(out).toContain('OK: locales parity');
        expect(out).not.toContain('Найдено замечаний');
      },
      30000, // Бюджет 30 с: запуск процесса node scripts/check-locales.mjs
    );

    it('пространство orders заведено отдельным файлом orders.json и содержит все 22 требуемых ключа', () => {
      const ruTree = loadLocales('ru');
      const enTree = loadLocales('en');

      const ruOrders = ruTree.get('orders');
      const enOrders = enTree.get('orders');

      expect(ruOrders, 'файл locales/ru/orders.json должен существовать').toBeDefined();
      expect(enOrders, 'файл locales/en/orders.json должен существовать').toBeDefined();

      for (const expectedKey of EXPECTED_ORDERS_KEYS) {
        expect(
          ruOrders?.has(expectedKey),
          `ключ «${expectedKey}» должен присутствовать в locales/ru/orders.json`,
        ).toBe(true);
        expect(
          enOrders?.has(expectedKey),
          `ключ «${expectedKey}» должен присутствовать в locales/en/orders.json`,
        ).toBe(true);
      }
    });

    it('все ключи, запрашиваемые исходным кодом apps/** и packages/**, присутствуют в locales/ru', () => {
      const srcFiles = findSourceFiles(ROOT);
      const { staticKeys } = collectCodeKeys(srcFiles, ROOT);
      const ruTree = loadLocales('ru');

      const missingInRu = findMissingKeysInTree(staticKeys, ruTree);
      if (missingInRu.length > 0) {
        const formatted = missingInRu
          .map((m) => `  ${m.file}:${m.line} -> ${m.key} (${m.reason})`)
          .join('\n');
        expect.fail(`В locales/ru отсутствуют ключи, используемые в коде:\n${formatted}`);
      }
    });

    it('все ключи, запрашиваемые исходным кодом apps/** и packages/**, присутствуют в locales/en', () => {
      const srcFiles = findSourceFiles(ROOT);
      const { staticKeys } = collectCodeKeys(srcFiles, ROOT);
      const enTree = loadLocales('en');

      const missingInEn = findMissingKeysInTree(staticKeys, enTree);
      if (missingInEn.length > 0) {
        const formatted = missingInEn
          .map((m) => `  ${m.file}:${m.line} -> ${m.key} (${m.reason})`)
          .join('\n');
        expect.fail(`В locales/en отсутствуют ключи, используемые в коде:\n${formatted}`);
      }
    });
  });

  describe('К2: Парность сохранена и английский текст является переводом', () => {
    it('деревья locales/ru и locales/en имеют идентичный набор пространств и ключей с учётом плюрализации', () => {
      const ruTree = loadLocales('ru');
      const enTree = loadLocales('en');

      const ruNamespaces = [...ruTree.keys()].sort();
      const enNamespaces = [...enTree.keys()].sort();

      expect(ruNamespaces).toEqual(enNamespaces);

      for (const ns of ruNamespaces) {
        const ruFlat = ruTree.get(ns) || new Map<string, string>();
        const enFlat = enTree.get(ns) || new Map<string, string>();

        const ruParts = partitionKeys(ruFlat);
        const enParts = partitionKeys(enFlat);

        // Обычные (неплюральные) ключи совпадают 1:1
        expect(
          [...ruParts.regular].sort(),
          `Обычные ключи пространства «${ns}» должны совпадать в ru и en`,
        ).toEqual([...enParts.regular].sort());

        // Плюральные группы совпадают по базовому имени
        expect(
          [...ruParts.groups.keys()].sort(),
          `Плюральные группы пространства «${ns}» должны совпадать в ru и en`,
        ).toEqual([...enParts.groups.keys()].sort());
      }
    });

    it('английские тексты содержат перевод, а не дословную кириллицу', () => {
      const enTree = loadLocales('en');

      for (const [ns, keysMap] of enTree.entries()) {
        for (const [keyPath, value] of keysMap.entries()) {
          // Исключаем эндонимы языков
          if (keyPath === 'app.language' || keyPath.startsWith('app.language.')) {
            continue;
          }
          const hasCyrillic = CYRILLIC_REGEX.test(value);
          expect(
            hasCyrillic,
            `В английской локали «${ns}:${keyPath}» обнаружена непереведённая кириллица: «${value}»`,
          ).toBe(false);
        }
      }
    });

    it('плейсхолдеры {{...}} совпадают между ru и en во всех строках', () => {
      const ruTree = loadLocales('ru');
      const enTree = loadLocales('en');

      for (const [ns, ruKeys] of ruTree.entries()) {
        const enKeys = enTree.get(ns);
        if (!enKeys) continue;

        for (const [keyPath, ruValue] of ruKeys.entries()) {
          const enValue = enKeys.get(keyPath);
          if (!enValue) continue;

          const ruPlaceholders = extractPlaceholders(ruValue);
          const enPlaceholders = extractPlaceholders(enValue);

          expect(
            [...enPlaceholders].sort(),
            `Плейсхолдеры в «${ns}:${keyPath}» не совпадают: ru={${[...ruPlaceholders].join(', ')}}, en={${[...enPlaceholders].join(', ')}}`,
          ).toEqual([...ruPlaceholders].sort());
        }
      }
    });
  });

  describe('К3: Заглушек нет', () => {
    it('ни один ключ в locales/ru и locales/en не содержит пустой строки или пробелов', () => {
      for (const lang of ['ru', 'en'] as const) {
        const tree = loadLocales(lang);
        for (const [ns, keysMap] of tree.entries()) {
          for (const [keyPath, value] of keysMap.entries()) {
            expect(
              value.trim().length,
              `Ключ «${ns}:${keyPath}» в ${lang} не должен быть пустым`,
            ).toBeGreaterThan(0);
          }
        }
      }
    });

    it('ни один ключ не содержит явных заглушек (TODO, FIXME)', () => {
      for (const lang of ['ru', 'en'] as const) {
        const tree = loadLocales(lang);
        for (const [ns, keysMap] of tree.entries()) {
          for (const [keyPath, value] of keysMap.entries()) {
            const trimmed = value.trim();
            expect(
              STUB_VALUES.has(trimmed),
              `Ключ «${ns}:${keyPath}» в ${lang} содержит заглушку «${trimmed}»`,
            ).toBe(false);
          }
        }
      }
    });

    it('в заведённом пространстве orders нет заглушек «—» или «TODO»', () => {
      for (const lang of ['ru', 'en'] as const) {
        const tree = loadLocales(lang);
        const orders = tree.get('orders');
        expect(orders).toBeDefined();
        for (const [keyPath, value] of orders!.entries()) {
          const trimmed = value.trim();
          expect(
            trimmed === '—' || trimmed === '-' || STUB_VALUES.has(trimmed),
            `Ключ orders:${keyPath} в ${lang} не должен быть заглушкой («${trimmed}»)`,
          ).toBe(false);
        }
      }
    });
  });

  describe('К4: Сторож остался зубастым (доказательство порчей)', () => {
    it(
      'порча (а): удаление заведённого ключа из locales/ru роняет scripts/check-locales.mjs с ненулевым кодом',
      () => {
        const ruOrdersFile = join(LOCALES_DIR, 'ru', 'orders.json');
        const originalContent = readFileSync(ruOrdersFile, 'utf8');

        try {
          const data = JSON.parse(originalContent) as Record<string, unknown>;
          delete data.title;
          writeFileSync(ruOrdersFile, JSON.stringify(data, null, 2) + '\n', 'utf8');

          const run = spawnSync(process.execPath, ['scripts/check-locales.mjs'], {
            cwd: ROOT,
            encoding: 'utf8',
          });
          const out = normalizePath(run.stdout + run.stderr);
          expect(run.status).not.toBe(0);
          expect(out).toContain('orders.json');
          expect(out).toContain('title');
        } finally {
          writeFileSync(ruOrdersFile, originalContent, 'utf8');
        }
      },
      30000, // Бюджет 30 с: запуск дочернего процесса scripts/check-locales.mjs с временной мутацией файла
    );

    it(
      'порча (б): пустое значение у заведённого ключа роняет scripts/check-locales.mjs с ненулевым кодом',
      () => {
        const ruOrdersFile = join(LOCALES_DIR, 'ru', 'orders.json');
        const originalContent = readFileSync(ruOrdersFile, 'utf8');

        try {
          const data = JSON.parse(originalContent) as Record<string, unknown>;
          data.title = '   ';
          writeFileSync(ruOrdersFile, JSON.stringify(data, null, 2) + '\n', 'utf8');

          const run = spawnSync(process.execPath, ['scripts/check-locales.mjs'], {
            cwd: ROOT,
            encoding: 'utf8',
          });
          const out = normalizePath(run.stdout + run.stderr);
          expect(run.status).not.toBe(0);
          expect(out).toContain('пустое значение');
        } finally {
          writeFileSync(ruOrdersFile, originalContent, 'utf8');
        }
      },
      30000, // Бюджет 30 с: запуск дочернего процесса scripts/check-locales.mjs с временной мутацией файла
    );

    it(
      'порча (в): дословное копирование русского текста с кириллицей в locales/en роняет scripts/check-locales.mjs',
      () => {
        const enOrdersFile = join(LOCALES_DIR, 'en', 'orders.json');
        const originalContent = readFileSync(enOrdersFile, 'utf8');

        try {
          const data = JSON.parse(originalContent) as Record<string, unknown>;
          data.title = 'Заказы';
          writeFileSync(enOrdersFile, JSON.stringify(data, null, 2) + '\n', 'utf8');

          const run = spawnSync(process.execPath, ['scripts/check-locales.mjs'], {
            cwd: ROOT,
            encoding: 'utf8',
          });
          const out = normalizePath(run.stdout + run.stderr);
          expect(run.status).not.toBe(0);
          expect(out).toContain('кириллица не переведена');
        } finally {
          writeFileSync(enOrdersFile, originalContent, 'utf8');
        }
      },
      30000, // Бюджет 30 с: запуск дочернего процесса scripts/check-locales.mjs с временной мутацией файла
    );

    it('порча (г): удаление используемого в коде ключа обнаруживается валидатором обращений кода', () => {
      const srcFiles = findSourceFiles(ROOT);
      const { staticKeys } = collectCodeKeys(srcFiles, ROOT);
      const fakeTree = loadLocales('ru');

      const ordersMap = fakeTree.get('orders');
      expect(ordersMap).toBeDefined();
      ordersMap?.delete('details.title');

      const missing = findMissingKeysInTree(staticKeys, fakeTree);
      const hasMissingTitle = missing.some(
        (m) => m.key === 'orders:details.title' || m.reason.includes('details.title'),
      );
      expect(hasMissingTitle).toBe(true);
    });
  });
});
