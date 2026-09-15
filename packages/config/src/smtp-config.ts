/* eslint-disable boundaries/dependencies */
import { type Result, ValidationError } from '@krona/core';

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

export function readSmtpConfig(
  _env: Readonly<Record<string, string | undefined>>,
): Result<SmtpConfig, ValidationError> {
  throw new Error('не реализовано');
}

export function describeSmtpConfig(_config: SmtpConfig): Readonly<Record<string, string | number>> {
  throw new Error('не реализовано');
}
