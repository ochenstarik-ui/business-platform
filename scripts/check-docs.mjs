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

import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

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
export function collectDocStats(_rootDir = ROOT) {
  throw new Error('не реализовано');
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
 * }} _stats
 * @returns {string}
 */
export function formatDocStats(_stats) {
  throw new Error('не реализовано');
}

/**
 * Проверка согласованности документации.
 * @param {{
 *   rootDir?: string,
 *   writeStats?: boolean
 * }} [_options]
 * @returns {{
 *   ok: boolean,
 *   problems: Array<{ file: string, message: string }>,
 *   stats: ReturnType<typeof collectDocStats>
 * }}
 */
export function checkDocs(_options = {}) {
  throw new Error('не реализовано');
}

export const computeStats = collectDocStats;
export const formatStatsBlock = formatDocStats;
export const validateDocs = checkDocs;

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  checkDocs();
}
