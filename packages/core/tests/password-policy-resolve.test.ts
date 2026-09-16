import { describe, it, expect } from 'vitest';
import {
  DEFAULT_PASSWORD_POLICY,
  resolvePasswordPolicy,
  type PasswordPolicy,
} from '../src/index';

describe('packages/core resolvePasswordPolicy (FND-CORE-54)', () => {
  describe('1. Пустой ввод и отсутствие довода', () => {
    it('returns exact DEFAULT_PASSWORD_POLICY when called without arguments', () => {
      const resolved = resolvePasswordPolicy();
      expect(resolved).toEqual(DEFAULT_PASSWORD_POLICY);
    });

    it('returns exact DEFAULT_PASSWORD_POLICY when called with undefined', () => {
      const resolved = resolvePasswordPolicy(undefined);
      expect(resolved).toEqual(DEFAULT_PASSWORD_POLICY);
    });

    it('returns exact DEFAULT_PASSWORD_POLICY when called with empty object', () => {
      const resolved = resolvePasswordPolicy({});
      expect(resolved).toEqual(DEFAULT_PASSWORD_POLICY);
    });

    it('returns exact DEFAULT_PASSWORD_POLICY when called with null', () => {
      const resolved = resolvePasswordPolicy(null as unknown as Partial<PasswordPolicy>);
      expect(resolved).toEqual(DEFAULT_PASSWORD_POLICY);
    });

    it('returns an object frozen with Object.freeze', () => {
      const resolved = resolvePasswordPolicy();
      expect(Object.isFrozen(resolved)).toBe(true);
      expect(() => {
        // @ts-expect-error verifying runtime immutability
        resolved.minLength = 999;
      }).toThrow();
    });
  });

  describe('2. Годные значения проходят', () => {
    it('preserves valid custom minLength and maxLength', () => {
      const resolved = resolvePasswordPolicy({ minLength: 8, maxLength: 64 });
      expect(resolved).toEqual({
        ...DEFAULT_PASSWORD_POLICY,
        minLength: 8,
        maxLength: 64,
      });
    });

    it('preserves valid custom minLength with default maxLength', () => {
      const resolved = resolvePasswordPolicy({ minLength: 16 });
      expect(resolved).toEqual({
        ...DEFAULT_PASSWORD_POLICY,
        minLength: 16,
      });
    });

    it('preserves valid custom maxLength with default minLength', () => {
      const resolved = resolvePasswordPolicy({ maxLength: 100 });
      expect(resolved).toEqual({
        ...DEFAULT_PASSWORD_POLICY,
        maxLength: 100,
      });
    });

    it('preserves equal minLength and maxLength', () => {
      const resolved = resolvePasswordPolicy({ minLength: 20, maxLength: 20 });
      expect(resolved).toEqual({
        ...DEFAULT_PASSWORD_POLICY,
        minLength: 20,
        maxLength: 20,
      });
    });

    it('preserves full valid custom policy combining all fields', () => {
      const custom: PasswordPolicy = {
        minLength: 10,
        maxLength: 50,
        requireLowercase: true,
        requireUppercase: true,
        requireDigit: false,
        requireSymbol: true,
      };
      const resolved = resolvePasswordPolicy(custom);
      expect(resolved).toEqual(custom);
    });
  });

  describe('3. Ноль как наименьшая длина', () => {
    it('preserves minLength: 0 without replacing it with default minLength', () => {
      const resolved = resolvePasswordPolicy({ minLength: 0 });
      expect(resolved).toEqual({
        ...DEFAULT_PASSWORD_POLICY,
        minLength: 0,
      });
    });

    it('preserves minLength: 0 with custom maxLength', () => {
      const resolved = resolvePasswordPolicy({ minLength: 0, maxLength: 50 });
      expect(resolved).toEqual({
        ...DEFAULT_PASSWORD_POLICY,
        minLength: 0,
        maxLength: 50,
      });
    });

    it('preserves minLength: 0 with custom boolean requirements', () => {
      const resolved = resolvePasswordPolicy({
        minLength: 0,
        maxLength: 100,
        requireLowercase: false,
        requireUppercase: false,
        requireDigit: false,
        requireSymbol: false,
      });
      expect(resolved).toEqual({
        minLength: 0,
        maxLength: 100,
        requireLowercase: false,
        requireUppercase: false,
        requireDigit: false,
        requireSymbol: false,
      });
    });
  });

  describe('4. Негодные числа отбрасываются', () => {
    describe('minLength guards', () => {
      it('falls back to default minLength for fractional numbers', () => {
        expect(resolvePasswordPolicy({ minLength: 12.5 })).toEqual(DEFAULT_PASSWORD_POLICY);
        expect(resolvePasswordPolicy({ minLength: 3.14 })).toEqual(DEFAULT_PASSWORD_POLICY);
        expect(resolvePasswordPolicy({ minLength: 0.5 })).toEqual(DEFAULT_PASSWORD_POLICY);
      });

      it('falls back to default minLength for negative numbers', () => {
        expect(resolvePasswordPolicy({ minLength: -1 })).toEqual(DEFAULT_PASSWORD_POLICY);
        expect(resolvePasswordPolicy({ minLength: -10 })).toEqual(DEFAULT_PASSWORD_POLICY);
        expect(resolvePasswordPolicy({ minLength: -100 })).toEqual(DEFAULT_PASSWORD_POLICY);
      });

      it('falls back to default minLength for NaN', () => {
        expect(resolvePasswordPolicy({ minLength: NaN })).toEqual(DEFAULT_PASSWORD_POLICY);
      });

      it('falls back to default minLength for Infinity and -Infinity', () => {
        expect(resolvePasswordPolicy({ minLength: Infinity })).toEqual(DEFAULT_PASSWORD_POLICY);
        expect(resolvePasswordPolicy({ minLength: -Infinity })).toEqual(DEFAULT_PASSWORD_POLICY);
      });

      it('falls back to default minLength for numbers outside safe integer range', () => {
        expect(resolvePasswordPolicy({ minLength: Number.MAX_SAFE_INTEGER + 1 })).toEqual(DEFAULT_PASSWORD_POLICY);
        expect(resolvePasswordPolicy({ minLength: Number.MIN_SAFE_INTEGER - 1 })).toEqual(DEFAULT_PASSWORD_POLICY);
      });

      it('falls back to default minLength for non-numeric types', () => {
        expect(resolvePasswordPolicy({ minLength: '16' as unknown as number })).toEqual(DEFAULT_PASSWORD_POLICY);
        expect(resolvePasswordPolicy({ minLength: null as unknown as number })).toEqual(DEFAULT_PASSWORD_POLICY);
        expect(resolvePasswordPolicy({ minLength: true as unknown as number })).toEqual(DEFAULT_PASSWORD_POLICY);
        expect(resolvePasswordPolicy({ minLength: false as unknown as number })).toEqual(DEFAULT_PASSWORD_POLICY);
        expect(resolvePasswordPolicy({ minLength: {} as unknown as number })).toEqual(DEFAULT_PASSWORD_POLICY);
        expect(resolvePasswordPolicy({ minLength: [] as unknown as number })).toEqual(DEFAULT_PASSWORD_POLICY);
      });
    });

    describe('maxLength guards', () => {
      it('falls back to default maxLength for fractional numbers', () => {
        expect(resolvePasswordPolicy({ maxLength: 50.5 })).toEqual(DEFAULT_PASSWORD_POLICY);
        expect(resolvePasswordPolicy({ maxLength: 100.1 })).toEqual(DEFAULT_PASSWORD_POLICY);
        expect(resolvePasswordPolicy({ maxLength: 3.14 })).toEqual(DEFAULT_PASSWORD_POLICY);
      });

      it('falls back to default maxLength for negative numbers', () => {
        expect(resolvePasswordPolicy({ maxLength: -1 })).toEqual(DEFAULT_PASSWORD_POLICY);
        expect(resolvePasswordPolicy({ maxLength: -10 })).toEqual(DEFAULT_PASSWORD_POLICY);
        expect(resolvePasswordPolicy({ maxLength: -100 })).toEqual(DEFAULT_PASSWORD_POLICY);
      });

      it('falls back to default maxLength for NaN', () => {
        expect(resolvePasswordPolicy({ maxLength: NaN })).toEqual(DEFAULT_PASSWORD_POLICY);
      });

      it('falls back to default maxLength for Infinity and -Infinity', () => {
        expect(resolvePasswordPolicy({ maxLength: Infinity })).toEqual(DEFAULT_PASSWORD_POLICY);
        expect(resolvePasswordPolicy({ maxLength: -Infinity })).toEqual(DEFAULT_PASSWORD_POLICY);
      });

      it('falls back to default maxLength for numbers outside safe integer range', () => {
        expect(resolvePasswordPolicy({ maxLength: Number.MAX_SAFE_INTEGER + 1 })).toEqual(DEFAULT_PASSWORD_POLICY);
        expect(resolvePasswordPolicy({ maxLength: Number.MIN_SAFE_INTEGER - 1 })).toEqual(DEFAULT_PASSWORD_POLICY);
      });

      it('falls back to default maxLength for non-numeric types', () => {
        expect(resolvePasswordPolicy({ maxLength: '100' as unknown as number })).toEqual(DEFAULT_PASSWORD_POLICY);
        expect(resolvePasswordPolicy({ maxLength: null as unknown as number })).toEqual(DEFAULT_PASSWORD_POLICY);
        expect(resolvePasswordPolicy({ maxLength: true as unknown as number })).toEqual(DEFAULT_PASSWORD_POLICY);
        expect(resolvePasswordPolicy({ maxLength: false as unknown as number })).toEqual(DEFAULT_PASSWORD_POLICY);
        expect(resolvePasswordPolicy({ maxLength: {} as unknown as number })).toEqual(DEFAULT_PASSWORD_POLICY);
        expect(resolvePasswordPolicy({ maxLength: [] as unknown as number })).toEqual(DEFAULT_PASSWORD_POLICY);
      });
    });
  });

  describe('5. maxLength равная нулю или отрицательная', () => {
    it('falls back to default maxLength when maxLength is 0', () => {
      const resolved = resolvePasswordPolicy({ maxLength: 0 });
      expect(resolved).toEqual(DEFAULT_PASSWORD_POLICY);
    });

    it('falls back to default maxLength when maxLength is 0 even if minLength is 0', () => {
      const resolved = resolvePasswordPolicy({ minLength: 0, maxLength: 0 });
      expect(resolved).toEqual({
        ...DEFAULT_PASSWORD_POLICY,
        minLength: 0,
        maxLength: DEFAULT_PASSWORD_POLICY.maxLength,
      });
    });

    it('falls back to default maxLength when maxLength is negative', () => {
      expect(resolvePasswordPolicy({ maxLength: -1 })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ maxLength: -50 })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ minLength: 5, maxLength: -1 })).toEqual({
        ...DEFAULT_PASSWORD_POLICY,
        minLength: 5,
        maxLength: DEFAULT_PASSWORD_POLICY.maxLength,
      });
    });
  });

  describe('6. Противоречивая пара (minLength > maxLength)', () => {
    it('rolls back BOTH minLength and maxLength to defaults when custom minLength > custom maxLength', () => {
      const resolved = resolvePasswordPolicy({ minLength: 50, maxLength: 20 });
      expect(resolved).toEqual(DEFAULT_PASSWORD_POLICY);
    });

    it('rolls back BOTH to defaults when custom minLength exceeds default maxLength', () => {
      const resolved = resolvePasswordPolicy({ minLength: 201 });
      expect(resolved).toEqual(DEFAULT_PASSWORD_POLICY);
    });

    it('rolls back BOTH to defaults when custom maxLength is less than default minLength', () => {
      const resolved = resolvePasswordPolicy({ maxLength: 10 });
      expect(resolved).toEqual(DEFAULT_PASSWORD_POLICY);
    });

    it('rolls back BOTH to defaults on boundary minLength: 15, maxLength: 14', () => {
      const resolved = resolvePasswordPolicy({ minLength: 15, maxLength: 14 });
      expect(resolved).toEqual(DEFAULT_PASSWORD_POLICY);
    });

    it('rolls back BOTH lengths to defaults while preserving valid custom boolean flags', () => {
      const resolved = resolvePasswordPolicy({
        minLength: 50,
        maxLength: 20,
        requireLowercase: false,
        requireUppercase: false,
        requireDigit: false,
        requireSymbol: true,
      });
      expect(resolved).toEqual({
        ...DEFAULT_PASSWORD_POLICY,
        minLength: DEFAULT_PASSWORD_POLICY.minLength,
        maxLength: DEFAULT_PASSWORD_POLICY.maxLength,
        requireLowercase: false,
        requireUppercase: false,
        requireDigit: false,
        requireSymbol: true,
      });
    });
  });

  describe('7. Булевы поля', () => {
    it('preserves requireLowercase: false without falling back to default true', () => {
      const resolved = resolvePasswordPolicy({ requireLowercase: false });
      expect(resolved).toEqual({
        ...DEFAULT_PASSWORD_POLICY,
        requireLowercase: false,
      });
    });

    it('preserves requireUppercase: false without falling back to default true', () => {
      const resolved = resolvePasswordPolicy({ requireUppercase: false });
      expect(resolved).toEqual({
        ...DEFAULT_PASSWORD_POLICY,
        requireUppercase: false,
      });
    });

    it('preserves requireDigit: false without falling back to default true', () => {
      const resolved = resolvePasswordPolicy({ requireDigit: false });
      expect(resolved).toEqual({
        ...DEFAULT_PASSWORD_POLICY,
        requireDigit: false,
      });
    });

    it('preserves requireSymbol: true without falling back to default false', () => {
      const resolved = resolvePasswordPolicy({ requireSymbol: true });
      expect(resolved).toEqual({
        ...DEFAULT_PASSWORD_POLICY,
        requireSymbol: true,
      });
    });

    it('preserves all boolean flags explicitly set to false', () => {
      const resolved = resolvePasswordPolicy({
        requireLowercase: false,
        requireUppercase: false,
        requireDigit: false,
        requireSymbol: false,
      });
      expect(resolved).toEqual({
        ...DEFAULT_PASSWORD_POLICY,
        requireLowercase: false,
        requireUppercase: false,
        requireDigit: false,
        requireSymbol: false,
      });
    });

    it('preserves all boolean flags explicitly set to true', () => {
      const resolved = resolvePasswordPolicy({
        requireLowercase: true,
        requireUppercase: true,
        requireDigit: true,
        requireSymbol: true,
      });
      expect(resolved).toEqual({
        ...DEFAULT_PASSWORD_POLICY,
        requireLowercase: true,
        requireUppercase: true,
        requireDigit: true,
        requireSymbol: true,
      });
    });

    it('falls back to defaults for non-boolean values in requireLowercase', () => {
      expect(resolvePasswordPolicy({ requireLowercase: 'true' as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ requireLowercase: 'false' as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ requireLowercase: 0 as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ requireLowercase: 1 as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ requireLowercase: null as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ requireLowercase: {} as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ requireLowercase: [] as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ requireLowercase: NaN as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
    });

    it('falls back to defaults for non-boolean values in requireUppercase', () => {
      expect(resolvePasswordPolicy({ requireUppercase: 'true' as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ requireUppercase: 'false' as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ requireUppercase: 0 as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ requireUppercase: 1 as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ requireUppercase: null as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ requireUppercase: {} as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ requireUppercase: [] as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ requireUppercase: NaN as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
    });

    it('falls back to defaults for non-boolean values in requireDigit', () => {
      expect(resolvePasswordPolicy({ requireDigit: 'true' as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ requireDigit: 'false' as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ requireDigit: 0 as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ requireDigit: 1 as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ requireDigit: null as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ requireDigit: {} as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ requireDigit: [] as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ requireDigit: NaN as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
    });

    it('falls back to defaults for non-boolean values in requireSymbol', () => {
      expect(resolvePasswordPolicy({ requireSymbol: 'true' as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ requireSymbol: 'false' as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ requireSymbol: 0 as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ requireSymbol: 1 as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ requireSymbol: null as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ requireSymbol: {} as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ requireSymbol: [] as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
      expect(resolvePasswordPolicy({ requireSymbol: NaN as unknown as boolean })).toEqual(DEFAULT_PASSWORD_POLICY);
    });
  });
});
