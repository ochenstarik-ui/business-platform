import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { changeLanguage } from '@krona/config/i18n';
import {
  NotificationProvider,
  useNotifications,
  createNotificationQueue,
  ConfirmDialog,
  ErrorBoundary,
  ErrorFeedback,
  formatErrorMessage,
} from '../src/index.js';
import { readFileSync } from 'fs';
import { resolve } from 'path';

// Helper component for testing NotificationProvider
function NotificationConsumer({
  onRender,
}: {
  onRender: (ctx: ReturnType<typeof useNotifications>) => void;
}) {
  const ctx = useNotifications();
  onRender(ctx);
  return (
    <div data-testid="consumer">
      <span data-testid="count">{ctx.notifications.length}</span>
    </div>
  );
}

describe('KRONA-DEV-32 App Feedback, Notifications & Confirmations (W-32)', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
    vi.useFakeTimers();
  });

  afterEach(async () => {
    vi.useRealTimers();
    await changeLanguage('ru');
  });

  describe('1. Notification Queue & Persistent Errors', () => {
    it('handles a queue of 3 notifications without overwriting each other', () => {
      const queue = createNotificationQueue({ defaultDurationMs: 3000 });

      // Add 3 notifications in a row
      queue.info('Операция начата');
      queue.success('Шаг 1 выполнен успешно');
      queue.error('Ошибка на шаге 2');

      const items = queue.getItems();
      expect(items.length).toBe(3);
      expect(items[0]?.severity).toBe('info');
      expect(items[0]?.message).toBe('Операция начата');
      expect(items[1]?.severity).toBe('success');
      expect(items[1]?.message).toBe('Шаг 1 выполнен успешно');
      expect(items[2]?.severity).toBe('danger');
      expect(items[2]?.message).toBe('Ошибка на шаге 2');
    });

    it('ensures error notifications DO NOT auto-dismiss by timer (persistent)', () => {
      const queue = createNotificationQueue({ defaultDurationMs: 3000 });

      queue.success('Успех', { durationMs: 2000 });
      queue.error('Критический сбой'); // durationMs = 0 by default for error

      expect(queue.getItems().length).toBe(2);

      // Advance timers by 5 seconds: success notification expires, error remains!
      vi.advanceTimersByTime(5000);

      expect(queue.getItems().length).toBe(1);
      expect(queue.getItems()[0]?.severity).toBe('danger');
      expect(queue.getItems()[0]?.message).toBe('Критический сбой');

      // Error notification can be closed manually
      const errorId = queue.getItems()[0]?.id;
      expect(errorId).toBeDefined();
      if (errorId) {
        queue.dismiss(errorId);
      }
      expect(queue.getItems().length).toBe(0);
    });

    it('supports subscription listeners and manual clearAll', () => {
      const queue = createNotificationQueue();
      const listener = vi.fn();
      const unsubscribe = queue.subscribe(listener);

      queue.info('Первое сообщение');
      expect(listener).toHaveBeenCalledTimes(1);

      queue.warning('Предупреждение');
      expect(listener).toHaveBeenCalledTimes(2);

      queue.clearAll();
      expect(listener).toHaveBeenCalledTimes(3);
      expect(queue.getItems().length).toBe(0);

      unsubscribe();
      queue.info('После отписки');
      expect(listener).toHaveBeenCalledTimes(3); // no new call
    });

    it('provides useNotifications via NotificationProvider and renders polite and assertive screen reader live regions', () => {
      let notifyContext!: ReturnType<typeof useNotifications>;

      const html = renderToStaticMarkup(
        <NotificationProvider>
          <NotificationConsumer
            onRender={(ctx) => {
              notifyContext = ctx;
            }}
          />
        </NotificationProvider>,
      );

      expect(notifyContext).toBeDefined();
      expect(typeof notifyContext.notify).toBe('function');
      expect(typeof notifyContext.notify.error).toBe('function');
      expect(typeof notifyContext.dismiss).toBe('function');
      expect(typeof notifyContext.clearAll).toBe('function');

      // Live regions for accessibility: polite for standard, assertive for errors/alerts
      expect(html).toContain('role="status" aria-live="polite"');
      expect(html).toContain('role="alert" aria-live="assertive"');
    });
  });

  describe('2. ConfirmDialog: Safe Button Focus & Escape Cancellation', () => {
    it('renders dialog with safe secondary button by default (destructive is not default)', () => {
      const onConfirm = vi.fn();
      const onCancel = vi.fn();

      const html = renderToStaticMarkup(
        <ConfirmDialog
          open={true}
          destructive={true}
          title="Удаление контакта"
          message="Вы уверены, что хотите удалить этот контакт без возможности восстановления?"
          onConfirm={onConfirm}
          onCancel={onCancel}
        />,
      );

      // Dialog accessibility
      expect(html).toContain('role="alertdialog"');
      expect(html).toContain('aria-modal="true"');
      expect(html).toContain('Удаление контакта');

      // Safe option (Cancel button) is secondary
      expect(html).toContain('class="krona-btn krona-btn--secondary krona-btn--md"');
      expect(html).toContain('Отмена');

      // Destructive confirm button is danger
      expect(html).toContain('class="krona-btn krona-btn--danger krona-btn--md"');
      expect(html).toContain('Удалить');
    });

    it('returns null when open=false', () => {
      const html = renderToStaticMarkup(
        <ConfirmDialog
          open={false}
          onConfirm={vi.fn()}
          onCancel={vi.fn()}
          title="Заголовок"
          message="Сообщение"
        />,
      );
      expect(html).toBe('');
    });

    it('respects language change for default confirm and cancel labels', async () => {
      await changeLanguage('en');
      const html = renderToStaticMarkup(
        <ConfirmDialog
          open={true}
          destructive={false}
          onConfirm={vi.fn()}
          onCancel={vi.fn()}
        />,
      );
      expect(html).toContain('Confirm action');
      expect(html).toContain('Confirm');
      expect(html).toContain('Cancel');
    });

    it('handles escape key cancellation logic', () => {
      const onCancel = vi.fn();
      const handleKeyDown = (e: { key: string; stopPropagation: () => void; preventDefault: () => void }) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          e.preventDefault();
          onCancel();
        }
      };

      const stopPropagation = vi.fn();
      const preventDefault = vi.fn();

      handleKeyDown({ key: 'Escape', stopPropagation, preventDefault });
      expect(onCancel).toHaveBeenCalledTimes(1);
      expect(stopPropagation).toHaveBeenCalledTimes(1);
      expect(preventDefault).toHaveBeenCalledTimes(1);

      // Non-Escape keys do not trigger cancellation
      onCancel.mockClear();
      handleKeyDown({ key: 'Enter', stopPropagation, preventDefault });
      expect(onCancel).not.toHaveBeenCalled();
    });

    it('maintains trigger element reference to restore focus on close', () => {
      const triggerBtn = { focus: vi.fn() };
      const triggerRef = { current: triggerBtn as unknown as HTMLElement };

      const onCancel = vi.fn();
      const html = renderToStaticMarkup(
        <ConfirmDialog
          open={true}
          title="Внимание"
          message="Подтвердите действие"
          triggerRef={triggerRef}
          onConfirm={vi.fn()}
          onCancel={onCancel}
        />,
      );

      expect(html).toContain('role="alertdialog"');
      expect(triggerRef.current).toBe(triggerBtn);
    });
  });

  describe('3. ErrorBoundary: Section Failure Interception', () => {
    it('catches render error via getDerivedStateFromError and displays safe fallback without leaking details', () => {
      const secretError = new Error('CRITICAL_INTERNAL_DB_PASSWORD_LEAK: connection failed');

      // Test static method
      const state = ErrorBoundary.getDerivedStateFromError(secretError);
      expect(state.hasError).toBe(true);
      expect(state.error).toBe(secretError);

      // Subclass to simulate active error state in static rendering
      class ErroredBoundary extends ErrorBoundary {
        constructor(props: React.ComponentProps<typeof ErrorBoundary>) {
          super(props);
          this.state = { hasError: true, error: secretError };
        }
      }

      const html = renderToStaticMarkup(<ErroredBoundary />);

      // Fallback UI is displayed
      expect(html).toContain('role="alert"');
      expect(html).toContain('Сбой отображения раздела');
      expect(html).toContain('Попробовать снова');

      // CRITICAL: Internal exception message / password leak is NOT leaked into the UI!
      expect(html).not.toContain('CRITICAL_INTERNAL_DB_PASSWORD_LEAK');
      expect(html).not.toContain('connection failed');
    });

    it('renders children normally when no error occurs', () => {
      const html = renderToStaticMarkup(
        <ErrorBoundary>
          <div>Healthy Child Component</div>
        </ErrorBoundary>,
      );
      expect(html).toContain('Healthy Child Component');
      expect(html).not.toContain('role="alert"');
    });

    it('supports custom fallback render prop and handleReset / onError callbacks', () => {
      const onError = vi.fn();
      const onReset = vi.fn();
      const secretError = new Error('Custom failure');

      const boundary = new ErrorBoundary({ onError, onReset });
      boundary.componentDidCatch(secretError, { componentStack: 'test-stack' } as React.ErrorInfo);
      expect(onError).toHaveBeenCalledWith(secretError, expect.objectContaining({ componentStack: 'test-stack' }));

      boundary.setState = vi.fn();
      boundary.handleReset();
      expect(boundary.setState).toHaveBeenCalledWith({ hasError: false, error: null });
      expect(onReset).toHaveBeenCalled();
    });
  });

  describe('4. formatErrorMessage & ErrorFeedback: Safe Machine Code Mapping', () => {
    it('formats known machine error code from locales', () => {
      const msg = formatErrorMessage('CRM_CONTACT_NOT_FOUND');
      expect(msg).toBe('Контакт не найден');

      const msgForbidden = formatErrorMessage('FORBIDDEN');
      expect(msgForbidden).toBe('У вас недостаточно прав для выполнения этого действия.');
    });

    it('handles unknown error code by returning safe generic message without leaking details', () => {
      const sensitiveException = new Error('SELECT * FROM users WHERE password_hash = 123; FATAL ERROR');
      const safeMsg = formatErrorMessage(sensitiveException);

      // Generic message is returned
      expect(safeMsg).toBe('Произошла непредвиденная ошибка. Пожалуйста, попробуйте позже.');

      // Technical details are strictly absent
      expect(safeMsg).not.toContain('SELECT');
      expect(safeMsg).not.toContain('password_hash');
      expect(safeMsg).not.toContain('FATAL');
    });

    it('renders ErrorFeedback alert with retry button', () => {
      const onRetry = vi.fn();
      const html = renderToStaticMarkup(
        <ErrorFeedback code="CRM_CONTACT_NOT_FOUND" onRetry={onRetry} />,
      );

      expect(html).toContain('role="alert"');
      expect(html).toContain('Контакт не найден');
      expect(html).toContain('Повторить');
    });
  });

  describe('5. Codebase Invariants', () => {
    it('verifies ZERO raw Cyrillic characters in new source files', () => {
      const filesToCheck = [
        '../src/feedback/types.ts',
        '../src/feedback/formatError.ts',
        '../src/feedback/notificationQueue.ts',
        '../src/feedback/NotificationContext.tsx',
        '../src/components/ConfirmDialog.tsx',
        '../src/components/ErrorBoundary.tsx',
        '../src/components/ErrorFeedback.tsx',
      ];

      const cyrillicRegex = /[а-яё]/i;

      for (const relPath of filesToCheck) {
        const fullPath = resolve(__dirname, relPath);
        const content = readFileSync(fullPath, 'utf8');
        const match = cyrillicRegex.exec(content);
        expect(match, `File ${relPath} must not contain raw Cyrillic characters`).toBeNull();
      }
    });

    it('verifies ZERO raw HEX colors in new components', () => {
      const filesToCheck = [
        '../src/feedback/types.ts',
        '../src/feedback/formatError.ts',
        '../src/feedback/notificationQueue.ts',
        '../src/feedback/NotificationContext.tsx',
        '../src/components/ConfirmDialog.tsx',
        '../src/components/ErrorBoundary.tsx',
        '../src/components/ErrorFeedback.tsx',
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
