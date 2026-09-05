import { readdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { psql } from './psql.js';

const migrationsDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '../../migrations');

async function migrationFiles(direction: 'up' | 'down'): Promise<string[]> {
  const suffix = `.${direction}.sql`;
  const files = (await readdir(migrationsDirectory)).filter((file) => file.endsWith(suffix)).sort();
  return direction === 'down' ? files.reverse().slice(0, 1) : files;
}

export async function runMigrations(direction: 'up' | 'down'): Promise<void> {
  const databaseUrl = process.env.MIGRATION_DATABASE_URL;
  const appPassword = process.env.APP_DATABASE_PASSWORD;
  if (databaseUrl === undefined || databaseUrl === '')
    throw new Error('MIGRATION_DATABASE_URL is required');
  if (appPassword === undefined || appPassword === '')
    throw new Error('APP_DATABASE_PASSWORD is required');
  if (!/^[A-Za-z0-9_-]{32,128}$/.test(appPassword)) {
    throw new Error('APP_DATABASE_PASSWORD must be a 32-128 character base64url value');
  }
  const appliedOutput = await psql(databaseUrl, [
    '--tuples-only',
    '--no-align',
    '--command',
    "SELECT to_regclass('public.schema_migrations') IS NOT NULL",
  ]);
  const hasMigrationTable = appliedOutput.trim() === 't';
  const applied = new Set(
    hasMigrationTable
      ? (
          await psql(databaseUrl, [
            '--tuples-only',
            '--no-align',
            '--command',
            'SELECT version FROM schema_migrations',
          ])
        )
          .split('\n')
          .map((version) => version.trim())
          .filter(Boolean)
      : [],
  );
  const files = await migrationFiles(direction);
  const selected = files.filter((file) => {
    const version = file.split('_', 1)[0];
    return direction === 'up' ? !applied.has(version ?? '') : applied.has(version ?? '');
  });
  for (const file of selected) {
    const migrationPath = resolve(migrationsDirectory, file);
    await psql(databaseUrl, [], `\\set app_password ${appPassword}\n\\i '${migrationPath}'\n`);
    console.log(JSON.stringify({ level: 'info', message: 'migration_applied', direction, file }));
  }
}

const direction = process.argv[2];
if (direction !== 'up' && direction !== 'down')
  throw new Error('Expected migration direction: up or down');
await runMigrations(direction);
