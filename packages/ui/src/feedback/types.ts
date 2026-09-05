import type React from 'react';
import type { AlertSeverity } from '../components/Alert.js';

export type NotificationSeverity = AlertSeverity;

export interface NotificationAction {
  label: React.ReactNode;
  labelKey?: string | undefined;
  onClick: () => void;
}

export interface NotificationItem {
  id: string;
  message: React.ReactNode;
  messageKey?: string | undefined;
  title?: React.ReactNode | undefined;
  titleKey?: string | undefined;
  severity?: NotificationSeverity | undefined;
  /** Duration in ms before auto-dismissal. If 0 or omitted for error, persists indefinitely. */
  durationMs?: number | undefined;
  action?: NotificationAction | undefined;
  dismissible?: boolean | undefined;
}

export interface NotifyOptions {
  id?: string | undefined;
  message: React.ReactNode;
  messageKey?: string | undefined;
  title?: React.ReactNode | undefined;
  titleKey?: string | undefined;
  severity?: NotificationSeverity | undefined;
  durationMs?: number | undefined;
  action?: NotificationAction | undefined;
  dismissible?: boolean | undefined;
}

export interface NotificationContextValue {
  notifications: NotificationItem[];
  notify: ((options: NotifyOptions | React.ReactNode) => string) & {
    info: (message: React.ReactNode, options?: Omit<NotifyOptions, 'message' | 'severity'>) => string;
    success: (message: React.ReactNode, options?: Omit<NotifyOptions, 'message' | 'severity'>) => string;
    warning: (message: React.ReactNode, options?: Omit<NotifyOptions, 'message' | 'severity'>) => string;
    error: (message: React.ReactNode, options?: Omit<NotifyOptions, 'message' | 'severity'>) => string;
  };
  dismiss: (id: string) => void;
  clearAll: () => void;
}

export interface NotificationProviderProps {
  children: React.ReactNode;
  position?: 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left' | undefined;
  defaultDurationMs?: number | undefined;
  className?: string | undefined;
}

export interface ConfirmDialogProps {
  open: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  title?: React.ReactNode | undefined;
  titleKey?: string | undefined;
  message?: React.ReactNode | undefined;
  messageKey?: string | undefined;
  confirmLabel?: React.ReactNode | undefined;
  confirmLabelKey?: string | undefined;
  cancelLabel?: React.ReactNode | undefined;
  cancelLabelKey?: string | undefined;
  destructive?: boolean | undefined;
  loading?: boolean | undefined;
  triggerRef?: React.RefObject<HTMLElement | null> | undefined;
  id?: string | undefined;
  className?: string | undefined;
}

export interface ErrorBoundaryProps {
  children: React.ReactNode;
  fallback?: React.ReactNode | ((error: Error, reset: () => void) => React.ReactNode) | undefined;
  onError?: ((error: Error, errorInfo: React.ErrorInfo) => void) | undefined;
  onReset?: (() => void) | undefined;
  title?: React.ReactNode | undefined;
  titleKey?: string | undefined;
  description?: React.ReactNode | undefined;
  descriptionKey?: string | undefined;
  className?: string | undefined;
}

export interface ErrorFeedbackProps extends React.HTMLAttributes<HTMLDivElement> {
  error?: unknown | undefined;
  code?: string | undefined;
  fallbackMessage?: string | undefined;
  onRetry?: (() => void) | undefined;
  dismissible?: boolean | undefined;
  onDismiss?: (() => void) | undefined;
  className?: string | undefined;
}
