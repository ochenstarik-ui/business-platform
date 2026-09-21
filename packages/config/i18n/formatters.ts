import { getCurrencyDecimals } from '@krona/core';
import {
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
  const clean = locale?.trim();
  if (!clean) {
    return LOCALE_INTL_TAGS[DEFAULT_LOCALE];
  }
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
 * Rejects with ValidationError if the currency is unknown.
 */
export function getCurrencyMinorUnits(currency: string): number {
  const upper = typeof currency === 'string' ? currency.trim().toUpperCase() : '';
  const result = getCurrencyDecimals(upper);
  if (!result.ok) {
    throw result.error;
  }
  return result.value;
}

/**
 * Converts a minor units integer string or bigint into a decimal string without any
 * floating-point math or Number conversions.
 * Preserves full precision for arbitrary magnitude numbers (e.g. exceeding 2^53 - 1).
 */
export function minorToDecimalString(amountMinor: string | bigint | number, digits: number): string {
  if (typeof digits !== 'number' || !Number.isInteger(digits) || digits < 0) {
    throw new RangeError(
      `minorToDecimalString: digits must be a non-negative integer, received ${String(digits)}`,
    );
  }

  let str: string;
  if (typeof amountMinor === 'bigint') {
    str = amountMinor.toString();
  } else if (typeof amountMinor === 'number') {
    if (Number.isNaN(amountMinor)) {
      throw new RangeError('minorToDecimalString: amountMinor must not be NaN');
    }
    if (!Number.isFinite(amountMinor)) {
      throw new RangeError(
        `minorToDecimalString: amountMinor must be finite, received ${String(amountMinor)}`,
      );
    }
    if (!Number.isSafeInteger(amountMinor)) {
      throw new RangeError(
        `minorToDecimalString: amountMinor number is not a safe integer: ${String(amountMinor)}`,
      );
    }
    str = amountMinor.toString();
  } else if (typeof amountMinor === 'string') {
    const trimmed = amountMinor.trim();
    if (!trimmed) {
      throw new RangeError('minorToDecimalString: amountMinor string must not be empty');
    }
    if (trimmed.includes('.') || trimmed.includes(',')) {
      throw new RangeError(
        `minorToDecimalString: amountMinor string must not contain decimal separators: "${amountMinor}"`,
      );
    }
    if (/\s/.test(trimmed)) {
      throw new RangeError(
        `minorToDecimalString: amountMinor string must not contain internal whitespace: "${amountMinor}"`,
      );
    }
    if (!/^-?\d+$/.test(trimmed)) {
      throw new RangeError(
        `minorToDecimalString: amountMinor string must be an optional minus followed by digits only: "${amountMinor}"`,
      );
    }
    str = trimmed;
  } else {
    throw new RangeError(
      `minorToDecimalString: unsupported amountMinor type "${typeof amountMinor}"`,
    );
  }

  const isNegative = str.startsWith('-');
  const rawAbs = isNegative ? str.slice(1) : str;
  const absStr = rawAbs.replace(/^0+(?=\d)/, '') || '0';

  if (digits === 0) {
    return isNegative && absStr !== '0' ? `-${absStr}` : absStr;
  }

  const padded = absStr.padStart(digits + 1, '0');
  const intPart = padded.slice(0, -digits);
  const fracPart = padded.slice(-digits);
  const decimalStr = `${intPart}.${fracPart}`;

  return isNegative && decimalStr !== `0.${'0'.repeat(digits)}` ? `-${decimalStr}` : decimalStr;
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
  const cleanCurrency = typeof currency === 'string' ? currency.trim().toUpperCase() : '';
  const digits = getCurrencyMinorUnits(cleanCurrency);
  const decimalStr = minorToDecimalString(amountMinor, digits);

  const mergedOptions: Intl.NumberFormatOptions = {
    style: 'currency',
    currency: cleanCurrency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    ...options,
  };

  return new Intl.NumberFormat(intlLocale, mergedOptions).format(decimalStr as unknown as bigint);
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
