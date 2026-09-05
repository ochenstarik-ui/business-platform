import React, { forwardRef } from 'react';
import { useI18n } from '../i18n.js';

export type AlertSeverity = 'info' | 'success' | 'warning' | 'danger';

export interface AlertProps extends Omit<React.HTMLAttributes<HTMLDivElement>, 'title'> {
  severity?: AlertSeverity;
  title?: React.ReactNode;
  icon?: React.ReactNode;
  dismissible?: boolean;
  onClose?: () => void;
}

export const Alert = forwardRef<HTMLDivElement, AlertProps>(function Alert(
  {
    severity = 'info',
    title,
    icon,
    dismissible = false,
    onClose,
    children,
    className = '',
    ...rest
  },
  ref,
) {
  const { t } = useI18n();

  const alertClassNames = [
    'krona-alert',
    `krona-alert--${severity}`,
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const role = severity === 'danger' || severity === 'warning' ? 'alert' : 'status';

  return (
    <div ref={ref} role={role} className={alertClassNames} {...rest}>
      {icon && (
        <span aria-hidden="true" style={{ display: 'inline-flex', flexShrink: 0 }}>
          {icon}
        </span>
      )}
      <div className="krona-alert-content">
        {title && <div className="krona-alert-title">{title}</div>}
        {children}
      </div>
      {dismissible && (
        <button
          type="button"
          aria-label={t('ui.alert.dismiss', 'Закрыть оповещение')}
          className="krona-alert-close"
          onClick={onClose}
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
});
