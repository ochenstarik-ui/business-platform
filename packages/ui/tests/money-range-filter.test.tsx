// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { render, fireEvent, cleanup } from '@testing-library/react';
import { changeLanguage } from '@krona/config/i18n';
import {
  FilterBar,
  serializeFilterValues,
  deserializeFilterValues,
  toFilterSpecs,
  countActiveFilters,
  isFilterValueEmpty,
  isMoneyRangeFilter,
  compareMoneyBoundaries,
  compareRangeBoundaries,
  type FilterDef,
  type FilterValues,
  type NumberRangeValue,
  type MoneyRangeValue,
} from '../src/index.js';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Numbers strictly beyond Number.MAX_SAFE_INTEGER (9007199254740991)
// In IEEE-754 double precision:
// Number('9007199254740993') === 9007199254740992 (precision loss!)
// Number('9007199254740995') === 9007199254740996 (precision loss!)
// Number('12345678901234567890') === 12345678901234567000 (precision loss!)
const BEYOND_SAFE_INT_1 = '9007199254740993';
const BEYOND_SAFE_INT_2 = '9007199254740994';
const BEYOND_SAFE_INT_3 = '9007199254740995';
const BEYOND_SAFE_INT_20_DIGITS = '12345678901234567890';
const BEYOND_SAFE_INT_20_DIGITS_PLUS_9 = '12345678901234567899';
const BEYOND_SAFE_INT_NEG_1 = '-9007199254740993';
const BEYOND_SAFE_INT_NEG_2 = '-9007199254740994';
const BEYOND_SAFE_INT_NEG_20_DIGITS = '-12345678901234567890';

type TestFilterFields = 'search' | 'amount' | 'price' | 'quantity' | 'created';

const moneyFilterExplicit: FilterDef<TestFilterFields> = {
  field: 'amount',
  type: 'money-range',
  label: 'Сумма операции',
  minLabel: 'От суммы',
  maxLabel: 'До суммы',
};

const moneyFilterIsMoneyFlag: FilterDef<TestFilterFields> = {
  field: 'price',
  type: 'number-range',
  isMoney: true,
  label: 'Цена товара',
  minLabel: 'От цены',
  maxLabel: 'До цены',
};

const regularNumberFilter: FilterDef<TestFilterFields> = {
  field: 'quantity',
  type: 'number-range',
  label: 'Количество',
  min: 0,
  step: 1,
  minLabel: 'От штук',
  maxLabel: 'До штук',
};

const textFilter: FilterDef<TestFilterFields> = {
  field: 'search',
  type: 'text',
  label: 'Поиск',
};

const testFiltersList: readonly FilterDef<TestFilterFields>[] = [
  textFilter,
  moneyFilterExplicit,
  moneyFilterIsMoneyFlag,
  regularNumberFilter,
];

describe('FND-UI-9: Money Range Filter Precision & Boundary Guards', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  afterEach(async () => {
    cleanup();
    await changeLanguage('ru');
  });

  // =========================================================================
  // 1. Definition and Recognition (isMoneyRangeFilter)
  // =========================================================================
  describe('1. Filter Recognition (isMoneyRangeFilter)', () => {
    it('identifies type: "money-range" as money range filter', () => {
      expect(isMoneyRangeFilter(moneyFilterExplicit)).toBe(true);
    });

    it('identifies type: "number-range" with isMoney: true as money range filter', () => {
      expect(isMoneyRangeFilter(moneyFilterIsMoneyFlag)).toBe(true);
    });

    it('identifies type: "number-range" with money: true as money range filter', () => {
      const def: FilterDef<TestFilterFields> = {
        field: 'amount',
        type: 'number-range',
        money: true,
        label: 'Сумма',
      };
      expect(isMoneyRangeFilter(def)).toBe(true);
    });

    it('identifies standard number-range (isMoney omitted/false) as NOT a money range filter', () => {
      expect(isMoneyRangeFilter(regularNumberFilter)).toBe(false);
      const notMoney: FilterDef<TestFilterFields> = {
        field: 'quantity',
        type: 'number-range',
        isMoney: false,
        label: 'Кол-во',
      };
      expect(isMoneyRangeFilter(notMoney)).toBe(false);
    });

    it('identifies text and select filters as NOT money range filters', () => {
      expect(isMoneyRangeFilter(textFilter)).toBe(false);
      expect(
        isMoneyRangeFilter({
          field: 'search',
          type: 'select',
          label: 'Статус',
          options: [],
        }),
      ).toBe(false);
    });
  });

  // =========================================================================
  // 2. Requirement 6: Round-Trip Beyond MAX_SAFE_INTEGER Without Digit Loss
  // =========================================================================
  describe('2. Requirement 6: Round-Trip Beyond MAX_SAFE_INTEGER Without Digit Loss', () => {
    it('serializes money range bounds beyond MAX_SAFE_INTEGER without digit alteration', () => {
      const values: FilterValues<TestFilterFields> = {
        amount: { min: BEYOND_SAFE_INT_1, max: BEYOND_SAFE_INT_3 },
      };
      const params = serializeFilterValues(values);

      expect(params.get('amount_min')).toBe(BEYOND_SAFE_INT_1);
      expect(params.get('amount_max')).toBe(BEYOND_SAFE_INT_3);

      // Verify that precision wasn't degraded to IEEE-754 float representation
      expect(params.get('amount_min')).not.toBe(String(Number(BEYOND_SAFE_INT_1)));
      expect(params.get('amount_max')).not.toBe(String(Number(BEYOND_SAFE_INT_3)));
    });

    it('serializes 20-digit money boundaries without losing precision', () => {
      const values: FilterValues<TestFilterFields> = {
        amount: { min: BEYOND_SAFE_INT_20_DIGITS, max: BEYOND_SAFE_INT_20_DIGITS_PLUS_9 },
      };
      const params = serializeFilterValues(values);

      expect(params.get('amount_min')).toBe('12345678901234567890');
      expect(params.get('amount_max')).toBe('12345678901234567899');
      // Number('12345678901234567890') would end in 7000
      expect(params.get('amount_min')).not.toBe('12345678901234567000');
    });

    it('serializes negative bounds beyond MIN_SAFE_INTEGER accurately', () => {
      const values: FilterValues<TestFilterFields> = {
        amount: { min: BEYOND_SAFE_INT_NEG_20_DIGITS, max: BEYOND_SAFE_INT_NEG_1 },
      };
      const params = serializeFilterValues(values);

      expect(params.get('amount_min')).toBe(BEYOND_SAFE_INT_NEG_20_DIGITS);
      expect(params.get('amount_max')).toBe(BEYOND_SAFE_INT_NEG_1);
    });

    it('deserializes money range bounds beyond MAX_SAFE_INTEGER preserving exact string digits', () => {
      const qs = `amount_min=${BEYOND_SAFE_INT_1}&amount_max=${BEYOND_SAFE_INT_3}`;
      const restored = deserializeFilterValues(qs, testFiltersList);

      const amountVal = restored.amount as MoneyRangeValue | undefined;
      expect(amountVal).toBeDefined();
      expect(amountVal?.min).toBe(BEYOND_SAFE_INT_1);
      expect(amountVal?.max).toBe(BEYOND_SAFE_INT_3);
      expect(typeof amountVal?.min).toBe('string');
      expect(typeof amountVal?.max).toBe('string');

      // Crucial: not converted to float
      expect(amountVal?.min).not.toBe('9007199254740992');
      expect(amountVal?.max).not.toBe('9007199254740996');
    });

    it('deserializes 20-digit money boundaries as exact strings', () => {
      const qs = `amount_min=${BEYOND_SAFE_INT_20_DIGITS}&amount_max=${BEYOND_SAFE_INT_20_DIGITS_PLUS_9}`;
      const restored = deserializeFilterValues(qs, testFiltersList);

      const amountVal = restored.amount as MoneyRangeValue | undefined;
      expect(amountVal?.min).toBe('12345678901234567890');
      expect(amountVal?.max).toBe('12345678901234567899');
    });

    it('performs full round-trip (serialize -> deserialize) with zero digit changes', () => {
      const initialValues: FilterValues<TestFilterFields> = {
        amount: { min: BEYOND_SAFE_INT_1, max: BEYOND_SAFE_INT_3 },
        price: { min: BEYOND_SAFE_INT_20_DIGITS, max: undefined },
      };

      const params = serializeFilterValues(initialValues);
      const restored = deserializeFilterValues(params.toString(), testFiltersList);

      expect(restored.amount).toEqual({
        min: BEYOND_SAFE_INT_1,
        max: BEYOND_SAFE_INT_3,
      });
      expect(restored.price).toEqual({
        min: BEYOND_SAFE_INT_20_DIGITS,
      });
    });

    it('converts money range values to FilterSpecs with minor unit strings (never Number)', () => {
      const values: FilterValues<TestFilterFields> = {
        amount: { min: BEYOND_SAFE_INT_1, max: BEYOND_SAFE_INT_3 },
      };

      const specs = toFilterSpecs(values, testFiltersList);

      expect(specs).toEqual([
        { field: 'amount', op: 'gte', value: BEYOND_SAFE_INT_1 },
        { field: 'amount', op: 'lte', value: BEYOND_SAFE_INT_3 },
      ]);
      expect(typeof specs[0]?.value).toBe('string');
      expect(typeof specs[1]?.value).toBe('string');
      expect(specs[0]?.value).not.toBe(9007199254740992);
      expect(specs[1]?.value).not.toBe(9007199254740996);
    });
  });

  // =========================================================================
  // 3. Requirement 7: Adjacent Boundaries Differing by 1 Beyond Safe Int
  // =========================================================================
  describe('3. Requirement 7: Adjacent Boundaries Differing by 1 Remain Distinct', () => {
    it('compares adjacent numbers beyond MAX_SAFE_INTEGER distinctly (compareMoneyBoundaries)', () => {
      const v1 = '9007199254740992'; // 2^53
      const v2 = BEYOND_SAFE_INT_1; // 2^53 + 1 (9007199254740993)
      const v3 = BEYOND_SAFE_INT_2; // 2^53 + 2 (9007199254740994)
      const v4 = BEYOND_SAFE_INT_3; // 2^53 + 3 (9007199254740995)

      // In JavaScript float: Number(v1) === Number(v2) is TRUE (both 9007199254740992)
      // compareMoneyBoundaries MUST compare using BigInt / string logic and return non-zero
      expect(compareMoneyBoundaries(v1, v2)).toBeLessThan(0);
      expect(compareMoneyBoundaries(v2, v1)).toBeGreaterThan(0);
      expect(compareMoneyBoundaries(v2, v3)).toBeLessThan(0);
      expect(compareMoneyBoundaries(v3, v2)).toBeGreaterThan(0);
      expect(compareMoneyBoundaries(v3, v4)).toBeLessThan(0);
      expect(compareMoneyBoundaries(v4, v3)).toBeGreaterThan(0);
      expect(compareMoneyBoundaries(v2, v2)).toBe(0);
    });

    it('compares adjacent 20-digit boundaries distinctly', () => {
      const a = '12345678901234567890';
      const b = '12345678901234567891';

      expect(compareMoneyBoundaries(a, b)).toBeLessThan(0);
      expect(compareMoneyBoundaries(b, a)).toBeGreaterThan(0);
      expect(compareMoneyBoundaries(a, a)).toBe(0);
    });

    it('compares negative adjacent numbers beyond safe integer distinctly', () => {
      const neg1 = BEYOND_SAFE_INT_NEG_1; // -9007199254740993
      const neg2 = BEYOND_SAFE_INT_NEG_2; // -9007199254740994

      // neg2 < neg1 (-9007199254740994 < -9007199254740993)
      expect(compareMoneyBoundaries(neg2, neg1)).toBeLessThan(0);
      expect(compareMoneyBoundaries(neg1, neg2)).toBeGreaterThan(0);
    });

    it('compareRangeBoundaries respects isMoney flag and compares large values correctly', () => {
      const v1 = '9007199254740992';
      const v2 = '9007199254740993';

      // Money comparison: v1 < v2
      expect(compareRangeBoundaries(v1, v2, true)).toBeLessThan(0);
      expect(compareRangeBoundaries(v2, v1, true)).toBeGreaterThan(0);
      expect(compareRangeBoundaries(v1, v1, true)).toBe(0);
    });

    it('keeps adjacent boundaries distinct through serialization and deserialization', () => {
      const v1 = '9007199254740992';
      const v2 = '9007199254740993';

      const params = serializeFilterValues({ amount: { min: v1, max: v2 } });
      expect(params.get('amount_min')).not.toBe(params.get('amount_max'));

      const restored = deserializeFilterValues(params.toString(), testFiltersList);
      const amountVal = restored.amount as MoneyRangeValue;
      expect(amountVal.min).not.toBe(amountVal.max);
      expect(amountVal.min).toBe(v1);
      expect(amountVal.max).toBe(v2);

      const specs = toFilterSpecs(restored, testFiltersList);
      expect(specs[0]?.value).not.toBe(specs[1]?.value);
      expect(specs[0]?.value).toBe(v1);
      expect(specs[1]?.value).toBe(v2);
    });
  });

  // =========================================================================
  // 4. Requirement 8: Invalid Boundaries Discarded, Never Converted to 0
  // =========================================================================
  describe('4. Requirement 8: Corrupted Boundaries Discarded, Never Converted to Zero', () => {
    const invalidBoundarySamples = [
      { label: 'floating point with dot', val: '123.45' },
      { label: 'zero float with dot', val: '0.0' },
      { label: 'negative float with dot', val: '-12.34' },
      { label: 'dot only', val: '.' },
      { label: 'dot with number', val: '.5' },
      { label: 'number ending with dot', val: '100.' },
      { label: 'comma float', val: '123,45' },
      { label: 'letters with numbers', val: '123abc' },
      { label: 'letters only', val: 'foo' },
      { label: 'currency code suffix', val: '100RUB' },
      { label: 'space inside', val: '12 345' },
      { label: 'single space inside', val: '1 00' },
      { label: 'leading space', val: ' 100' },
      { label: 'trailing space', val: '100 ' },
      { label: 'two minus signs', val: '--100' },
      { label: 'minus sign inside', val: '10-0' },
      { label: 'three minus signs', val: '---5' },
      { label: 'scientific notation', val: '1e10' },
      { label: 'NaN literal', val: 'NaN' },
      { label: 'Infinity literal', val: 'Infinity' },
      { label: 'lone minus sign', val: '-' },
      { label: 'lone plus sign', val: '+' },
      { label: 'empty string', val: '' },
    ];

    it.each(invalidBoundarySamples)(
      'discards invalid min boundary "$val" ($label) without converting to 0 or "0"',
      ({ val }) => {
        const qs = `amount_min=${encodeURIComponent(val)}&amount_max=5000`;
        const restored = deserializeFilterValues(qs, testFiltersList);
        const amountVal = restored.amount as MoneyRangeValue | undefined;

        // Min must be discarded (undefined), and NOT converted to 0, '0', or '123.45'
        expect(amountVal?.min).toBeUndefined();
        expect(amountVal?.min).not.toBe(0);
        expect(amountVal?.min).not.toBe('0');
        expect(amountVal?.max).toBe('5000');
      },
    );

    it.each(invalidBoundarySamples)(
      'discards invalid max boundary "$val" ($label) without converting to 0 or "0"',
      ({ val }) => {
        const qs = `amount_min=1000&amount_max=${encodeURIComponent(val)}`;
        const restored = deserializeFilterValues(qs, testFiltersList);
        const amountVal = restored.amount as MoneyRangeValue | undefined;

        expect(amountVal?.max).toBeUndefined();
        expect(amountVal?.max).not.toBe(0);
        expect(amountVal?.max).not.toBe('0');
        expect(amountVal?.min).toBe('1000');
      },
    );

    it('treats filter as empty when both bounds are invalid', () => {
      const qs = 'amount_min=corrupted&amount_max=123.45';
      const restored = deserializeFilterValues(qs, testFiltersList);

      // Either amount is undefined or both its fields are undefined
      const amountVal = restored.amount as MoneyRangeValue | undefined;
      if (amountVal !== undefined) {
        expect(amountVal.min).toBeUndefined();
        expect(amountVal.max).toBeUndefined();
      }
      expect(countActiveFilters(restored, testFiltersList)).toBe(0);
      expect(toFilterSpecs(restored, testFiltersList)).toEqual([]);
    });

    it('allows valid zero boundary "0" and "-0" as a real boundary (distinct from discarded)', () => {
      const qs = 'amount_min=0&amount_max=500';
      const restored = deserializeFilterValues(qs, testFiltersList);
      const amountVal = restored.amount as MoneyRangeValue | undefined;

      expect(amountVal?.min).toBe('0');
      expect(amountVal?.max).toBe('500');
      expect(countActiveFilters(restored, testFiltersList)).toBe(1);
    });
  });

  // =========================================================================
  // 5. Requirement 4: FilterBar Input Type for Money Range is Text, Not Number
  // =========================================================================
  describe('5. Requirement 4: FilterBar Input Type for Money Range (text vs number)', () => {
    it('renders text inputs (not type="number") for money range filter to avoid browser rounding', () => {
      const html = renderToStaticMarkup(
        React.createElement(FilterBar<TestFilterFields>, {
          filters: testFiltersList,
          values: {
            amount: { min: BEYOND_SAFE_INT_1, max: BEYOND_SAFE_INT_3 },
            quantity: { min: 5, max: 25 },
          },
        }),
      );

      // 1. Inputs for amount must retain exact value without rounding
      expect(html).toContain(BEYOND_SAFE_INT_1);
      expect(html).toContain(BEYOND_SAFE_INT_3);
      expect(html).not.toContain('9007199254740992');
      expect(html).not.toContain('9007199254740996');

      // 2. Regular number filter still uses type="number"
      expect(html).toContain('Количество');
      expect(html).toContain('type="number"');

      // 3. For money filter, extract input tags associated with money filter
      // Money filter inputs MUST NOT be type="number"
      const inputTags = [...html.matchAll(/<input\b[^>]*>/g)].map((m) => m[0]);
      expect(inputTags.length).toBeGreaterThan(0);

      // Find inputs containing the beyond safe int values
      const minMoneyInput = inputTags.find((tag) => tag.includes(BEYOND_SAFE_INT_1));
      const maxMoneyInput = inputTags.find((tag) => tag.includes(BEYOND_SAFE_INT_3));

      expect(minMoneyInput).toBeDefined();
      expect(maxMoneyInput).toBeDefined();

      // Must be text input, NOT number input
      expect(minMoneyInput).not.toContain('type="number"');
      expect(maxMoneyInput).not.toContain('type="number"');
      expect(minMoneyInput).toMatch(/type="text"/);
      expect(maxMoneyInput).toMatch(/type="text"/);
    });

    it('renders text inputs for number-range filter with isMoney: true', () => {
      const html = renderToStaticMarkup(
        React.createElement(FilterBar<TestFilterFields>, {
          filters: [moneyFilterIsMoneyFlag],
          values: {
            price: { min: BEYOND_SAFE_INT_20_DIGITS },
          },
        }),
      );

      expect(html).toContain('12345678901234567890');
      const inputTags = [...html.matchAll(/<input\b[^>]*>/g)].map((m) => m[0]);
      const priceInput = inputTags.find((tag) => tag.includes('12345678901234567890'));
      expect(priceInput).toBeDefined();
      expect(priceInput).not.toContain('type="number"');
      expect(priceInput).toMatch(/type="text"/);
    });

    it('simulates user input into min boundary field and emits exact beyond-safe-integer string', () => {
      let captured: FilterValues<TestFilterFields> = {};
      const handleChange = vi.fn((newVals: FilterValues<TestFilterFields>) => {
        captured = newVals;
      });

      const { container } = render(
        React.createElement(FilterBar<TestFilterFields>, {
          filters: [moneyFilterExplicit],
          values: {},
          onChange: handleChange,
        }),
      );

      const minInput = container.querySelector('input') as HTMLInputElement;
      expect(minInput).not.toBeNull();

      fireEvent.change(minInput, { target: { value: BEYOND_SAFE_INT_1 } });

      expect(handleChange).toHaveBeenCalledTimes(1);
      const amountVal = captured.amount as MoneyRangeValue | undefined;
      expect(amountVal?.min).toBe(BEYOND_SAFE_INT_1);
      expect(amountVal?.min).not.toBe('9007199254740992');
      expect(amountVal?.min).not.toBe(Number(BEYOND_SAFE_INT_1));
      expect(typeof amountVal?.min).toBe('string');
    });

    it('simulates user input into max boundary field and emits exact beyond-safe-integer string', () => {
      let captured: FilterValues<TestFilterFields> = {};
      const handleChange = vi.fn((newVals: FilterValues<TestFilterFields>) => {
        captured = newVals;
      });

      const { container } = render(
        React.createElement(FilterBar<TestFilterFields>, {
          filters: [moneyFilterExplicit],
          values: {},
          onChange: handleChange,
        }),
      );

      const inputs = container.querySelectorAll('input');
      expect(inputs.length).toBeGreaterThanOrEqual(2);
      const maxInput = inputs[1] as HTMLInputElement;

      fireEvent.change(maxInput, { target: { value: BEYOND_SAFE_INT_3 } });

      expect(handleChange).toHaveBeenCalledTimes(1);
      const amountVal = captured.amount as MoneyRangeValue | undefined;
      expect(amountVal?.max).toBe(BEYOND_SAFE_INT_3);
      expect(amountVal?.max).not.toBe('9007199254740996');
      expect(amountVal?.max).not.toBe(Number(BEYOND_SAFE_INT_3));
      expect(typeof amountVal?.max).toBe('string');
    });

    it('simulates sequential user input into both min and max boundary fields preserving exact values', () => {
      let currentValues: FilterValues<TestFilterFields> = {};
      const handleChange = vi.fn((newVals: FilterValues<TestFilterFields>) => {
        currentValues = newVals;
      });

      const { container, rerender } = render(
        React.createElement(FilterBar<TestFilterFields>, {
          filters: [moneyFilterExplicit],
          values: currentValues,
          onChange: handleChange,
        }),
      );

      const inputs = container.querySelectorAll('input');
      const minInput = inputs[0] as HTMLInputElement;
      const maxInput = inputs[1] as HTMLInputElement;

      fireEvent.change(minInput, { target: { value: BEYOND_SAFE_INT_1 } });
      expect((currentValues.amount as MoneyRangeValue)?.min).toBe(BEYOND_SAFE_INT_1);

      rerender(
        React.createElement(FilterBar<TestFilterFields>, {
          filters: [moneyFilterExplicit],
          values: currentValues,
          onChange: handleChange,
        }),
      );

      fireEvent.change(maxInput, { target: { value: BEYOND_SAFE_INT_3 } });
      expect((currentValues.amount as MoneyRangeValue)?.min).toBe(BEYOND_SAFE_INT_1);
      expect((currentValues.amount as MoneyRangeValue)?.max).toBe(BEYOND_SAFE_INT_3);
      expect((currentValues.amount as MoneyRangeValue)?.min).not.toBe('9007199254740992');
      expect((currentValues.amount as MoneyRangeValue)?.max).not.toBe('9007199254740996');
    });

    it('simulates user input into number-range filter with isMoney: true and preserves 20-digit string', () => {
      let captured: FilterValues<TestFilterFields> = {};
      const handleChange = vi.fn((newVals: FilterValues<TestFilterFields>) => {
        captured = newVals;
      });

      const { container } = render(
        React.createElement(FilterBar<TestFilterFields>, {
          filters: [moneyFilterIsMoneyFlag],
          values: {},
          onChange: handleChange,
        }),
      );

      const minInput = container.querySelector('input') as HTMLInputElement;
      fireEvent.change(minInput, { target: { value: BEYOND_SAFE_INT_20_DIGITS } });

      const priceVal = captured.price as MoneyRangeValue | undefined;
      expect(priceVal?.min).toBe('12345678901234567890');
      expect(priceVal?.min).not.toBe('12345678901234567000');
      expect(typeof priceVal?.min).toBe('string');
    });

    it('simulates user input with negative money boundary and preserves negative large integer string', () => {
      let captured: FilterValues<TestFilterFields> = {};
      const handleChange = vi.fn((newVals: FilterValues<TestFilterFields>) => {
        captured = newVals;
      });

      const { container } = render(
        React.createElement(FilterBar<TestFilterFields>, {
          filters: [moneyFilterExplicit],
          values: {},
          onChange: handleChange,
        }),
      );

      const minInput = container.querySelector('input') as HTMLInputElement;
      fireEvent.change(minInput, { target: { value: BEYOND_SAFE_INT_NEG_1 } });

      const amountVal = captured.amount as MoneyRangeValue | undefined;
      expect(amountVal?.min).toBe('-9007199254740993');
      expect(amountVal?.min).not.toBe('-9007199254740992');
      expect(typeof amountVal?.min).toBe('string');
    });

    it('simulates user input of "0" and preserves "0" as a valid boundary string', () => {
      let captured: FilterValues<TestFilterFields> = {};
      const handleChange = vi.fn((newVals: FilterValues<TestFilterFields>) => {
        captured = newVals;
      });

      const { container } = render(
        React.createElement(FilterBar<TestFilterFields>, {
          filters: [moneyFilterExplicit],
          values: {},
          onChange: handleChange,
        }),
      );

      const minInput = container.querySelector('input') as HTMLInputElement;
      fireEvent.change(minInput, { target: { value: '0' } });

      const amountVal = captured.amount as MoneyRangeValue | undefined;
      expect(amountVal?.min).toBe('0');
      expect(typeof amountVal?.min).toBe('string');
    });

    it('simulates clearing input with empty string and resets boundary to undefined', () => {
      let captured: FilterValues<TestFilterFields> = {
        amount: { min: '1000' },
      };
      const handleChange = vi.fn((newVals: FilterValues<TestFilterFields>) => {
        captured = newVals;
      });

      const { container } = render(
        React.createElement(FilterBar<TestFilterFields>, {
          filters: [moneyFilterExplicit],
          values: captured,
          onChange: handleChange,
        }),
      );

      const minInput = container.querySelector('input') as HTMLInputElement;
      fireEvent.change(minInput, { target: { value: '' } });

      const amountVal = captured.amount as MoneyRangeValue | undefined;
      expect(amountVal?.min).toBeUndefined();
    });

    it('simulates typing invalid non-integer string (decimals, text) and discards invalid value (undefined)', () => {
      let captured: FilterValues<TestFilterFields> = {};
      const handleChange = vi.fn((newVals: FilterValues<TestFilterFields>) => {
        captured = newVals;
      });

      const { container } = render(
        React.createElement(FilterBar<TestFilterFields>, {
          filters: [moneyFilterExplicit],
          values: {},
          onChange: handleChange,
        }),
      );

      const minInput = container.querySelector('input') as HTMLInputElement;

      fireEvent.change(minInput, { target: { value: '123.45' } });
      expect((captured.amount as MoneyRangeValue | undefined)?.min).toBeUndefined();

      fireEvent.change(minInput, { target: { value: 'abc' } });
      expect((captured.amount as MoneyRangeValue | undefined)?.min).toBeUndefined();
    });

    it('simulates user input in mobile drawer and emits exact beyond-safe-integer string without numeric coercion', () => {
      let captured: FilterValues<TestFilterFields> = {};
      const handleChange = vi.fn((newVals: FilterValues<TestFilterFields>) => {
        captured = newVals;
      });

      const { container } = render(
        React.createElement(FilterBar<TestFilterFields>, {
          filters: [moneyFilterExplicit],
          values: {},
          onChange: handleChange,
          isMobile: true,
          mobileDrawerOpen: true,
        }),
      );

      const drawerInputs = container.querySelectorAll('.krona-filter-bar-controls--drawer input');
      expect(drawerInputs.length).toBeGreaterThanOrEqual(2);
      const minDrawerInput = drawerInputs[0] as HTMLInputElement;

      fireEvent.change(minDrawerInput, { target: { value: BEYOND_SAFE_INT_1 } });

      expect(handleChange).toHaveBeenCalledTimes(1);
      const amountVal = captured.amount as MoneyRangeValue | undefined;
      expect(amountVal?.min).toBe(BEYOND_SAFE_INT_1);
      expect(amountVal?.min).not.toBe('9007199254740992');
      expect(amountVal?.min).not.toBe(Number(BEYOND_SAFE_INT_1));
      expect(typeof amountVal?.min).toBe('string');
    });
  });

  // =========================================================================
  // 6. Requirement 9: Non-Money Number Range Continues to Work as Before
  // =========================================================================
  describe('6. Requirement 9: Non-Money Number Range Invariance', () => {
    it('serializes standard number range as numbers/strings without regression', () => {
      const values: FilterValues<TestFilterFields> = {
        quantity: { min: 10, max: 100 },
      };
      const params = serializeFilterValues(values);

      expect(params.get('quantity_min')).toBe('10');
      expect(params.get('quantity_max')).toBe('100');
    });

    it('deserializes standard number range into numbers (typeof number)', () => {
      const qs = 'quantity_min=10&quantity_max=100';
      const restored = deserializeFilterValues(qs, testFiltersList);

      const qty = restored.quantity as NumberRangeValue | undefined;
      expect(qty).toBeDefined();
      expect(qty?.min).toBe(10);
      expect(qty?.max).toBe(100);
      expect(typeof qty?.min).toBe('number');
      expect(typeof qty?.max).toBe('number');
    });

    it('toFilterSpecs produces number values for standard number range', () => {
      const values: FilterValues<TestFilterFields> = {
        quantity: { min: 10, max: 100 },
      };
      const specs = toFilterSpecs(values, testFiltersList);

      expect(specs).toEqual([
        { field: 'quantity', op: 'gte', value: 10 },
        { field: 'quantity', op: 'lte', value: 100 },
      ]);
      expect(typeof specs[0]?.value).toBe('number');
    });

    it('compareRangeBoundaries compares standard numbers normally', () => {
      expect(compareRangeBoundaries(10, 100, false)).toBeLessThan(0);
      expect(compareRangeBoundaries(100, 10, false)).toBeGreaterThan(0);
      expect(compareRangeBoundaries(50, 50, false)).toBe(0);
    });
  });

  // =========================================================================
  // 7. isFilterValueEmpty and countActiveFilters for Money Range
  // =========================================================================
  describe('7. Empty Predicate & Count for Money Range Values', () => {
    it('treats empty or undefined bounds as empty filter value', () => {
      expect(isFilterValueEmpty({ min: undefined, max: undefined } as MoneyRangeValue)).toBe(true);
      expect(isFilterValueEmpty({ min: '', max: '' } as MoneyRangeValue)).toBe(true);
      expect(isFilterValueEmpty({ min: undefined, max: '' } as MoneyRangeValue)).toBe(true);
      expect(isFilterValueEmpty({ min: '', max: undefined } as MoneyRangeValue)).toBe(true);
    });

    it('treats "0" as a valid non-empty boundary', () => {
      expect(isFilterValueEmpty({ min: '0' } as MoneyRangeValue)).toBe(false);
      expect(isFilterValueEmpty({ max: '0' } as MoneyRangeValue)).toBe(false);
      expect(isFilterValueEmpty({ min: '0', max: '0' } as MoneyRangeValue)).toBe(false);
      expect(isFilterValueEmpty({ min: '0', max: '100' } as MoneyRangeValue)).toBe(false);
    });

    it('treats large beyond-safe-integer bounds as non-empty', () => {
      expect(isFilterValueEmpty({ min: BEYOND_SAFE_INT_1 } as MoneyRangeValue)).toBe(false);
      expect(isFilterValueEmpty({ max: BEYOND_SAFE_INT_3 } as MoneyRangeValue)).toBe(false);
    });

    it('counts active filters correctly with money ranges', () => {
      const vEmpty: FilterValues<TestFilterFields> = {
        amount: { min: undefined, max: undefined },
      };
      expect(countActiveFilters(vEmpty, testFiltersList)).toBe(0);

      const vActive: FilterValues<TestFilterFields> = {
        amount: { min: '0' },
      };
      expect(countActiveFilters(vActive, testFiltersList)).toBe(1);

      const vBoth: FilterValues<TestFilterFields> = {
        amount: { min: BEYOND_SAFE_INT_1, max: BEYOND_SAFE_INT_3 },
        quantity: { min: 10 },
      };
      expect(countActiveFilters(vBoth, testFiltersList)).toBe(2);
    });
  });

  // =========================================================================
  // 8. Acceptance Criteria Mutations Verification
  // =========================================================================
  describe('8. Acceptance Criteria Mutations Verification', () => {
    it('MUTATION 1: fails if money boundary is coerced to Number on input', () => {
      // Under Number coercion, '9007199254740993' becomes 9007199254740992
      const corruptedMin = String(Number(BEYOND_SAFE_INT_1));
      const corruptedMax = String(Number(BEYOND_SAFE_INT_3));
      expect(corruptedMin).toBe('9007199254740992');
      expect(BEYOND_SAFE_INT_1).not.toBe(corruptedMin);
      expect(corruptedMax).toBe('9007199254740996');
      expect(BEYOND_SAFE_INT_3).not.toBe(corruptedMax);

      let captured: FilterValues<TestFilterFields> = {};
      const handleChange = vi.fn((newVals: FilterValues<TestFilterFields>) => {
        captured = newVals;
      });

      const { container } = render(
        React.createElement(FilterBar<TestFilterFields>, {
          filters: [moneyFilterExplicit],
          values: {},
          onChange: handleChange,
        }),
      );

      const inputs = container.querySelectorAll('input');
      expect(inputs.length).toBeGreaterThanOrEqual(2);
      const minInput = inputs[0] as HTMLInputElement;
      const maxInput = inputs[1] as HTMLInputElement;

      // 1. Simulate real user typing beyond-safe-integer into min boundary
      fireEvent.change(minInput, { target: { value: BEYOND_SAFE_INT_1 } });

      expect(handleChange).toHaveBeenCalled();
      const emittedMin = (captured.amount as MoneyRangeValue | undefined)?.min;
      expect(emittedMin).toBe(BEYOND_SAFE_INT_1);
      expect(emittedMin).not.toBe(corruptedMin);
      expect(emittedMin).not.toBe(Number(corruptedMin));
      expect(typeof emittedMin).toBe('string');

      // 2. Simulate real user typing beyond-safe-integer into max boundary
      fireEvent.change(maxInput, { target: { value: BEYOND_SAFE_INT_3 } });
      const emittedMax = (captured.amount as MoneyRangeValue | undefined)?.max;
      expect(emittedMax).toBe(BEYOND_SAFE_INT_3);
      expect(emittedMax).not.toBe(corruptedMax);
      expect(emittedMax).not.toBe(Number(corruptedMax));
      expect(typeof emittedMax).toBe('string');
    });

    it('MUTATION 1 (mobile): fails if money boundary in mobile drawer is coerced to Number on input', () => {
      let captured: FilterValues<TestFilterFields> = {};
      const handleChange = vi.fn((newVals: FilterValues<TestFilterFields>) => {
        captured = newVals;
      });

      const { container } = render(
        React.createElement(FilterBar<TestFilterFields>, {
          filters: [moneyFilterExplicit],
          values: {},
          onChange: handleChange,
          isMobile: true,
          mobileDrawerOpen: true,
        }),
      );

      const drawerInputs = container.querySelectorAll('.krona-filter-bar-controls--drawer input');
      expect(drawerInputs.length).toBeGreaterThanOrEqual(1);
      const minInput = drawerInputs[0] as HTMLInputElement;

      fireEvent.change(minInput, { target: { value: BEYOND_SAFE_INT_1 } });

      expect(handleChange).toHaveBeenCalled();
      const emittedMin = (captured.amount as MoneyRangeValue | undefined)?.min;
      expect(emittedMin).toBe(BEYOND_SAFE_INT_1);
      expect(emittedMin).not.toBe('9007199254740992');
      expect(typeof emittedMin).toBe('string');
    });

    it('MUTATION 2: fails if money boundary is coerced to Number during URL deserialization', () => {
      const qs = `amount_min=${BEYOND_SAFE_INT_1}`;
      const restored = deserializeFilterValues(qs, testFiltersList);
      const amountVal = restored.amount as MoneyRangeValue;

      // If parser used Number(str), amountVal.min would be 9007199254740992 or '9007199254740992'
      expect(amountVal.min).toBe(BEYOND_SAFE_INT_1);
      expect(amountVal.min).not.toBe('9007199254740992');
      expect(amountVal.min).not.toBe(9007199254740992);
    });

    it('MUTATION 3: fails if money boundary is coerced to Number during URL serialization', () => {
      const values: FilterValues<TestFilterFields> = {
        amount: { min: BEYOND_SAFE_INT_1 },
      };
      const params = serializeFilterValues(values);

      // If serializer did Number(val), param would be '9007199254740992'
      expect(params.get('amount_min')).toBe(BEYOND_SAFE_INT_1);
      expect(params.get('amount_min')).not.toBe('9007199254740992');
    });

    it('MUTATION 4: fails if corrupted money boundary turns into zero instead of being discarded', () => {
      const corruptedParams = ['amount_min=bad.value', 'amount_min=123abc', 'amount_min=12%20345'];
      for (const p of corruptedParams) {
        const restored = deserializeFilterValues(p, testFiltersList);
        const amountVal = restored.amount as MoneyRangeValue | undefined;

        // If corrupted value fell back to 0 or '0'
        expect(amountVal?.min).toBeUndefined();
        expect(amountVal?.min).not.toBe(0);
        expect(amountVal?.min).not.toBe('0');
      }
    });

    it('MUTATION 5: fails if boundary comparison uses float math instead of BigInt/string', () => {
      const a = '9007199254740993';
      const b = '9007199254740992';

      // Float comparison: Number(a) - Number(b) === 0
      const floatDiff = Number(a) - Number(b);
      expect(floatDiff).toBe(0); // Proves float comparison is broken

      // Real implementation MUST NOT return 0
      expect(compareMoneyBoundaries(a, b)).toBeGreaterThan(0);
      expect(compareMoneyBoundaries(b, a)).toBeLessThan(0);
      expect(compareRangeBoundaries(a, b, true)).toBeGreaterThan(0);
    });
  });

  // =========================================================================
  // 9. Architectural Invariants in Filter Source Code
  // =========================================================================
  describe('9. Architectural Invariants in Filter Source Code', () => {
    it('ensures localeCompare is strictly absent in filter source files', () => {
      const filterFiles = [
        '../src/filter/serialization.ts',
        '../src/filter/types.ts',
        '../src/components/FilterBar.tsx',
      ];

      for (const relPath of filterFiles) {
        const fullPath = resolve(__dirname, relPath);
        const content = readFileSync(fullPath, 'utf8');
        const stripped = content.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
        expect(
          stripped,
          `File ${relPath} must not use localeCompare`,
        ).not.toContain('localeCompare');
      }
    });

    it('ensures no toFixed or parseFloat is called on money filter path', () => {
      const serPath = resolve(__dirname, '../src/filter/serialization.ts');
      const content = readFileSync(serPath, 'utf8');
      const stripped = content.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');

      expect(stripped).not.toContain('.toFixed');
      expect(stripped).not.toContain('parseFloat');
    });
  });
});
