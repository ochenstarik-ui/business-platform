#!/usr/bin/env node
/**
 * Проверка полноты и согласованности локалей в locales/.
 *
 * Сравнивает деревья ключей ru/en рекурсивно (по плоским путям), ловит
 * пустые значения и заглушки, дословные копии кириллицы в en (с белым
 * списком эндонимов app.language.*), расхождение плейсхолдеров {{...}},
 * отсутствующие файлы-пары и тип object vs string.
 *
 * Ключи плюрализации (_zero|_one|_two|_few|_many|_other) группируются по
 * базовому имени: парность — на уровне группы; формы внутри локали сверяются
 * с Intl.PluralRules(locale).resolvedOptions().pluralCategories, не между
 * локалями (ru one/few/many/other vs en one/other — оба валидны).
 *
 * Запуск: node scripts/check-locales.mjs
 */

import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LOCALES_DIR = join(ROOT, 'locales');
const LOCALES = ['ru', 'en'];

const problems = [];
const fail = (file, message) => problems.push({ file, message });

const rel = (f) => relative(ROOT, f).split('\\').join('/');

const CYRILLIC = /[\u0400-\u04FF]/
const PLACEHOLDER = /\{\{\s*([^}]+?)\s*\}\}/g;
const STUBS = new Set(['TODO', 'FIXME']);
const PLURAL_FORM_RE = /^(.*)_(zero|one|two|few|many|other)$/;

/** Пути эндонимов языка: значение может совпадать с ru (например «Русский»). */
function isEndonymPath(path) {
  return path === 'app.language' || path.startsWith('app.language.');
}

const pluralCategoriesCache = new Map();
function pluralCategoriesFor(locale) {
  let cats = pluralCategoriesCache.get(locale);
  if (!cats) {
    cats = new Set(new Intl.PluralRules(locale).resolvedOptions().pluralCategories);
    pluralCategoriesCache.set(locale, cats);
  }
  return cats;
}

function parsePluralPath(path) {
  const match = path.match(PLURAL_FORM_RE);
  if (!match) return null;
  return { base: match[1], category: match[2] };
}

/** Рекурсивно собрать листья: path -> { value, kind }. */
function flatten(node, prefix = '', out = new Map()) {
  if (node !== null && typeof node === 'object' && !Array.isArray(node)) {
    for (const [key, child] of Object.entries(node)) {
      const path = prefix ? `${prefix}.${key}` : key;
      flatten(child, path, out);
    }
    return out;
  }
  out.set(prefix, {
    value: node,
    kind: typeof node === 'string' ? 'string' : 'other',
  });
  return out;
}

function listJsonFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .sort();
}

function placeholdersOf(text) {
  const found = new Set();
  for (const match of text.matchAll(PLACEHOLDER)) {
    found.add(match[1].trim());
  }
  return found;
}

function setEqual(a, b) {
  if (a.size !== b.size) return false;
  for (const x of a) if (!b.has(x)) return false;
  return true;
}

function formatSet(s) {
  return [...s].sort().join(', ');
}

function loadLocaleFile(locale, name, localesDir = LOCALES_DIR) {
  const full = join(localesDir, locale, name);
  const text = readFileSync(full, 'utf8');
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    fail(rel(full), `невалидный JSON: ${err.message}`);
    return null;
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    fail(rel(full), 'корень должен быть объектом');
    return null;
  }
  return { full, locale, data, flat: flatten(data) };
}

function checkLeafValue(fileRel, path, leaf) {
  if (leaf.kind !== 'string') {
    fail(fileRel, `${path}: ожидалась строка, получено ${typeof leaf.value}`);
    return;
  }
  const v = leaf.value;
  if (v.trim() === '') {
    fail(fileRel, `${path}: пустое значение`);
  }
  if (STUBS.has(v.trim())) {
    fail(fileRel, `${path}: заглушка ${v.trim()}`);
  }
}

/**
 * Разбить плоские ключи на обычные пути и плюрал-группы.
 * @returns {{ regular: Set<string>, groups: Map<string, Map<string, string>> }}
 *   groups: base -> (category -> full path)
 */
function partitionKeys(flat) {
  const regular = new Set();
  const groups = new Map();
  for (const path of flat.keys()) {
    const plural = parsePluralPath(path);
    if (!plural) {
      regular.add(path);
      continue;
    }
    let forms = groups.get(plural.base);
    if (!forms) {
      forms = new Map();
      groups.set(plural.base, forms);
    }
    forms.set(plural.category, path);
  }
  return { regular, groups };
}

function checkPluralGroups(fileRel, locale, groups) {
  const expected = pluralCategoriesFor(locale);
  for (const base of [...groups.keys()].sort()) {
    const forms = groups.get(base);
    const present = new Set(forms.keys());
    if (!setEqual(present, expected)) {
      const missing = [...expected].filter((c) => !present.has(c)).sort();
      const extra = [...present].filter((c) => !expected.has(c)).sort();
      const parts = [];
      if (missing.length) parts.push(`нет форм ${missing.join(', ')}`);
      if (extra.length) parts.push(`лишние формы ${extra.join(', ')}`);
      fail(
        fileRel,
        `плюрал ${base} (${locale}): ${parts.join('; ')} — ожидаются ${formatSet(expected)}`,
      );
    }
  }
}

function comparePair(name, ruFile, enFile) {
  const ruRel = rel(ruFile.full);
  const enRel = rel(enFile.full);

  const ruPart = partitionKeys(ruFile.flat);
  const enPart = partitionKeys(enFile.flat);

  for (const path of [...ruPart.regular].sort()) {
    if (!enPart.regular.has(path)) {
      fail(enRel, `нет ключа ${path} (есть в ${ruRel})`);
    }
  }
  for (const path of [...enPart.regular].sort()) {
    if (!ruPart.regular.has(path)) {
      fail(enRel, `лишний ключ ${path} (нет в ${ruRel})`);
    }
  }

  for (const base of [...ruPart.groups.keys()].sort()) {
    if (!enPart.groups.has(base)) {
      fail(enRel, `нет плюрал-группы ${base} (есть в ${ruRel})`);
    }
  }
  for (const base of [...enPart.groups.keys()].sort()) {
    if (!ruPart.groups.has(base)) {
      fail(enRel, `лишняя плюрал-группа ${base} (нет в ${ruRel})`);
    }
  }

  checkPluralGroups(ruRel, 'ru', ruPart.groups);
  checkPluralGroups(enRel, 'en', enPart.groups);

  function walkTypeMismatch(ruNode, enNode, prefix) {
    const ruObj = ruNode !== null && typeof ruNode === 'object' && !Array.isArray(ruNode);
    const enObj = enNode !== null && typeof enNode === 'object' && !Array.isArray(enNode);
    if (ruObj !== enObj) {
      fail(
        enRel,
        `${prefix || '(root)'}: тип расходится — ru=${ruObj ? 'object' : typeof ruNode}, en=${enObj ? 'object' : typeof enNode}`,
      );
      return;
    }
    if (!ruObj) return;
    const keys = new Set([...Object.keys(ruNode), ...Object.keys(enNode)]);
    for (const key of [...keys].sort()) {
      if (!(key in ruNode) || !(key in enNode)) continue;
      const next = prefix ? `${prefix}.${key}` : key;
      walkTypeMismatch(ruNode[key], enNode[key], next);
    }
  }
  walkTypeMismatch(ruFile.data, enFile.data, '');

  for (const path of [...ruFile.flat.keys()].sort()) {
    const ruLeaf = ruFile.flat.get(path);
    checkLeafValue(ruRel, path, ruLeaf);
  }
  for (const path of [...enFile.flat.keys()].sort()) {
    const enLeaf = enFile.flat.get(path);
    checkLeafValue(enRel, path, enLeaf);
  }

  const sharedPaths = [...ruFile.flat.keys()]
    .filter((path) => enFile.flat.has(path))
    .sort();

  for (const path of sharedPaths) {
    const ruLeaf = ruFile.flat.get(path);
    const enLeaf = enFile.flat.get(path);

    if (ruLeaf.kind === 'string' && enLeaf.kind === 'string') {
      const ruVal = ruLeaf.value;
      const enVal = enLeaf.value;

      if (!isEndonymPath(path) && ruVal === enVal && CYRILLIC.test(ruVal)) {
        fail(enRel, `${path}: английское значение дословно равно русскому (кириллица не переведена)`);
      }

      const ruPh = placeholdersOf(ruVal);
      const enPh = placeholdersOf(enVal);
      if (!setEqual(ruPh, enPh)) {
        fail(
          enRel,
          `${path}: плейсхолдеры расходятся — ru={${formatSet(ruPh)}} en={${formatSet(enPh)}}`,
        );
      }
    }
  }
}

/**
 * Находит все файлы исходного кода в apps and packages (папки src).
 * @param {string} [rootDir] Корень репозитория или проекта
 * @returns {string[]} Список путей к файлам исходников
 */
export function findSourceFiles(rootDir = ROOT) {
  const result = [];
  const searchDirs = ['apps', 'packages']
    .map((d) => join(rootDir, d))
    .filter((d) => existsSync(d));

  if (searchDirs.length === 0) {
    if (existsSync(join(rootDir, 'src'))) {
      searchDirs.push(join(rootDir, 'src'));
    } else if (existsSync(rootDir)) {
      searchDirs.push(rootDir);
    }
  }

  function walk(dir, inSrc = false) {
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
        const isSrcFile = inSrc || dir.includes('/src') || dir.includes('\\src');
        if (
          isSrcFile &&
          /\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name) &&
          !/\.(test|spec)\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry.name) &&
          !entry.name.endsWith('.d.ts')
        ) {
          result.push(fullPath);
        }
      }
    }
  }

  for (const d of searchDirs) {
    walk(
      d,
      d.endsWith('/src') ||
        d.endsWith('\\src') ||
        d.includes('/src/') ||
        d.includes('\\src\\')
    );
  }
  return result.sort();
}

/**
 * Собирает обращения к функции перевода (t(...), i18n.t(...)) из переданных файлов.
 * Выделяет статические ключи вида 'пространство:путь.к.ключу' и считает динамические (непроверяемые).
 * @param {string[]} files Список путей к файлам
 * @param {string} [rootDir] Корень для формирования относительных путей
 * @returns {{
 *   staticKeys: Array<{ file: string, line: number, key: string, namespace: string, path: string, hasColon: boolean }>,
 *   dynamicCount: number,
 *   dynamicCalls: Array<{ file: string, line: number, raw: string }>
 * }}
 */
export function collectCodeKeys(files, rootDir = ROOT) {
  const staticKeys = [];
  const dynamicCalls = [];

  for (const item of files) {
    const isObj = item && typeof item === 'object';
    const filePath = isObj ? (item.fullPath || item.path || item.file) : item;
    let content;
    if (isObj && typeof item.content === 'string') {
      content = item.content;
    } else {
      try {
        content = readFileSync(filePath, 'utf8');
      } catch {
        continue;
      }
    }

    const fileRel = isObj && typeof item.relativePath === 'string'
      ? item.relativePath
      : relative(rootDir, filePath).split('\\').join('/');

    let fileDefaultNs = 'common';
    const nsMatch = content.match(/useTranslation\(\s*(?:\[\s*)?['"`]([^'"`]+)['"`]/);
    if (nsMatch) {
      fileDefaultNs = nsMatch[1];
    }

    const callRegex = /(?:^|[^a-zA-Z0-9_$])(?:i18n\.)?t\s*\(/g;
    let match;
    while ((match = callRegex.exec(content)) !== null) {
      const parenIndex = match.index + match[0].lastIndexOf('(');
      const lineNumber = content.slice(0, parenIndex).split('\n').length;

      let i = parenIndex + 1;
      let parenDepth = 1;
      let braceDepth = 0;
      let bracketDepth = 0;
      let firstArgEnd = -1;
      let inString = null;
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
          } else if (ch === inString && inInterpolation === 0) {
            inString = null;
          } else if (inString === '`' && ch === '$' && next === '{') {
            inInterpolation++;
            i++;
          } else if (inString === '`' && inInterpolation > 0 && ch === '}') {
            inInterpolation--;
          }
        } else {
          if (ch === '/' && next === '/') {
            const nextLine = content.indexOf('\n', i);
            i = nextLine === -1 ? content.length : nextLine;
            continue;
          }
          if (ch === '/' && next === '*') {
            const endComment = content.indexOf('*/', i + 2);
            i = endComment === -1 ? content.length : endComment + 2;
            continue;
          }

          if (ch === '"' || ch === "'" || ch === '`') {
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
            braceDepth--;
          } else if (ch === '[') {
            bracketDepth++;
          } else if (ch === ']') {
            bracketDepth--;
          } else if (
            ch === ',' &&
            parenDepth === 1 &&
            braceDepth === 0 &&
            bracketDepth === 0 &&
            firstArgEnd === -1
          ) {
            firstArgEnd = i;
          }
        }
        i++;
      }

      if (firstArgEnd === -1) continue;

      const rawArg = content.slice(parenIndex + 1, firstArgEnd).trim();
      if (rawArg === '') continue;

      const litMatch = rawArg.match(/^(['"`])((?:(?!\1)[^\\]|\\.)*)\1$/s);
      if (litMatch && !litMatch[2].includes('${')) {
        let val = litMatch[2];
        const quote = litMatch[1];
        if (quote === "'") val = val.replace(/\\'/g, "'");
        else if (quote === '"') val = val.replace(/\\"/g, '"');
        else if (quote === '`') val = val.replace(/\\`/g, '`');
        val = val.replace(/\\\\/g, '\\');

        const colonIdx = val.indexOf(':');
        const hasColon = colonIdx !== -1;
        const namespace = hasColon ? val.slice(0, colonIdx) : fileDefaultNs;
        const keyPath = hasColon ? val.slice(colonIdx + 1) : val;

        staticKeys.push({
          file: fileRel,
          line: lineNumber,
          key: val,
          namespace,
          path: keyPath,
          hasColon,
        });
      } else {
        dynamicCalls.push({
          file: fileRel,
          line: lineNumber,
          raw: rawArg,
        });
      }
    }
  }

  return {
    staticKeys,
    dynamicCount: dynamicCalls.length,
    dynamicCalls,
  };
}

/**
 * Загружает дерево русских локалей из каталога locales/ru.
 * @param {string} [localesDir=LOCALES_DIR]
 * @returns {Map<string, Map<string, { value: unknown, kind: string }>>}
 */
export function loadRuLocales(localesDir = LOCALES_DIR) {
  const ruDir = join(localesDir, 'ru');
  const ruMap = new Map();
  if (!existsSync(ruDir)) return ruMap;

  for (const name of readdirSync(ruDir)) {
    if (!name.endsWith('.json')) continue;
    const ns = name.slice(0, -5);
    try {
      const content = readFileSync(join(ruDir, name), 'utf8');
      const data = JSON.parse(content);
      ruMap.set(ns, flatten(data));
    } catch {}
  }
  return ruMap;
}

/**
 * Сверяет собранные ключи с русским деревом локалей.
 * @param {Array<{ file?: string, line?: number, key?: string, namespace?: string, path?: string, hasColon?: boolean } | string>} staticKeys
 * @param {Map<string, Map<string, { value: unknown, kind: string }>> | Record<string, unknown> | string} ruLocalesOrDir Дерево ru-локалей или путь к locales
 * @returns {Array<{ file: string, line: number, key: string, message: string }>} Список найденных проблем
 */
export function checkCodeKeys(staticKeys, ruLocalesOrDir = join(LOCALES_DIR, 'ru')) {
  let ruMap;
  if (typeof ruLocalesOrDir === 'string') {
    const dir =
      ruLocalesOrDir.endsWith('/ru') || ruLocalesOrDir.endsWith('\\ru')
        ? dirname(ruLocalesOrDir)
        : ruLocalesOrDir;
    ruMap = loadRuLocales(dir);
  } else if (ruLocalesOrDir instanceof Map) {
    ruMap = ruLocalesOrDir;
  } else if (ruLocalesOrDir && typeof ruLocalesOrDir === 'object') {
    ruMap = new Map();
    for (const [ns, val] of Object.entries(ruLocalesOrDir)) {
      if (val instanceof Map) {
        ruMap.set(ns, val);
      } else if (typeof val === 'object' && val !== null) {
        ruMap.set(ns, flatten(val));
      }
    }
  } else {
    ruMap = new Map();
  }

  const problems = [];
  const PLURAL_CATS = ['zero', 'one', 'two', 'few', 'many', 'other'];

  for (const item of staticKeys) {
    let file = 'unknown';
    let line = 1;
    let key = '';
    let namespace = '';
    let path = '';
    let hasColon = false;

    if (typeof item === 'string') {
      key = item;
      const colonIdx = key.indexOf(':');
      hasColon = colonIdx !== -1;
      namespace = hasColon ? key.slice(0, colonIdx) : 'common';
      path = hasColon ? key.slice(colonIdx + 1) : key;
    } else if (item && typeof item === 'object') {
      file = item.file || 'unknown';
      line = item.line || 1;
      key = item.key || '';
      hasColon = item.hasColon !== undefined ? item.hasColon : key.includes(':');
      const colonIdx = key.indexOf(':');
      namespace = item.namespace || (colonIdx !== -1 ? key.slice(0, colonIdx) : 'common');
      path = item.path || (colonIdx !== -1 ? key.slice(colonIdx + 1) : key);
    }

    const nsTree = ruMap.get(namespace);

    if (!nsTree) {
      if (hasColon) {
        problems.push({
          file,
          line,
          key,
          message: `ключ «${key}»: пространство «${namespace}» отсутствует в locales/ru`,
        });
      }
      continue;
    }

    let exists = nsTree.has(path);
    if (!exists) {
      for (const cat of PLURAL_CATS) {
        if (nsTree.has(`${path}_${cat}`)) {
          exists = true;
          break;
        }
      }
    }

    if (!exists) {
      problems.push({
        file,
        line,
        key,
        message: `ключ «${key}» отсутствует в локали ru`,
      });
    }
  }

  return problems;
}

/**
 * Запускает полный комплекс проверок локалей:
 * 1. Паритет ru и en (существующая проверка)
 * 2. Наличие ключей, запрашиваемых кодом, в ru-локалях
 * @param {{ rootDir?: string, localesDir?: string, files?: string[] }} [options]
 * @returns {{ ok: boolean, problems: Array<{ file: string, message: string }>, dynamicCount: number, staticCount: number, fileCount: number }}
 */
export function checkLocales(options = {}) {
  problems.length = 0;

  const rootDir = options.rootDir ? resolve(options.rootDir) : ROOT;
  const localesDir = options.localesDir ? resolve(options.localesDir) : join(rootDir, 'locales');

  if (!existsSync(localesDir) || !statSync(localesDir).isDirectory()) {
    fail(relative(rootDir, localesDir) || 'locales/', 'каталог locales/ отсутствует');
    return { ok: false, problems: [...problems], dynamicCount: 0, staticCount: 0, fileCount: 0 };
  }

  for (const locale of LOCALES) {
    const dir = join(localesDir, locale);
    if (!existsSync(dir) || !statSync(dir).isDirectory()) {
      fail(`${relative(rootDir, dir) || `locales/${locale}`}/`, 'каталог локали отсутствует');
    }
  }

  const ruNames = new Set(listJsonFiles(join(localesDir, 'ru')));
  const enNames = new Set(listJsonFiles(join(localesDir, 'en')));
  const allNames = new Set([...ruNames, ...enNames]);

  const ruLocales = new Map();

  for (const name of [...allNames].sort()) {
    const inRu = ruNames.has(name);
    const inEn = enNames.has(name);
    if (!inRu) {
      fail(`locales/ru/${name}`, `нет файла-пары (есть locales/en/${name})`);
      continue;
    }
    if (!inEn) {
      fail(`locales/en/${name}`, `нет файла-пары (есть locales/ru/${name})`);
      continue;
    }

    const ruFile = loadLocaleFile('ru', name, localesDir);
    const enFile = loadLocaleFile('en', name, localesDir);
    if (!ruFile || !enFile) continue;
    comparePair(name, ruFile, enFile);

    const ns = name.endsWith('.json') ? name.slice(0, -5) : name;
    ruLocales.set(ns, ruFile.flat);
  }

  const sourceFiles = options.files || findSourceFiles(rootDir);
  const { staticKeys, dynamicCount, dynamicCalls } = collectCodeKeys(sourceFiles, rootDir);
  const codeProblems = checkCodeKeys(staticKeys, ruLocales);
  for (const p of codeProblems) {
    fail(`${p.file}:${p.line}`, p.message);
  }

  return {
    ok: problems.length === 0,
    problems: [...problems],
    dynamicCount,
    dynamicCalls,
    staticCount: staticKeys.length,
    fileCount: sourceFiles.length,
  };
}

export function reportAndExit(dynamicCount) {
  const fileCount = LOCALES.flatMap((locale) =>
    listJsonFiles(join(LOCALES_DIR, locale)).map((n) => `${locale}/${n}`),
  ).length;

  if (problems.length === 0) {
    console.log(`OK: locales parity, ${fileCount} файлов, замечаний нет.`);
    if (dynamicCount !== undefined) {
      console.log(`Обращений с вычисляемым ключом (непроверяемых): ${dynamicCount}`);
    }
    process.exit(0);
  }

  console.error(`Найдено замечаний: ${problems.length} (проверено ${fileCount} файлов)\n`);
  for (const { file, message } of problems) {
    console.error(`  ${file}: ${message}`);
  }
  if (dynamicCount !== undefined) {
    console.error(`\nОбращений с вычисляемым ключом (непроверяемых): ${dynamicCount}`);
  }
  process.exit(1);
}

export function main() {
  const localesArg = process.argv[2];
  const rootArg = process.argv[3];
  const options = {};
  if (localesArg) options.localesDir = localesArg;
  if (rootArg) options.rootDir = rootArg;

  const result = checkLocales(options);
  reportAndExit(result.dynamicCount);
}

export { flatten, loadLocaleFile, comparePair, listJsonFiles };

const isDirectRun = Boolean(
  process.argv[1] &&
    (resolve(process.argv[1]) === fileURLToPath(import.meta.url) ||
      fileURLToPath(import.meta.url).endsWith(process.argv[1]))
);

if (isDirectRun) {
  main();
}


