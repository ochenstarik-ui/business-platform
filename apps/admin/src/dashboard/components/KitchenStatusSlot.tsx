import React from 'react';
import { useTranslation } from 'react-i18next';
import { DonutChart, type DonutChartSegment } from '@krona/ui';
import type { KitchenStatus } from '../types.js';

export interface KitchenStatusSlotProps {
  kitchenStatus: KitchenStatus;
  className?: string;
}

export function KitchenStatusSlot({
  kitchenStatus,
  className = '',
}: KitchenStatusSlotProps): React.JSX.Element {
  const { t } = useTranslation('common');

  const segments: DonutChartSegment[] = [
    {
      id: 'new',
      label: t('dashboard.charts.kitchenNew'),
      value: kitchenStatus.newCount,
      color: 'var(--krona-chart-2)',
    },
    {
      id: 'preparing',
      label: t('dashboard.charts.kitchenPreparing'),
      value: kitchenStatus.preparingCount,
      color: 'var(--krona-chart-1)',
    },
    {
      id: 'ready',
      label: t('dashboard.charts.kitchenReady'),
      value: kitchenStatus.readyCount,
      color: 'var(--krona-chart-3)',
    },
  ];

  return (
    <DonutChart
      data={segments}
      title={t('dashboard.charts.kitchenStatusTitle')}
      centerValue={kitchenStatus.inProgress}
      centerLabel={t('dashboard.charts.kitchenInProgress')}
      className={className}
    />
  );
}
