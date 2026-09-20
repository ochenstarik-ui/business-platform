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

import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Рекурсивный обход директории с исключением служебных папок.
 * @param {string} dir
 * @param {string[]} [out]
 * @returns {string[]}
 */
export function walk(dir, out = [], dirSet = null) {
  if (!existsSync(dir)) return out;
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const name = entry.name;
    // dist — сборочный вывод (например ASSETS.md сборки кабинета): git его игнорирует, в комплект он не входит.
    if (name === '.git' || name === 'node_modules' || name === 'dist') continue;
    const full = join(dir, name);
    if (entry.isDirectory()) {
      if (dirSet) dirSet.add(full);
      walk(full, out, dirSet);
    } else {
      out.push(full);
    }
  }
  return out;
}

/**
 * Сбор динамической статистики по комплекту документации.
 * @param {string} [rootDir]
 * @returns {{
 *   markdown: number,
 *   docs: number,
 *   adr: number,
 *   erd: number,
 *   pilot: number,
 *   root: number,
 *   openapi: number,
 *   requirements: number
 * }}
 */
export function collectDocStats(rootDir = ROOT) {
  const allFiles = walk(rootDir);
  const rel = (f) => relative(rootDir, f).split('\\').join('/');

  let markdown = 0;
  let docs = 0;
  let adr = 0;
  let erd = 0;
  let pilot = 0;
  let root = 0;

  for (const f of allFiles) {
    if (!f.endsWith('.md')) continue;
    markdown++;
    const r = rel(f);
    if (!r.includes('/')) {
      root++;
    } else if (r.startsWith('docs/')) {
      docs++;
      if (r.startsWith('docs/adr/')) adr++;
      else if (r.startsWith('docs/erd/')) erd++;
      else if (r.startsWith('docs/pilot1/')) pilot++;
    }
  }

  let requirementsCount = 0;
  const coveragePath = join(rootDir, 'REQUIREMENTS-COVERAGE.md');
  if (existsSync(coveragePath)) {
    try {
      const coverage = readFileSync(coveragePath, 'utf8');
      const reqIds = [...coverage.matchAll(/\bREQ-[A-Z]+-\d{3}\b/g)].map((m) => m[0]);
      requirementsCount = new Set(reqIds).size;
    } catch {
      requirementsCount = 0;
    }
  }

  return {
    markdown,
    docs,
    adr,
    erd,
    pilot,
    root,
    openapi: existsSync(join(rootDir, 'api/openapi.yaml')) ? 1 : 0,
    requirements: requirementsCount,
  };
}

/**
 * Форматирование блока статистики документации.
 * @param {{
 *   markdown: number,
 *   docs: number,
 *   adr: number,
 *   erd: number,
 *   pilot: number,
 *   root: number,
 *   openapi: number,
 *   requirements: number
 * }} stats
 * @returns {string}
 */
export function formatDocStats(stats) {
  return [
    '<!-- stats:start -->',
    '',
    '| Показатель | Значение |',
    '|---|---|',
    `| Markdown-файлов всего | ${stats.markdown} |`,
    `| В корне репозитория | ${stats.root} |`,
    `| В \`docs/\` (включая подкаталоги) | ${stats.docs} |`,
    `| Из них ADR | ${stats.adr} |`,
    `| Из них ERD | ${stats.erd} |`,
    `| Из них контракты Pilot 1 | ${stats.pilot} |`,
    `| Спецификаций OpenAPI | ${stats.openapi} |`,
    `| Уникальных требований REQ-* | ${stats.requirements} |`,
    '',
    '<!-- stats:end -->',
  ].join('\n');
}

export const computeStats = collectDocStats;
export const formatStatsBlock = formatDocStats;

/**
 * Документы, которые описывают сами правила и потому обязаны цитировать
 * запрещённые формулировки. Без этого исключения отчёт о консолидации нарушал бы
 * правила, о введении которых сообщает.
 */
const RULE_DOCUMENTATION = [
  'architecture-decisions.yaml',
  'CONSISTENCY-REPORT-v3.md',
  'VALIDATION-REPORT.md',
  'CHANGELOG.md',
  'AGENTS.md',
];

const SEMANTIC_RULES = [
  {
    // Звёздочки markdown-выделения не должны прятать утверждение от проверки.
    id: 'windows-unsupported',
    pattern: /(?:не|НЕ)[\s*_]+разворачивается[\s*_]+на[\s*_]+Windows|does\s+not\s+run\s+on\s+Windows|Windows[\s*_]+не[\s*_]+поддерживается/i,
    message: 'утверждение о неподдержке Windows противоречит server.windows = supported',
    allow: ['architecture-decisions.yaml', 'CONSISTENCY-REPORT-v3.md'],
  },
  {
    id: 'rabbitmq-baseline',
    pattern: /RabbitMQ/,
    message: 'RabbitMQ не является выбранным брокером (jobs.primary = bullmq)',
    allow: ['docs/adr/ADR-004-event-system.md', 'architecture-decisions.yaml', 'CONSISTENCY-REPORT-v3.md', 'CHANGELOG.md'],
  },
  {
    // Kafka/Redpanda допустимы только там, где явно названы будущим вариантом масштабирования.
    id: 'broker-baseline',
    pattern: /Kafka|Redpanda/,
    exempt: /future|будущ|масштабиров|альтернатив|рассмотрен|scaling|at\s+scale|migration|decided|отложен|не\s+входит/i,
    message: 'внешний брокер упомянут вне контекста будущего масштабирования; baseline — BullMQ поверх Redis',
    allow: ['docs/adr/ADR-004-event-system.md'],
  },
  {
    id: 'rest-graphql-both',
    pattern: /REST\s*\/\s*GraphQL|GraphQL\s*\/\s*REST/,
    message: 'формулировка «REST/GraphQL» подразумевает обязательность обоих API; baseline — REST',
    allow: ['architecture-decisions.yaml', 'CONSISTENCY-REPORT-v3.md'],
  },
  {
    id: 'customers-table',
    pattern: /REFERENCES\s+customers|FK\s+to\s+`?customers`?/i,
    message: 'ссылка на таблицу customers противоречит source_of_truth.customer',
    allow: ['architecture-decisions.yaml', 'CONSISTENCY-REPORT-v3.md'],
  },
  {
    id: 'legacy-indigo-primary',
    pattern: /Dark Mode by Default|#6366F1|#4F46E5/i,
    message: 'устаревший Indigo/dark-first baseline; основная тема — light, primary — natural green',
    allow: ['CONSISTENCY-REPORT-v3.md', 'CHANGELOG.md'],
  },
  {
    // tenant_id и RLS — оба механизма (database.multitenancy = shared_schema_tenant_id_rls).
    // Формулировка «tenant_id вместо RLS» противоречит ADR-002.
    id: 'tenant-id-instead-of-rls',
    pattern: /вмест[оа]\s+Row-Level\s+Security|вмест[оа]\s+RLS|instead\s+of\s+(?:Row-Level\s+Security|RLS)/i,
    message: 'tenant_id не заменяет RLS: baseline требует оба механизма (ADR-002, database.multitenancy)',
    allow: ['architecture-decisions.yaml', 'CONSISTENCY-REPORT-v3.md'],
  },
];

const REQUIRED_ARTIFACTS = [
  'BUSINESS-PLATFORM-SPECIFICATION.md',
  'REQUIREMENTS-COVERAGE.md',
  'PROJECT-STATUS.md',
  'CHANGELOG.md',
  'api/openapi.yaml',
  'docs/47-MVP.md',
  'docs/48-ROADMAP.md',
  'docs/50-ADR-INDEX.md',
  'docs/BRANDING-ARCHITECTURE.md',
  'assets/brand/brand-assets.json',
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

/**
 * Проверка согласованности комплекта документации.
 * @param {{
 *   rootDir?: string,
 *   writeStats?: boolean
 * }} [options]
 * @returns {{
 *   ok: boolean,
 *   problems: Array<{ file: string, message: string }>,
 *   stats: ReturnType<typeof collectDocStats>
 * }}
 */
export function checkDocs(options = {}) {
  const rootDir = options.rootDir ? resolve(options.rootDir) : ROOT;
  const writeStats = Boolean(options.writeStats ?? process.argv.includes('--write-stats'));

  const problems = [];
  const fail = (file, message) => problems.push({ file, message });

  const dirSet = new Set();
  const allFiles = walk(rootDir, [], dirSet);
  const pathSet = new Set(allFiles);
  for (const d of dirSet) pathSet.add(d);

  const mdFiles = allFiles.filter((f) => f.endsWith('.md'));
  const rel = (f) => relative(rootDir, f).split('\\').join('/');

  /* 1. Кодировка: UTF-8 без повреждений; NUL-байты означают фрагмент UTF-16 внутри UTF-8. */
  const utf8Decoder = new TextDecoder('utf-8', { fatal: true });
  const parsedDocs = [];

  for (const file of mdFiles) {
    const relPath = rel(file);
    const buf = readFileSync(file);
    if (buf.includes(0)) {
      fail(relPath, 'содержит NUL-байты — вероятно, фрагмент в другой кодировке');
      continue;
    }
    let text;
    try {
      text = utf8Decoder.decode(buf);
    } catch {
      fail(relPath, 'недопустимая кодировка: файл не является корректным UTF-8');
      continue;
    }
    parsedDocs.push({ file, relPath, text, lines: null });
  }

  /* 1a. Переводы строк только LF. */
  for (const { relPath, text } of parsedDocs) {
    if (text.includes('\r\n')) {
      fail(relPath, 'содержит CRLF — репозиторий использует только LF (см. .gitattributes)');
    }
  }

  /* 2. Внутренние ссылки. */
  const LINK = /\[[^\]]*\]\(([^)]+)\)/g;
  for (const { file, relPath, text } of parsedDocs) {
    for (const match of text.matchAll(LINK)) {
      const raw = match[1].trim();
      if (/^(https?:|mailto:|#)/.test(raw)) continue;
      const target = raw.split('#')[0];
      if (!target) continue;
      const resolved = resolve(dirname(file), decodeURIComponent(target));
      if (!pathSet.has(resolved) && !existsSync(resolved)) {
        fail(relPath, `битая ссылка: ${raw}`);
      }
    }
  }

  /* 3. Деньги: дробные типы запрещены правилом 07-DATABASE-ARCHITECTURE §2.5. */
  const MONEY_FIELD = /\b(decimal|float|real|double)\s+\w*(amount|price|balance|total|sum|cost)\w*/i;
  for (const doc of parsedDocs) {
    doc.lines = doc.text.split('\n');
    doc.lines.forEach((line, i) => {
      if (MONEY_FIELD.test(line)) {
        fail(doc.relPath, `строка ${i + 1}: дробный тип для денежного поля — ${line.trim()}`);
      }
    });
  }

  /* 4. Mermaid: литерал \n в подписи выводится как текст. */
  for (const { relPath, lines } of parsedDocs) {
    let inMermaid = false;
    lines.forEach((line, i) => {
      if (/^\s*```mermaid/.test(line)) inMermaid = true;
      else if (/^\s*```/.test(line)) inMermaid = false;
      else if (inMermaid && line.includes('\\n')) {
        fail(relPath, `строка ${i + 1}: литерал \\n в mermaid — используйте <br/>`);
      }
    });
  }

  /* 5. ADR-индекс соответствует набору файлов. */
  const adrDir = join(rootDir, 'docs', 'adr');
  if (existsSync(adrDir)) {
    const adrFiles = readdirSync(adrDir).filter((f) => f.endsWith('.md')).sort();
    const indexPath = join(rootDir, 'docs', '50-ADR-INDEX.md');
    if (existsSync(indexPath)) {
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
  }

  /* 6. Обязательные артефакты. */
  for (const required of REQUIRED_ARTIFACTS) {
    if (!existsSync(join(rootDir, required))) {
      fail(required, 'обязательный артефакт отсутствует');
    }
  }

  /* 6.1 Brand manifest: placeholder допустим, повреждённый контракт — нет. */
  const brandManifestPath = join(rootDir, 'assets', 'brand', 'brand-assets.json');
  if (existsSync(brandManifestPath)) {
    try {
      const manifest = JSON.parse(readFileSync(brandManifestPath, 'utf8'));
      const requiredKeys = [
        'logoMaster', 'logoMonochrome', 'logoIcon', 'favicon',
        'applicationIcon', 'logoOnDark', 'logoOnLight',
      ];
      if (manifest.productName !== 'Business Platform') {
        fail('assets/brand/brand-assets.json', 'productName должен оставаться Business Platform до отдельного решения владельца');
      }
      for (const key of requiredKeys) {
        if (!(key in (manifest.assets ?? {}))) {
          fail('assets/brand/brand-assets.json', `нет обязательного asset key: ${key}`);
        }
      }

      const digest = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
      for (const [key, asset] of Object.entries(manifest.assets ?? {})) {
        const pairs = [
          [asset.path, asset.sha256],
          [asset.icoPath, asset.icoSha256],
        ];
        for (const [relPath, expected] of pairs) {
          if (!relPath) continue;
          const absolute = join(rootDir, relPath);
          if (!existsSync(absolute)) {
            fail('assets/brand/brand-assets.json', `${key}: файл отсутствует — ${relPath}`);
            continue;
          }
          if (!expected) {
            fail('assets/brand/brand-assets.json', `${key}: нет контрольной суммы для ${relPath}`);
            continue;
          }
          const actual = digest(absolute);
          if (actual !== expected) {
            fail(relPath, `${key}: sha256 не совпадает с манифестом (ожидалось ${expected.slice(0, 12)}…, получено ${actual.slice(0, 12)}…)`);
          }
        }
      }
    } catch (error) {
      fail('assets/brand/brand-assets.json', `невалидный JSON: ${error.message}`);
    }
  }

  /* 6a. Семантические проверки по Architecture Decision Registry. */
  const registryPath = join(rootDir, 'architecture-decisions.yaml');
  const registryText = existsSync(registryPath) ? readFileSync(registryPath, 'utf8') : '';
  if (!registryText) {
    fail('architecture-decisions.yaml', 'реестр архитектурных решений отсутствует');
  } else {
    const registryChecks = [
      [/api\.primary:[\s\S]*?value:\s*rest\b/, 'api.primary должен быть rest'],
      [/jobs\.primary:[\s\S]*?value:\s*bullmq\b/, 'jobs.primary должен быть bullmq'],
      [/server\.windows:[\s\S]*?value:\s*supported\b/, 'server.windows должен быть supported'],
      [/server\.linux:[\s\S]*?value:\s*supported\b/, 'server.linux должен быть supported'],
      [/money\.storage:[\s\S]*?value:\s*bigint_minor_units\b/, 'money.storage должен быть bigint_minor_units'],
      [/local_node\.data_ownership:[\s\S]*?value:\s*non_authoritative\b/, 'Local Node должен быть non_authoritative'],
      [/design\.default_theme:[\s\S]*?value:\s*light\b/, 'default design theme должен быть light'],
      [/hardware\.integration:[\s\S]*?value:\s*unified_hardware_integration_framework\b/, 'hardware integration должен использовать единый framework'],
    ];
    for (const [pattern, message] of registryChecks) {
      if (!pattern.test(registryText)) fail('architecture-decisions.yaml', message);
    }

    const documentDecisionChecks = [
      ['docs/14-API-ARCHITECTURE.md', /REST API v1|REST API/i, 'документ не подтверждает REST baseline'],
      ['docs/12-EVENT-ENGINE.md', /BullMQ/, 'документ не подтверждает BullMQ baseline'],
      ['docs/42-DEPLOYMENT.md', /Windows[\s\S]*Linux|Linux[\s\S]*Windows/, 'документ не подтверждает Windows/Linux parity'],
      ['docs/07-DATABASE-ARCHITECTURE.md', /BIGINT/, 'документ не подтверждает BIGINT money storage'],
      ['docs/06-SOURCE-OF-TRUTH.md', /Customer[^\n]*CRM|Customer\/Contact[^\n]*CRM/i, 'документ не подтверждает CRM ownership для Customer'],
      ['docs/86-BUSINESS-PLATFORM-LOCAL-NODE.md', /не является источником истины/i, 'документ не подтверждает non-authoritative Local Node'],
      ['docs/37-DESIGN-SYSTEM.md', /Primary\s+—\s+Green|natural Green/i, 'документ не подтверждает Green/light design baseline'],
      ['docs/84-ACCESS-DEVICE-CONNECTORS.md', /Hardware Integration Framework/, 'документ не подтверждает единый Hardware Integration Framework'],
    ];
    for (const [docPath, pattern, message] of documentDecisionChecks) {
      const absolute = join(rootDir, docPath);
      if (!existsSync(absolute) || !pattern.test(readFileSync(absolute, 'utf8'))) fail(docPath, message);
    }
  }

  for (const { relPath, lines } of parsedDocs) {
    if (RULE_DOCUMENTATION.includes(relPath)) continue;
    for (const rule of SEMANTIC_RULES) {
      if (rule.allow.includes(relPath)) continue;
      lines.forEach((line, i) => {
        if (!rule.pattern.test(line)) return;
        if (rule.exempt && rule.exempt.test(line)) return;
        fail(relPath, `строка ${i + 1}: [${rule.id}] ${rule.message}`);
      });
    }
  }

  /* 6b. Реестр не расходится с ADR-индексом. */
  if (registryText) {
    const indexPath = join(rootDir, 'docs', '50-ADR-INDEX.md');
    if (existsSync(indexPath)) {
      const indexText = readFileSync(indexPath, 'utf8');
      for (const match of registryText.matchAll(/source:\s*(ADR-\d{3})/g)) {
        if (!indexText.includes(match[1])) {
          fail('architecture-decisions.yaml', `реестр ссылается на ${match[1]}, которого нет в ADR-индексе`);
        }
      }
    }
  }

  /* 6c. Каждый нумерованный документ с нормативным баннером сопровождается скриптом статусов. */
  const statusScriptPath = join(rootDir, 'scripts', 'apply-normative-status.mjs');
  const docsDir = join(rootDir, 'docs');
  if (existsSync(statusScriptPath) && existsSync(docsDir)) {
    const statusText = readFileSync(statusScriptPath, 'utf8');
    for (const name of readdirSync(docsDir)) {
      if (!/^\d+-.+\.md$/.test(name)) continue;
      const full = join(docsDir, name);
      if (!readFileSync(full, 'utf8').includes('<!-- normative:start -->')) continue;
      const stem = name.replace(/\.md$/, '');
      if (!statusText.includes(`'${stem}'`)) {
        fail('scripts/apply-normative-status.mjs', `${stem} несёт нормативный баннер, но не указан в списках apply-normative-status.mjs`);
      }
    }
  }

  /* 6d. Цепочки Supersedes между ADR ссылаются на существующие файлы. */
  if (existsSync(adrDir)) {
    const adrFiles = readdirSync(adrDir).filter((f) => f.endsWith('.md'));
    const adrNumbers = new Set(adrFiles.map((f) => (f.match(/ADR-\d{3}/) || [])[0]).filter(Boolean));
    for (const f of adrFiles) {
      const text = readFileSync(join(adrDir, f), 'utf8');
      for (const match of text.matchAll(/Supersed(?:es|ed by)[:\s*]+(ADR-\d{3})/gi)) {
        if (!adrNumbers.has(match[1])) {
          fail(`docs/adr/${f}`, `Supersedes ссылается на несуществующий ${match[1]}`);
        }
      }
    }
  }

  /* 7. Идентификаторы требований уникальны и покрыты. */
  const coveragePath = join(rootDir, 'REQUIREMENTS-COVERAGE.md');
  if (existsSync(coveragePath)) {
    const coverage = readFileSync(coveragePath, 'utf8');
    const reqIds = [...coverage.matchAll(/\bREQ-[A-Z]+-\d{3}\b/g)].map((m) => m[0]);
    const seen = new Set();
    for (const id of reqIds) {
      if (seen.has(id)) fail('REQUIREMENTS-COVERAGE.md', `дублирующийся идентификатор: ${id}`);
      seen.add(id);
    }
    if (seen.size === 0) fail('REQUIREMENTS-COVERAGE.md', 'не найдено ни одного REQ-*');
  }

  /* 8. Каждый H1 на месте: документ без заголовка плохо индексируется. */
  for (const { relPath, text } of parsedDocs) {
    const withoutFences = text.replace(/```[\s\S]*?```/g, '');
    if (!/^#\s+\S/m.test(withoutFences)) {
      fail(relPath, 'нет заголовка H1');
    }
  }

  /* 9. Метаданные комплекта: динамический расчёт (FND-DOC-1).
   *
   * Статическое сохранение счётчиков в файле устранено, чтобы не провоцировать
   * конфликты слияния между параллельными ветками при добавлении документов.
   * При явном флаге --write-stats блок обновляется, если он присутствует в отчёте.
   */
  const stats = collectDocStats(rootDir);
  const reportPath = join(rootDir, 'VALIDATION-REPORT.md');
  if (writeStats && existsSync(reportPath)) {
    const report = readFileSync(reportPath, 'utf8');
    const marked = /<!-- stats:start -->[\s\S]*?<!-- stats:end -->/;
    if (marked.test(report)) {
      const statsBlock = formatDocStats(stats);
      writeFileSync(reportPath, report.replace(marked, statsBlock), 'utf8');
      console.log('Метаданные комплекта обновлены в VALIDATION-REPORT.md');
    }
  }

  return {
    ok: problems.length === 0,
    problems,
    stats,
  };
}

export const validateDocs = checkDocs;

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const result = checkDocs();
  const checked = `${result.stats.markdown} Markdown-файлов`;
  if (result.ok) {
    console.log('Сводка комплекта документации:');
    console.log(`  - Markdown-файлов всего: ${result.stats.markdown}`);
    console.log(`  - В корне репозитория: ${result.stats.root}`);
    console.log(`  - В docs/ (включая подкаталоги): ${result.stats.docs}`);
    console.log(`  - Из них ADR: ${result.stats.adr}`);
    console.log(`  - Из них ERD: ${result.stats.erd}`);
    console.log(`  - Из них контракты Pilot 1: ${result.stats.pilot}`);
    console.log(`  - Спецификаций OpenAPI: ${result.stats.openapi}`);
    console.log(`  - Уникальных требований REQ-*: ${result.stats.requirements}\n`);
    console.log(`OK: ${checked}, замечаний нет.`);
    process.exit(0);
  }

  console.error(`Найдено замечаний: ${result.problems.length} (проверено ${checked})\n`);
  for (const { file, message } of result.problems) {
    console.error(`  ${file}: ${message}`);
  }
  process.exit(1);
}
