import React from 'react';
import { useTranslation } from 'react-i18next';
import {
  RecentActivityList,
  type BadgeVariant,
  type RecentActivityItem,
} from '@krona/ui';
import type { RouteId } from '../../types/navigation.js';
import type { OrderStatusType, RecentOrder } from '../types.js';

export interface RecentOrdersCardProps {
  orders: RecentOrder[];
  onNavigate?: ((route: RouteId) => void) | undefined;
  className?: string;
}

function getBadgeVariant(status: OrderStatusType): BadgeVariant {
  switch (status) {
    case 'ready':
    case 'paid':
      return 'success';
    case 'cooking':
      return 'warning';
    case 'inTransit':
      return 'info';
    case 'assembly':
    default:
      return 'default';
  }
}

export function RecentOrdersCard({
  orders,
  onNavigate,
  className = '',
}: RecentOrdersCardProps): React.JSX.Element {
  const { t } = useTranslation('common');

  const items: RecentActivityItem[] = orders.map((order) => ({
    id: order.id,
    title: `${order.orderNumber} ${order.customerName}`,
    subtitle: order.time,
    timestamp: t(`dashboard.orders.fulfillment.${order.fulfillment}`),
    money: order.amount,
    status: t(`dashboard.orders.status.${order.status}`),
    statusVariant: getBadgeVariant(order.status),
    onClick: onNavigate ? () => onNavigate('orders') : undefined,
  }));

  const viewAllAction = {
    label: t('dashboard.recent.viewAll'),
    onClick: () => {
      onNavigate?.('orders');
    },
  };

  return (
    <RecentActivityList
      items={items}
      title={t('dashboard.recent.title')}
      viewAllAction={viewAllAction}
      className={className}
    />
  );
}
