/* eslint-disable boundaries/dependencies */
import {
  type Result,
  ValidationError,
  err,
  normalizeLoginEmail,
  ok,
} from '@krona/core';

export const SMTP_ENV: Readonly<{
  host: 'SMTP_HOST';
  port: 'SMTP_PORT';
  user: 'SMTP_USER';
  password: 'SMTP_PASSWORD';
  from: 'SMTP_FROM';
}> = Object.freeze({
  host: 'SMTP_HOST',
  port: 'SMTP_PORT',
  user: 'SMTP_USER',
  password: 'SMTP_PASSWORD',
  from: 'SMTP_FROM',
});

export type SmtpSecurity = 'implicit_tls' | 'starttls';

export type SmtpConfig = Readonly<{
  host: string;
  port: 465 | 587;
  security: SmtpSecurity;
  user: string;
  password: string;
  from: string;
}>;

const FORBIDDEN_HOST_CHARS_REGEX = /[:/@\s]/;
const HOST_LABEL_REGEX = /^[a-z0-9-]+$/;

function isAbsent(val: unknown): boolean {
  return val === undefined || val === null || (typeof val === 'string' && val.trim() === '');
}

export function readSmtpConfig(
  env: Readonly<Record<string, string | undefined>>,
): Result<SmtpConfig, ValidationError> {
  // 1. SMTP_HOST
  const rawHost = env?.[SMTP_ENV.host];
  if (isAbsent(rawHost)) {
    return err(new ValidationError({ field: 'SMTP_HOST', reason: 'required' }));
  }
  if (typeof rawHost !== 'string') {
    return err(new ValidationError({ field: 'SMTP_HOST', reason: 'invalid_value' }));
  }

  const host = rawHost.trim().toLowerCase();
  if (
    FORBIDDEN_HOST_CHARS_REGEX.test(host) ||
    host.includes('://') ||
    host.length > 253
  ) {
    return err(new ValidationError({ field: 'SMTP_HOST', reason: 'invalid_value' }));
  }

  const hostParts = host.split('.');
  if (hostParts.length < 2) {
    return err(new ValidationError({ field: 'SMTP_HOST', reason: 'invalid_value' }));
  }

  for (const part of hostParts) {
    if (
      part.length === 0 ||
      part.length > 63 ||
      !HOST_LABEL_REGEX.test(part) ||
      part.startsWith('-') ||
      part.endsWith('-')
    ) {
      return err(new ValidationError({ field: 'SMTP_HOST', reason: 'invalid_value' }));
    }
  }

  // 2. SMTP_PORT
  const rawPort = env?.[SMTP_ENV.port];
  let port: 465 | 587;
  let security: SmtpSecurity;

  if (isAbsent(rawPort)) {
    port = 465;
    security = 'implicit_tls';
  } else if (typeof rawPort === 'string') {
    const trimmedPort = rawPort.trim();
    if (trimmedPort === '465') {
      port = 465;
      security = 'implicit_tls';
    } else if (trimmedPort === '587') {
      port = 587;
      security = 'starttls';
    } else {
      return err(new ValidationError({ field: 'SMTP_PORT', reason: 'invalid_value' }));
    }
  } else {
    return err(new ValidationError({ field: 'SMTP_PORT', reason: 'invalid_value' }));
  }

  // 3. SMTP_USER
  const rawUser = env?.[SMTP_ENV.user];
  if (isAbsent(rawUser)) {
    return err(new ValidationError({ field: 'SMTP_USER', reason: 'required' }));
  }
  if (typeof rawUser !== 'string') {
    return err(new ValidationError({ field: 'SMTP_USER', reason: 'required' }));
  }
  const user = rawUser.trim();

  // 4. SMTP_PASSWORD
  const rawPassword = env?.[SMTP_ENV.password];
  if (isAbsent(rawPassword)) {
    return err(new ValidationError({ field: 'SMTP_PASSWORD', reason: 'required' }));
  }
  if (typeof rawPassword !== 'string') {
    return err(new ValidationError({ field: 'SMTP_PASSWORD', reason: 'required' }));
  }
  const password = rawPassword;

  // 5. SMTP_FROM
  const rawFrom = env?.[SMTP_ENV.from];
  if (isAbsent(rawFrom)) {
    return err(new ValidationError({ field: 'SMTP_FROM', reason: 'required' }));
  }
  if (typeof rawFrom !== 'string') {
    return err(new ValidationError({ field: 'SMTP_FROM', reason: 'invalid_value' }));
  }
  const fromResult = normalizeLoginEmail(rawFrom);
  if (!fromResult.ok) {
    return err(new ValidationError({ field: 'SMTP_FROM', reason: 'invalid_value' }));
  }
  const from = fromResult.value;

  return ok(
    Object.freeze({
      host,
      port,
      security,
      user,
      password,
      from,
    }),
  );
}

export function describeSmtpConfig(config: SmtpConfig): Readonly<Record<string, string | number>> {
  return Object.freeze({
    host: config.host,
    port: config.port,
    security: config.security,
    user: config.user,
    password: '[redacted]',
    from: config.from,
  });
}
