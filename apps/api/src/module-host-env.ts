import { readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';

import { createModuleHost, type ModuleHost } from './module-host.js';

export const MODULES_CONFIG_ENV = 'MODULES_CONFIG';
export const MODULES_FILE_ENV = 'MODULES_FILE';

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
 * Читает описания модулей из переменной окружения MODULES_CONFIG или MODULES_FILE
 * и создаёт хост модулей.
 *
 * Правила разрешения источников конфигурации:
 * 1. Источники:
 *    - MODULES_CONFIG: встроенная JSON-строка (массив манифестов или объект) либо абсолютный путь к JSON-файлу.
 *    - MODULES_FILE: абсолютный путь к JSON-файлу с описаниями модулей.
 * 2. Приоритет:
 *    - Если заданы обе переменные и обе содержательны (непустые после trim()), наивысший приоритет имеет MODULES_CONFIG.
 *    - Пустое или состоящее исключительно из пробелов значение MODULES_CONFIG считается незаданным,
 *      и в этом случае выполняется переход к чтению MODULES_FILE.
 * 3. Поведение по умолчанию:
 *    - По умолчанию модулей нет: если ни один источник не задан или оба пусты (или файл/массив пуст),
 *      функция возвращает undefined, и хост модулей не создаётся.
 * 4. Правило для путей к файлам:
 *    - Относительные пути не принимаются вовсе: путь к файлу конфигурации обязан быть абсолютным.
 *      При указании относительного пути выбрасывается ModuleHostStartupError.
 *      Это предотвращает зависимость от текущего рабочего каталога процесса (process.cwd()).
 * 5. Обработка ошибок:
 *    - Любое некорректное описание (ошибка синтаксиса JSON, нечитаемый файл, относительный путь,
 *      невалидный манифест) аварийно останавливает запуск: логируется ошибка в журнал и выбрасывается ModuleHostStartupError.
 */
export function resolveModuleHostFromEnvironment(
  options?: ResolveModuleHostOptions | NodeJS.ProcessEnv,
): ModuleHost | undefined {
  let env: NodeJS.ProcessEnv = process.env;
  if (options !== undefined && typeof options === 'object' && options !== null) {
    if (hasOwn(options, 'env')) {
      const opts = options as ResolveModuleHostOptions;
      if (opts.env !== undefined && typeof opts.env === 'object' && opts.env !== null) {
        env = opts.env;
      }
    } else {
      env = options as NodeJS.ProcessEnv;
    }
  }

  let raw: string | undefined;
  let sourceEnvName: string = MODULES_CONFIG_ENV;

  const configVal =
    hasOwn(env, MODULES_CONFIG_ENV) && env[MODULES_CONFIG_ENV] !== undefined && env[MODULES_CONFIG_ENV] !== null
      ? String(env[MODULES_CONFIG_ENV]).trim()
      : '';

  if (configVal !== '') {
    raw = configVal;
    sourceEnvName = MODULES_CONFIG_ENV;
  } else {
    const fileVal =
      hasOwn(env, MODULES_FILE_ENV) && env[MODULES_FILE_ENV] !== undefined && env[MODULES_FILE_ENV] !== null
        ? String(env[MODULES_FILE_ENV]).trim()
        : '';
    if (fileVal !== '') {
      raw = fileVal;
      sourceEnvName = MODULES_FILE_ENV;
    }
  }

  if (raw === undefined || raw === '') {
    return undefined;
  }

  let parsed: unknown;
  if (raw.startsWith('[') || raw.startsWith('{')) {
    try {
      parsed = JSON.parse(raw);
    } catch (cause) {
      const errorMsg = cause instanceof Error ? cause.message : String(cause);
      const message = `Failed to parse ${sourceEnvName} as JSON: ${errorMsg}`;
      console.error(
        JSON.stringify({
          level: 'error',
          message: 'module_host_json_parse_failed',
          source: sourceEnvName,
          error: errorMsg,
        }),
      );
      console.error(`[krona-api] ${message}`);
      throw new ModuleHostStartupError(message, cause);
    }
  } else {
    if (!isAbsolute(raw)) {
      const message = `Failed to read module configuration file "${raw}": path must be absolute. Relative paths are not permitted.`;
      console.error(
        JSON.stringify({
          level: 'error',
          message: 'module_host_path_not_absolute',
          source: sourceEnvName,
          file: raw,
        }),
      );
      console.error(`[krona-api] ${message}`);
      throw new ModuleHostStartupError(message);
    }

    let fileContent: string;
    try {
      fileContent = readFileSync(raw, 'utf8');
    } catch (cause) {
      const errorMsg = cause instanceof Error ? cause.message : String(cause);
      const message = `Failed to read module configuration file "${raw}": ${errorMsg}`;
      console.error(
        JSON.stringify({
          level: 'error',
          message: 'module_host_file_read_failed',
          source: sourceEnvName,
          file: raw,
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
      const message = `Failed to parse module configuration file "${raw}" as JSON: ${errorMsg}`;
      console.error(
        JSON.stringify({
          level: 'error',
          message: 'module_host_json_parse_failed',
          source: sourceEnvName,
          file: raw,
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
        source: sourceEnvName,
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

