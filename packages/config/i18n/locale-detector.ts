import {
  DEFAULT_LOCALE,
  LOCALE_STORAGE_KEY,
  SUPPORTED_LOCALES,
} from './constants.js';
import type { LocaleResolutionContext, SupportedLocale } from './types.js';

/**
 * Normalizes an arbitrary locale string (e.g. 'ru-RU', 'en_US', 'EN') to a SupportedLocale.
 * Returns null if the locale is not supported or cannot be parsed.
 */
export function normalizeLocale(raw?: string | null): SupportedLocale | null {
  if (!raw || typeof raw !== 'string') {
    return null;
  }
  const cleaned = raw.trim().toLowerCase().replace('_', '-');
  const primaryTag = cleaned.split('-')[0];

  for (const supported of SUPPORTED_LOCALES) {
    if (cleaned === supported || primaryTag === supported) {
      return supported;
    }
  }

  return null;
}

/**
 * Retrieves the persisted locale from browser localStorage, if available.
 */
export function getPersistedLocale(): SupportedLocale | null {
  if (typeof window === 'undefined' || !window.localStorage) {
    return null;
  }
  try {
    const value = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return normalizeLocale(value);
  } catch {
    return null;
  }
}

/**
 * Persists the user locale preference into browser localStorage.
 */
export function setPersistedLocale(locale: SupportedLocale): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // ignore storage access errors (e.g. incognito mode / disabled storage)
  }
}

/**
 * Clears the persisted locale preference from localStorage.
 */
export function clearPersistedLocale(): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.removeItem(LOCALE_STORAGE_KEY);
  } catch {
    // ignore storage access errors
  }
}

/**
 * Detects the preferred locale from the browser environment (navigator).
 */
export function getBrowserLocale(): SupportedLocale | null {
  if (typeof window === 'undefined' || typeof window.document === 'undefined' || typeof navigator === 'undefined') {
    return null;
  }

  const candidateLocales: string[] = [];
  if (Array.isArray(navigator.languages)) {
    candidateLocales.push(...navigator.languages);
  }
  if (navigator.language) {
    candidateLocales.push(navigator.language);
  }

  for (const cand of candidateLocales) {
    const normalized = normalizeLocale(cand);
    if (normalized) {
      return normalized;
    }
  }

  return null;
}

/**
 * Resolves the effective locale following the priority chain:
 * 1. user.locale
 * 2. persisted locale (storage)
 * 3. tenant.default_locale
 * 4. browser / system locale
 * 5. fallback: ru
 */
export function resolveLocale(context?: LocaleResolutionContext): SupportedLocale {
  // 1. user.locale
  const userLocale = normalizeLocale(context?.user?.locale);
  if (userLocale) {
    return userLocale;
  }

  // 2. persisted user choice (context override or browser localStorage)
  const explicitStorageLocale = normalizeLocale(context?.storageLocale);
  if (explicitStorageLocale) {
    return explicitStorageLocale;
  }
  const persistedLocale = getPersistedLocale();
  if (persistedLocale) {
    return persistedLocale;
  }

  // 3. tenant.default_locale
  const tenantLocale = normalizeLocale(context?.tenant?.default_locale);
  if (tenantLocale) {
    return tenantLocale;
  }

  // 4. browser / system locale
  const explicitBrowserLocale = normalizeLocale(context?.browserLocale);
  if (explicitBrowserLocale) {
    return explicitBrowserLocale;
  }
  const browserLocale = getBrowserLocale();
  if (browserLocale) {
    return browserLocale;
  }

  // 5. fallback: ru
  return DEFAULT_LOCALE;
}
