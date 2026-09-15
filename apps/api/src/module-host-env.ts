import { readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';

import { createModuleHost, type ModuleHost } from './module-host.js';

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

