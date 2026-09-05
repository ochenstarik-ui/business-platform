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
  type FilterDef,
  type FilterValues,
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
});
