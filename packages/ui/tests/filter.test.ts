import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { changeLanguage } from '@krona/config/i18n';
import {
  FilterBar,
  serializeFilterValues,
  deserializeFilterValues,
  toFilterSpecs,
  countActiveFilters,
  isFilterValueEmpty,
  type FilterDef,
  type FilterValues,
  type DateRangeValue,
  type NumberRangeValue,
} from '../src/index.js';

type ContactFilterFields = 'search' | 'status' | 'role' | 'created' | 'revenue';

const testFilters: readonly FilterDef<ContactFilterFields>[] = [
  {
    field: 'search',
    type: 'text',
    label: 'Поиск по имени или email',
    placeholder: 'Введите запрос...',
  },
  {
    field: 'status',
    type: 'select',
    label: 'Статус контакта',
    options: [
      { value: 'lead', label: 'Лид' },
      { value: 'customer', label: 'Клиент' },
      { value: 'archived', label: 'В архиве' },
    ],
  },
  {
    field: 'role',
    type: 'select',
    label: 'Роли',
    multiple: true,
    options: [
      { value: 'admin', label: 'Администратор' },
      { value: 'buyer', label: 'Покупатель' },
    ],
  },
  {
    field: 'created',
    type: 'date-range',
    label: 'Дата создания',
    fromLabel: 'С даты',
    toLabel: 'По дату',
  },
  {
    field: 'revenue',
    type: 'number-range',
    label: 'Выручка',
    min: 0,
    step: 100,
  },
];

describe('KRONA-DEV-26 FilterBar with Serializable State & A11y Announcements (W-26)', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  afterEach(async () => {
    await changeLanguage('ru');
  });

  // =========================================================================
  // 1. Data-Driven Filter Definitions
  // =========================================================================
  describe('Data-Driven Controls Rendering', () => {
    it('renders all filter controls according to their definition', () => {
      const html = renderToStaticMarkup(
        React.createElement(FilterBar<ContactFilterFields>, {
          filters: testFilters,
          values: {},
        }),
      );

      // Search region
      expect(html).toContain('role="search"');
      expect(html).toContain('Панель поиска и фильтрации');

      // Text filter
      expect(html).toContain('Поиск по имени или email');
      expect(html).toContain('Введите запрос...');

      // Select filters
      expect(html).toContain('Статус контакта');
      expect(html).toContain('Лид');
      expect(html).toContain('Клиент');

      // Date range filter
      expect(html).toContain('Дата создания');
      expect(html).toContain('С даты');
      expect(html).toContain('По дату');
      expect(html).toContain('type="date"');

      // Number range filter
      expect(html).toContain('Выручка');
      expect(html).toContain('type="number"');
    });
  });

  // =========================================================================
  // 2. Serializable State (URLSearchParams & Core FilterSpecs)
  // =========================================================================
  describe('Serializable Filter State & URL Round-Trip', () => {
    it('serializes filter values into clean URL query parameters', () => {
      const values: FilterValues<ContactFilterFields> = {
        search: 'acme corp',
        status: 'customer',
        role: ['admin', 'buyer'],
        created: { from: '2026-01-01', to: '2026-09-01' },
        revenue: { min: 500, max: 20000 },
      };

      const params = serializeFilterValues(values);

      expect(params.get('search')).toBe('acme corp');
      expect(params.get('status')).toBe('customer');
      expect(params.get('role')).toBe('admin,buyer');
      expect(params.get('created_from')).toBe('2026-01-01');
      expect(params.get('created_to')).toBe('2026-09-01');
      expect(params.get('revenue_min')).toBe('500');
      expect(params.get('revenue_max')).toBe('20000');
    });

    it('deserializes URL query parameters back into identical FilterValues object', () => {
      const queryString =
        'search=acme+corp&status=customer&role=admin%2Cbuyer&created_from=2026-01-01&created_to=2026-09-01&revenue_min=500&revenue_max=20000';

      const restored = deserializeFilterValues(queryString, testFilters);

      expect(restored.search).toBe('acme corp');
      expect(restored.status).toBe('customer');
      expect(restored.role).toEqual(['admin', 'buyer']);
      expect(restored.created).toEqual({ from: '2026-01-01', to: '2026-09-01' });
      expect(restored.revenue).toEqual({ min: 500, max: 20000 });
    });

    it('converts serializable FilterValues into @krona/core FilterSpec array', () => {
      const values: FilterValues<ContactFilterFields> = {
        search: 'acme',
        status: 'customer',
        role: ['admin'],
        created: { from: '2026-01-01', to: '2026-09-01' },
        revenue: { min: 1000 },
      };

      const specs = toFilterSpecs(values, testFilters);

      expect(specs).toEqual([
        { field: 'search', op: 'contains', value: 'acme' },
        { field: 'status', op: 'eq', value: 'customer' },
        { field: 'role', op: 'in', value: ['admin'] },
        { field: 'created', op: 'gte', value: '2026-01-01' },
        { field: 'created', op: 'lte', value: '2026-09-01' },
        { field: 'revenue', op: 'gte', value: 1000 },
      ]);
    });
  });

  // =========================================================================
  // 3. Active Chips & Active Count
  // =========================================================================
  describe('Active Filters: Count, Chips, and Clear All', () => {
    it('computes active count accurately ignoring empty values', () => {
      const values: FilterValues<ContactFilterFields> = {
        search: 'acme',
        status: '',
        role: [],
        created: { from: undefined, to: undefined },
        revenue: { min: 100 },
      };

      const count = countActiveFilters(values, testFilters);
      expect(count).toBe(2);
    });

    it('renders active filter chips and clear all button', () => {
      const values: FilterValues<ContactFilterFields> = {
        search: 'alice',
        status: 'customer',
      };

      const html = renderToStaticMarkup(
        React.createElement(FilterBar<ContactFilterFields>, {
          filters: testFilters,
          values,
          showActiveChips: true,
          showClearAll: true,
        }),
      );

      expect(html).toContain('krona-filter-chips');
      expect(html).toContain('krona-filter-chip');
      expect(html).toContain('&quot;alice&quot;');
      expect(html).toContain('Клиент');
      expect(html).toContain('Активных фильтров: 2');
      expect(html).toContain('Сбросить все');
    });

    it('does not render clear all button when active filters count is zero', () => {
      const html = renderToStaticMarkup(
        React.createElement(FilterBar<ContactFilterFields>, {
          filters: testFilters,
          values: {},
          showClearAll: true,
        }),
      );

      expect(html).not.toContain('krona-filter-clear-all');
      expect(html).toContain('Активных фильтров: 0');
    });
  });

  // =========================================================================
  // 4. Accessibility & Polite Live Region
  // =========================================================================
  describe('Accessibility & Screen Reader Region', () => {
    it('contains polite live region and accessible labels on all inputs', () => {
      const html = renderToStaticMarkup(
        React.createElement(FilterBar<ContactFilterFields>, {
          filters: testFilters,
          values: { search: 'test' },
        }),
      );

      expect(html).toContain('role="status"');
      expect(html).toContain('aria-live="polite"');
      expect(html).toContain('aria-atomic="true"');
      expect(html).toContain('krona-sr-only');
      expect(html).toContain('for="krona-filter-');
    });

    it('chip remove button includes aria-label with filter name', () => {
      const html = renderToStaticMarkup(
        React.createElement(FilterBar<ContactFilterFields>, {
          filters: testFilters,
          values: { search: 'query' },
        }),
      );

      expect(html).toContain('aria-label="Удалить фильтр Поиск по имени или email"');
    });
  });

  // =========================================================================
  // 5. Multi-Language Parity (ru / en)
  // =========================================================================
  describe('Multi-Language Support (ru / en)', () => {
    it('renders Russian labels by default', async () => {
      await changeLanguage('ru');

      const html = renderToStaticMarkup(
        React.createElement(FilterBar<ContactFilterFields>, {
          filters: testFilters,
          values: { search: 'val' },
        }),
      );

      expect(html).toContain('Панель поиска и фильтрации');
      expect(html).toContain('Сбросить все');
      expect(html).toContain('Активных фильтров: 1');
    });

    it('switches to English labels dynamically', async () => {
      await changeLanguage('en');

      const html = renderToStaticMarkup(
        React.createElement(FilterBar<ContactFilterFields>, {
          filters: testFilters,
          values: { search: 'val' },
        }),
      );

      expect(html).toContain('Search and filter panel');
      expect(html).toContain('Clear all');
      expect(html).toContain('1 active filters');
      expect(html).toContain('aria-label="Remove filter Поиск по имени или email"');
    });
  });

  // =========================================================================
  // 6. Filter Value Emptiness Predicate & Neighbor Integration (FND-UI-1)
  // =========================================================================
  describe('Filter Value Emptiness Predicate & Neighbor Integration (isFilterValueEmpty)', () => {
    describe('Category 1: Empty by definition (null, undefined, empty string)', () => {
      it('treats null, undefined, and empty string as empty values', () => {
        expect(isFilterValueEmpty(null)).toEqual(true);
        expect(isFilterValueEmpty(undefined)).toEqual(true);
        expect(isFilterValueEmpty('')).toEqual(true);
      });
    });

    describe('Category 2: Lists (arrays)', () => {
      it('treats empty array as empty and non-empty array as non-empty', () => {
        expect(isFilterValueEmpty([])).toEqual(true);
        expect(isFilterValueEmpty(['lead'])).toEqual(false);
        expect(isFilterValueEmpty(['admin', 'buyer'])).toEqual(false);
        expect(isFilterValueEmpty([''])).toEqual(false);
      });
    });

    describe('Category 3: Date ranges', () => {
      it('treats date range as empty when both bounds are empty or undefined', () => {
        expect(isFilterValueEmpty({ from: undefined, to: undefined })).toEqual(true);
        expect(isFilterValueEmpty({ from: '', to: '' })).toEqual(true);
        expect(isFilterValueEmpty({ from: undefined, to: '' })).toEqual(true);
        expect(isFilterValueEmpty({ from: '', to: undefined })).toEqual(true);
        expect(isFilterValueEmpty({} as DateRangeValue)).toEqual(true);
      });

      it('treats date range as non-empty when at least one bound is specified', () => {
        expect(isFilterValueEmpty({ from: '2026-01-01', to: undefined })).toEqual(false);
        expect(isFilterValueEmpty({ from: '2026-01-01', to: '' })).toEqual(false);
        expect(isFilterValueEmpty({ from: '2026-01-01' })).toEqual(false);
        expect(isFilterValueEmpty({ from: undefined, to: '2026-12-31' })).toEqual(false);
        expect(isFilterValueEmpty({ from: '', to: '2026-12-31' })).toEqual(false);
        expect(isFilterValueEmpty({ to: '2026-12-31' })).toEqual(false);
        expect(isFilterValueEmpty({ from: '2026-01-01', to: '2026-12-31' })).toEqual(false);
      });
    });

    describe('Category 4: Number ranges', () => {
      it('treats number range as empty when both bounds are undefined', () => {
        expect(isFilterValueEmpty({ min: undefined, max: undefined })).toEqual(true);
        expect(isFilterValueEmpty({} as NumberRangeValue)).toEqual(true);
      });

      it('treats number range as non-empty when min is 0 (zero is a valid value)', () => {
        expect(isFilterValueEmpty({ min: 0 })).toEqual(false);
        expect(isFilterValueEmpty({ min: 0, max: undefined })).toEqual(false);
        expect(isFilterValueEmpty({ min: 0, max: 100 })).toEqual(false);
        expect(isFilterValueEmpty({ min: 0, max: 0 })).toEqual(false);
      });

      it('treats number range as non-empty when max is 0 or bounds are non-zero numbers', () => {
        expect(isFilterValueEmpty({ max: 0 })).toEqual(false);
        expect(isFilterValueEmpty({ min: undefined, max: 0 })).toEqual(false);
        expect(isFilterValueEmpty({ min: 10, max: 50 })).toEqual(false);
        expect(isFilterValueEmpty({ min: undefined, max: 50 })).toEqual(false);
        expect(isFilterValueEmpty({ min: 50, max: undefined })).toEqual(false);
        expect(isFilterValueEmpty({ min: -100, max: -10 })).toEqual(false);
      });
    });

    describe('Category 5: Everything else (numbers, booleans, strings)', () => {
      it('treats numbers including zero as non-empty', () => {
        expect(isFilterValueEmpty(0)).toEqual(false);
        expect(isFilterValueEmpty(42)).toEqual(false);
        expect(isFilterValueEmpty(-1)).toEqual(false);
      });

      it('treats booleans including false as non-empty', () => {
        expect(isFilterValueEmpty(false)).toEqual(false);
        expect(isFilterValueEmpty(true)).toEqual(false);
      });

      it('treats non-empty strings as non-empty', () => {
        expect(isFilterValueEmpty('active')).toEqual(false);
        expect(isFilterValueEmpty('0')).toEqual(false);
        expect(isFilterValueEmpty(' ')).toEqual(false);
      });
    });

    describe('Category 6: Neighbor integration with countActiveFilters', () => {
      it('counts zero active filters when all values are empty according to isFilterValueEmpty', () => {
        const values: FilterValues<ContactFilterFields> = {
          search: '',
          status: '',
          role: [],
          created: { from: '', to: '' },
          revenue: { min: undefined, max: undefined },
        };
        const count = countActiveFilters(values, testFilters);
        expect(count).toEqual(0);
      });

      it('counts active filters accurately relying on isFilterValueEmpty for zero bounds, to-only dates, and non-empty values', () => {
        expect(countActiveFilters({ revenue: { min: 0 } }, testFilters)).toEqual(1);
        expect(countActiveFilters({ revenue: { max: 0 } }, testFilters)).toEqual(1);
        expect(countActiveFilters({ created: { to: '2026-12-31' } }, testFilters)).toEqual(1);
        expect(countActiveFilters({ created: { from: '2026-01-01', to: '' } }, testFilters)).toEqual(1);
        expect(countActiveFilters({ search: 'query' }, testFilters)).toEqual(1);
        expect(countActiveFilters({ role: ['admin'] }, testFilters)).toEqual(1);

        const combinedValues: FilterValues<ContactFilterFields> = {
          search: 'alice',
          status: '',
          role: ['admin', 'buyer'],
          created: { from: '', to: '2026-12-31' },
          revenue: { min: 0 },
        };
        expect(countActiveFilters(combinedValues, testFilters)).toEqual(4);
      });
    });

    describe('Category 7: Neighbor integration with serializeFilterValues', () => {
      it('omits all empty filter values from serialized URL query parameters', () => {
        const emptyValues: FilterValues<ContactFilterFields> = {
          search: '',
          status: '',
          role: [],
          created: { from: '', to: '' },
          revenue: { min: undefined, max: undefined },
        };
        const params = serializeFilterValues(emptyValues);

        expect(params.has('search')).toEqual(false);
        expect(params.has('status')).toEqual(false);
        expect(params.has('role')).toEqual(false);
        expect(params.has('created_from')).toEqual(false);
        expect(params.has('created_to')).toEqual(false);
        expect(params.has('revenue_min')).toEqual(false);
        expect(params.has('revenue_max')).toEqual(false);
        expect(Array.from(params.keys())).toEqual([]);
      });

      it('serializes non-empty filter values including zero-bound number ranges and to-only date ranges', () => {
        const zeroRangeValues: FilterValues<ContactFilterFields> = {
          revenue: { min: 0 },
        };
        const paramsZero = serializeFilterValues(zeroRangeValues);
        expect(paramsZero.get('revenue_min')).toEqual('0');
        expect(paramsZero.has('revenue_max')).toEqual(false);

        const zeroMaxValues: FilterValues<ContactFilterFields> = {
          revenue: { max: 0 },
        };
        const paramsZeroMax = serializeFilterValues(zeroMaxValues);
        expect(paramsZeroMax.has('revenue_min')).toEqual(false);
        expect(paramsZeroMax.get('revenue_max')).toEqual('0');

        const toOnlyValues: FilterValues<ContactFilterFields> = {
          created: { to: '2026-12-31' },
        };
        const paramsToOnly = serializeFilterValues(toOnlyValues);
        expect(paramsToOnly.has('created_from')).toEqual(false);
        expect(paramsToOnly.get('created_to')).toEqual('2026-12-31');
      });
    });
  });
});

