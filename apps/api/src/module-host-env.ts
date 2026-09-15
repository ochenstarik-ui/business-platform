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
  _options?: ResolveModuleHostOptions | NodeJS.ProcessEnv,
): ModuleHost | undefined {
  void createModuleHost;
  void isAbsolute;
  throw new Error('не реализовано');
}

