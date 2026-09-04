import {
  CURRENCY_MINOR_UNITS,
  DEFAULT_LOCALE,
  LOCALE_INTL_TAGS,
  SUPPORTED_LOCALES,
} from './constants.js';
import type {
  AmountMinor,
  FormatCurrencyOptions,
  FormatDateOptions,
  FormatNumberOptions,
  FormatPercentOptions,
} from './types.js';

/**
 * Replaces non-breaking spaces (\u00A0 and \u202F) with standard space (\u0020).
 * Useful for string comparisons and testing.
 */
export function normalizeSpaces(str: string): string {
  return str.replace(/[\u00A0\u202F]/g, ' ');
}

/**
 * Resolves an arbitrary locale string into a BCP 47 language tag suitable for Intl.
 */
export function getIntlLocale(locale?: string): string {
  if (!locale) {
    return LOCALE_INTL_TAGS[DEFAULT_LOCALE];
  }
  const clean = locale.trim();
  if (clean === 'ru') {
    return LOCALE_INTL_TAGS.ru;
  }
  if (clean === 'en') {
    return LOCALE_INTL_TAGS.en;
  }
  for (const sup of SUPPORTED_LOCALES) {
    if (clean.startsWith(`${sup}-`) || clean.startsWith(`${sup}_`)) {
      return clean.replace('_', '-');
    }
  }
  return clean.replace('_', '-');
}

/**
 * Returns the number of minor unit digits for the given ISO currency code.
 */
export function getCurrencyMinorUnits(currency: string): number {
  const upper = currency.toUpperCase();
  const digits = CURRENCY_MINOR_UNITS[upper];
  return typeof digits === 'number' ? digits : 2;
}

/**
 * Converts an amount in minor units (e.g. cents/kopecks) to major units (e.g. dollars/rubles).
 */
export function amountMinorToMajor(amountMinor: AmountMinor, currency: string): number {
  const digits = getCurrencyMinorUnits(currency);
  const numericValue = typeof amountMinor === 'bigint' ? Number(amountMinor) : Number(amountMinor);
  if (!Number.isFinite(numericValue)) {
    return 0;
  }
  return numericValue / Math.pow(10, digits);
}

/**
 * Converts an amount in major units (e.g. dollars/rubles) to minor units (e.g. cents/kopecks).
 */
export function majorToAmountMinor(amount: number, currency: string): bigint {
  const digits = getCurrencyMinorUnits(currency);
  const factor = Math.pow(10, digits);
  return BigInt(Math.round(amount * factor));
}

/**
 * Locale-aware date formatter.
 * Default format matches KRONA-002 §31:
 * ru -> '4 сентября 2026 г.'
 * en -> 'September 4, 2026'
 */
export function formatDate(
  date: Date | number | string,
  options?: FormatDateOptions,
  locale?: string,
): string {
  const dateObj = date instanceof Date ? date : new Date(date);
  const intlLocale = getIntlLocale(locale);

  const defaultOptions: Intl.DateTimeFormatOptions = {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  };

  const mergedOptions = { ...defaultOptions, ...options };
  return new Intl.DateTimeFormat(intlLocale, mergedOptions).format(dateObj);
}

/**
 * Locale-aware time formatter.
 */
export function formatTime(
  date: Date | number | string,
  options?: FormatDateOptions,
  locale?: string,
): string {
  const dateObj = date instanceof Date ? date : new Date(date);
  const intlLocale = getIntlLocale(locale);

  const defaultOptions: Intl.DateTimeFormatOptions = {
    hour: '2-digit',
    minute: '2-digit',
  };

  const mergedOptions = { ...defaultOptions, ...options };
  return new Intl.DateTimeFormat(intlLocale, mergedOptions).format(dateObj);
}

/**
 * Locale-aware date and time formatter.
 */
export function formatDateTime(
  date: Date | number | string,
  options?: FormatDateOptions,
  locale?: string,
): string {
  const dateObj = date instanceof Date ? date : new Date(date);
  const intlLocale = getIntlLocale(locale);

  const defaultOptions: Intl.DateTimeFormatOptions = {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  };

  const mergedOptions = { ...defaultOptions, ...options };
  return new Intl.DateTimeFormat(intlLocale, mergedOptions).format(dateObj);
}

/**
 * Locale-aware number formatter (KRONA-002 §32).
 * ru -> '1 234 567,89'
 * en -> '1,234,567.89'
 */
export function formatNumber(
  value: number | bigint,
  options?: FormatNumberOptions,
  locale?: string,
): string {
  const intlLocale = getIntlLocale(locale);
  return new Intl.NumberFormat(intlLocale, options).format(value);
}

/**
 * Locale-aware currency formatter (KRONA-002 §33).
 * Accepts amount_minor (BIGINT/number/string) and currency code.
 * ru-RU + RUB -> '12 450,00 ₽'
 * en-US + USD -> '$12,450.00'
 */
export function formatCurrency(
  amountMinor: AmountMinor,
  currency: string,
  options?: FormatCurrencyOptions,
  locale?: string,
): string {
  const intlLocale = getIntlLocale(locale);
  const major = amountMinorToMajor(amountMinor, currency);
  const upperCurrency = currency.toUpperCase();

  const mergedOptions: Intl.NumberFormatOptions = {
    style: 'currency',
    currency: upperCurrency,
    ...options,
  };

  return new Intl.NumberFormat(intlLocale, mergedOptions).format(major);
}

/**
 * Locale-aware percentage formatter (KRONA-002 §34).
 * By default treats 0.125 as 12.5%. If isDecimal is false, treats 12.5 as 12.5%.
 * ru -> '12,5 %'
 * en -> '12.5%'
 */
export function formatPercent(
  value: number,
  options?: FormatPercentOptions,
  locale?: string,
): string {
  const intlLocale = getIntlLocale(locale);
  const isDecimal = options?.isDecimal ?? true;
  const rate = isDecimal ? value : value / 100;

  const defaultOptions: Intl.NumberFormatOptions = {
    style: 'percent',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  };

  const { isDecimal: _isDec, ...restOptions } = options ?? {};
  const mergedOptions = { ...defaultOptions, ...restOptions };

  return new Intl.NumberFormat(intlLocale, mergedOptions).format(rate);
}
