import React from 'react';
import { useTranslation } from 'react-i18next';
import { Card, MoneyValue } from '@krona/ui';
import type { DashboardKpis } from '../types.js';

export interface KpiRowProps {
  kpis: DashboardKpis;
  className?: string;
}

interface SingleKpiCardProps {
  title: string;
  value: React.ReactNode;
  changePercent: number;
  comparisonLabel: string;
  comparisonValue: React.ReactNode;
  testIdPrefix: string;
}

function SingleKpiCard({
  title,
  value,
  changePercent,
  comparisonLabel,
  comparisonValue,
  testIdPrefix,
}: SingleKpiCardProps): React.JSX.Element {
  const isPositive = changePercent >= 0;
  const trendArrow = isPositive ? '\u2191' : '\u2193';
  const trendText = `${trendArrow} ${isPositive ? '+' : ''}${changePercent}%`;

  return (
    <Card className="krona-kpi-card" data-testid={`kpi-card-${testIdPrefix}`}>
      <div
        style={{
          padding: '16px 20px',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          height: '100%',
          boxSizing: 'border-box',
        }}
      >
        <span
          style={{
            fontSize: '13px',
            color: 'var(--krona-text-secondary, #6B7280)',
            fontWeight: 500,
          }}
          data-testid={`kpi-title-${testIdPrefix}`}
        >
          {title}
        </span>

        <div
          style={{
            display: 'flex',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            gap: '8px',
            marginTop: '2px',
          }}
        >
          <span
            style={{
              fontSize: '24px',
              fontWeight: 700,
              lineHeight: 1.2,
              color: 'var(--krona-text-primary, #1F2937)',
            }}
            data-testid={`kpi-value-${testIdPrefix}`}
          >
            {value}
          </span>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            marginTop: '4px',
            fontSize: '12px',
          }}
        >
          <span
            style={{
              fontWeight: 600,
              color: isPositive ? 'var(--krona-color-success, #16A34A)' : 'var(--krona-color-danger, #DC2626)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '2px',
            }}
            data-testid={`kpi-trend-${testIdPrefix}`}
          >
            {trendText}
          </span>
          <span
            style={{
              color: 'var(--krona-text-secondary, #6B7280)',
            }}
            data-testid={`kpi-comparison-${testIdPrefix}`}
          >
            {comparisonLabel}: {comparisonValue}
          </span>
        </div>
      </div>
    </Card>
  );
}

export function KpiRow({ kpis, className = '' }: KpiRowProps): React.JSX.Element {
  const { t } = useTranslation('common');

  const comparisonLabel = t('dashboard.kpi.comparison');

  return (
    <div
      className={`krona-dashboard-kpis ${className}`.trim()}
      data-testid="dashboard-kpis-grid"
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
        gap: '16px',
        width: '100%',
      }}
    >
      <SingleKpiCard
        testIdPrefix="revenue"
        title={t('dashboard.kpi.revenue')}
        value={<MoneyValue value={kpis.revenue.current} />}
        changePercent={kpis.revenue.changePercent}
        comparisonLabel={comparisonLabel}
        comparisonValue={<MoneyValue value={kpis.revenue.yesterday} />}
      />

      <SingleKpiCard
        testIdPrefix="orders"
        title={t('dashboard.kpi.orders')}
        value={kpis.orders.current.toLocaleString()}
        changePercent={kpis.orders.changePercent}
        comparisonLabel={comparisonLabel}
        comparisonValue={kpis.orders.yesterday.toLocaleString()}
      />

      <SingleKpiCard
        testIdPrefix="avg-check"
        title={t('dashboard.kpi.avgCheck')}
        value={<MoneyValue value={kpis.avgCheck.current} />}
        changePercent={kpis.avgCheck.changePercent}
        comparisonLabel={comparisonLabel}
        comparisonValue={<MoneyValue value={kpis.avgCheck.yesterday} />}
      />

      <SingleKpiCard
        testIdPrefix="new-clients"
        title={t('dashboard.kpi.newClients')}
        value={kpis.newClients.current.toLocaleString()}
        changePercent={kpis.newClients.changePercent}
        comparisonLabel={comparisonLabel}
        comparisonValue={kpis.newClients.yesterday.toLocaleString()}
      />
    </div>
  );
}
