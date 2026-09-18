import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Badge,
  Card,
  createColumnHelper,
  DataTable,
  EmptyState,
  ErrorState,
  LoadingState,
  MoneyValue,
  type BadgeVariant,
  type ColumnDef,
} from '@krona/ui';
import type { Cursor } from '@krona/contracts';
import { useAuthSafe } from '../auth/index.js';
import { DEFAULT_DEMO_ORDERS } from './demo-orders.js';
import { OrderDetailsCard } from './OrderDetailsCard.js';
import { OrdersApiClient } from './orders-api-client.js';
import type { OrderDto, OrderSortField, OrdersServiceInterface } from './types.js';

export interface OrdersScreenProps {
  ordersService?: OrdersApiClient | OrdersServiceInterface | undefined;
  orderId?: string | null | undefined;
  initialOrders?: readonly OrderDto[] | undefined;
  initialCursor?: Cursor | string | null | undefined;
  initialHasMore?: boolean | undefined;
  initialLoading?: boolean | undefined;
  initialError?: string | null | undefined;
  initialQuery?: string | undefined;
  debounceMs?: number | undefined;
  onNavigateBack?: (() => void) | undefined;
  onSelectOrder?: ((orderId: string) => void) | undefined;
  className?: string | undefined;
}

export interface ParsedOrdersHash {
  orderId: string | null;
  query: string;
  cursor: string | null;
}

export function parseOrdersHash(_hash: string): ParsedOrdersHash {
  throw new Error('не реализовано: parseOrdersHash');
}

export function buildOrdersHash(_options: {
  orderId?: string | null | undefined;
  query?: string | undefined;
  cursor?: string | null | undefined;
}): string {
  throw new Error('не реализовано: buildOrdersHash');
}

function getStatusBadgeVariant(status: string): BadgeVariant {
  switch (status.toLowerCase()) {
    case 'ready':
    case 'paid':
    case 'completed':
      return 'success';
    case 'cooking':
    case 'in_progress':
    case 'inprogress':
      return 'warning';
    case 'intransit':
    case 'in_transit':
      return 'info';
    case 'assembly':
    case 'new':
    default:
      return 'default';
  }
}

export function OrdersScreen({
  ordersService,
  orderId: propOrderId,
  initialOrders,
  initialLoading,
  initialError,
  onNavigateBack,
  onSelectOrder,
  className = '',
}: OrdersScreenProps): React.JSX.Element {
  const { t } = useTranslation('orders');
  const auth = useAuthSafe();
  const accessToken = auth?.tokens?.accessToken;

  const defaultService = useMemo<OrdersApiClient>(() => {
    return new OrdersApiClient({
      getAccessToken: accessToken ? () => accessToken : undefined,
    });
  }, [accessToken]);

  const service = ordersService ?? defaultService;

  const initialFromHash = useMemo(() => {
    if (typeof window !== 'undefined') {
      return parseOrdersHash(window.location.hash);
    }
    return { orderId: null };
  }, []);

  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(
    () => propOrderId ?? initialFromHash.orderId,
  );

  const [orders, setOrders] = useState<readonly OrderDto[]>(() => {
    if (initialOrders !== undefined) return initialOrders;
    return DEFAULT_DEMO_ORDERS;
  });

  const [isLoading, setIsLoading] = useState<boolean>(
    () => initialLoading ?? false,
  );
  const [error, setError] = useState<string | null>(() => initialError ?? null);
  const [singleOrder, setSingleOrder] = useState<OrderDto | null>(null);

  useEffect(() => {
    if (propOrderId !== undefined) {
      setSelectedOrderId(propOrderId);
    }
  }, [propOrderId]);

  useEffect(() => {
    if (initialOrders !== undefined) {
      setOrders(initialOrders);
    }
  }, [initialOrders]);

  const loadOrders = useCallback(async () => {
    if (initialOrders !== undefined) return;
    setIsLoading(true);
    setError(null);
    try {
      const res = await service.listOrders();
      const items = Array.isArray(res) ? res : (res?.items ?? []);
      setOrders(items);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoading(false);
    }
  }, [service, initialOrders]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const handleHashChange = () => {
      const parsed = parseOrdersHash(window.location.hash);
      if (parsed.orderId !== selectedOrderId) {
        setSelectedOrderId(parsed.orderId);
      }
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => {
      window.removeEventListener('hashchange', handleHashChange);
    };
  }, [selectedOrderId]);

  const handleSelectOrder = useCallback(
    (id: string) => {
      setSelectedOrderId(id);
      onSelectOrder?.(id);
      if (typeof window !== 'undefined') {
        try {
          window.location.hash = `#/orders/${encodeURIComponent(id)}`;
        } catch {
          // ignore
        }
      }
    },
    [onSelectOrder],
  );

  const handleBackToList = useCallback(() => {
    setSelectedOrderId(null);
    setSingleOrder(null);
    onNavigateBack?.();
    if (typeof window !== 'undefined') {
      try {
        window.location.hash = '#/orders';
      } catch {
        // ignore
      }
    }
  }, [onNavigateBack]);

  const selectedOrder = useMemo(() => {
    if (!selectedOrderId) return null;
    const found = orders.find((o) => o.id === selectedOrderId);
    return found ?? singleOrder;
  }, [selectedOrderId, orders, singleOrder]);

  useEffect(() => {
    if (!selectedOrderId || selectedOrder) return;
    let active = true;
    Promise.resolve(service.getOrder(selectedOrderId))
      .then((ord) => {
        if (active && ord) {
          setSingleOrder(ord);
        }
      })
      .catch(() => {
        // ignore
      });
    return () => {
      active = false;
    };
  }, [selectedOrderId, selectedOrder, service]);

  const helper = createColumnHelper<OrderDto, OrderSortField>();

  const columns = useMemo<ColumnDef<OrderDto, OrderSortField>[]>(() => {
    return [
      helper.accessor('orderNumber', {
        id: 'orderNumber',
        headerKey: 'orders:columns.number',
        header: t('orders:columns.number'),
        sortable: true,
        sortField: 'orderNumber',
        cell: (info) => (
          <span
            data-testid={`order-number-${info.row.id}`}
            style={{
              fontWeight: 600,
              color: 'var(--krona-text-primary, #252824)',
            }}
          >
            {info.row.orderNumber}
          </span>
        ),
      }),
      helper.accessor('customerName', {
        id: 'customerName',
        headerKey: 'orders:columns.customer',
        header: t('orders:columns.customer'),
        sortable: true,
        sortField: 'customerName',
        cell: (info) => (
          <span
            data-testid={`order-customer-${info.row.id}`}
            style={{ color: 'var(--krona-text-primary, #252824)' }}
          >
            {info.row.customerName}
          </span>
        ),
      }),
      helper.accessor('date', {
        id: 'date',
        headerKey: 'orders:columns.date',
        header: t('orders:columns.date'),
        sortable: true,
        sortField: 'date',
        cell: (info) => (
          <span
            data-testid={`order-date-${info.row.id}`}
            style={{ color: 'var(--krona-text-secondary, #575A53)' }}
          >
            {info.row.date}
          </span>
        ),
      }),
      helper.accessor('status', {
        id: 'status',
        headerKey: 'orders:columns.status',
        header: t('orders:columns.status'),
        sortable: true,
        sortField: 'status',
        cell: (info) => {
          const status = info.row.status;
          const statusLabel =
            t(`orders:status.${status}`, { defaultValue: '' }) ||
            status;

          return (
            <span data-testid={`order-status-${info.row.id}`}>
              <Badge variant={getStatusBadgeVariant(status)}>
                {statusLabel}
              </Badge>
            </span>
          );
        },
      }),
      helper.accessor('amount', {
        id: 'amount',
        headerKey: 'orders:columns.amount',
        header: t('orders:columns.amount'),
        sortable: true,
        sortField: 'amount',
        cell: (info) => (
          <span
            data-testid={`order-amount-${info.row.id}`}
            style={{ fontWeight: 500 }}
          >
            <MoneyValue value={info.row.amount} />
          </span>
        ),
      }),
    ];
  }, [helper, t]);

  if (selectedOrderId && selectedOrder) {
    return (
      <OrderDetailsCard
        order={selectedOrder}
        onBack={handleBackToList}
        className={className}
      />
    );
  }

  return (
    <div
      className={`krona-orders-screen ${className}`.trim()}
      data-testid="orders-screen-container"
      style={{
        padding: '24px',
        maxWidth: '1200px',
        margin: '0 auto',
        width: '100%',
        boxSizing: 'border-box',
      }}
    >
      <Card
        header={
          <div
            style={{
              padding: '16px 20px',
              borderBottom: '1px solid var(--krona-border, #D8D5CB)',
            }}
          >
            <h1
              data-testid="orders-screen-title"
              style={{
                margin: 0,
                fontSize: '20px',
                fontWeight: 600,
                color: 'var(--krona-text-primary, #252824)',
              }}
            >
              {t('orders:title')}
            </h1>
            <p
              style={{
                margin: '4px 0 0 0',
                fontSize: '14px',
                color: 'var(--krona-text-muted, #72776E)',
              }}
            >
              {t('orders:subtitle')}
            </p>
          </div>
        }
      >
        {isLoading && orders.length === 0 ? (
          <div style={{ padding: '32px 20px' }}>
            <LoadingState />
          </div>
        ) : error && orders.length === 0 ? (
          <div style={{ padding: '32px 20px' }}>
            <ErrorState
              title={t('orders:error.title')}
              message={error}
              onRetry={loadOrders}
              retryLabel={t('orders:error.retry')}
            />
          </div>
        ) : orders.length === 0 ? (
          <div style={{ padding: '32px 20px' }} data-testid="orders-empty-state">
            <EmptyState
              title={t('orders:empty.title')}
              description={t('orders:empty.description')}
            />
          </div>
        ) : (
          <div data-testid="orders-table-wrapper">
            <DataTable<OrderDto, OrderSortField>
              columns={columns}
              data={orders}
              getRowId={(row) => row.id}
              onRowClick={(row) => handleSelectOrder(row.id)}
              emptyTitle={t('orders:empty.title')}
              emptyDescription={t('orders:empty.description')}
              isLoading={isLoading}
              error={error}
              onRetry={loadOrders}
            />
          </div>
        )}
      </Card>
    </div>
  );
}
