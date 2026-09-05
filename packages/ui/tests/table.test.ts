import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { changeLanguage } from '@krona/config/i18n';
import type { Cursor, Page, SortSpec } from '@krona/core';
import {
  DataTable,
  createColumnHelper,
  type ColumnDef,
} from '../src/index.js';

interface TestUser {
  id: string;
  name: string;
  email: string;
  role: string;
  status: 'active' | 'suspended';
}

type UserSortFields = 'name' | 'email' | 'role';

const mockUsers: readonly TestUser[] = [
  { id: 'usr-1', name: 'Alice Smith', email: 'alice@example.com', role: 'Admin', status: 'active' },
  { id: 'usr-2', name: 'Bob Jones', email: 'bob@example.com', role: 'Manager', status: 'active' },
  { id: 'usr-3', name: 'Charlie Brown', email: 'charlie@example.com', role: 'Staff', status: 'suspended' },
];

describe('KRONA-DEV-21 DataTable with Cursor Pagination & Accessible States (W-21)', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  afterEach(async () => {
    await changeLanguage('ru');
  });

  // =========================================================================
  // 1. Data-Driven Columns & Cell Rendering
  // =========================================================================
  describe('Data-Driven Columns & Custom Cell Rendering', () => {
    it('renders table columns from data definitions, not static markup', () => {
      const helper = createColumnHelper<TestUser, UserSortFields>();
      const columns: ColumnDef<TestUser, UserSortFields>[] = [
        helper.accessor('name', {
          header: 'Full Name',
          width: '200px',
          align: 'left',
          sortable: true,
          sortField: 'name',
        }),
        helper.accessor('email', {
          header: 'Email Address',
          width: '250px',
          align: 'left',
          sortable: true,
          sortField: 'email',
        }),
        helper.display({
          id: 'custom-action',
          header: 'Action',
          align: 'right',
          cell: (ctx) => React.createElement('button', { 'data-testid': `action-${ctx.row.id}` }, 'View'),
        }),
      ];

      const html = renderToStaticMarkup(
        React.createElement(DataTable<TestUser, UserSortFields>, {
          columns,
          data: mockUsers,
        }),
      );

      expect(html).toContain('Full Name');
      expect(html).toContain('Email Address');
      expect(html).toContain('Action');
      expect(html).toContain('Alice Smith');
      expect(html).toContain('bob@example.com');
      expect(html).toContain('data-testid="action-usr-1"');
      expect(html).toContain('krona-table-th--align-right');
      expect(html).toContain('krona-table-cell--align-right');
    });

    it('applies custom width, minWidth, and maxWidth styles to headers and cells', () => {
      const columns: ColumnDef<TestUser, UserSortFields>[] = [
        {
          id: 'name',
          header: 'Name',
          accessorKey: 'name',
          width: 180,
          minWidth: 120,
          maxWidth: 300,
          sortable: false,
        },
      ];

      const html = renderToStaticMarkup(
        React.createElement(DataTable<TestUser, UserSortFields>, {
          columns,
          data: mockUsers,
        }),
      );

      expect(html).toContain('width:180px');
      expect(html).toContain('min-width:120px');
      expect(html).toContain('max-width:300px');
    });
  });

  // =========================================================================
  // 2. Cursor Pagination Only (Page<T> and Cursor from @krona/core)
  // =========================================================================
  describe('Cursor-based Pagination Only (No page/limit offset)', () => {
    it('accepts Page<T> directly from @krona/core and displays cursor load more button', () => {
      const mockCursor = '01J6H08P7S4V9B2E3D4F5G6H7J.mockSignature' as Cursor;
      const page: Page<TestUser> = {
        items: mockUsers,
        nextCursor: mockCursor,
        hasMore: true,
      };

      const onLoadMore = vi.fn();

      const html = renderToStaticMarkup(
        React.createElement(DataTable<TestUser, UserSortFields>, {
          columns: [{ id: 'name', accessorKey: 'name', header: 'Name', sortable: false }],
          page,
          onLoadMore,
        }),
      );

      expect(html).toContain('Alice Smith');
      expect(html).toContain('Загрузить ещё');
      expect(html).toContain('krona-table-pagination-cursor');
    });

    it('does not display cursor load more button when hasMore is false or nextCursor is null', () => {
      const page: Page<TestUser> = {
        items: mockUsers,
        nextCursor: null,
        hasMore: false,
      };

      const html = renderToStaticMarkup(
        React.createElement(DataTable<TestUser, UserSortFields>, {
          columns: [{ id: 'name', accessorKey: 'name', header: 'Name', sortable: false }],
          page,
          onLoadMore: vi.fn(),
        }),
      );

      expect(html).not.toContain('Загрузить ещё');
      expect(html).not.toContain('krona-table-pagination-cursor');
    });

    it('renders next-page loading indicator when isFetchingNextPage is true', () => {
      const page: Page<TestUser> = {
        items: mockUsers,
        nextCursor: 'cursor-123' as Cursor,
        hasMore: true,
      };

      const html = renderToStaticMarkup(
        React.createElement(DataTable<TestUser, UserSortFields>, {
          columns: [{ id: 'name', accessorKey: 'name', header: 'Name', sortable: false }],
          page,
          onLoadMore: vi.fn(),
          isFetchingNextPage: true,
        }),
      );

      expect(html).toContain('krona-table-row--loading-more');
      expect(html).toContain('Догрузка данных...');
    });
  });

  // =========================================================================
  // 3. Type-Safe Sorting & Whitelist from @krona/core
  // =========================================================================
  describe('Type-Safe Sorting & aria-sort Attribute', () => {
    const columns: ColumnDef<TestUser, UserSortFields>[] = [
      {
        id: 'name',
        header: 'Имя',
        accessorKey: 'name',
        sortable: true,
        sortField: 'name',
      },
      {
        id: 'email',
        header: 'Почта',
        accessorKey: 'email',
        sortable: true,
        sortField: 'email',
      },
      {
        id: 'status',
        header: 'Статус',
        accessorKey: 'status',
        sortable: false,
      },
    ];

    it('marks active sort column with aria-sort="ascending" and non-active with aria-sort="none"', () => {
      const currentSort: SortSpec<UserSortFields> = {
        field: 'name',
        direction: 'asc',
      };

      const html = renderToStaticMarkup(
        React.createElement(DataTable<TestUser, UserSortFields>, {
          columns,
          data: mockUsers,
          sort: currentSort,
        }),
      );

      // 'name' column is actively sorted ascending
      expect(html).toMatch(/id="krona-th-[^"]+-name"[^>]*aria-sort="ascending"/);
      // 'email' column is sortable but not active -> aria-sort="none"
      expect(html).toMatch(/id="krona-th-[^"]+-email"[^>]*aria-sort="none"/);
      // 'status' column is not sortable -> no aria-sort attribute
      expect(html).not.toMatch(/id="krona-th-[^"]+-status"[^>]*aria-sort/);
    });

    it('marks descending sort column with aria-sort="descending"', () => {
      const currentSort: SortSpec<UserSortFields> = {
        field: 'email',
        direction: 'desc',
      };

      const html = renderToStaticMarkup(
        React.createElement(DataTable<TestUser, UserSortFields>, {
          columns,
          data: mockUsers,
          sort: currentSort,
        }),
      );

      expect(html).toMatch(/id="krona-th-[^"]+-email"[^>]*aria-sort="descending"/);
      expect(html).toMatch(/id="krona-th-[^"]+-name"[^>]*aria-sort="none"/);
    });

    it('contains screen-reader live status element for sort announcements', () => {
      const html = renderToStaticMarkup(
        React.createElement(DataTable<TestUser, UserSortFields>, {
          columns,
          data: mockUsers,
        }),
      );

      expect(html).toContain('role="status"');
      expect(html).toContain('aria-live="polite"');
      expect(html).toContain('krona-sr-only');
    });
  });

  // =========================================================================
  // 4. Loading, Empty, and Error States (Non-jumping layout)
  // =========================================================================
  describe('States: Loading Skeletons, EmptyState, and ErrorState with Retry', () => {
    const columns: ColumnDef<TestUser, UserSortFields>[] = [
      { id: 'name', header: 'Name', accessorKey: 'name', sortable: false },
      { id: 'email', header: 'Email', accessorKey: 'email', sortable: false },
    ];

    it('renders skeleton rows with aria-busy="true" during initial loading', () => {
      const html = renderToStaticMarkup(
        React.createElement(DataTable<TestUser, UserSortFields>, {
          columns,
          data: [],
          isLoading: true,
          loadingRowCount: 4,
        }),
      );

      expect(html).toContain('aria-busy="true"');
      expect(html).toContain('krona-table--loading');
      // Should render exactly 4 skeleton rows
      const skeletonMatches = html.match(/krona-table-row--skeleton/g);
      expect(skeletonMatches).toHaveLength(4);
      expect(html).toContain('krona-skeleton');
    });

    it('renders EmptyState when data is empty and not loading', () => {
      const html = renderToStaticMarkup(
        React.createElement(DataTable<TestUser, UserSortFields>, {
          columns,
          data: [],
          isLoading: false,
        }),
      );

      expect(html).toContain('krona-empty-state');
      expect(html).toContain('Нет данных');
      expect(html).toContain('krona-table-cell--state');
    });

    it('renders ErrorState with retry button when error is present', () => {
      const onRetry = vi.fn();
      const html = renderToStaticMarkup(
        React.createElement(DataTable<TestUser, UserSortFields>, {
          columns,
          data: [],
          error: 'Connection timeout',
          onRetry,
        }),
      );

      expect(html).toContain('krona-error-state');
      expect(html).toContain('Connection timeout');
      expect(html).toContain('Повторить');
    });
  });

  // =========================================================================
  // 5. Row Selection & Honest Indeterminate State
  // =========================================================================
  describe('Row Selection: Single, Multiple, and Indeterminate State', () => {
    const columns: ColumnDef<TestUser, UserSortFields>[] = [
      { id: 'name', header: 'Name', accessorKey: 'name', sortable: false },
      { id: 'email', header: 'Email', accessorKey: 'email', sortable: false },
    ];

    it('renders header checkbox with aria-checked="mixed" and indeterminate class when partially selected', () => {
      // 1 out of 3 users selected -> partially selected (indeterminate)
      const selectedRowIds = new Set(['usr-1']);

      const html = renderToStaticMarkup(
        React.createElement(DataTable<TestUser, UserSortFields>, {
          columns,
          data: mockUsers,
          selectable: true,
          selectedRowIds,
        }),
      );

      expect(html).toContain('krona-checkbox--indeterminate');
      expect(html).toContain('aria-checked="mixed"');
      expect(html).toContain('Выбрано строк: 1');
    });

    it('renders header checkbox with checked=true and no indeterminate when all rows selected', () => {
      const selectedRowIds = new Set(['usr-1', 'usr-2', 'usr-3']);

      const html = renderToStaticMarkup(
        React.createElement(DataTable<TestUser, UserSortFields>, {
          columns,
          data: mockUsers,
          selectable: true,
          selectedRowIds,
        }),
      );

      expect(html).toContain('krona-checkbox--checked');
      expect(html).not.toContain('krona-checkbox--indeterminate');
      expect(html).toContain('Выбрано строк: 3');
    });

    it('marks selected rows with aria-selected="true" and krona-table-row--selected class', () => {
      const selectedRowIds = new Set(['usr-2']);

      const html = renderToStaticMarkup(
        React.createElement(DataTable<TestUser, UserSortFields>, {
          columns,
          data: mockUsers,
          selectable: true,
          selectedRowIds,
        }),
      );

      expect(html).toContain('aria-selected="true"');
      expect(html).toContain('krona-table-row--selected');
    });
  });

  // =========================================================================
  // 6. Accessibility & Semantic Table Hierarchy
  // =========================================================================
  describe('Accessibility & Semantic Markup', () => {
    it('declares semantic table, thead, tbody, th scope="col", and th scope="col" ids', () => {
      const columns: ColumnDef<TestUser, UserSortFields>[] = [
        { id: 'name', header: 'Name', accessorKey: 'name', sortable: true, sortField: 'name' },
        { id: 'email', header: 'Email', accessorKey: 'email', sortable: false },
      ];

      const html = renderToStaticMarkup(
        React.createElement(DataTable<TestUser, UserSortFields>, {
          columns,
          data: mockUsers,
          caption: 'Active User Directory',
        }),
      );

      expect(html).toContain('<table');
      expect(html).toContain('<caption class="krona-table-caption">Active User Directory</caption>');
      expect(html).toContain('<thead class="krona-table-head">');
      expect(html).toContain('<tbody class="krona-table-body">');
      expect(html).toContain('scope="col"');
      expect(html).toContain('headers="');
      expect(html).toContain('type="button" class="krona-table-sort-btn"');
    });
  });

  // =========================================================================
  // 7. Multi-Language Support (ru / en)
  // =========================================================================
  describe('Multi-Language Parity (ru / en)', () => {
    const columns: ColumnDef<TestUser, UserSortFields>[] = [
      { id: 'name', header: 'Name', accessorKey: 'name', sortable: false },
    ];

    it('renders Russian labels by default', async () => {
      await changeLanguage('ru');

      const html = renderToStaticMarkup(
        React.createElement(DataTable<TestUser, UserSortFields>, {
          columns,
          data: [],
          selectable: true,
        }),
      );

      expect(html).toContain('Выбрать все строки');
      expect(html).toContain('Нет данных');
    });

    it('switches to English labels dynamically', async () => {
      await changeLanguage('en');

      const html = renderToStaticMarkup(
        React.createElement(DataTable<TestUser, UserSortFields>, {
          columns,
          data: [],
          selectable: true,
        }),
      );

      expect(html).toContain('Select all rows');
      expect(html).toContain('No data');
    });
  });
});
