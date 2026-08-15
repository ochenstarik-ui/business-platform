/**
 * Деньги: хранение в BIGINT (минорные единицы, например, копейки/центы)
 * + трехбуквенный ISO 4217 код валюты.
 * Согласно ADR-001 / 07-DATABASE-ARCHITECTURE §2.5 / architecture-decisions.yaml.
 */

export type CurrencyCode = string & { readonly __currencyBrand: unique symbol };

export interface Money {
  readonly amount: bigint;
  readonly currency: CurrencyCode;
}

export function createCurrencyCode(code: string): CurrencyCode {
  const normalized = code.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(normalized)) {
    throw new Error(`Invalid ISO 4217 currency code: "${code}". Expected 3 uppercase letters.`);
  }
  return normalized as CurrencyCode;
}

export function createMoney(amount: bigint | number | string, currency: string | CurrencyCode): Money {
  const parsedCurrency = typeof currency === 'string' ? createCurrencyCode(currency) : currency;
  const parsedAmount = typeof amount === 'bigint' ? amount : BigInt(amount);

  return {
    amount: parsedAmount,
    currency: parsedCurrency,
  };
}

export function addMoney(a: Money, b: Money): Money {
  if (a.currency !== b.currency) {
    throw new Error(`Currency mismatch in addition: cannot add ${a.currency} and ${b.currency}`);
  }
  return {
    amount: a.amount + b.amount,
    currency: a.currency,
  };
}

export function subtractMoney(a: Money, b: Money): Money {
  if (a.currency !== b.currency) {
    throw new Error(`Currency mismatch in subtraction: cannot subtract ${b.currency} from ${a.currency}`);
  }
  return {
    amount: a.amount - b.amount,
    currency: a.currency,
  };
}

export function multiplyMoney(money: Money, factor: number): Money {
  const resultAmount = BigInt(Math.round(Number(money.amount) * factor));
  return {
    amount: resultAmount,
    currency: money.currency,
  };
}

export function formatMoneyMinor(money: Money, decimals = 2): string {
  const isNegative = money.amount < 0n;
  const absAmount = isNegative ? -money.amount : money.amount;
  const divisor = 10n ** BigInt(decimals);

  const major = absAmount / divisor;
  const minor = absAmount % divisor;
  const minorPadded = minor.toString().padStart(decimals, '0');

  const sign = isNegative ? '-' : '';
  return `${sign}${major}.${minorPadded} ${money.currency}`;
}
