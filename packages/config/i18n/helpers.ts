import type { TFunction } from 'i18next';
import type {
  LocalizeErrorOptions,
  LocalizeRoleOptions,
  LocalizeStatusOptions,
  LocalizeValidationOptions,
} from './types.js';

function toCamelCase(input: string): string {
  return input
    .toLowerCase()
    .replace(/[_-]+([a-z0-9])/g, (_, chr) => chr.toUpperCase());
}

/**
 * Maps backend error codes (e.g. 'CRM_CONTACT_NOT_FOUND') to translated UI strings (KRONA-002 §37).
 */
export function localizeError(
  code: string,
  options?: LocalizeErrorOptions,
  tInstance?: TFunction,
): string {
  const t = options?.t ?? tInstance;
  if (!t) {
    return options?.fallback ?? code;
  }

  const cleanCode = code.trim();
  const lowerParts = cleanCode.toLowerCase().split(/[._-]/);

  // Strategy 1: If code has a domain prefix like CRM_CONTACT_NOT_FOUND:
  // prefix = 'crm', suffix = 'contactNotFound'
  if (lowerParts.length > 1 && lowerParts[0]) {
    const domain = lowerParts[0];
    const subKey = toCamelCase(cleanCode.slice(domain.length + 1));
    const fullKey = `errors:${domain}.${subKey}`;
    if (t(fullKey, { defaultValue: '' })) {
      return options ? t(fullKey, options) : t(fullKey);
    }
  }

  // Strategy 2: Directly under errors namespace with camelCased code
  const camelKey = `errors:${toCamelCase(cleanCode)}`;
  if (t(camelKey, { defaultValue: '' })) {
    return options ? t(camelKey, options) : t(camelKey);
  }

  // Strategy 3: Check custom ns if provided
  if (options?.ns) {
    const customKey = `${options.ns}:${toCamelCase(cleanCode)}`;
    if (t(customKey, { defaultValue: '' })) {
      return options ? t(customKey, options) : t(customKey);
    }
  }

  // Strategy 4: Fallback option or generic error
  if (options?.fallback) {
    return options.fallback;
  }

  const generic = t('errors:generic', { defaultValue: '' });
  return generic || code;
}

/**
 * Maps validation error codes (e.g. 'REQUIRED', 'MIN_LENGTH') to translated strings (KRONA-002 §38).
 */
export function localizeValidation(
  code: string,
  options?: LocalizeValidationOptions,
  tInstance?: TFunction,
): string {
  const t = options?.t ?? tInstance;
  if (!t) {
    return code;
  }

  const cleanCode = code.replace(/^validation\./, '');
  const key = `validation:${toCamelCase(cleanCode)}`;

  const translated = options ? t(key, options) : t(key);
  if (translated && translated !== key) {
    return translated;
  }

  return code;
}

/**
 * Maps enum/status machine values (e.g. 'WON', 'ACTIVE') to translated UI strings (KRONA-002 §39).
 * Machine values themselves remain untouched in data models.
 */
export function localizeStatus(
  status: string,
  options?: LocalizeStatusOptions,
  tInstance?: TFunction,
): string {
  const t = options?.t ?? tInstance;
  if (!t) {
    return status;
  }

  const camelStatus = toCamelCase(status);

  // Domain-specific status (e.g. domain: 'crm.deals' -> 'crm:deals.status.won')
  if (options?.domain) {
    const domainParts = options.domain.split('.');
    const ns = domainParts[0];
    const sub = domainParts.slice(1).join('.');
    const domainKey = sub
      ? `${ns}:${sub}.status.${camelStatus}`
      : `${ns}:status.${camelStatus}`;

    const domainTranslation = t(domainKey, { defaultValue: '' });
    if (domainTranslation) {
      return domainTranslation;
    }
  }

  // Common status (common:status.active)
  const commonKey = `common:status.${camelStatus}`;
  const commonTranslation = t(commonKey, { defaultValue: '' });
  if (commonTranslation) {
    return commonTranslation;
  }

  return status;
}

/**
 * Maps system role machine values (e.g. 'OWNER', 'ADMIN') to translated UI strings (KRONA-002 §40).
 */
export function localizeRole(
  role: string,
  options?: LocalizeRoleOptions,
  tInstance?: TFunction,
): string {
  const t = options?.t ?? tInstance;
  if (!t) {
    return role;
  }

  const camelRole = toCamelCase(role);
  const key = `common:roles.${camelRole}`;
  const translated = t(key, { defaultValue: '' });
  return translated || role;
}
