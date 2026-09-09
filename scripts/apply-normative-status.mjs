#!/usr/bin/env node
/**
 * Проставляет баннер нормативного статуса после заголовка H1.
 *
 * Смысл: прежний маркер `[FUTURE]` читался как «необязательная идея». Функция,
 * входящая в утверждённую целевую архитектуру, но отложенная за пределы первой
 * поставки, — это не идея, а обязательство с другим сроком. Баннер разделяет
 * два независимых измерения: требуется ли функция продукту и входит ли она в Pilot 1.
 *
 * Запуск: node scripts/apply-normative-status.mjs
 * Идемпотентен: повторный запуск заменяет существующий баннер, а не дублирует его.
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const START = '<!-- normative:start -->';
const END = '<!-- normative:end -->';

/** Документы, обязательные в целевой архитектуре и входящие в Pilot 1. */
const TARGET_AND_PILOT = [
  '00-PROJECT-VISION', '01-SCOPE', '02-GLOSSARY', '03-ARCHITECTURE-OVERVIEW',
  '04-DOMAIN-MODEL', '05-CONTEXT-MAP', '06-SOURCE-OF-TRUTH', '07-DATABASE-ARCHITECTURE',
  '08-MULTITENANCY', '09-SECURITY-ARCHITECTURE', '10-PERMISSIONS', '11-ENTITY-ENGINE',
  '12-EVENT-ENGINE', '14-API-ARCHITECTURE', '16-FILES-MEDIA', '17-NOTIFICATIONS',
  '18-SEARCH', '21-COMMERCE', '22-CRM', '24-INVENTORY', '29-FINANCE', '30-TASKS-PROJECTS',
  '36-FRONTEND-ARCHITECTURE', '37-DESIGN-SYSTEM', '38-BACKGROUND-JOBS', '39-CACHE',
  '40-OBSERVABILITY', '41-BACKUP-RECOVERY', '42-DEPLOYMENT', '43-TESTING-STRATEGY',
  '46-NON-FUNCTIONAL-REQUIREMENTS', '47-MVP', '48-ROADMAP', '50-ADR-INDEX',
  'BRANDING-ARCHITECTURE',
];

/** Обязательны в целевой архитектуре, отложены за пределы Pilot 1. */
const TARGET_NOT_PILOT = [
  '13-AUTOMATION-ENGINE', '15-INTEGRATION-ARCHITECTURE', '19-CMS', '20-PAGE-BUILDER',
  '23-CRM-BUILDER', '25-PROCUREMENT', '26-PRODUCTION', '27-POS', '28-DELIVERY',
  '31-MARKETING', '32-COMMUNICATIONS', '33-ANALYTICS', '34-MODULE-SYSTEM',
  '35-MARKETPLACE', '44-UPDATE-ARCHITECTURE', '45-LICENSING', '51-CONFIGURATION-ENGINE',
  '52-FIELD-TYPES-REFERENCE', '53-ENTITLEMENT-ENGINE', '54-MODULE-LIFECYCLE',
  '55-MODULE-MONETIZATION', '56-MODULE-CATALOG-UI', '57-DESKTOP-ARCHITECTURE',
  '58-MOBILE-ARCHITECTURE', '59-SYNC-ENGINE', '60-COMPUTE-JOB-ROUTING',
  '61-DOCUMENT-INTELLIGENCE', '62-DOCUMENT-INBOX', '63-OCR-DOCUMENT-RECOGNITION',
  '64-DEVICE-MANAGEMENT', '65-OFFLINE-ARCHITECTURE', '67-BUSINESS-MESSENGER',
  '68-BUSINESS-DRIVE', '69-BUSINESS-CALENDAR', '70-BUSINESS-MAIL', '71-KNOWLEDGE-BASE',
  '72-BANKING-INTEGRATION', '73-PAYMENT-RECONCILIATION', '74-BUSINESS-CARDS',
  '75-TAX-ACCOUNTING-ARCHITECTURE', '76-ACCOUNTING-EXCHANGE', '77-TAX-ENGINE',
  '78-TAX-PACKS', '79-TAX-RULE-VERSIONING', '80-TAX-REGISTERS', '81-ACCESS-CONTROL',
  '82-TIME-ATTENDANCE', '83-WORK-TIME-ENGINE', '84-ACCESS-DEVICE-CONNECTORS',
  '85-BIOMETRIC-DATA-SECURITY', '86-BUSINESS-PLATFORM-LOCAL-NODE', '87-LOCAL-NODE-WINDOWS',
  '88-LOCAL-NODE-LINUX', '89-LOCAL-NODE-DEPLOYMENT', '90-LOCAL-NODE-OPERATIONS',
  '91-LOCAL-NODE-SECURITY', '92-LOCAL-NODE-HARDWARE-PROFILES',
  '93-SERVER-DEPLOYMENT-ARCHITECTURE', '94-SERVER-WINDOWS-INSTALLATION',
  '95-SERVER-LINUX-INSTALLATION', '96-SERVER-ALL-IN-ONE',
  '97-SERVER-DISTRIBUTED-DEPLOYMENT', '98-SERVER-CROSS-PLATFORM-MIGRATION',
  '100-AI-GATEWAY', '101-AI-AGENT-FRAMEWORK', '102-AI-BUSINESS-TEAM',
  '103-APPROVAL-ENGINE', '104-CUSTOMER-360', '105-UNIFIED-INBOX',
  '106-SERVICE-DESK', '107-ENTITY-MODULE-BUILDER', '108-SALES-INTELLIGENCE',
  '109-PLATFORM-BLOCK-CONTRACT',
];

/** Справочные материалы: поясняют, но сами по себе не создают обязательств. */
const REFERENCE = ['66-COMPETITOR-FEATURE-GAP-ANALYSIS'];

/** Историческое: сохранено ради контекста, действующим требованием не является. */
const HISTORICAL = ['49-OPEN-QUESTIONS'];

const banner = (level, pilot, extra = '') =>
  [
    START,
    `> **${level}** · **Pilot 1: ${pilot}**${extra ? '  ' : ''}`,
    ...(extra ? [`> ${extra}`] : []),
    END,
  ].join('\n');

const BANNERS = {
  targetPilot: banner(
    'Normative Target Architecture: Required',
    'Included',
    'Документ определяет обязательное поведение первой поставки.',
  ),
  targetDeferred: banner(
    'Normative Target Architecture: Required',
    'Deferred',
    'Функция обязательна для целевой платформы и отложена за пределы первой поставки. «Отложено» не означает «необязательно».',
  ),
  reference: banner('Reference', 'Not applicable', 'Пояснительный материал; обязательств не создаёт.'),
  historical: banner('Historical', 'Not applicable', 'Сохранено для истории; действующим требованием не является.'),
};

const plan = [
  ...TARGET_AND_PILOT.map((n) => [n, BANNERS.targetPilot]),
  ...TARGET_NOT_PILOT.map((n) => [n, BANNERS.targetDeferred]),
  ...REFERENCE.map((n) => [n, BANNERS.reference]),
  ...HISTORICAL.map((n) => [n, BANNERS.historical]),
];

let written = 0;
const missing = [];

for (const [name, text] of plan) {
  const file = join(ROOT, 'docs', `${name}.md`);
  if (!existsSync(file)) {
    missing.push(name);
    continue;
  }
  // Переводы строк нормализуются до LF перед обработкой. Иначе результат
  // зависит от платформы: на CRLF-копии правила вида \n{3,} не срабатывают,
  // и CI на Linux видит изменения там, где локальный запуск их не показал.
  const original = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const existing = new RegExp(`${START}[\\s\\S]*?${END}\\n*`);
  const stripped = original.replace(existing, '');
  const h1 = stripped.match(/^#\s+.+$/m);
  if (!h1) {
    missing.push(`${name} (нет H1)`);
    continue;
  }
  const at = stripped.indexOf(h1[0]) + h1[0].length;
  // Хвост после H1 нормализуется до одной пустой строки: иначе повторные
  // запуски и ручные правки накапливают пустые строки между баннером и текстом.
  const tail = stripped.slice(at).replace(/^\n+/, '');
  const updated = `${stripped.slice(0, at)}\n\n${text}\n\n${tail}`.replace(/\n{3,}/g, '\n\n');
  if (updated !== readFileSync(file, 'utf8')) {
    writeFileSync(file, updated, 'utf8');
    written += 1;
  }
}

console.log(`Баннер нормативного статуса проставлен: ${written} файлов изменено из ${plan.length}.`);
if (missing.length) {
  console.error(`Не найдены или без H1: ${missing.join(', ')}`);
  process.exit(1);
}
