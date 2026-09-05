import React from 'react';
import { useI18n } from '../i18n.js';

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title?: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className = '',
}: EmptyStateProps): React.JSX.Element {
  const { t } = useI18n();

  const displayTitle = title ?? t('ui.empty.title', 'Нет данных');
  const displayDesc = description ?? t('ui.empty.description', 'Данные для отображения отсутствуют');

  return (
    <div className={`krona-empty-state ${className}`.trim()}>
      <div className="krona-empty-state-icon" aria-hidden="true">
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
            <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
            <line x1="9" y1="9" x2="15" y2="15" />
            <line x1="15" y1="9" x2="9" y2="15" />
          </svg>
        )}
      </div>
      <h3 className="krona-empty-state-title">{displayTitle}</h3>
      <p className="krona-empty-state-desc">{displayDesc}</p>
      {action && <div className="krona-empty-state-action">{action}</div>}
    </div>
  );
}
