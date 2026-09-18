#!/usr/bin/env node
/**
 * Проверка паспорта модуля до установки.
 *
 * Читает файл паспорта (JSON), прогоняет его через buildManifestReport из
 * @krona/contracts (а та — через validateBlockManifest) и печатает сводку
 * по-русски либо причину отказа с полем и поводом. Файл только читается.
 *
 * Код выхода: 0 — паспорт годен, 1 — негоден, 2 — файл не найден или не
 * разбирается (а также если не указан путь).
 *
 * Запуск: node scripts/check-manifest.mjs examples/krona-staff.manifest.json
 */

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REPORT_SOURCE = resolve(ROOT, 'packages/contracts/src/manifest-report.ts');

/**
 * Боевой код пакета лежит в TypeScript с импортами вида './x.js'; Node такие
 * ссылки на .ts не разрешает. Собираем модуль в памяти через esbuild
 * (он приходит вместе с vitest) и подключаем как data:-URL — без своей
 * проверки и без записи на диск.
 */
async function loadBuildManifestReport() {
  const esbuild = await import('esbuild');
  const built = await esbuild.build({
    entryPoints: [REPORT_SOURCE],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    logLevel: 'silent',
  });
  const code = built.outputFiles[0].text;
  const url = `data:text/javascript;base64,${Buffer.from(code, 'utf8').toString('base64')}`;
  const mod = await import(url);
  return mod.buildManifestReport;
}

function readManifestFile(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    console.error(`Не удалось прочитать файл ${path}: ${error.message}`);
    return null;
  }
  try {
    return { value: JSON.parse(text) };
  } catch (error) {
    console.error(`Файл ${path} не разбирается как JSON: ${error.message}`);
    return null;
  }
}

function printReport(report) {
  const lines = [
    `Модуль: ${report.moduleId}`,
    `Имя: ${report.name}`,
    `Версия: ${report.version === '' ? 'не объявлена' : report.version}`,
    `Приставка маршрутов: ${report.apiPrefix === '' ? 'не объявлена' : report.apiPrefix}`,
    `Прав: ${report.permissionCount}`,
    `Сущностей: ${report.entityCount}`,
    `Зависимостей: ${report.dependencyCount}`,
    `Настраиваемые сущности: ${
      report.configurableEntities.length === 0 ? 'нет' : report.configurableEntities.join(', ')
    }`,
    `Готов к установке: ${report.ready ? 'да' : 'нет — не объявлено ни одного вида сущности'}`,
  ];
  console.log(lines.join('\n'));
}

function printRejection(error) {
  const details = error.details ?? {};
  const field = typeof details.field === 'string' ? details.field : '?';
  const reason = typeof details.reason === 'string' ? details.reason : '?';
  console.error(`Паспорт негоден: поле «${field}», повод «${reason}»`);
}

async function main() {
  const arg = process.argv[2];
  if (!arg) {
    console.error('Укажите путь к файлу паспорта: node scripts/check-manifest.mjs <файл.json>');
    process.exit(2);
  }

  const path = resolve(process.cwd(), arg);
  const parsed = readManifestFile(path);
  if (parsed === null) {
    process.exit(2);
  }

  let buildManifestReport;
  try {
    buildManifestReport = await loadBuildManifestReport();
  } catch (error) {
    console.error(`Не удалось подключить проверку паспорта: ${error.message}`);
    process.exit(2);
  }

  const result = buildManifestReport(parsed.value);
  if (!result.ok) {
    printRejection(result.error);
    process.exit(1);
  }

  printReport(result.value);
  process.exit(0);
}

main();
