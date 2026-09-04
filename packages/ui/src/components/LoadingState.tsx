import React from 'react';
import { useI18n } from '../i18n.js';

export type LoadingStateSize = 'sm' | 'md' | 'lg';

export interface LoadingStateProps {
  message?: React.ReactNode;
  overlay?: boolean;
  size?: LoadingStateSize;
  className?: string;
}

export function LoadingState({
  message,
  overlay = false,
  size = 'md',
  className = '',
}: LoadingStateProps): React.JSX.Element {
  const { t } = useI18n();
  const displayMessage = message ?? t('ui.common.loading', 'Загрузка...');

  const loadingClassNames = [
    'krona-loading-state',
    overlay ? 'krona-loading-state--overlay' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div role="status" aria-busy="true" aria-live="polite" className={loadingClassNames}>
      <div
        className={`krona-loading-spinner krona-loading-spinner--${size}`}
        aria-hidden="true"
      />
      {displayMessage && <div className="krona-loading-message">{displayMessage}</div>}
    </div>
  );
}
