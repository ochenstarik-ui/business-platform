import React from 'react';
import { useTranslation } from 'react-i18next';
import { RevenueOrdersChart, type RevenueOrdersDataPoint } from '@krona/ui';
import type { HourlyRevenuePoint } from '../types.js';

export interface RevenueChartSlotProps {
  data: HourlyRevenuePoint[];
  className?: string;
}

export function RevenueChartSlot({
  data,
  className = '',
}: RevenueChartSlotProps): React.JSX.Element {
  const { t } = useTranslation('common');

  const chartData: RevenueOrdersDataPoint[] = data.map((item) => ({
    date: item.time,
    label: item.time,
    revenueMinor: item.revenueMoney ? item.revenueMoney.amount_minor : String(item.revenue * 100),
    ordersCount: item.orders,
  }));

  return (
    <RevenueOrdersChart
      data={chartData}
      title={t('dashboard.charts.revenueOrdersTitle')}
      currencyCode="RUB"
      className={className}
    />
  );
}
