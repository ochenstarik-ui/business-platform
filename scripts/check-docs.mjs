#!/usr/bin/env node
/**
 * Проверка согласованности комплекта документации.
 *
 * Ловит те классы дефектов, которые уже встречались в этом комплекте:
 * битые ссылки, повреждённую кодировку, дробные типы для денег,
 * рассинхронизацию ADR-индекса и пропажу обязательных артефактов.
 *
 * Запуск: node scripts/check-docs.mjs
 */

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const problems = [];
const fail = (file, message) => problems.push({ file, message });

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === '.git' || name === 'node_modules') continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const allFiles = walk(ROOT);
const mdFiles = allFiles.filter((f) => f.endsWith('.md'));
const rel = (f) => relative(ROOT, f).split('\\').join('/');

/* 1. Кодировка: NUL-байты означают фрагмент UTF-16 внутри UTF-8. */
for (const file of mdFiles) {
  const buf = readFileSync(file);
  if (buf.includes(0)) {
    fail(rel(file), 'содержит NUL-байты — вероятно, фрагмент в другой кодировке');
  }
}

/* 2. Внутренние ссылки. */
const LINK = /\[[^\]]*\]\(([^)]+)\)/g;
for (const file of mdFiles) {
  const text = readFileSync(file, 'utf8');
  for (const match of text.matchAll(LINK)) {
    const raw = match[1].trim();
    if (/^(https?:|mailto:|#)/.test(raw)) continue;
    const target = raw.split('#')[0];
    if (!target) continue;
    const resolved = resolve(dirname(file), decodeURIComponent(target));
    if (!existsSync(resolved)) {
      fail(rel(file), `битая ссылка: ${raw}`);
    }
  }
}

/* 3. Деньги: дробные типы запрещены правилом 07-DATABASE-ARCHITECTURE §2.5. */
const MONEY_FIELD = /\b(decimal|float|real|double)\s+\w*(amount|price|balance|total|sum|cost)\w*/i;
for (const file of mdFiles) {
  const lines = readFileSync(file, 'utf8').split('\n');
  lines.forEach((line, i) => {
    if (MONEY_FIELD.test(line)) {
      fail(rel(file), `строка ${i + 1}: дробный тип для денежного поля — ${line.trim()}`);
    }
  });
}

/* 4. Mermaid: литерал \n в подписи выводится как текст. */
for (const file of mdFiles) {
  const lines = readFileSync(file, 'utf8').split('\n');
  let inMermaid = false;
  lines.forEach((line, i) => {
    if (/^\s*```mermaid/.test(line)) inMermaid = true;
    else if (/^\s*```/.test(line)) inMermaid = false;
    else if (inMermaid && line.includes('\\n')) {
      fail(rel(file), `строка ${i + 1}: литерал \\n в mermaid — используйте <br/>`);
    }
  });
}

/* 5. ADR-индекс соответствует набору файлов. */
const adrDir = join(ROOT, 'docs', 'adr');
if (existsSync(adrDir)) {
  const adrFiles = readdirSync(adrDir).filter((f) => f.endsWith('.md')).sort();
  const indexPath = join(ROOT, 'docs', '50-ADR-INDEX.md');
  const index = readFileSync(indexPath, 'utf8');
  for (const adr of adrFiles) {
    if (!index.includes(adr)) {
      fail('docs/50-ADR-INDEX.md', `ADR не указан в индексе: ${adr}`);
    }
  }
  for (const match of index.matchAll(/adr\/(ADR-[\w-]+\.md)/g)) {
    if (!adrFiles.includes(match[1])) {
      fail('docs/50-ADR-INDEX.md', `в индексе указан отсутствующий ADR: ${match[1]}`);
    }
  }
}

/* 6. Обязательные артефакты. */
const REQUIRED = [
  'BUSINESS-PLATFORM-SPECIFICATION.md',
  'REQUIREMENTS-COVERAGE.md',
  'PROJECT-STATUS.md',
  'CHANGELOG.md',
  'api/openapi.yaml',
  'docs/47-MVP.md',
  'docs/48-ROADMAP.md',
  'docs/50-ADR-INDEX.md',
  'docs/99-PILOT-1-DELIVERY-PLAN.md',
  'docs/pilot1/README.md',
  'docs/pilot1/PILOT-1-ERD.md',
  'docs/pilot1/PILOT-1-STATE-MACHINES.md',
  'docs/pilot1/PILOT-1-RBAC-MATRIX.md',
  'docs/pilot1/PILOT-1-INVARIANTS.md',
  'docs/pilot1/PILOT-1-DOMAIN-EVENTS.md',
  'docs/pilot1/PILOT-1-ERROR-CATALOG.md',
  'docs/pilot1/PILOT-1-CSV-IMPORT.md',
  'docs/pilot1/PILOT-1-PERFORMANCE-PLAN.md',
  'docs/pilot1/PILOT-1-DEVELOPMENT-PLAN.md',
  'docs/pilot1/PILOT-1-CODEBASE-LAYOUT.md',
];
for (const required of REQUIRED) {
  if (!existsSync(join(ROOT, required))) {
    fail(required, 'обязательный артефакт отсутствует');
  }
}

/* 7. Идентификаторы требований уникальны и покрыты. */
const coverage = readFileSync(join(ROOT, 'REQUIREMENTS-COVERAGE.md'), 'utf8');
const reqIds = [...coverage.matchAll(/\bREQ-[A-Z]+-\d{3}\b/g)].map((m) => m[0]);
const seen = new Set();
for (const id of reqIds) {
  if (seen.has(id)) fail('REQUIREMENTS-COVERAGE.md', `дублирующийся идентификатор: ${id}`);
  seen.add(id);
}
if (seen.size === 0) fail('REQUIREMENTS-COVERAGE.md', 'не найдено ни одного REQ-*');

/* 8. Каждый H1 на месте: документ без заголовка плохо индексируется. */
for (const file of mdFiles) {
  const text = readFileSync(file, 'utf8');
  const withoutFences = text.replace(/```[\s\S]*?```/g, '');
  if (!/^#\s+\S/m.test(withoutFences)) {
    fail(rel(file), 'нет заголовка H1');
  }
}

/* Отчёт. */
const checked = `${mdFiles.length} Markdown-файлов`;
if (problems.length === 0) {
  console.log(`OK: ${checked}, замечаний нет.`);
  process.exit(0);
}

console.error(`Найдено замечаний: ${problems.length} (проверено ${checked})\n`);
for (const { file, message } of problems) {
  console.error(`  ${file}: ${message}`);
}
process.exit(1);
