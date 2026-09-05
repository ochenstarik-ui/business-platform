import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { t } from '@krona/config/i18n';
import { createNotificationQueue } from './notificationQueue.js';
import type {
  NotificationAction,
  NotificationContextValue,
  NotificationItem,
  NotificationProviderProps,
  NotifyOptions,
} from './types.js';

const NotificationContext = createContext<NotificationContextValue | null>(null);

export function NotificationProvider({
  children,
  position = 'top-right',
  defaultDurationMs = 5000,
  className = '',
}: NotificationProviderProps): React.JSX.Element {
  const [queue] = useState(() => createNotificationQueue({ defaultDurationMs }));
  const [notifications, setNotifications] = useState<NotificationItem[]>(() => queue.getItems());
  const [politeText, setPoliteText] = useState<string>('');
  const [assertiveText, setAssertiveText] = useState<string>('');

  useEffect(() => {
    const unsubscribe = queue.subscribe((items) => {
      setNotifications(items);
    });
    return () => {
      unsubscribe();
      queue.destroy();
    };
  }, [queue]);

  const announce = useCallback((item: NotificationItem) => {
    const resolvedTitle = item.titleKey ? t(item.titleKey) : item.title;
    const resolvedMessage = item.messageKey ? t(item.messageKey) : item.message;
    const announcementText = [resolvedTitle, resolvedMessage].filter(Boolean).map(String).join(': ');
    if (item.severity === 'danger' || item.severity === 'warning') {
      setAssertiveText(announcementText);
    } else {
      setPoliteText(announcementText);
    }
  }, []);

  const notifyFn = useMemo(() => {
    const fn = (options: NotifyOptions | React.ReactNode): string => {
      const id = queue.notify(options);
      const item = queue.getItems().find((it) => it.id === id);
      if (item) {
        announce(item);
      }
      return id;
    };

    fn.info = (message: React.ReactNode, options?: Omit<NotifyOptions, 'message' | 'severity'>) =>
      fn({ ...options, message, severity: 'info' });

    fn.success = (message: React.ReactNode, options?: Omit<NotifyOptions, 'message' | 'severity'>) =>
      fn({ ...options, message, severity: 'success' });

    fn.warning = (message: React.ReactNode, options?: Omit<NotifyOptions, 'message' | 'severity'>) =>
      fn({ ...options, message, severity: 'warning' });

    fn.error = (message: React.ReactNode, options?: Omit<NotifyOptions, 'message' | 'severity'>) =>
      fn({ ...options, message, severity: 'danger' });

    return fn;
  }, [queue, announce]);

  const dismiss = useCallback(
    (id: string) => {
      queue.dismiss(id);
    },
    [queue],
  );

  const clearAll = useCallback(() => {
    queue.clearAll();
  }, [queue]);

  const contextValue = useMemo<NotificationContextValue>(
    () => ({
      notifications,
      notify: notifyFn,
      dismiss,
      clearAll,
    }),
    [notifications, notifyFn, dismiss, clearAll],
  );

  // Position styles for stacking container
  const positionStyles: Record<string, React.CSSProperties> = {
    'top-right': { top: 'var(--krona-space-4, 16px)', right: 'var(--krona-space-4, 16px)' },
    'top-left': { top: 'var(--krona-space-4, 16px)', left: 'var(--krona-space-4, 16px)' },
    'bottom-right': { bottom: 'var(--krona-space-4, 16px)', right: 'var(--krona-space-4, 16px)' },
    'bottom-left': { bottom: 'var(--krona-space-4, 16px)', left: 'var(--krona-space-4, 16px)' },
  };

  const containerStyle: React.CSSProperties = {
    position: 'fixed',
    zIndex: 9999,
    display: 'flex',
    flexDirection: 'column',
    gap: 'var(--krona-space-2, 8px)',
    maxWidth: '420px',
    width: '100%',
    pointerEvents: 'none',
    ...positionStyles[position],
  };

  return (
    <NotificationContext.Provider value={contextValue}>
      {children}

      {/* Screen reader live regions */}
      <div role="status" aria-live="polite" aria-atomic="true" className="krona-sr-only">
        {politeText}
      </div>
      <div role="alert" aria-live="assertive" aria-atomic="true" className="krona-sr-only">
        {assertiveText}
      </div>

      {/* Visible notification stack */}
      {notifications.length > 0 && (
        <div
          role="region"
          aria-label={t('feedback.notifications.region')}
          className={`krona-notification-stack krona-notification-stack--${position} ${className}`.trim()}
          style={containerStyle}
        >
          {notifications.map((item) => {
            const resolvedTitle = item.titleKey ? t(item.titleKey) : item.title;
            const resolvedMessage = item.messageKey ? t(item.messageKey) : item.message;
            const isAlert = item.severity === 'danger' || item.severity === 'warning';

            return (
              <div
                key={item.id}
                id={item.id}
                role={isAlert ? 'alert' : 'status'}
                className={`krona-toast krona-toast--${item.severity || 'info'}`}
                style={{ pointerEvents: 'auto', display: 'flex', alignItems: 'flex-start', gap: 'var(--krona-space-2, 8px)' }}
              >
                <div style={{ flexGrow: 1, minWidth: 0 }}>
                  {resolvedTitle && (
                    <div className="krona-toast-title" style={{ fontWeight: 'var(--krona-font-weight-semibold, 600)', marginBottom: 'var(--krona-space-1, 4px)' }}>
                      {resolvedTitle}
                    </div>
                  )}
                  <div className="krona-toast-message" style={{ wordBreak: 'break-word' }}>
                    {resolvedMessage}
                  </div>
                  {item.action && (
                    <div style={{ marginTop: 'var(--krona-space-2, 8px)' }}>
                      <NotificationActionBtn action={item.action} />
                    </div>
                  )}
                </div>
                {item.dismissible && (
                  <button
                    type="button"
                    aria-label={t('feedback.notifications.dismiss')}
                    className="krona-alert-close"
                    onClick={() => dismiss(item.id)}
                  >
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <line x1="18" y1="6" x2="6" y2="18" />
                      <line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </NotificationContext.Provider>
  );
}

function NotificationActionBtn({ action }: { action: NotificationAction }): React.JSX.Element {
  const label = action.labelKey ? t(action.labelKey) : action.label;
  return (
    <button
      type="button"
      className="krona-btn krona-btn--tertiary krona-btn--sm"
      onClick={action.onClick}
    >
      {label}
    </button>
  );
}

export function useNotifications(): NotificationContextValue {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error('useNotifications must be used within a NotificationProvider');
  }
  return ctx;
}
