/**
 * @krona/ui - QuickActionsGrid Component (W-45)
 * Dashboard grid widget for primary actions with loading, empty, and error states.
 */

import React from 'react';
import { t } from '@krona/config/i18n';
import type { QuickActionsGridProps } from './types.js';
import { QuickActionTile } from './QuickActionTile.js';
import { Skeleton } from '../components/Skeleton.js';

export function QuickActionsGrid({
  actions,
  title,
  loading = false,
  error = null,
  onRetry,
  emptyText,
  columns = 4,
  className = '',
}: QuickActionsGridProps): React.JSX.Element {
  const resolvedTitle = title || t('dashboard.quickActions.title');

  return (
    <div
      className={`krona-quick-actions-card ${className}`.trim()}
      role="region"
      aria-label={resolvedTitle}
    >
      {resolvedTitle && (
        <div className="krona-quick-actions-header">
          <span className="krona-quick-actions-title">{resolvedTitle}</span>
        </div>
      )}

      {loading ? (
        <div className="krona-quick-actions-grid krona-quick-actions-grid--loading">
          {[1, 2, 3, 4].map((n) => (
            <div key={`skel-action-${n}`} className="krona-quick-action-skeleton">
              <Skeleton variant="rectangular" width="100%" height="80px" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="krona-quick-actions-body krona-quick-actions-body--error" role="alert">
          <span className="krona-quick-actions-error-msg">
            {typeof error === 'string' ? error : error.message || t('dashboard.states.error')}
          </span>
          {onRetry && (
            <button
              type="button"
              className="krona-btn krona-btn--secondary krona-btn--sm"
              onClick={onRetry}
            >
              {t('dashboard.states.retry')}
            </button>
          )}
        </div>
      ) : actions.length === 0 ? (
        <div className="krona-quick-actions-body krona-quick-actions-body--empty">
          <span className="krona-quick-actions-empty-text">
            {emptyText || t('dashboard.quickActions.empty')}
          </span>
        </div>
      ) : (
        <div
          className={`krona-quick-actions-grid krona-quick-actions-grid--cols-${columns}`}
          role="group"
          aria-label={resolvedTitle}
        >
          {actions.map((action) => (
            <QuickActionTile key={action.id} action={action} />
          ))}
        </div>
      )}
    </div>
  );
}
