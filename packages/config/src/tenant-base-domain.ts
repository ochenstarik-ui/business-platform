/* eslint-disable boundaries/dependencies */
import {
  type Result,
  ValidationError,
  err,
  normalizeTenantDomain,
  ok,
} from '@krona/core';

export const TENANT_BASE_DOMAIN_ENV = 'TENANT_BASE_DOMAIN';
export const TENANT_BASE_DOMAIN_MAX_LENGTH = 189;

const FORBIDDEN_CHARS_REGEX = /[:/@?#]/;
const BASE_DOMAIN_LABEL_REGEX = /^[a-z0-9-]+$/;

/**
 * Parses and validates the platform base domain.
 * Order of validation:
 * 1. Non-string -> invalid_type
 * 2. Trim whitespace; empty string -> required
 * 3. Lowercase without locale (toLowerCase())
 * 4. Contains ://, /, :, @, ?, or # -> invalid_value
 * 5. Length > TENANT_BASE_DOMAIN_MAX_LENGTH -> too_long
 * 6. Leading dot, trailing dot, or double dot -> invalid_value
 * 7. Fewer than two parts separated by dot -> invalid_value
 * 8. Each label: 1-63 chars, only [a-z0-9-], no leading/trailing hyphen -> invalid_value
 *    (Punycode labels starting with xn-- are explicitly allowed)
 */
export function parseTenantBaseDomain(value: unknown): Result<string, ValidationError> {
  // 1. Not a string -> invalid_type
  if (typeof value !== 'string') {
    return err(new ValidationError({ field: 'baseDomain', reason: 'invalid_type' }));
  }

  // 2. Trim whitespace; empty string -> required
  const trimmed = value.trim();
  if (trimmed === '') {
    return err(new ValidationError({ field: 'baseDomain', reason: 'required' }));
  }

  // 3. Lowercase without locale
  const normalized = trimmed.toLowerCase();

  // 4. URL/URI characters not allowed (must be host name, not URI/URL)
  if (FORBIDDEN_CHARS_REGEX.test(normalized)) {
    return err(new ValidationError({ field: 'baseDomain', reason: 'invalid_value' }));
  }

  // 5. Length boundary
  if (normalized.length > TENANT_BASE_DOMAIN_MAX_LENGTH) {
    return err(new ValidationError({ field: 'baseDomain', reason: 'too_long' }));
  }

  // 6. Dot placement
  if (normalized.startsWith('.') || normalized.endsWith('.') || normalized.includes('..')) {
    return err(new ValidationError({ field: 'baseDomain', reason: 'invalid_value' }));
  }

  // 7. Minimum two parts
  const parts = normalized.split('.');
  if (parts.length < 2) {
    return err(new ValidationError({ field: 'baseDomain', reason: 'invalid_value' }));
  }

  // 8. Validate each label
  for (const part of parts) {
    if (
      part.length < 1 ||
      part.length > 63 ||
      !BASE_DOMAIN_LABEL_REGEX.test(part) ||
      part.startsWith('-') ||
      part.endsWith('-')
    ) {
      return err(new ValidationError({ field: 'baseDomain', reason: 'invalid_value' }));
    }
  }

  return ok(normalized);
}

/**
 * Reads TENANT_BASE_DOMAIN from the provided env record and validates it.
 * Does NOT read process.env.
 */
export function readTenantBaseDomain(
  env: Readonly<Record<string, string | undefined>>,
): Result<string, ValidationError> {
  if (!env || typeof env !== 'object') {
    return err(new ValidationError({ field: 'baseDomain', reason: 'required' }));
  }
  const raw = env[TENANT_BASE_DOMAIN_ENV];
  if (raw === undefined) {
    return err(new ValidationError({ field: 'baseDomain', reason: 'required' }));
  }
  return parseTenantBaseDomain(raw);
}

/**
 * Builds full tenant host: <normalizedLabel>.<baseDomain>.
 * Validates label with normalizeTenantDomain and baseDomain with parseTenantBaseDomain.
 */
export function buildTenantHost(label: string, baseDomain: string): Result<string, ValidationError> {
  const domainResult = normalizeTenantDomain(label);
  if (!domainResult.ok) {
    return domainResult;
  }

  const baseResult = parseTenantBaseDomain(baseDomain);
  if (!baseResult.ok) {
    return baseResult;
  }

  return ok(`${domainResult.value}.${baseResult.value}`);
}

/**
 * Parses incoming request host to extract tenant domain name.
 * Order of validation:
 * 1. Validate baseDomain via parseTenantBaseDomain; return its error as-is.
 * 2. host is not a string -> invalid_type
 * 3. Trim, lowercase without locale, strip port (:8443) if present.
 * 4. Host matches baseDomain -> no_tenant (landing page).
 * 5. Host does not end with .<baseDomain> -> foreign_host.
 * 6. More than one subdomain label before baseDomain -> invalid_value.
 * 7. Delegate extracted label to normalizeTenantDomain; return its result directly.
 */
export function parseTenantHost(host: unknown, baseDomain: string): Result<string, ValidationError> {
  // 1. Check baseDomain
  const baseResult = parseTenantBaseDomain(baseDomain);
  if (!baseResult.ok) {
    return baseResult;
  }
  const cleanBaseDomain = baseResult.value;

  // 2. host type check
  if (typeof host !== 'string') {
    return err(new ValidationError({ field: 'host', reason: 'invalid_type' }));
  }

  // 3. Trim, lowercase without locale, strip port (:8443) if present
  let cleanHost = host.trim().toLowerCase();
  if (cleanHost.startsWith('[')) {
    const closeBracket = cleanHost.indexOf(']');
    if (closeBracket !== -1 && cleanHost.charCodeAt(closeBracket + 1) === 58 /* ':' */) {
      const candidatePort = cleanHost.slice(closeBracket + 2);
      if (/^\d+$/.test(candidatePort)) {
        cleanHost = cleanHost.slice(0, closeBracket + 1);
      }
    }
  } else {
    const lastColonIdx = cleanHost.lastIndexOf(':');
    if (lastColonIdx !== -1) {
      const candidatePort = cleanHost.slice(lastColonIdx + 1);
      if (/^\d+$/.test(candidatePort)) {
        cleanHost = cleanHost.slice(0, lastColonIdx);
      }
    }
  }

  // 4. Host equals baseDomain exactly -> main landing page
  if (cleanHost === cleanBaseDomain) {
    return err(new ValidationError({ field: 'host', reason: 'no_tenant' }));
  }

  // 5. Must end with .<baseDomain>
  const suffix = `.${cleanBaseDomain}`;
  if (!cleanHost.endsWith(suffix)) {
    return err(new ValidationError({ field: 'host', reason: 'foreign_host' }));
  }

  // 6. Only one label allowed before baseDomain
  const tenantLabel = cleanHost.slice(0, -suffix.length);
  if (tenantLabel.includes('.')) {
    return err(new ValidationError({ field: 'host', reason: 'invalid_value' }));
  }

  // 7. Validate remaining label via normalizeTenantDomain
  return normalizeTenantDomain(tenantLabel);
}
