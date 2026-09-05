import React, { useEffect } from 'react';
import { useI18n } from '../i18n.js';
import { AlertSeverity } from './Alert.js';

export interface ToastItem {
  id: string;
  title?: React.ReactNode;
  message: React.ReactNode;
  severity?: AlertSeverity;
  durationMs?: number;
}

export interface ToastProps extends ToastItem {
  onClose?: (id: string) => void;
  className?: string;
}

export function Toast({
  id,
  title,
  message,
  severity = 'info',
  durationMs = 5000,
  onClose,
  className = '',
}: ToastProps): React.JSX.Element {
  const { t } = useI18n();

  useEffect(() => {
    if (!durationMs || durationMs <= 0 || !onClose) return;

    const timer = setTimeout(() => {
      onClose(id);
    }, durationMs);

    return () => clearTimeout(timer);
  }, [id, durationMs, onClose]);

  const role = severity === 'danger' || severity === 'warning' ? 'alert' : 'status';

  const toastClassNames = [
    'krona-toast',
    `krona-toast--${severity}`,
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div id={id} role={role} className={toastClassNames}>
      <div style={{ flexGrow: 1 }}>
        {title && <div className="krona-toast-title" style={{ fontWeight: 600, marginBottom: '0.25rem' }}>{title}</div>}
        <div className="krona-toast-message">{message}</div>
      </div>
      {onClose && (
        <button
          type="button"
          aria-label={t('ui.toast.close', 'Закрыть оповещение')}
          className="krona-alert-close"
          onClick={() => onClose(id)}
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
}

export type ToastPosition = 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left';

export interface ToastContainerProps {
  toasts: ToastItem[];
  onClose: (id: string) => void;
  position?: ToastPosition;
  className?: string;
}

export function ToastContainer({
  toasts,
  onClose,
  position = 'top-right',
  className = '',
}: ToastContainerProps): React.JSX.Element {
  return (
    <div
      role="region"
      aria-live="polite"
      className={`krona-toast-container krona-toast-container--${position} ${className}`.trim()}
    >
      {toasts.map((toast) => (
        <Toast key={toast.id} {...toast} onClose={onClose} />
      ))}
    </div>
  );
}
