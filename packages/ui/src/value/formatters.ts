import { minorToDecimalString, 
  formatDate as configFormatDate,
  formatDateTime as configFormatDateTime,
  getCurrencyMinorUnits,
  getCurrentLocale,
  getIntlLocale,
} from '@krona/config/i18n';
import type { FormatDateOptions } from '@krona/config/i18n';
import type { MoneyTransport } from '@krona/core';
import type { BadgeVariant } from '../components/Badge.js';

export const DEFAULT_EMPTY_PLACEHOLDER = '—';

export { minorToDecimalString } from '@krona/config/i18n';

export type MoneyErrorHandler = (
  error: unknown,
  rawAmount?: unknown,
  context?: { amount_minor?: unknown; currency_code?: string },
) => void;

export interface FormatMoneyTransportOptions {
  locale?: string;
  onError?: MoneyErrorHandler;
  onInvalid?: MoneyErrorHandler;
  onInvalidAmount?: MoneyErrorHandler;
}

export function isValidMoneyValue(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'bigint') return true;
  if (typeof value === 'number') {
    return !Number.isNaN(value) && Number.isFinite(value) && Number.isSafeInteger(value);
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return false;
    if (trimmed.includes('.') || trimmed.includes(',')) return false;
    if (/\s/.test(trimmed)) return false;
    return /^-?\d+$/.test(trimmed);
  }
  return false;
}

/**
 * Formats a MoneyTransport or amount_minor + currency_code via Intl.NumberFormat
 * with strict preservation of arbitrary-precision integers.
 */
export function formatMoneyTransport(
  transport: MoneyTransport | { amount_minor: string | bigint | number | unknown; currency_code?: string | unknown },
  localeOrOptionsOrHandler?: string | MoneyErrorHandler | FormatMoneyTransportOptions,
  maybeHandler?: MoneyErrorHandler,
): string {
  let locale: string | undefined;
  let handler: MoneyErrorHandler | undefined;

  if (typeof localeOrOptionsOrHandler === 'function') {
    handler = localeOrOptionsOrHandler;
  } else if (localeOrOptionsOrHandler && typeof localeOrOptionsOrHandler === 'object') {
    locale = localeOrOptionsOrHandler.locale;
    handler =
      localeOrOptionsOrHandler.onError ??
      localeOrOptionsOrHandler.onInvalid ??
      localeOrOptionsOrHandler.onInvalidAmount;
  } else if (typeof localeOrOptionsOrHandler === 'string') {
    locale = localeOrOptionsOrHandler;
    handler = maybeHandler;
  } else {
    handler = maybeHandler;
  }

  if (handler !== undefined) {
    throw new Error('not implemented: money error handler');
  }

  const rawTransport = transport as {
    amount_minor?: unknown;
    currency_code?: unknown;
  };

  if (
    transport === null ||
    transport === undefined ||
    typeof transport !== 'object' ||
    !isValidMoneyValue(rawTransport.amount_minor)
  ) {
    throw new Error('not implemented: corrupted money');
  }

  const rawCurrency = typeof rawTransport.currency_code === 'string' ? rawTransport.currency_code : undefined;
  const currency = (rawCurrency || 'RUB').toUpperCase();
  const digits = getCurrencyMinorUnits(currency);
  const decimalStr = minorToDecimalString(rawTransport.amount_minor as string | bigint | number, digits);
  const intlLocale = getIntlLocale(locale || getCurrentLocale());

  const formatter = new Intl.NumberFormat(intlLocale, {
    style: 'currency',
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });

  return formatter.format(decimalStr as unknown as bigint);
}

export function isValidDateValue(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return false;
    return !Number.isNaN(new Date(value).getTime());
  }
  if (value instanceof Date) {
    return !Number.isNaN(value.getTime());
  }
  if (typeof value === 'string') {
    if (value.trim() === '') return false;
    return !Number.isNaN(new Date(value).getTime());
  }
  return false;
}

/**
 * Formats a date using @krona/config/i18n formatDate with optional timezone.
 */
export function formatValueDate(
  value: Date | string | number,
  timeZone?: string,
  options?: FormatDateOptions,
  locale?: string,
): string {
  if (!isValidDateValue(value)) {
    return DEFAULT_EMPTY_PLACEHOLDER;
  }
  const mergedOptions: FormatDateOptions = {
    ...options,
    ...(timeZone ? { timeZone } : {}),
  };
  return configFormatDate(value, mergedOptions, locale || getCurrentLocale());
}

/**
 * Formats a date-time using @krona/config/i18n formatDateTime with optional timezone.
 */
export function formatValueDateTime(
  value: Date | string | number,
  timeZone?: string,
  options?: FormatDateOptions,
  locale?: string,
): string {
  if (!isValidDateValue(value)) {
    return DEFAULT_EMPTY_PLACEHOLDER;
  }
  const mergedOptions: FormatDateOptions = {
    ...options,
    ...(timeZone ? { timeZone } : {}),
  };
  return configFormatDateTime(value, mergedOptions, locale || getCurrentLocale());
}

/**
 * Formats a date relative to another reference date (default: now) using Intl.RelativeTimeFormat.
 */
export function formatRelativeTime(
  value: Date | string,
  baseDate?: Date | string,
  locale?: string,
): string {
  const targetDate = value instanceof Date ? value : new Date(value);
  const refDate = baseDate ? (baseDate instanceof Date ? baseDate : new Date(baseDate)) : new Date();

  const targetMs = targetDate.getTime();
  const refMs = refDate.getTime();

  if (isNaN(targetMs) || isNaN(refMs)) {
    return '';
  }

  const intlLocale = getIntlLocale(locale || getCurrentLocale());
  const rtf = new Intl.RelativeTimeFormat(intlLocale, { numeric: 'auto' });

  const diffMs = targetMs - refMs;
  const diffSec = Math.trunc(diffMs / 1000);
  const absDiffSec = Math.abs(diffSec);

  if (absDiffSec < 45) {
    return rtf.format(diffSec, 'second');
  }

  const diffMin = Math.trunc(diffSec / 60);
  const absDiffMin = Math.abs(diffMin);
  if (absDiffMin < 45) {
    return rtf.format(diffMin, 'minute');
  }

  const diffHours = Math.trunc(diffMin / 60);
  const absDiffHours = Math.abs(diffHours);
  if (absDiffHours < 22) {
    return rtf.format(diffHours, 'hour');
  }

  const diffDays = Math.trunc(diffHours / 24);
  const absDiffDays = Math.abs(diffDays);
  if (absDiffDays < 26) {
    return rtf.format(diffDays, 'day');
  }

  const diffMonths = Math.trunc(diffDays / 30);
  const absDiffMonths = Math.abs(diffMonths);
  if (absDiffMonths < 11) {
    return rtf.format(diffMonths, 'month');
  }

  const diffYears = Math.trunc(diffDays / 365);
  return rtf.format(diffYears, 'year');
}

/**
 * Resolves a machine status code to a default BadgeVariant.
 */
export function getStatusVariant(status: string): BadgeVariant {
  const normalized = status.toLowerCase().replace(/[-_]+/g, '');
  switch (normalized) {
    case 'active':
    case 'completed':
    case 'success':
    case 'paid':
    case 'won':
    case 'approved':
    case 'done':
      return 'success';
    case 'pending':
    case 'inprogress':
    case 'draft':
    case 'new':
    case 'waiting':
      return 'warning';
    case 'inactive':
    case 'cancelled':
    case 'canceled':
    case 'failed':
    case 'error':
    case 'rejected':
    case 'lost':
    case 'blocked':
      return 'danger';
    case 'processing':
    case 'review':
    case 'inreview':
      return 'info';
    case 'vip':
    case 'premium':
    case 'gold':
      return 'gold';
    default:
      return 'default';
  }
}
