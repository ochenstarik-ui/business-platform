import React from 'react';
import { useI18n } from '../i18n.js';
import { Button } from './Button.js';

export interface ErrorStateProps {
  icon?: React.ReactNode;
  title?: React.ReactNode;
  message?: React.ReactNode;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}

export function ErrorState({
  icon,
  title,
  message,
  onRetry,
  retryLabel,
  className = '',
}: ErrorStateProps): React.JSX.Element {
  const { t } = useI18n();

  const displayTitle = title ?? t('ui.error.title', 'Произошла ошибка');
  const displayMsg = message ?? t('ui.error.description', 'Не удалось выполнить действие. Попробуйте еще раз.');
  const displayRetry = retryLabel ?? t('ui.common.retry', 'Повторить');

  return (
    <div role="alert" className={`krona-error-state ${className}`.trim()}>
      <div className="krona-error-state-icon" aria-hidden="true">
        {icon ?? (
          <svg
            width="48"
            height="48"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
        )}
      </div>
      <h3 className="krona-error-state-title">{displayTitle}</h3>
      <p className="krona-error-state-msg">{displayMsg}</p>
      {onRetry && (
        <Button variant="secondary" onClick={onRetry}>
          {displayRetry}
        </Button>
      )}
    </div>
  );
}
