/**
 * @krona/ui - MetricTile Component (W-45)
 * Dashboard metric tile with value, label, trend change indicator, comparison line,
 * and robust loading/error/empty states.
 */

import React from 'react';
import { t } from '@krona/config/i18n';
import type { MetricTileProps, MetricChangeType } from './types.js';
import { MoneyValue } from '../components/MoneyValue.js';
import { Skeleton } from '../components/Skeleton.js';

export function MetricTile({
  title,
  value,
  money,
  change,
  comparison,
  icon,
  loading = false,
  error = null,
  onRetry,
  empty = false,
  emptyText,
  className = '',
  testId,
}: MetricTileProps): React.JSX.Element {
  // Determine trend direction
  let changeType: MetricChangeType = 'neutral';
  if (change?.type) {
    changeType = change.type;
  } else if (change?.percent !== undefined) {
    if (change.percent > 0) changeType = 'increase';
    else if (change.percent < 0) changeType = 'decrease';
    else changeType = 'neutral';
  }

  // Accessible description of trend change
  const changePercentAbs = change?.percent !== undefined ? Math.abs(change.percent) : undefined;
  let changeAriaText = '';
  if (changePercentAbs !== undefined) {
    if (changeType === 'increase') {
      changeAriaText = t('dashboard.change.increaseAria', { percent: changePercentAbs });
    } else if (changeType === 'decrease') {
      changeAriaText = t('dashboard.change.decreaseAria', { percent: changePercentAbs });
    } else {
      changeAriaText = t('dashboard.change.neutralAria');
    }
  }

  // Render content based on states
  return (
    <div
      className={`krona-metric-tile ${className}`.trim()}
      data-testid={testId}
      role="region"
      aria-label={title}
    >
      {/* Header: Title and optional icon */}
      <div className="krona-metric-tile-header">
        <span className="krona-metric-tile-title">{title}</span>
        {icon && <div className="krona-metric-tile-icon">{icon}</div>}
      </div>

      {/* Main Body */}
      {loading ? (
        <div className="krona-metric-tile-body krona-metric-tile-body--loading">
          <Skeleton variant="text" width="60%" height="32px" className="krona-metric-skeleton-val" />
          <div className="krona-metric-tile-footer">
            <Skeleton variant="text" width="40%" height="16px" />
          </div>
        </div>
      ) : error ? (
        <div className="krona-metric-tile-body krona-metric-tile-body--error" role="alert">
          <span className="krona-metric-tile-error-msg">
            {typeof error === 'string' ? error : error.message || t('dashboard.states.error')}
          </span>
          {onRetry && (
            <button
              type="button"
              className="krona-btn krona-btn--secondary krona-btn--sm krona-metric-retry-btn"
              onClick={onRetry}
            >
              {t('dashboard.states.retry')}
            </button>
          )}
        </div>
      ) : empty ? (
        <div className="krona-metric-tile-body krona-metric-tile-body--empty">
          <span className="krona-metric-tile-empty-text">
            {emptyText || t('dashboard.states.empty')}
          </span>
        </div>
      ) : (
        <div className="krona-metric-tile-body">
          <div className="krona-metric-tile-value">
            {money ? <MoneyValue value={money} /> : value}
          </div>

          <div className="krona-metric-tile-footer">
            {change && (
              <span
                className={`krona-metric-change krona-metric-change--${changeType}`}
                aria-label={changeAriaText || undefined}
              >
                <span className="krona-metric-change-arrow" aria-hidden="true">
                  {changeType === 'increase' ? '▲' : changeType === 'decrease' ? '▼' : '―'}
                </span>
                <span className="krona-metric-change-text">
                  {change.label ||
                    (changePercentAbs !== undefined
                      ? changeType === 'increase'
                        ? t('dashboard.change.increase', { percent: changePercentAbs })
                        : changeType === 'decrease'
                          ? t('dashboard.change.decrease', { percent: changePercentAbs })
                          : t('dashboard.change.neutral')
                      : String(change.value ?? ''))}
                </span>
              </span>
            )}

            {comparison && (
              <span className="krona-metric-comparison">
                <span className="krona-metric-comparison-label">
                  {comparison.label !== undefined
                    ? `${comparison.label}: `
                    : t('dashboard.metrics.comparisonYesterday', { value: '' })}
                </span>
                <span className="krona-metric-comparison-val">{comparison.value}</span>
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
