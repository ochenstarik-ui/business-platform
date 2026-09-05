import React from 'react';
import { t } from '@krona/config/i18n';
import { formatErrorMessage } from '../feedback/formatError.js';
import type { ErrorFeedbackProps } from '../feedback/types.js';

export function ErrorFeedback({
  error,
  code,
  fallbackMessage,
  onRetry,
  dismissible = false,
  onDismiss,
  className = '',
  ...rest
}: ErrorFeedbackProps): React.JSX.Element {
  const safeMessage = formatErrorMessage(error ?? code, fallbackMessage);

  return (
    <div
      role="alert"
      className={`krona-alert krona-alert--danger ${className}`.trim()}
      {...rest}
    >
      <span className="krona-alert-icon" aria-hidden="true">
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="10" />
          <line x1="12" y1="8" x2="12" y2="12" />
          <line x1="12" y1="16" x2="12.01" y2="16" />
        </svg>
      </span>

      <div className="krona-alert-content" style={{ flexGrow: 1 }}>
        <p className="krona-alert-message" style={{ margin: 0 }}>
          {safeMessage}
        </p>

        {onRetry && (
          <div style={{ marginTop: 'var(--krona-space-2, 8px)' }}>
            <button
              type="button"
              className="krona-btn krona-btn--tertiary krona-btn--sm"
              onClick={onRetry}
            >
              {t('ui.common.retry')}
            </button>
          </div>
        )}
      </div>

      {dismissible && onDismiss && (
        <button
          type="button"
          aria-label={t('ui.alert.dismiss')}
          className="krona-alert-close"
          onClick={onDismiss}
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
