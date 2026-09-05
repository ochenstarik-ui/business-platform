import i18next, { type i18n as I18nInstance, type InitOptions, type TFunction } from 'i18next';
import {
  DEFAULT_LOCALE,
  DEFAULT_NAMESPACE,
  FALLBACK_LOCALE,
  NAMESPACES,
  SUPPORTED_LOCALES,
} from './constants.js';
import {
  formatCurrency,
  formatDate,
  formatDateTime,
  formatNumber,
  formatPercent,
  formatTime,
} from './formatters.js';
import {
  localizeError as baseLocalizeError,
  localizeRole as baseLocalizeRole,
  localizeStatus as baseLocalizeStatus,
  localizeValidation as baseLocalizeValidation,
} from './helpers.js';
import {
  normalizeLocale,
  resolveLocale,
  setPersistedLocale,
} from './locale-detector.js';
import { defaultResources } from './resources.js';
import type {
  AmountMinor,
  FormatCurrencyOptions,
  FormatDateOptions,
  FormatNumberOptions,
  FormatPercentOptions,
  LocaleResolutionContext,
  LocalizeErrorOptions,
  LocalizeRoleOptions,
  LocalizeStatusOptions,
  LocalizeValidationOptions,
  SupportedLocale,
} from './types.js';

/**
 * Attaches locale-aware formatters to an i18next instance.
 */
function registerFormatters(instance: I18nInstance): void {
  if (!instance.services?.formatter) {
    return;
  }
  const formatter = instance.services.formatter;

  formatter.add('currency', (val: unknown, lng: string | undefined, opt: Record<string, unknown> | undefined) => {
    const currency = (opt?.['currency'] as string) || 'RUB';
    return formatCurrency(val as AmountMinor, currency, opt as FormatCurrencyOptions, lng);
  });

  formatter.add('date', (val: unknown, lng: string | undefined, opt: Record<string, unknown> | undefined) => {
    return formatDate(val as Date | number | string, opt as FormatDateOptions, lng);
  });

  formatter.add('datetime', (val: unknown, lng: string | undefined, opt: Record<string, unknown> | undefined) => {
    return formatDateTime(val as Date | number | string, opt as FormatDateOptions, lng);
  });

  formatter.add('time', (val: unknown, lng: string | undefined, opt: Record<string, unknown> | undefined) => {
    return formatTime(val as Date | number | string, opt as FormatDateOptions, lng);
  });

  formatter.add('number', (val: unknown, lng: string | undefined, opt: Record<string, unknown> | undefined) => {
    return formatNumber(val as number | bigint, opt as FormatNumberOptions, lng);
  });

  formatter.add('percent', (val: unknown, lng: string | undefined, opt: Record<string, unknown> | undefined) => {
    return formatPercent(val as number, opt as FormatPercentOptions, lng);
  });
}

/**
 * Creates and initializes an isolated i18next instance.
 */
export function createI18nInstance(
  options?: InitOptions,
  context?: LocaleResolutionContext,
): I18nInstance {
  const instance = i18next.createInstance();
  const initialLocale = resolveLocale(context);

  const defaultOptions: InitOptions = {
    resources: defaultResources,
    lng: initialLocale,
    fallbackLng: FALLBACK_LOCALE,
    supportedLngs: SUPPORTED_LOCALES as unknown as string[],
    ns: NAMESPACES as unknown as string[],
    defaultNS: DEFAULT_NAMESPACE,
    interpolation: {
      escapeValue: false,
    },
    returnNull: false,
  };

  instance.init({ ...defaultOptions, ...options });
  registerFormatters(instance);

  return instance;
}

/**
 * Default global i18next singleton instance.
 */
export const i18n: I18nInstance = createI18nInstance();

/**
 * Convenience alias to i18n.t bound to default instance.
 */
export const t: TFunction = i18n.t.bind(i18n);

/**
 * Returns currently active SupportedLocale.
 */
export function getCurrentLocale(instance: I18nInstance = i18n): SupportedLocale {
  const active = instance.resolvedLanguage ?? instance.language;
  return normalizeLocale(active) ?? DEFAULT_LOCALE;
}

/**
 * Changes active language, persists selection to localStorage, and updates UI without reload.
 */
export async function changeLanguage(
  locale: SupportedLocale,
  instance: I18nInstance = i18n,
): Promise<TFunction> {
  const normalized = normalizeLocale(locale) ?? DEFAULT_LOCALE;
  setPersistedLocale(normalized);
  return instance.changeLanguage(normalized);
}

/**
 * Helper wrappers pre-bound to default i18n instance
 */
export function localizeError(code: string, options?: LocalizeErrorOptions): string {
  return baseLocalizeError(code, options, i18n.t.bind(i18n));
}

export function localizeValidation(code: string, options?: LocalizeValidationOptions): string {
  return baseLocalizeValidation(code, options, i18n.t.bind(i18n));
}

export function localizeStatus(status: string, options?: LocalizeStatusOptions): string {
  return baseLocalizeStatus(status, options, i18n.t.bind(i18n));
}

export function localizeRole(role: string, options?: LocalizeRoleOptions): string {
  return baseLocalizeRole(role, options, i18n.t.bind(i18n));
}

// Re-export react-i18next components & hooks
export { I18nextProvider, Trans, useTranslation } from 'react-i18next';

// Re-export submodules
export * from './constants.js';
export * from './formatters.js';
export * from './helpers.js';
export * from './locale-detector.js';
export * from './resources.js';
export * from './types.js';
