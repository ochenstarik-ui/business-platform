import type { Namespace, SupportedLocale } from './types.js';

export const SUPPORTED_LOCALES: readonly SupportedLocale[] = ['ru', 'en'] as const;

export const DEFAULT_LOCALE: SupportedLocale = 'ru';

export const FALLBACK_LOCALE: SupportedLocale = 'ru';

export const NAMESPACES: readonly Namespace[] = [
  'common',
  'navigation',
  'crm',
  'settings',
  'validation',
  'errors',
  'updates',
] as const;

export const DEFAULT_NAMESPACE: Namespace = 'common';

export const LOCALE_STORAGE_KEY = 'krona_locale';

export const LOCALE_INTL_TAGS: Record<SupportedLocale, string> = {
  ru: 'ru-RU',
  en: 'en-US',
};

/**
 * Minor unit digits for ISO 4217 currencies.
 * Defaults to 2 if currency is not listed.
 */
export const CURRENCY_MINOR_UNITS: Readonly<Record<string, number>> = {
  RUB: 2,
  USD: 2,
  EUR: 2,
  GBP: 2,
  CNY: 2,
  KZT: 2,
  BYN: 2,
  AMD: 2,
  GEL: 2,
  UZS: 2,
  AED: 2,
  TRY: 2,
  JPY: 0,
  KRW: 0,
  VND: 0,
  CLP: 0,
  BHD: 3,
  JOD: 3,
  KWD: 3,
  OMR: 3,
  TND: 3,
};
