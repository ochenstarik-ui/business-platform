import { describe, it, expect } from 'vitest';
import {
  createMoney,
  createCurrencyCode,
  addMoney,
  subtractMoney,
  multiplyMoney,
  formatMoneyMinor,
} from '../src/types/money.js';

describe('Money Value Object', () => {
  it('should create money with BigInt minor units', () => {
    const money = createMoney(15000n, 'RUB');
    expect(money.amount).toBe(15000n);
    expect(money.currency).toBe('RUB');
  });

  it('should accept number or string for amount and parse correctly', () => {
    const fromNum = createMoney(2500, 'USD');
    expect(fromNum.amount).toBe(2500n);

    const fromStr = createMoney('99900', 'EUR');
    expect(fromStr.amount).toBe(99900n);
  });

  it('should throw on invalid currency code', () => {
    expect(() => createCurrencyCode('US')).toThrow(/Invalid ISO 4217/);
    expect(() => createCurrencyCode('USDD')).toThrow(/Invalid ISO 4217/);
    expect(() => createCurrencyCode('123')).toThrow(/Invalid ISO 4217/);
  });

  it('should add money of same currency', () => {
    const a = createMoney(1000n, 'RUB');
    const b = createMoney(2500n, 'RUB');
    const sum = addMoney(a, b);
    expect(sum.amount).toBe(3500n);
    expect(sum.currency).toBe('RUB');
  });

  it('should throw on adding different currencies', () => {
    const rub = createMoney(1000n, 'RUB');
    const usd = createMoney(1000n, 'USD');
    expect(() => addMoney(rub, usd)).toThrow(/Currency mismatch/);
  });

  it('should subtract money of same currency', () => {
    const a = createMoney(5000n, 'RUB');
    const b = createMoney(1500n, 'RUB');
    const diff = subtractMoney(a, b);
    expect(diff.amount).toBe(3500n);
  });

  it('should multiply money by factor with proper rounding', () => {
    const price = createMoney(10000n, 'RUB');
    const discounted = multiplyMoney(price, 0.85);
    expect(discounted.amount).toBe(8500n);
  });

  it('should format minor units correctly', () => {
    const m1 = createMoney(123456n, 'RUB');
    expect(formatMoneyMinor(m1)).toBe('1234.56 RUB');

    const m2 = createMoney(50n, 'USD');
    expect(formatMoneyMinor(m2)).toBe('0.50 USD');

    const m3 = createMoney(-500n, 'EUR');
    expect(formatMoneyMinor(m3)).toBe('-5.00 EUR');
  });
});
