import type { Server } from 'node:http';

import type { ModuleHost } from './module-host.js';
import type { ApiServerOptions } from './server.js';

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

/**
 * Читает описания модулей из переменной окружения MODULES_CONFIG (путь к JSON-файлу или JSON-строка)
 * и создаёт хост модулей.
 *
 * - Если источник не задан или пуст: возвращает undefined (хост не создаётся).
 * - Если источник задан и валиден: возвращает собранный ModuleHost.
 * - Если источник задан, но невалиден: выбрасывает ModuleHostStartupError и логирует ошибку.
 */
export function resolveModuleHostFromEnvironment(
  _options?: ResolveModuleHostOptions | NodeJS.ProcessEnv,
): ModuleHost | undefined {
  throw new Error('не реализовано');
}

/**
 * Создаёт HTTP API-сервер. Если options.moduleHost не передан явно,
 * хост собирается из переменной окружения MODULES_CONFIG.
 */
export function createApiServer(_options: ApiServerOptions): Server {
  throw new Error('не реализовано');
}

/**
 * Запускает API-приложение с подключением ModuleHost из окружения.
 */
export async function startApi(): Promise<void> {
  throw new Error('не реализовано');
}
