import React from 'react';
import { useTranslation } from 'react-i18next';
import { Card, MoneyValue } from '@krona/ui';
import type { BranchMetric } from '../types.js';

export interface BranchMetricsCardProps {
  metrics: BranchMetric[];
  className?: string;
}

export function BranchMetricsCard({
  metrics,
  className = '',
}: BranchMetricsCardProps): React.JSX.Element {
  const { t } = useTranslation('common');

  return (
    <Card
      className={`krona-branch-metrics-card ${className}`.trim()}
      data-testid="branch-metrics-card"
      header={
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid var(--krona-border, #E5E7EB)',
          }}
        >
          <h3
            style={{
              margin: 0,
              fontSize: '16px',
              fontWeight: 600,
              color: 'var(--krona-text-primary, #1F2937)',
            }}
            data-testid="branch-metrics-title"
          >
            {t('dashboard.branches.title')}
          </h3>
        </div>
      }
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
        }}
        data-testid="branch-metrics-list"
      >
        {metrics.map((item, idx) => {
          const isLast = idx === metrics.length - 1;
          const isPositive = item.changePercent >= 0;
          const trendArrow = isPositive ? '\u2191' : '\u2193';
          const trendText = `${trendArrow} ${isPositive ? '+' : ''}${item.changePercent}%`;

          return (
            <div
              key={item.id}
              data-testid={`branch-metric-item-${item.id}`}
              style={{
                padding: '16px 20px',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
                borderBottom: isLast ? 'none' : '1px solid var(--krona-border, #F3F4F6)',
              }}
            >
              <div
                style={{
                  fontSize: '14px',
                  fontWeight: 500,
                  color: 'var(--krona-text-secondary, #4B5563)',
                }}
                data-testid={`branch-name-${item.id}`}
              >
                {t(item.nameKey, { defaultValue: item.nameFallback })}
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  justifyContent: 'space-between',
                  gap: '12px',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '12px' }}>
                  <span
                    style={{
                      fontSize: '18px',
                      fontWeight: 700,
                      color: 'var(--krona-text-primary, #1F2937)',
                    }}
                    data-testid={`branch-revenue-${item.id}`}
                  >
                    <MoneyValue value={item.revenue} />
                  </span>

                  <span
                    style={{
                      fontSize: '13px',
                      color: 'var(--krona-text-secondary, #6B7280)',
                    }}
                    data-testid={`branch-orders-${item.id}`}
                  >
                    {t('dashboard.branches.ordersCount', { count: item.ordersCount })}
                  </span>
                </div>

                <span
                  style={{
                    fontSize: '13px',
                    fontWeight: 600,
                    color: isPositive ? 'var(--krona-color-success, #16A34A)' : 'var(--krona-color-danger, #DC2626)',
                  }}
                  data-testid={`branch-trend-${item.id}`}
                >
                  {trendText}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
