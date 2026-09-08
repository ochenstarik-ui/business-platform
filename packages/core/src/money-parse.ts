/**
 * Parsing monetary string into MoneyTransport without floating-point arithmetic.
 */

import { ValidationError } from './errors.js';
import { parseCurrencyCode, type MoneyTransport } from './money.js';
import { err, ok, type Result } from './result.js';

/**
 * Standard ISO-4217 currency scale (minor units exponent).
 * Currencies with 0 or 3 decimal places are listed explicitly;
 * standard currencies default to 2.
 */
const CURRENCY_DECIMALS: Readonly<Record<string, number>> = {
  // 0 decimal digits
  BIF: 0,
  CLP: 0,
  DJF: 0,
  GNF: 0,
  ISK: 0,
  JPY: 0,
  KMF: 0,
  KRW: 0,
  PYG: 0,
  RWF: 0,
  UGX: 0,
  VND: 0,
  VUV: 0,
  XAF: 0,
  XOF: 0,
  XPF: 0,

  // 3 decimal digits
  BHD: 3,
  IQD: 3,
  JOD: 3,
  KWD: 3,
  LYD: 3,
  OMR: 3,
  TND: 3,

  // 4 decimal digits
  CLF: 4,
};

function isKnownCurrency(code: string): boolean {
  if (Object.prototype.hasOwnProperty.call(CURRENCY_DECIMALS, code)) {
    return true;
  }
  if (typeof Intl !== 'undefined' && typeof Intl.supportedValuesOf === 'function') {
    try {
      return Intl.supportedValuesOf('currency').includes(code);
    } catch {
      // ignore
    }
  }
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.NumberFormat === 'function') {
      new Intl.NumberFormat('en-US', { style: 'currency', currency: code });
      return true;
    }
    return false;
  } catch (e) {
    if (e instanceof RangeError) {
      return false;
    }
    return false;
  }
}

function getCurrencyDecimals(currencyCode: string): number {
  if (Object.prototype.hasOwnProperty.call(CURRENCY_DECIMALS, currencyCode)) {
    return CURRENCY_DECIMALS[currencyCode]!;
  }
  try {
    const nf = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currencyCode,
    });
    const digits = nf.resolvedOptions().maximumFractionDigits;
    if (typeof digits === 'number' && digits >= 0) {
      return digits;
    }
  } catch {
    // Fallback if currency is unrecognized by host Intl runtime
  }
  return 2;
}

const AMOUNT_REGEX = /^(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$/;

/**
 * Parses a human-readable monetary string into a MoneyTransport object without float arithmetic.
 *
 * Requirements:
 * 1. Strictly integer / BigInt accumulation without Number / parseFloat / *100 / toFixed.
 *    Large sums beyond 2^53 are parsed accurately.
 * 2. Currency scale per ISO-4217 (RUB/USD/EUR=2, JPY=0, BHD=3...).
 *    Fractions longer than allowed by currency scale return ValidationError.
 * 3. Decimal separator is '.', leading '-' is allowed for negative amounts.
 *    Optional surrounding whitespace trimmed.
 *    Grouping separators (comma / space inside digits) return ValidationError.
 * 4. Empty / malformed string or unknown currency returns ValidationError (never throws).
 * 5. Supports round-trip from formatMoney(en-US, code).
 */
export function parseMoney(
  input: string,
  currencyCode: string,
): Result<MoneyTransport, ValidationError> {
  if (typeof currencyCode !== 'string') {
    return err(new ValidationError({ field: 'currency_code', reason: 'invalid_currency_code' }));
  }

  const parsedCurrency = parseCurrencyCode(currencyCode);
  if (!parsedCurrency.ok) {
    return parsedCurrency;
  }

  if (!isKnownCurrency(currencyCode)) {
    return err(new ValidationError({ field: 'currency_code', reason: 'unknown_currency' }));
  }

  if (typeof input !== 'string') {
    return err(new ValidationError({ field: 'input', reason: 'invalid_input' }));
  }

  let s = input.trim();
  if (s === '') {
    return err(new ValidationError({ field: 'input', reason: 'empty_string' }));
  }

  // Reject grouping separators (comma) as mandated by specification
  if (s.includes(',')) {
    return err(new ValidationError({ field: 'input', reason: 'grouping_not_supported' }));
  }

  // Reject explicit plus signs and space after minus sign
  if (s.includes('+') || /-\s/.test(s)) {
    return err(new ValidationError({ field: 'input', reason: 'invalid_format' }));
  }

  let isNegative = false;

  // Check for leading minus before any currency code (e.g. "-USD 100.50")
  if (s.startsWith('-')) {
    isNegative = true;
    s = s.slice(1).trim();
  }

  // Check for prefix currency code (e.g. "USD 100.50" or "USD100.50")
  const prefixMatch = s.match(/^([A-Za-z]+)/);
  if (prefixMatch) {
    const code = prefixMatch[1]!.toUpperCase();
    if (code !== currencyCode) {
      return err(
        new ValidationError({
          field: 'currency_code',
          reason: 'currency_mismatch',
          left: code,
          right: currencyCode,
        }),
      );
    }
    s = s.slice(prefixMatch[1]!.length).trim();
  }

  // Check for minus after currency code (e.g. "USD -100.50")
  if (s.startsWith('-')) {
    if (isNegative) {
      return err(new ValidationError({ field: 'input', reason: 'duplicate_sign' }));
    }
    isNegative = true;
    s = s.slice(1).trim();
  }

  // Check for suffix currency code (e.g. "100.50 USD")
  const suffixMatch = s.match(/([A-Za-z]+)$/);
  if (suffixMatch) {
    if (prefixMatch) {
      return err(new ValidationError({ field: 'currency_code', reason: 'duplicate_currency_code' }));
    }
    const code = suffixMatch[1]!.toUpperCase();
    if (code !== currencyCode) {
      return err(
        new ValidationError({
          field: 'currency_code',
          reason: 'currency_mismatch',
          left: code,
          right: currencyCode,
        }),
      );
    }
    s = s.slice(0, -suffixMatch[1]!.length).trim();
  }

  // Ensure no remaining letters, plus signs, extra minus signs or internal whitespace
  if (s === '') {
    return err(new ValidationError({ field: 'input', reason: 'missing_amount' }));
  }

  if (/\s/.test(s) || /[-+A-Za-z]/.test(s)) {
    return err(new ValidationError({ field: 'input', reason: 'invalid_format' }));
  }

  if (!AMOUNT_REGEX.test(s)) {
    return err(new ValidationError({ field: 'input', reason: 'invalid_format' }));
  }

  const decimals = getCurrencyDecimals(currencyCode);
  const dotIndex = s.indexOf('.');

  let integerPart: string;
  let fractionPart: string;

  if (dotIndex === -1) {
    integerPart = s;
    fractionPart = '';
  } else {
    integerPart = s.slice(0, dotIndex);
    fractionPart = s.slice(dotIndex + 1);
  }

  if (integerPart === '') {
    integerPart = '0';
  }

  if (fractionPart.length > decimals) {
    return err(
      new ValidationError({
        field: 'amount',
        reason: 'fraction_too_long',
        maxDecimals: decimals,
        actualDecimals: fractionPart.length,
      }),
    );
  }

  const paddedFraction = fractionPart.padEnd(decimals, '0');
  const scale = 10n ** BigInt(decimals);
  const majorBig = BigInt(integerPart);
  const minorBig = paddedFraction === '' ? 0n : BigInt(paddedFraction);
  const totalAbsMinor = majorBig * scale + minorBig;

  const finalMinor = totalAbsMinor === 0n ? 0n : isNegative ? -totalAbsMinor : totalAbsMinor;

  return ok({
    amount_minor: finalMinor.toString(),
    currency_code: currencyCode,
  });
}
