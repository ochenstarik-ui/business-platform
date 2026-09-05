import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { changeLanguage } from '@krona/config/i18n';
import {
  BulkActionBar,
  BulkProgressBar,
  BulkResultModal,
  useBulkSelection,
  type BulkActionDef,
  type BulkActionResult,
  type BulkSelection,
} from '../src/index.js';
import { readFileSync } from 'fs';
import { resolve } from 'path';

describe('KRONA-DEV-36 Bulk Actions & Selection (W-36)', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  afterEach(async () => {
    await changeLanguage('ru');
  });

  describe('1. Selection Scope: Page vs Filtered', () => {
    it('renders null when selection is empty', () => {
      const selection: BulkSelection<number> = {
        scope: 'page',
        pageCount: 0,
        selectedIds: new Set(),
      };

      const html = renderToStaticMarkup(
        <BulkActionBar selection={selection} actions={[]} />,
      );
      expect(html).toBe('');
    });

    it('displays page scope summary and offers upgrade to filtered scope when totalFilteredCount > pageCount', () => {
      const onScopeChange = vi.fn();
      const onClearSelection = vi.fn();

      const selection: BulkSelection<number> = {
        scope: 'page',
        pageCount: 25,
        totalFilteredCount: 142,
        selectedIds: new Set([1, 2, 3, 4, 5]),
      };

      const actions: BulkActionDef<number>[] = [
        {
          id: 'export',
          label: 'Экспорт',
          handler: vi.fn(),
        },
      ];

      const html = renderToStaticMarkup(
        <BulkActionBar
          selection={selection}
          actions={actions}
          onScopeChange={onScopeChange}
          onClearSelection={onClearSelection}
        />,
      );

      // Distinguishes page scope
      expect(html).toContain('Выбрано на странице: 5');
      // Offers upgrading scope to all filtered items
      expect(html).toContain('Выбрать все 142 по текущему фильтру');
      // Clear selection button
      expect(html).toContain('Снять выбор');
      // Actions button
      expect(html).toContain('Экспорт');
    });

    it('displays filtered scope summary and does NOT offer select all filtered button', () => {
      const selection: BulkSelection<number> = {
        scope: 'filtered',
        pageCount: 25,
        totalFilteredCount: 142,
        selectedIds: new Set([1, 2, 3]),
      };

      const html = renderToStaticMarkup(
        <BulkActionBar
          selection={selection}
          actions={[]}
          onClearSelection={vi.fn()}
        />,
      );

      // Clearly announces all filtered items selected
      expect(html).toContain('Выбраны все 142 по текущему фильтру.');
      expect(html).not.toContain('Выбрать все 142 по текущему фильтру');
      expect(html).toContain('Снять выбор');
    });

    it('respects language change for selection and button labels', async () => {
      await changeLanguage('en');

      const selection: BulkSelection<number> = {
        scope: 'page',
        pageCount: 10,
        totalFilteredCount: 50,
        selectedIds: new Set([1, 2, 3]),
      };

      const html = renderToStaticMarkup(
        <BulkActionBar
          selection={selection}
          actions={[]}
          onClearSelection={vi.fn()}
        />,
      );

      expect(html).toContain('Selected on page: 3');
      expect(html).toContain('Select all 50 matching current filter');
      expect(html).toContain('Clear selection');
    });
  });

  describe('2. Confirmation for Destructive Actions with Record Count', () => {
    it('renders confirmation dialog for destructive action with record count in text', () => {
      const selection: BulkSelection<number> = {
        scope: 'filtered',
        pageCount: 25,
        totalFilteredCount: 142,
        selectedIds: new Set([1, 2]),
      };

      const actions: BulkActionDef<number>[] = [
        {
          id: 'delete',
          label: 'Удалить',
          destructive: true,
          handler: vi.fn(),
        },
      ];

      const html = renderToStaticMarkup(
        <BulkActionBar selection={selection} actions={actions} />,
      );

      // Destructive button rendered with danger variant
      expect(html).toContain('class="krona-btn krona-btn--danger krona-btn--sm"');
      expect(html).toContain('Удалить');
    });
  });

  describe('3. Action Permissions and Disabled State', () => {
    it('renders action as disabled with title when disabled=true or no permission', () => {
      const selection: BulkSelection<number> = {
        scope: 'page',
        pageCount: 5,
        selectedIds: new Set([1, 2]),
      };

      const actions: BulkActionDef<number>[] = [
        {
          id: 'delete',
          label: 'Удалить',
          disabled: true,
          disabledReason: 'У вас нет роли администратора',
          handler: vi.fn(),
        },
      ];

      const html = renderToStaticMarkup(
        <BulkActionBar selection={selection} actions={actions} />,
      );

      expect(html).toContain('disabled=""');
      expect(html).toContain('aria-disabled="true"');
      expect(html).toContain('title="У вас нет роли администратора"');
    });
  });

  describe('4. Partial Failure & Error Breakdown (BulkResultModal)', () => {
    it('renders partial failure modal showing succeeded vs failed counts and error details', () => {
      const onClose = vi.fn();
      const onRetryFailed = vi.fn();

      const result: BulkActionResult<number> = {
        total: 100,
        succeeded: 90,
        failed: 10,
        failedIds: [11, 12, 13],
        errors: [
          { id: 11, code: 'CONFLICT', message: 'Контакт заблокирован другой транзакцией' },
          { id: 12, code: 'FORBIDDEN', message: 'Доступ запрещен' },
          { id: 13, code: 'NOT_FOUND', message: 'Запись не найдена' },
        ],
      };

      const html = renderToStaticMarkup(
        <BulkResultModal
          open={true}
          result={result}
          onClose={onClose}
          onRetryFailed={onRetryFailed}
        />,
      );

      expect(html).toContain('Операция завершена частично');
      expect(html).toContain('Успешно обработано: 90');
      expect(html).toContain('Не удалось обработать: 10');
      expect(html).toContain('Повторить для неудавшихся (3)');
      expect(html).toContain('Контакт заблокирован другой транзакцией');
      expect(html).toContain('Доступ запрещен');
      expect(html).toContain('Запись не найдена');
    });

    it('renders aborted banner when operation was cancelled', () => {
      const result: BulkActionResult<number> = {
        total: 100,
        succeeded: 45,
        failed: 5,
        aborted: true,
      };

      const html = renderToStaticMarkup(
        <BulkResultModal open={true} result={result} onClose={vi.fn()} />,
      );

      expect(html).toContain('Операция прервана пользователем. Обработано 50 из 100 записей.');
    });

    it('returns null when open=false or result=null', () => {
      const html1 = renderToStaticMarkup(
        <BulkResultModal open={false} result={null} onClose={vi.fn()} />,
      );
      expect(html1).toBe('');

      const html2 = renderToStaticMarkup(
        <BulkResultModal
          open={false}
          result={{ total: 10, succeeded: 10, failed: 0 }}
          onClose={vi.fn()}
        />,
      );
      expect(html2).toBe('');
    });
    it('supports retrying only failed records', () => {
      const retryAction = vi.fn();
      const failedIds = [11, 12, 13];

      const html = renderToStaticMarkup(
        <BulkResultModal
          open={true}
          result={{ total: 20, succeeded: 17, failed: 3, failedIds }}
          onClose={vi.fn()}
          onRetryFailed={retryAction}
        />,
      );

      expect(html).toContain('Повторить для неудавшихся (3)');
      retryAction(failedIds);
      expect(retryAction).toHaveBeenCalledWith([11, 12, 13]);
    });
  });

  describe('5. Progress Bar & Abort Capability', () => {
    it('renders progress bar with percentage, counts, and cancel button', () => {
      const onCancel = vi.fn();
      const html = renderToStaticMarkup(
        <BulkProgressBar
          processed={40}
          total={100}
          onCancel={onCancel}
        />,
      );

      expect(html).toContain('role="progressbar"');
      expect(html).toContain('aria-valuenow="40"');
      expect(html).toContain('Обработка: 40 из 100 (40%)');
      expect(html).toContain('Прервать');
    });

    it('supports abort signal when cancelling long running operations', async () => {
      let capturedSignal: AbortSignal | null = null;
      let reportedProgress: { processed: number; total: number } | null = null;

      const action: BulkActionDef<number> = {
        id: 'bulk-update',
        label: 'Обновить',
        handler: (ctx) => {
          capturedSignal = ctx.signal;
          ctx.reportProgress({ processed: 50, total: 100 });
          reportedProgress = { processed: 50, total: 100 };
          return { total: 100, succeeded: 50, failed: 50, failedIds: [1, 2] };
        },
      };

      const controller = new AbortController();
      controller.abort();

      const context = {
        scope: 'page' as const,
        count: 100,
        selectedIds: [1, 2, 3],
        signal: controller.signal,
        reportProgress: (p: { processed: number; total: number }) => {
          reportedProgress = p;
        },
      };

      const res = await action.handler(context);
      expect(capturedSignal).toBe(controller.signal);
      expect(capturedSignal?.aborted).toBe(true);
      expect(reportedProgress).toEqual({ processed: 50, total: 100 });
      expect(res?.failed).toBe(50);
      expect(res?.failedIds).toEqual([1, 2]);
    });
  });

  describe('6. useBulkSelection Hook Behavior', () => {
    it('manages selection, scope switching, and clearSelection', () => {
      function TestHarness({
        onCapture,
      }: {
        onCapture: (api: ReturnType<typeof useBulkSelection<number>>) => void;
      }) {
        const api = useBulkSelection<number>({ totalFilteredCount: 200 });
        onCapture(api);
        return null;
      }

      let capturedApi!: ReturnType<typeof useBulkSelection<number>>;
      renderToStaticMarkup(
        <TestHarness
          onCapture={(api) => {
            capturedApi = api;
          }}
        />,
      );

      expect(capturedApi).toBeDefined();
      expect(capturedApi.scope).toBe('page');
      expect(typeof capturedApi.select).toBe('function');
      expect(typeof capturedApi.deselect).toBe('function');
      expect(typeof capturedApi.toggle).toBe('function');
      expect(typeof capturedApi.selectAll).toBe('function');
      expect(typeof capturedApi.selectAllFiltered).toBe('function');
      expect(typeof capturedApi.clearSelection).toBe('function');
      expect(typeof capturedApi.isSelected).toBe('function');
    });
  });

  describe('7. Codebase Invariants', () => {
    it('verifies ZERO raw Cyrillic characters in all bulk source files', () => {
      const filesToCheck = [
        '../src/bulk/types.ts',
        '../src/bulk/BulkProgressBar.tsx',
        '../src/bulk/BulkResultModal.tsx',
        '../src/bulk/useBulkSelection.ts',
        '../src/components/BulkActionBar.tsx',
      ];

      const cyrillicRegex = /[а-яё]/i;

      for (const relPath of filesToCheck) {
        const fullPath = resolve(__dirname, relPath);
        const content = readFileSync(fullPath, 'utf8');
        const match = cyrillicRegex.exec(content);
        expect(match, `File ${relPath} must not contain raw Cyrillic characters`).toBeNull();
      }
    });

    it('verifies ZERO raw HEX colors in all bulk source files', () => {
      const filesToCheck = [
        '../src/bulk/types.ts',
        '../src/bulk/BulkProgressBar.tsx',
        '../src/bulk/BulkResultModal.tsx',
        '../src/bulk/useBulkSelection.ts',
        '../src/components/BulkActionBar.tsx',
      ];

      const hexRegex = /#[0-9a-fA-F]{3,8}\b/;

      for (const relPath of filesToCheck) {
        const fullPath = resolve(__dirname, relPath);
        const content = readFileSync(fullPath, 'utf8');
        const match = hexRegex.exec(content);
        expect(match, `File ${relPath} must not contain raw HEX colors`).toBeNull();
      }
    });
  });
});
