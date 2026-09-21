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

export {
  CURRENCY_MINOR_UNITS,
  getCurrencyDecimals,
  isKnownCurrency,
} from '@krona/core';
