import React from 'react';
import { useTranslation } from 'react-i18next';
import { MetricTile, MoneyValue } from '@krona/ui';
import type { DashboardKpis } from '../types.js';

export interface KpiRowProps {
  kpis: DashboardKpis;
  className?: string;
}

export function KpiRow({ kpis, className = '' }: KpiRowProps): React.JSX.Element {
  const { t } = useTranslation('common');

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
      <MetricTile
        testId="kpi-card-revenue"
        title={t('dashboard.metrics.revenue')}
        money={kpis.revenue.current}
        change={{ percent: kpis.revenue.changePercent }}
        comparison={{ value: <MoneyValue value={kpis.revenue.yesterday} /> }}
      />

      <MetricTile
        testId="kpi-card-orders"
        title={t('dashboard.metrics.orders')}
        value={kpis.orders.current.toLocaleString()}
        change={{ percent: kpis.orders.changePercent }}
        comparison={{ value: kpis.orders.yesterday.toLocaleString() }}
      />

      <MetricTile
        testId="kpi-card-avg-check"
        title={t('dashboard.metrics.averageCheck')}
        money={kpis.avgCheck.current}
        change={{ percent: kpis.avgCheck.changePercent }}
        comparison={{ value: <MoneyValue value={kpis.avgCheck.yesterday} /> }}
      />

      <MetricTile
        testId="kpi-card-new-clients"
        title={t('dashboard.metrics.newCustomers')}
        value={kpis.newClients.current.toLocaleString()}
        change={{ percent: kpis.newClients.changePercent }}
        comparison={{ value: kpis.newClients.yesterday.toLocaleString() }}
      />
    </div>
  );
}
