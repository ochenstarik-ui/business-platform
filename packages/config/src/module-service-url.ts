/* eslint-disable boundaries/dependencies */
import {
  type Result,
  ValidationError,
  err,
  ok,
} from '@krona/core';

export interface ModuleServiceUrl {
  readonly origin: string;
  readonly secure: boolean;
}

/**
 * Parses and validates module service URL.
 * Order of checks:
 * 1. Non-string -> invalid_type
 * 2. Trim whitespace; empty -> required
 * 3. Invalid URL (new URL throws) -> invalid_value
 * 4. Scheme is not http and not https -> invalid_value
 * 5. Contains userinfo (username or password) -> invalid_value
 * 6. Contains search (?) or hash (#) -> invalid_value
 * 7. Path is not empty and not / -> invalid_value
 * 8. Host is empty -> invalid_value
 *
 * Success: frozen record with normalized origin and secure flag.
 */
export function parseModuleServiceUrl(raw: unknown): Result<ModuleServiceUrl, ValidationError> {
  // 1. не строка — invalid_type
  if (typeof raw !== 'string') {
    return err(new ValidationError({ field: 'moduleServiceUrl', reason: 'invalid_type' }));
  }

  // 2. обрезать пробелы; пусто — required
  const trimmed = raw.trim();
  if (trimmed === '') {
    return err(new ValidationError({ field: 'moduleServiceUrl', reason: 'required' }));
  }

  // 3. new URL бросает — invalid_value
  if (trimmed.startsWith('http:///') || trimmed.startsWith('https:///')) {
    return err(new ValidationError({ field: 'moduleServiceUrl', reason: 'invalid_value' }));
  }
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(trimmed);
  } catch {
    return err(new ValidationError({ field: 'moduleServiceUrl', reason: 'invalid_value' }));
  }

  // 4. схема не http и не https — invalid_value
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    return err(new ValidationError({ field: 'moduleServiceUrl', reason: 'invalid_value' }));
  }

  // 5. есть имя с паролем перед хозяином — invalid_value
  if (parsedUrl.username !== '' || parsedUrl.password !== '') {
    return err(new ValidationError({ field: 'moduleServiceUrl', reason: 'invalid_value' }));
  }

  // 6. есть запрос после вопросительного знака или часть после решётки — invalid_value
  if (parsedUrl.search !== '' || trimmed.endsWith('?')) {
    return err(new ValidationError({ field: 'moduleServiceUrl', reason: 'invalid_value' }));
  }
  if (parsedUrl.hash !== '' || trimmed.endsWith('#')) {
    return err(new ValidationError({ field: 'moduleServiceUrl', reason: 'invalid_value' }));
  }

  // 7. путь не пуст и не одна косая черта — invalid_value
  if (
    (parsedUrl.pathname !== '' && parsedUrl.pathname !== '/') ||
    trimmed.endsWith('/.') ||
    trimmed.endsWith('/..')
  ) {
    return err(new ValidationError({ field: 'moduleServiceUrl', reason: 'invalid_value' }));
  }

  // 8. хозяин пуст — invalid_value
  if (!parsedUrl.hostname || parsedUrl.hostname.trim() === '') {
    return err(new ValidationError({ field: 'moduleServiceUrl', reason: 'invalid_value' }));
  }

  const withoutTrailingSlash = trimmed.endsWith('/') ? trimmed.slice(0, -1) : trimmed;
  if (withoutTrailingSlash.endsWith(':')) {
    return err(new ValidationError({ field: 'moduleServiceUrl', reason: 'invalid_value' }));
  }

  return ok(
    Object.freeze({
      origin: parsedUrl.origin,
      secure: parsedUrl.protocol === 'https:',
    }),
  );
}
