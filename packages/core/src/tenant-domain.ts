/**
 * Tenant domain validation and normalization rules.
 */

import { ValidationError } from './errors.js';
import { type Result } from './result.js';

export const TENANT_DOMAIN_MIN_LENGTH = 3;
export const TENANT_DOMAIN_MAX_LENGTH = 63;

export const RESERVED_TENANT_DOMAINS: readonly string[] = Object.freeze([
  'www',
  'api',
  'app',
  'admin',
  'auth',
  'login',
  'mail',
  'smtp',
  'ftp',
  'cdn',
  'static',
  'assets',
  'status',
  'help',
  'support',
  'docs',
  'blog',
  'dev',
  'test',
  'stage',
  'staging',
  'demo',
  'root',
  'system',
  'krona',
]);

/**
 * Normalizes and validates a tenant domain label.
 */
export function normalizeTenantDomain(_input: unknown): Result<string, ValidationError> {
  throw new Error('не реализовано');
}
