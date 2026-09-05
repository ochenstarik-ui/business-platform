#!/usr/bin/env node
/**
 * Проверка полноты и согласованности локалей в locales/.
 *
 * Сравнивает деревья ключей ru/en рекурсивно (по плоским путям), ловит
 * пустые значения и заглушки, дословные копии кириллицы в en, расхождение
 * плейсхолдеров {{...}}, отсутствующие файлы-пары и тип object vs string.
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

function loadLocaleFile(locale, name) {
  const full = join(LOCALES_DIR, locale, name);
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
  return { full, data, flat: flatten(data) };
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

function comparePair(name, ruFile, enFile) {
  const ruRel = rel(ruFile.full);
  const enRel = rel(enFile.full);
  const ruKeys = new Set(ruFile.flat.keys());
  const enKeys = new Set(enFile.flat.keys());

  for (const path of [...ruKeys].sort()) {
    if (!enKeys.has(path)) {
      fail(enRel, `нет ключа ${path} (есть в ${ruRel})`);
    }
  }
  for (const path of [...enKeys].sort()) {
    if (!ruKeys.has(path)) {
      fail(enRel, `лишний ключ ${path} (нет в ${ruRel})`);
    }
  }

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

  for (const path of [...ruKeys].sort()) {
    if (!enKeys.has(path)) continue;
    const ruLeaf = ruFile.flat.get(path);
    const enLeaf = enFile.flat.get(path);

    checkLeafValue(ruRel, path, ruLeaf);
    checkLeafValue(enRel, path, enLeaf);

    if (ruLeaf.kind === 'string' && enLeaf.kind === 'string') {
      const ruVal = ruLeaf.value;
      const enVal = enLeaf.value;

      if (ruVal === enVal && CYRILLIC.test(ruVal)) {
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

function main() {
  if (!existsSync(LOCALES_DIR) || !statSync(LOCALES_DIR).isDirectory()) {
    fail('locales/', 'каталог locales/ отсутствует');
    reportAndExit();
    return;
  }

  for (const locale of LOCALES) {
    const dir = join(LOCALES_DIR, locale);
    if (!existsSync(dir) || !statSync(dir).isDirectory()) {
      fail(`locales/${locale}/`, 'каталог локали отсутствует');
    }
  }

  const ruNames = new Set(listJsonFiles(join(LOCALES_DIR, 'ru')));
  const enNames = new Set(listJsonFiles(join(LOCALES_DIR, 'en')));
  const allNames = new Set([...ruNames, ...enNames]);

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

    const ruFile = loadLocaleFile('ru', name);
    const enFile = loadLocaleFile('en', name);
    if (!ruFile || !enFile) continue;
    comparePair(name, ruFile, enFile);
  }

  reportAndExit();
}

function reportAndExit() {
  const fileCount = LOCALES.flatMap((locale) =>
    listJsonFiles(join(LOCALES_DIR, locale)).map((n) => `${locale}/${n}`),
  ).length;

  if (problems.length === 0) {
    console.log(`OK: locales parity, ${fileCount} файлов, замечаний нет.`);
    process.exit(0);
  }

  console.error(`Найдено замечаний: ${problems.length} (проверено ${fileCount} файлов)\n`);
  for (const { file, message } of problems) {
    console.error(`  ${file}: ${message}`);
  }
  process.exit(1);
}

main();
