import React from 'react';
import type { OrdersApiClient } from './orders-api-client.js';
import type { OrderDto, OrdersServiceInterface } from './types.js';

export interface OrdersScreenProps {
  ordersService?: OrdersApiClient | OrdersServiceInterface | undefined;
  orderId?: string | null | undefined;
  initialOrders?: readonly OrderDto[] | undefined;
  initialLoading?: boolean | undefined;
  initialError?: string | null | undefined;
  onNavigateBack?: (() => void) | undefined;
  onSelectOrder?: ((orderId: string) => void) | undefined;
  className?: string | undefined;
}

export function OrdersScreen(_props: OrdersScreenProps): React.JSX.Element {
  throw new Error('Not implemented');
}
