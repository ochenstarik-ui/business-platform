/* eslint-disable boundaries/dependencies */
import {
  type Result,
  ValidationError,
  err,
  ok,
} from '@krona/core';
import { buildTenantHost, parseTenantHost } from './tenant-base-domain.js';

export const RESET_LINK_PATH = '/reset-password';
export const RESET_LINK_TOKEN_PARAM = 'token';

const BASE64URL_SECRET_REGEX = /^[A-Za-z0-9_-]{43}$/;

export function buildPasswordResetLink(input: {
  readonly tenantDomain: string;
  readonly baseDomain: string;
  readonly secret: string;
}): Result<string, ValidationError> {
  const hostResult = buildTenantHost(input?.tenantDomain, input?.baseDomain);
  if (!hostResult.ok) {
    return hostResult;
  }

  const secret = input?.secret;
  if (typeof secret !== 'string' || !BASE64URL_SECRET_REGEX.test(secret)) {
    return err(new ValidationError({ field: 'secret', reason: 'invalid_format' }));
  }

  return ok(
    `https://${hostResult.value}${RESET_LINK_PATH}?${RESET_LINK_TOKEN_PARAM}=${encodeURIComponent(secret)}`,
  );
}

export function parsePasswordResetLink(
  link: unknown,
  baseDomain: string,
): Result<{ readonly tenantDomain: string; readonly secret: string }, ValidationError> {
  // 1. link не строка — invalid_type
  if (typeof link !== 'string') {
    return err(new ValidationError({ field: 'link', reason: 'invalid_type' }));
  }

  // 2. Строка не разбирается как ссылка (new URL бросает) — invalid_value
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return err(new ValidationError({ field: 'link', reason: 'invalid_value' }));
  }

  // 3. Схема не https — invalid_value
  if (url.protocol !== 'https:') {
    return err(new ValidationError({ field: 'link', reason: 'invalid_value' }));
  }

  // 4. Путь не равен RESET_LINK_PATH — invalid_value
  if (url.pathname !== RESET_LINK_PATH) {
    return err(new ValidationError({ field: 'link', reason: 'invalid_value' }));
  }

  // 5. Хост — через parseTenantHost(host, baseDomain); её отказ вернуть как есть
  const hostResult = parseTenantHost(url.host, baseDomain);
  if (!hostResult.ok) {
    return hostResult;
  }

  // 6. Параметра token нет, он пуст или их несколько — invalid_value
  const tokens = url.searchParams.getAll(RESET_LINK_TOKEN_PARAM);
  const secret = tokens[0];
  if (tokens.length !== 1 || secret === undefined || secret === '') {
    return err(new ValidationError({ field: 'link', reason: 'invalid_value' }));
  }

  // 7. Значение token не проходит проверку формата секрета — invalid_format
  if (!BASE64URL_SECRET_REGEX.test(secret)) {
    return err(new ValidationError({ field: 'link', reason: 'invalid_format' }));
  }

  // 8. Успех — { tenantDomain, secret }
  return ok(
    Object.freeze({
      tenantDomain: hostResult.value,
      secret,
    }),
  );
}
