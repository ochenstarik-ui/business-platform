import { i18n, t } from '@krona/config/i18n';
import type { ValidationError } from './types.js';

function toCamelCase(input: string): string {
  return input.toLowerCase().replace(/[_-]+([a-z0-9])/g, (_, chr) => chr.toUpperCase());
}

/**
 * Formats a validation or server error into a localized human-readable string.
 * Supports ValidationError objects ({ code, params }) or raw string machine codes.
 */
export function formatError(error: ValidationError | string | null | undefined): string {
  if (!error) {
    return '';
  }

  const code = typeof error === 'string' ? error : error.code;
  const params = typeof error === 'object' && error !== null ? error.params : undefined;

  if (!code) {
    return '';
  }

  const cleanCode = code.replace(/^validation\./, '').replace(/^validation:/, '');

  // 1. Check in validation namespace (exact key or camelCase)
  if (i18n.exists(`validation:${cleanCode}`)) {
    return params ? t(`validation:${cleanCode}`, { ...params }) : t(`validation:${cleanCode}`);
  }
  const camelVal = toCamelCase(cleanCode);
  if (i18n.exists(`validation:${camelVal}`)) {
    return params ? t(`validation:${camelVal}`, { ...params }) : t(`validation:${camelVal}`);
  }

  // 2. Check in errors namespace
  const cleanErrorCode = code.replace(/^errors\./, '').replace(/^errors:/, '');
  if (i18n.exists(`errors:${cleanErrorCode}`)) {
    return params ? t(`errors:${cleanErrorCode}`, { ...params }) : t(`errors:${cleanErrorCode}`);
  }

  // Check domain errors e.g. CRM_DUPLICATE_EMAIL -> errors:crm.duplicateEmail
  const lowerParts = cleanErrorCode.toLowerCase().split(/[._-]/);
  if (lowerParts.length > 1 && lowerParts[0]) {
    const domain = lowerParts[0];
    const subKey = toCamelCase(cleanErrorCode.slice(domain.length + 1));
    const domainKey = `errors:${domain}.${subKey}`;
    if (i18n.exists(domainKey)) {
      return params ? t(domainKey, { ...params }) : t(domainKey);
    }
  }

  const camelErr = toCamelCase(cleanErrorCode);
  if (i18n.exists(`errors:${camelErr}`)) {
    return params ? t(`errors:${camelErr}`, { ...params }) : t(`errors:${camelErr}`);
  }

  // 3. Direct key in active namespace or common
  if (i18n.exists(code)) {
    return params ? t(code, { ...params }) : t(code);
  }

  return code;
}
