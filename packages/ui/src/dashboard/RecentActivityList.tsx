/**
 * @krona/ui - RecentActivityList Component (W-45)
 * Dashboard widget for displaying recent transactions, orders, and system activity
 * with icon, title, subtitle, amount, status badge, and loading/empty/error states.
 */

import React from 'react';
import { t } from '@krona/config/i18n';
import type { RecentActivityListProps } from './types.js';
import { MoneyValue } from '../components/MoneyValue.js';
import { Badge } from '../components/Badge.js';
import { Skeleton } from '../components/Skeleton.js';

export function RecentActivityList({
  items,
  title,
  loading = false,
  error = null,
  onRetry,
  emptyText,
  className = '',
  viewAllAction,
}: RecentActivityListProps): React.JSX.Element {
  const resolvedTitle = title || t('dashboard.recent.title');

  return (
    <div
      className={`krona-recent-card ${className}`.trim()}
      role="region"
      aria-label={resolvedTitle}
    >
      {/* Header */}
      <div className="krona-recent-header">
        <span className="krona-recent-title">{resolvedTitle}</span>
        {viewAllAction && !loading && !error && (
          <button
            type="button"
            className="krona-recent-view-all-btn"
            onClick={viewAllAction.onClick}
          >
            {viewAllAction.label || t('dashboard.recent.viewAll')}
          </button>
        )}
      </div>

      {/* Main Body */}
      {loading ? (
        <div className="krona-recent-body krona-recent-body--loading">
          {[1, 2, 3, 4].map((n) => (
            <div key={`skel-row-${n}`} className="krona-recent-skeleton-row">
              <Skeleton variant="circular" width="32px" height="32px" />
              <div className="krona-recent-skeleton-content">
                <Skeleton variant="text" width="50%" height="16px" />
                <Skeleton variant="text" width="30%" height="12px" />
              </div>
              <Skeleton variant="text" width="60px" height="16px" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="krona-recent-body krona-recent-body--error" role="alert">
          <span className="krona-recent-error-msg">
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
      ) : items.length === 0 ? (
        <div className="krona-recent-body krona-recent-body--empty">
          <span className="krona-recent-empty-text">
            {emptyText || t('dashboard.recent.empty')}
          </span>
        </div>
      ) : (
        <ul className="krona-recent-list" role="list">
          {items.map((item) => {
            const isClickable = Boolean(item.onClick);
            return (
              <li
                key={item.id}
                role="listitem"
                className={`krona-recent-item ${isClickable ? 'krona-recent-item--clickable' : ''}`.trim()}
                onClick={item.onClick}
                tabIndex={isClickable ? 0 : undefined}
                onKeyDown={
                  isClickable
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          item.onClick?.();
                        }
                      }
                    : undefined
                }
              >
                {/* Optional Icon */}
                {item.icon && (
                  <div className="krona-recent-item-icon" aria-hidden="true">
                    {item.icon}
                  </div>
                )}

                {/* Title & Subtitle */}
                <div className="krona-recent-item-main">
                  <span className="krona-recent-item-title">{item.title}</span>
                  {(item.subtitle || item.timestamp) && (
                    <span className="krona-recent-item-meta">
                      {item.subtitle}
                      {item.subtitle && item.timestamp && ' • '}
                      {item.timestamp}
                    </span>
                  )}
                </div>

                {/* Amount */}
                {(item.amount || item.money) && (
                  <div className="krona-recent-item-amount">
                    {item.money ? <MoneyValue value={item.money} /> : item.amount}
                  </div>
                )}

                {/* Status Badge */}
                {item.status && (
                  <div className="krona-recent-item-status">
                    <Badge variant={item.statusVariant || 'default'}>
                      {item.status}
                    </Badge>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
