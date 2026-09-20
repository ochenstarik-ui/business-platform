#!/usr/bin/env node
// Считает готовность по файлу PLAN-RAZRABOTKI.md: по разделам и в целом.
// Признак готовности — квадратные скобки в начале строки списка: пробел или x.
// Никаких чисел в самом плане не хранится, поэтому расходиться им не с чем.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PLAN = join(ROOT, 'PLAN-RAZRABOTKI.md');

export function collectProgress(text) {
  const sections = [];
  let current = null;
  for (const line of text.split('\n')) {
    const header = /^## (.+)$/.exec(line);
    if (header !== null) {
      current = { name: header[1].trim(), done: 0, total: 0 };
      sections.push(current);
      continue;
    }
    const item = /^- \[( |x)\] /.exec(line);
    if (item === null || current === null) continue;
    current.total += 1;
    if (item[1] === 'x') current.done += 1;
  }
  const withItems = sections.filter((s) => s.total > 0);
  const done = withItems.reduce((n, s) => n + s.done, 0);
  const total = withItems.reduce((n, s) => n + s.total, 0);
  return { sections: withItems, done, total };
}

export function formatProgress(progress) {
  const percent = (d, t) => (t === 0 ? '—' : `${((d / t) * 100).toFixed(1).replace('.', ',')}%`);
  const lines = progress.sections.map(
    (s) => `${percent(s.done, s.total).padStart(6)}  ${String(s.done).padStart(2)} из ${String(s.total).padEnd(3)}  ${s.name}`,
  );
  lines.push('-'.repeat(40));
  lines.push(`${percent(progress.done, progress.total).padStart(6)}  ${progress.done} из ${progress.total}  ВСЕГО`);
  return lines.join('\n');
}

// Признак «меня запустили, а не импортировали» — такой же, как в scripts/check-docs.mjs.
const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const progress = collectProgress(readFileSync(PLAN, 'utf8'));
  if (progress.total === 0) {
    console.error('В плане не нашлось ни одной строки с признаком готовности.');
    process.exit(1);
  }
  console.log(formatProgress(progress));
}
