import { randomInt } from 'node:crypto';
import { realpathSync } from 'node:fs';
import * as readline from 'node:readline';
import { fileURLToPath } from 'node:url';

import { generateTenantDomain, generateUlid } from '@krona/core';
import { createDatabasePool } from '../database-pool.js';
import {
  hashPassword,
  passwordAuthenticationOptionsFromEnvironment,
} from '../password-auth.js';
import { runBootstrap } from './bootstrap-run.js';

export async function readPasswordFromStdin(
  stdin: NodeJS.ReadableStream = process.stdin,
): Promise<string> {
  const rl = readline.createInterface({
    input: stdin,
    crlfDelay: Infinity,
    terminal: false,
  });

  for await (const line of rl) {
    rl.close();
    return line.replace(/[\r\n]+$/, '');
  }

  return '';
}

export async function runBootstrapCli(
  env: NodeJS.ProcessEnv = process.env,
  stdin: NodeJS.ReadableStream = process.stdin,
): Promise<number> {
  const migrationDatabaseUrl = env.MIGRATION_DATABASE_URL;
  if (!migrationDatabaseUrl || migrationDatabaseUrl.trim() === '') {
    console.error(JSON.stringify({ level: 'error', message: 'migration_database_url_required' }));
    return 1;
  }

  const tenantName = env.BOOTSTRAP_TENANT_NAME ?? '';
  const email = env.BOOTSTRAP_ADMIN_EMAIL ?? '';
  const defaultLocale = env.BOOTSTRAP_DEFAULT_LOCALE;
  const password = await readPasswordFromStdin(stdin);

  const authEnv = {
    ...env,
    AUTH_RATE_LIMIT_SECRET: env.AUTH_RATE_LIMIT_SECRET || '0'.repeat(32),
  };
  const authOptions = passwordAuthenticationOptionsFromEnvironment(authEnv);

  const pool = createDatabasePool(migrationDatabaseUrl);
  try {
    const result = await runBootstrap(
      {
        tenantName,
        email,
        password,
        ...(defaultLocale !== undefined ? { defaultLocale } : {}),
      },
      {
        connect: async () => pool.connect(),
        hashPassword: async (pwd: string) => {
          if (pwd.length === 0) {
            return '$scrypt$empty';
          }
          return hashPassword(pwd, authOptions.passwordHash);
        },
        generateIds: () =>
          Object.freeze({
            tenantId: generateUlid(),
            userId: generateUlid(),
            roleId: generateUlid(),
          }),
        generateDomain: () => generateTenantDomain((max) => randomInt(max)),
      },
    );

    if (!result.ok) {
      const details = result.error.details as Record<string, unknown> | undefined;
      const field = typeof details?.field === 'string' ? details.field : 'unknown';
      const reason = typeof details?.reason === 'string' ? details.reason : 'unknown';
      console.log(
        JSON.stringify({
          level: 'error',
          message: 'bootstrap_rejected',
          field,
          reason,
        }),
      );
      return 1;
    }

    console.log(
      JSON.stringify({
        level: 'info',
        message: 'tenant_bootstrapped',
        tenantId: result.value.tenantId,
        domain: result.value.domain,
      }),
    );
    return 0;
  } catch {
    console.error(JSON.stringify({ level: 'error', message: 'bootstrap_failed' }));
    return 1;
  } finally {
    await pool.end();
  }
}

const isDirectRun = (): boolean => {
  if (!process.argv[1]) return false;
  try {
    const scriptPath = fileURLToPath(import.meta.url);
    const argvPath = realpathSync(process.argv[1]);
    return (
      scriptPath === argvPath ||
      process.argv[1].endsWith('bootstrap-cli.js') ||
      process.argv[1].endsWith('bootstrap-cli.ts')
    );
  } catch {
    return (
      process.argv[1].endsWith('bootstrap-cli.js') ||
      process.argv[1].endsWith('bootstrap-cli.ts')
    );
  }
};

if (isDirectRun()) {
  void runBootstrapCli()
    .then((code) => {
      process.exit(code);
    })
    .catch(() => {
      process.exit(1);
    });
}
