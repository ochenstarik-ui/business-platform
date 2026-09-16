/* eslint-disable boundaries/dependencies */
import {
  type Result,
  ValidationError,
  err,
  ok,
} from '@krona/core';

export const CABINET_URL_ENV = 'CABINET_BASE_URL';

/**
 * Parses and validates cabinet base URL.
 * Order of checks:
 * 1. Non-string -> invalid_type
 * 2. Trim whitespace; empty -> required
 * 3. Invalid URL (new URL throws) -> invalid_value
 * 4. Scheme is not https -> invalid_value
 * 5. Contains userinfo (user:pass@) -> invalid_value
 * 6. Contains search (?) or hash (#) -> invalid_value
 * 7. Path is not empty and not / -> invalid_value
 * 8. Host is empty -> invalid_value
 *
 * Success: normalized format without trailing slash: https://host or https://host:port.
 */
export function parseCabinetBaseUrl(value: unknown): Result<string, ValidationError> {
  // 1. Не строка — invalid_type
  if (typeof value !== 'string') {
    return err(new ValidationError({ field: 'cabinetBaseUrl', reason: 'invalid_type' }));
  }

  // 2. Обрезать пробелы; пусто — required
  const trimmed = value.trim();
  if (trimmed === '') {
    return err(new ValidationError({ field: 'cabinetBaseUrl', reason: 'required' }));
  }

  // 3. Не разбирается как ссылка (new URL бросает) — invalid_value
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(trimmed);
  } catch {
    return err(new ValidationError({ field: 'cabinetBaseUrl', reason: 'invalid_value' }));
  }

  // 4. Схема не https — invalid_value. Ссылки из писем открываются только по https.
  if (parsedUrl.protocol !== 'https:' || !/^https:\/\//i.test(trimmed)) {
    return err(new ValidationError({ field: 'cabinetBaseUrl', reason: 'invalid_value' }));
  }

  // 5. Есть имя пользователя или пароль в ссылке (user:pass@) — invalid_value
  if (parsedUrl.username !== '' || parsedUrl.password !== '' || trimmed.includes('@')) {
    return err(new ValidationError({ field: 'cabinetBaseUrl', reason: 'invalid_value' }));
  }

  // 6. Есть запрос (?) или якорь (#) — invalid_value: это база, а не готовая ссылка
  if (
    parsedUrl.search !== '' ||
    parsedUrl.hash !== '' ||
    trimmed.includes('?') ||
    trimmed.includes('#')
  ) {
    return err(new ValidationError({ field: 'cabinetBaseUrl', reason: 'invalid_value' }));
  }

  // 7. Путь не пустой и не / — invalid_value
  if (parsedUrl.pathname !== '' && parsedUrl.pathname !== '/') {
    return err(new ValidationError({ field: 'cabinetBaseUrl', reason: 'invalid_value' }));
  }
  const slashIdx = trimmed.indexOf('/', 8);
  if (slashIdx !== -1 && slashIdx !== trimmed.length - 1) {
    return err(new ValidationError({ field: 'cabinetBaseUrl', reason: 'invalid_value' }));
  }

  // 8. Хост пустой — invalid_value. Порт допускается: у кабинета на сервере он есть (:8443)
  if (!parsedUrl.hostname || parsedUrl.hostname.trim() === '') {
    return err(new ValidationError({ field: 'cabinetBaseUrl', reason: 'invalid_value' }));
  }

  const withoutTrailingSlash = trimmed.endsWith('/') ? trimmed.slice(0, -1) : trimmed;
  if (withoutTrailingSlash.endsWith(':')) {
    return err(new ValidationError({ field: 'cabinetBaseUrl', reason: 'invalid_value' }));
  }

  return ok(`https://${parsedUrl.host}`);
}

/**
 * Reads CABINET_BASE_URL from env record and validates it via parseCabinetBaseUrl.
 * Does not read process.env.
 */
export function readCabinetBaseUrl(
  env: Readonly<Record<string, string | undefined>>,
): Result<string, ValidationError> {
  if (!env || typeof env !== 'object') {
    return err(new ValidationError({ field: 'cabinetBaseUrl', reason: 'required' }));
  }

  if (!Object.prototype.hasOwnProperty.call(env, CABINET_URL_ENV)) {
    return err(new ValidationError({ field: 'cabinetBaseUrl', reason: 'required' }));
  }

  const raw = env[CABINET_URL_ENV];
  if (raw === undefined || raw === null) {
    return err(new ValidationError({ field: 'cabinetBaseUrl', reason: 'required' }));
  }

  return parseCabinetBaseUrl(raw);
}

/**
 * Builds full cabinet link: <baseUrl><path>.
 * Order:
 * 1. baseUrl — via parseCabinetBaseUrl, error returned as-is
 * 2. path is not string -> invalid_type
 *    path does not start with /, starts with //, contains ?, #, space -> invalid_value
 * 3. Success -> <base><path>
 */
export function buildCabinetLink(
  baseUrl: string,
  path: string,
): Result<string, ValidationError> {
  // 1. baseUrl — через parseCabinetBaseUrl, её отказ вернуть как есть
  const baseResult = parseCabinetBaseUrl(baseUrl);
  if (!baseResult.ok) {
    return baseResult;
  }

  // 2. path не строка — { field: 'path', reason: 'invalid_type' }
  if (typeof path !== 'string') {
    return err(new ValidationError({ field: 'path', reason: 'invalid_type' }));
  }

  // не начинается с /, содержит ?, #, пробел или // в начале — { field: 'path', reason: 'invalid_value' }
  if (
    !path.startsWith('/') ||
    path.startsWith('//') ||
    path.includes('?') ||
    path.includes('#') ||
    /\s/.test(path)
  ) {
    return err(new ValidationError({ field: 'path', reason: 'invalid_value' }));
  }

  // 3. Успех — <base><path>
  return ok(`${baseResult.value}${path}`);
}
