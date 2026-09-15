import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { isAbsolute, resolve } from 'node:path';

import { CompaniesService } from './companies.js';
import { ContactsService } from './contacts.js';
import {
  DashboardService,
  dashboardOptionsFromEnvironment,
} from './dashboard.js';
import { createDatabasePool } from './database-pool.js';
import { HistoryService } from './history.js';
import { createModuleHost, type ModuleHost } from './module-host.js';
import { OrdersService } from './orders.js';
import {
  PasswordAuthenticationService,
  passwordAuthenticationOptionsFromEnvironment,
} from './password-auth.js';
import { createReadinessChecker } from './readiness.js';
import {
  createApiServer as baseCreateApiServer,
  type ApiServerOptions,
} from './server.js';
import { SessionService } from './session.js';
import { ApplicationTransaction } from './transaction.js';

export const MODULES_CONFIG_ENV = 'MODULES_CONFIG';

export class ModuleHostStartupError extends Error {
  readonly code = 'MODULE_HOST_STARTUP_ERROR' as const;
  public override readonly cause?: unknown;

  public constructor(message: string, cause?: unknown) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.name = 'ModuleHostStartupError';
    this.cause = cause;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export interface ResolveModuleHostOptions {
  readonly env?: NodeJS.ProcessEnv;
}

function hasOwn(obj: object, prop: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, prop);
}

/**
 * Читает описания модулей из переменной окружения MODULES_CONFIG (путь к JSON-файлу или JSON-строка)
 * и создаёт хост модулей.
 *
 * - Если источник не задан или пуст: возвращает undefined (хост не создаётся).
 * - Если источник задан и валиден: возвращает собранный ModuleHost.
 * - Если источник задан, но невалиден: выбрасывает ModuleHostStartupError и логирует ошибку в журнал.
 */
export function resolveModuleHostFromEnvironment(
  options?: ResolveModuleHostOptions | NodeJS.ProcessEnv,
): ModuleHost | undefined {
  let env: NodeJS.ProcessEnv = process.env;
  if (options !== undefined) {
    if (typeof options === 'object' && options !== null && hasOwn(options, 'env')) {
      const opts = options as ResolveModuleHostOptions;
      if (opts.env !== undefined) {
        env = opts.env;
      }
    } else if (typeof options === 'object' && options !== null) {
      env = options as NodeJS.ProcessEnv;
    }
  }

  const raw =
    hasOwn(env, MODULES_CONFIG_ENV) && env[MODULES_CONFIG_ENV] !== undefined
      ? env[MODULES_CONFIG_ENV]
      : hasOwn(env, 'MODULES_FILE') && env.MODULES_FILE !== undefined
        ? env.MODULES_FILE
        : undefined;

  if (raw === undefined || raw === null) {
    return undefined;
  }

  const trimmed = String(raw).trim();
  if (trimmed === '') {
    return undefined;
  }

  let parsed: unknown;
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      parsed = JSON.parse(trimmed);
    } catch (cause) {
      const errorMsg = cause instanceof Error ? cause.message : String(cause);
      const message = `Failed to parse ${MODULES_CONFIG_ENV} as JSON: ${errorMsg}`;
      console.error(
        JSON.stringify({
          level: 'error',
          message: 'module_host_json_parse_failed',
          error: errorMsg,
        }),
      );
      console.error(`[krona-api] ${message}`);
      throw new ModuleHostStartupError(message, cause);
    }
  } else {
    let fileContent: string;
    try {
      const resolvedPath = isAbsolute(trimmed) ? trimmed : resolve(process.cwd(), trimmed);
      fileContent = readFileSync(resolvedPath, 'utf8');
    } catch (cause) {
      const errorMsg = cause instanceof Error ? cause.message : String(cause);
      const message = `Failed to read module configuration file "${trimmed}": ${errorMsg}`;
      console.error(
        JSON.stringify({
          level: 'error',
          message: 'module_host_file_read_failed',
          file: trimmed,
          error: errorMsg,
        }),
      );
      console.error(`[krona-api] ${message}`);
      throw new ModuleHostStartupError(message, cause);
    }

    const trimmedContent = fileContent.trim();
    if (trimmedContent === '') {
      return undefined;
    }

    try {
      parsed = JSON.parse(trimmedContent);
    } catch (cause) {
      const errorMsg = cause instanceof Error ? cause.message : String(cause);
      const message = `Failed to parse module configuration file "${trimmed}" as JSON: ${errorMsg}`;
      console.error(
        JSON.stringify({
          level: 'error',
          message: 'module_host_json_parse_failed',
          file: trimmed,
          error: errorMsg,
        }),
      );
      console.error(`[krona-api] ${message}`);
      throw new ModuleHostStartupError(message, cause);
    }
  }

  if (Array.isArray(parsed) && parsed.length === 0) {
    return undefined;
  }

  const hostResult = createModuleHost(parsed);
  if (!hostResult.ok) {
    const error = hostResult.error;
    const details =
      typeof error.details === 'object' && error.details !== null
        ? (error.details as Record<string, unknown>)
        : undefined;
    const field =
      details !== undefined && typeof details.field === 'string' ? details.field : 'unknown';
    const reason =
      details !== undefined && typeof details.reason === 'string' ? details.reason : 'unknown';

    const message = `Failed to initialize module host: invalid manifest at field "${field}": ${reason}`;
    console.error(
      JSON.stringify({
        level: 'error',
        message: 'module_host_validation_failed',
        field,
        reason,
      }),
    );
    console.error(`[krona-api] ${message}`);
    throw new ModuleHostStartupError(message, error);
  }

  const host = hostResult.value;
  console.log(
    JSON.stringify({
      level: 'info',
      message: 'module_host_initialized',
      moduleIds: host.moduleIds,
    }),
  );
  return host;
}

/**
 * Создаёт HTTP API-сервер. Если options.moduleHost не передан явно,
 * хост собирается из переменной окружения MODULES_CONFIG.
 */
export function createApiServer(options: ApiServerOptions): Server {
  const moduleHost =
    options.moduleHost !== undefined
      ? options.moduleHost
      : resolveModuleHostFromEnvironment();

  return baseCreateApiServer({
    ...options,
    ...(moduleHost !== undefined ? { moduleHost } : {}),
  });
}

/**
 * Запускает API-приложение с подключением ModuleHost из окружения.
 */
export async function startApi(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  const signingSecret = process.env.SESSION_SIGNING_SECRET;
  const contactCursorSecret = process.env.CONTACT_CURSOR_SECRET;
  const companyCursorSecret = process.env.COMPANY_CURSOR_SECRET;
  const dashboardCursorSecret = process.env.DASHBOARD_CURSOR_SECRET;
  const orderCursorSecret = process.env.ORDER_CURSOR_SECRET;
  const historyCursorSecret = process.env.HISTORY_CURSOR_SECRET;
  if (databaseUrl === undefined || databaseUrl === '') throw new Error('DATABASE_URL is required');
  if (signingSecret === undefined || signingSecret === '') {
    throw new Error('SESSION_SIGNING_SECRET is required');
  }
  if (contactCursorSecret === undefined || contactCursorSecret === '') {
    throw new Error('CONTACT_CURSOR_SECRET is required');
  }
  if (companyCursorSecret === undefined || companyCursorSecret === '') {
    throw new Error('COMPANY_CURSOR_SECRET is required');
  }
  if (dashboardCursorSecret === undefined || dashboardCursorSecret === '') {
    throw new Error('DASHBOARD_CURSOR_SECRET is required');
  }
  if (orderCursorSecret === undefined || orderCursorSecret === '') {
    throw new Error('ORDER_CURSOR_SECRET is required');
  }
  if (historyCursorSecret === undefined || historyCursorSecret === '') {
    throw new Error('HISTORY_CURSOR_SECRET is required');
  }

  const moduleHost = resolveModuleHostFromEnvironment();

  const pool = createDatabasePool(databaseUrl);
  const readinessCheck = createReadinessChecker({
    pool,
    redisHost: process.env.REDIS_HOST ?? 'redis',
    redisPort: Number.parseInt(process.env.REDIS_PORT ?? '6379', 10),
  });
  const sessionService = new SessionService(new ApplicationTransaction(pool), signingSecret);
  const loginService = new PasswordAuthenticationService(
    pool,
    sessionService,
    passwordAuthenticationOptionsFromEnvironment(),
  );
  const contactsService = new ContactsService(
    new ApplicationTransaction(pool),
    contactCursorSecret,
  );
  const companiesService = new CompaniesService(
    new ApplicationTransaction(pool),
    companyCursorSecret,
  );
  const dashboardService = new DashboardService(
    new ApplicationTransaction(pool),
    dashboardCursorSecret,
    dashboardOptionsFromEnvironment(),
  );
  const ordersService = new OrdersService(new ApplicationTransaction(pool), orderCursorSecret);
  const historyService = new HistoryService(new ApplicationTransaction(pool), historyCursorSecret);
  const server = baseCreateApiServer({
    readinessCheck,
    sessionService,
    loginService,
    contactsService,
    companiesService,
    dashboardService,
    ordersService,
    historyService,
    ...(moduleHost !== undefined ? { moduleHost } : {}),
  });
  const port = Number.parseInt(process.env.PORT ?? '3000', 10);
  const host = process.env.HOST ?? '0.0.0.0';
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  const shutdown = (): void => {
    server.close(() => void pool.end());
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
  console.log(JSON.stringify({ level: 'info', message: 'api_started', host, port }));
}
