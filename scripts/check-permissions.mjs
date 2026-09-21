#!/usr/bin/env node
/**
 * scripts/check-permissions.mjs
 *
 * Сверка наборов прав и ролей в коде (apps/api/src/permissions.ts)
 * и в переводах базы данных (apps/api/migrations).
 */

import esbuild from 'esbuild';
import fs from 'node:fs';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PERMISSIONS_FILE = resolve(ROOT, 'apps/api/src/permissions.ts');
const MIGRATIONS_DIR = resolve(ROOT, 'apps/api/migrations');

// Перехват обращений к файловой системе во время импорта боевого модуля прав
let fsAccessDetected = false;
let interceptedCall = '';

function guardFs(fnName) {
  const original = fs[fnName];
  if (typeof original !== 'function') return () => {};
  fs[fnName] = (...args) => {
    fsAccessDetected = true;
    interceptedCall = fnName;
    return original.apply(fs, args);
  };
  return () => {
    fs[fnName] = original;
  };
}

async function loadCodePermissions() {
  const built = await esbuild.build({
    entryPoints: [PERMISSIONS_FILE],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    metafile: true,
    logLevel: 'silent',
  });

  // Статический анализ графа импортов: permissions.ts не должен импортировать fs/node:fs ни прямо, ни косвенно
  for (const [filePath, input] of Object.entries(built.metafile?.inputs || {})) {
    for (const imp of input.imports || []) {
      const target = imp.original || imp.path;
      if (
        target === 'fs' ||
        target === 'node:fs' ||
        target.startsWith('fs/') ||
        target.startsWith('node:fs/')
      ) {
        console.error(
          `Отказ: импорт apps/api/src/permissions.ts обращается к файловой системе (обнаружен импорт ${target} в ${filePath})`
        );
        process.exit(1);
      }
    }
  }

  for (const output of Object.values(built.metafile?.outputs || {})) {
    for (const imp of output.imports || []) {
      if (
        imp.path === 'fs' ||
        imp.path === 'node:fs' ||
        imp.path.startsWith('fs/') ||
        imp.path.startsWith('node:fs/')
      ) {
        console.error(
          `Отказ: импорт apps/api/src/permissions.ts обращается к файловой системе (обнаружен импорт ${imp.path})`
        );
        process.exit(1);
      }
    }
  }

  const code = built.outputFiles[0].text;
  const url = `data:text/javascript;base64,${Buffer.from(code, 'utf8').toString('base64')}`;

  const fsMethods = [
    'readFileSync',
    'readFile',
    'readdirSync',
    'readdir',
    'existsSync',
    'statSync',
    'stat',
    'openSync',
    'open',
  ];
  const restorers = fsMethods.map(guardFs);

  let mod;
  try {
    mod = await import(url);
  } finally {
    for (const restore of restorers) {
      restore();
    }
  }

  if (fsAccessDetected) {
    console.error(
      `Отказ: импорт apps/api/src/permissions.ts обращается к файловой системе (fs.${interceptedCall})`
    );
    process.exit(1);
  }

  const allPermissions = mod.ALL_API_PERMISSIONS;
  const rolePermissions = mod.DEFAULT_ROLE_PERMISSIONS;

  if (!Array.isArray(allPermissions) || allPermissions.length === 0) {
    console.error('Отказ: ALL_API_PERMISSIONS не экспортирован или пуст');
    process.exit(1);
  }
  if (!rolePermissions || typeof rolePermissions !== 'object') {
    console.error('Отказ: DEFAULT_ROLE_PERMISSIONS не экспортирован или имеет неверный формат');
    process.exit(1);
  }

  // Собираем все объявленные константы PERMISSION_* из модуля
  const declaredConstants = new Set();
  for (const [key, val] of Object.entries(mod)) {
    if (key.startsWith('PERMISSION_') && typeof val === 'string') {
      declaredConstants.add(val);
    }
  }

  return {
    allPermissions: allPermissions.map(String),
    rolePermissions: Object.fromEntries(
      Object.entries(rolePermissions).map(([r, perms]) => [r, perms.map(String)])
    ),
    declaredConstants,
  };
}

function extractRolesAndPermsFromSql(cleanSql) {
  const roles = new Map();

  // 1. INSERT INTO roles ... SELECT ..., '<role>', ARRAY[...]::text[]
  const insertRegex =
    /INSERT\s+INTO\s+roles\b[\s\S]*?SELECT[\s\S]*?'(owner|admin|member|guest)'\s*,\s*ARRAY\[([\s\S]*?)\]::text\[\]/gi;
  let match;
  while ((match = insertRegex.exec(cleanSql)) !== null) {
    const roleName = match[1];
    const arrayContent = match[2];
    const perms = [...arrayContent.matchAll(/'([a-z0-9_]+:[a-z0-9_]+)'/g)].map((m) => m[1]);
    roles.set(roleName, new Set(perms));
  }

  // 2. role_defaults временная таблица: ('<role>', ARRAY[...])
  const roleDefaultsRegex = /\(\s*'(owner|admin|member|guest)'\s*,\s*ARRAY\[([\s\S]*?)\]\s*\)/gi;
  while ((match = roleDefaultsRegex.exec(cleanSql)) !== null) {
    const roleName = match[1];
    const arrayContent = match[2];
    const perms = [...arrayContent.matchAll(/'([a-z0-9_]+:[a-z0-9_]+)'/g)].map((m) => m[1]);
    roles.set(roleName, new Set(perms));
  }

  // 3. UPDATE roles SET permissions = ARRAY(...) WHERE name = 'owner'
  const updateOwnerRegex =
    /UPDATE\s+roles\s+SET\s+permissions\s*=\s*ARRAY\([\s\S]*?ARRAY\[([\s\S]*?)\]::text\[\][\s\S]*?WHERE\s+(?:roles\.)?name\s*=\s*'owner'/i;
  const updateMatch = updateOwnerRegex.exec(cleanSql);
  if (updateMatch) {
    const updatePerms = new Set(
      [...updateMatch[1].matchAll(/'([a-z0-9_]+:[a-z0-9_]+)'/g)].map((m) => m[1])
    );
    if (!roles.has('owner')) {
      roles.set('owner', updatePerms);
    }
  }

  return roles;
}

async function run() {
  const { allPermissions, rolePermissions, declaredConstants } = await loadCodePermissions();
  const codePermSet = new Set(allPermissions);

  const migrationFiles = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.up.sql'))
    .sort();

  const allMigrationPerms = new Set();
  const migrationRoles = new Map();

  for (const file of migrationFiles) {
    const sql = readFileSync(resolve(MIGRATIONS_DIR, file), 'utf8');
    const cleanSql = sql.replace(/--.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    const matches = [...cleanSql.matchAll(/'([a-z0-9_]+:[a-z0-9_]+)'/g)].map((m) => m[1]);
    for (const p of matches) {
      allMigrationPerms.add(p);
    }

    const fileRoles = extractRolesAndPermsFromSql(cleanSql);
    for (const [role, perms] of fileRoles.entries()) {
      if (!migrationRoles.has(role)) {
        migrationRoles.set(role, new Set());
      }
      for (const p of perms) {
        migrationRoles.get(role).add(p);
      }
    }
  }

  // Проверка 1: все ли права, которые перевод базы выдаёт роли, есть в наборе в коде
  // (проверяем сначала те, которые объявлены в константах/коде, но выкинуты из ALL_API_PERMISSIONS)
  for (const [roleName, perms] of migrationRoles.entries()) {
    const missingInSet = [...perms].filter((p) => !codePermSet.has(p));
    const removedFromSet = missingInSet.filter((p) => declaredConstants.has(p));
    if (removedFromSet.length > 0) {
      console.error(
        `Отказ: из набора в коде убрано право, которое перевод выдаёт роли "${roleName}": ${removedFromSet.join(', ')}`
      );
      process.exit(1);
    }
  }

  // Проверка 2: в перевод базы добавлено право, которого нет в коде
  const unknownPerms = [...allMigrationPerms].filter((p) => !codePermSet.has(p));
  if (unknownPerms.length > 0) {
    console.error(
      `Отказ: в перевод базы добавлено право, которого нет в коде: ${unknownPerms.join(', ')}`
    );
    process.exit(1);
  }

  // Проверка 3: у роли member (и других ролей) в переводе базы нет лишних прав
  for (const [roleName, expectedPermsList] of Object.entries(rolePermissions)) {
    const expectedSet = new Set(expectedPermsList);
    const actualSet = migrationRoles.get(roleName);
    if (!actualSet) {
      console.error(`Отказ: в переводе базы не найдена стандартная роль "${roleName}"`);
      process.exit(1);
    }

    const extra = [...actualSet].filter((p) => !expectedSet.has(p));
    if (extra.length > 0) {
      console.error(
        `Отказ: у роли "${roleName}" в переводе базы появилось лишнее право: ${extra.join(', ')}`
      );
      process.exit(1);
    }

    const missing = [...expectedSet].filter((p) => !actualSet.has(p));
    if (missing.length > 0) {
      console.error(
        `Отказ: у роли "${roleName}" в переводе базы не хватает права: ${missing.join(', ')}`
      );
      process.exit(1);
    }
  }

  console.log(
    `Проверка прав пройдена: ${allPermissions.length} прав в коде, ${migrationRoles.size} роли в переводах базы согласованы с кодом.`
  );
  process.exit(0);
}

run().catch((err) => {
  console.error(`Ошибка при выполнении проверки прав: ${err.message}`);
  process.exit(1);
});
