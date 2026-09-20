import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import {
  Badge,
  Card,
  createColumnHelper,
  DataTable,
  EmptyState,
  ErrorState,
  Input,
  LoadingState,
  MoneyValue,
  type BadgeVariant,
  type ColumnDef,
} from '@krona/ui';
import type { Cursor } from '@krona/contracts';
import { useAuthSafe } from '../auth/index.js';
import {
  describeHumanError,
  extractSkippedInfo,
  formatSkippedNotice,
  type SkippedRowInfo,
} from '../errors/index.js';
import { DEFAULT_DEMO_ORDERS } from './demo-orders.js';
import { OrderDetailsCard } from './OrderDetailsCard.js';
import { OrdersApiClient } from './orders-api-client.js';
import type { ListOrdersParams, OrderDto, OrderSortField, OrdersServiceInterface } from './types.js';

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

export function parseOrdersHash(hash: string): ParsedOrdersHash {
  const result: ParsedOrdersHash = {
    orderId: null,
    query: '',
    cursor: null,
  };

  if (!hash) return result;

  const queryIndex = hash.indexOf('?');
  const path = (queryIndex !== -1 ? hash.slice(0, queryIndex) : hash).replace(/^#\/?/, '');
  const parts = path.split('/');

  if (parts[0] === 'orders' && parts[1] && parts[1].length > 0) {
    result.orderId = decodeURIComponent(parts[1]);
  }

  const queryString = queryIndex !== -1 ? hash.slice(queryIndex + 1) : '';
  if (queryString) {
    const params = new URLSearchParams(queryString);
    const q = params.get('q');
    if (q) {
      result.query = q;
    }
    const cursor = params.get('cursor');
    if (cursor) {
      result.cursor = cursor;
    }
  }

  return result;
}

export function buildOrdersHash(options: {
  orderId?: string | null | undefined;
  query?: string | undefined;
  cursor?: string | null | undefined;
}): string {
  const params = new URLSearchParams();
  if (options.query && options.query.trim()) {
    params.set('q', options.query.trim());
  }
  if (options.cursor && options.cursor.trim()) {
    params.set('cursor', options.cursor.trim());
  }

  const basePath = options.orderId
    ? `#orders/${encodeURIComponent(options.orderId)}`
    : '#orders';

  const qStr = params.toString();
  return qStr ? `${basePath}?${qStr}` : basePath;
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
  initialCursor,
  initialHasMore,
  initialLoading,
  initialError,
  initialQuery,
  debounceMs = 200,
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
    return { orderId: null, query: '', cursor: null };
  }, []);

  const isMountedRef = React.useRef(false);
  const searchQueryRef = React.useRef<string>(initialQuery ?? initialFromHash.query);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && window.location.hash.includes('?')) {
        window.location.hash = window.location.hash.split('?')[0] || '';
      }
    };
  }, []);

  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(
    () => propOrderId ?? initialFromHash.orderId,
  );
  const [searchQuery, setSearchQuery] = useState<string>(
    () => initialQuery ?? initialFromHash.query,
  );
  const [appliedQuery, setAppliedQuery] = useState<string>(
    () => initialQuery ?? initialFromHash.query,
  );
  const appliedQueryRef = React.useRef<string>(appliedQuery);
  appliedQueryRef.current = appliedQuery;

  const [orders, setOrders] = useState<readonly OrderDto[]>(() => {
    if (initialOrders !== undefined) return initialOrders;
    if (!ordersService) return DEFAULT_DEMO_ORDERS;
    return [];
  });

  const [nextCursor, setNextCursor] = useState<Cursor | null>(() => {
    if (initialCursor) return initialCursor as Cursor;
    if (initialFromHash.cursor) return initialFromHash.cursor as unknown as Cursor;
    return null;
  });
  const [hasMore, setHasMore] = useState<boolean>(
    () => initialHasMore ?? Boolean(initialCursor ?? initialFromHash.cursor),
  );
  const [isLoading, setIsLoading] = useState<boolean>(
    () => initialLoading ?? false,
  );
  const [isFetchingNextPage, setIsFetchingNextPage] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(() => initialError ?? null);
  const [skippedCount, setSkippedCount] = useState<number>(0);
  const [skippedReasons, setSkippedReasons] = useState<readonly SkippedRowInfo[]>([]);
  const [singleOrder, setSingleOrder] = useState<OrderDto | null>(null);

  const loadOrders = useCallback(
    async (queryToFetch: string) => {
      setAppliedQuery(queryToFetch);
      if (initialOrders !== undefined) return;

      setIsLoading(true);
      setError(null);
      try {
        const params: ListOrdersParams = {
          query: queryToFetch,
        };
        const res = await service.listOrders(params);
        const items = Array.isArray(res) ? res : (res?.items ?? []);
        const rawNextCursor = Array.isArray(res) ? null : (res?.nextCursor ?? null);
        const resolvedHasMore = Array.isArray(res)
          ? false
          : Boolean(res?.hasMore ?? Boolean(rawNextCursor));
        const { skippedCount: pageSkippedCount, skippedReasons: pageSkippedReasons } =
          extractSkippedInfo(res);
        flushSync(() => {
          setOrders(items);
          setNextCursor(rawNextCursor ? (rawNextCursor as Cursor) : null);
          setHasMore(resolvedHasMore && Boolean(rawNextCursor));
          setSkippedCount(pageSkippedCount);
          setSkippedReasons(pageSkippedReasons);
        });
      } catch (err) {
        setError(describeHumanError(err));
        setSkippedCount(0);
        setSkippedReasons([]);
      } finally {
        setIsLoading(false);
      }
    },
    [service, initialOrders],
  );

  // Synchronize search query with debounce
  useEffect(() => {
    if (!isMountedRef.current) {
      isMountedRef.current = true;
      void loadOrders(searchQuery);
      return;
    }

    if (debounceMs <= 0) {
      void loadOrders(searchQuery);
      return;
    }

    const timer = setTimeout(() => {
      void loadOrders(searchQuery);
    }, debounceMs);

    return () => {
      clearTimeout(timer);
    };
  }, [searchQuery, debounceMs, loadOrders]);

  const updateUrl = useCallback(
    (nextQuery: string) => {
      if (typeof window === 'undefined') return;
      const targetHash = buildOrdersHash({ query: nextQuery });
      if (window.location.hash !== targetHash) {
        window.location.hash = targetHash;
      }
    },
    [],
  );

  const handleSearchChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const nextQuery = e.target.value;
      searchQueryRef.current = nextQuery;
      setSearchQuery(nextQuery);
      updateUrl(nextQuery);
    },
    [updateUrl],
  );

  // Sync prop changes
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

  useEffect(() => {
    if (initialQuery !== undefined) {
      searchQueryRef.current = initialQuery;
      setSearchQuery(initialQuery);
    }
  }, [initialQuery]);

  useEffect(() => {
    if (initialLoading !== undefined) {
      setIsLoading(initialLoading);
    }
  }, [initialLoading]);

  useEffect(() => {
    if (initialError !== undefined) {
      setError(initialError);
    }
  }, [initialError]);

  useEffect(() => {
    if (initialCursor !== undefined) {
      setNextCursor(initialCursor ? (initialCursor as Cursor) : null);
    }
  }, [initialCursor]);

  useEffect(() => {
    if (initialHasMore !== undefined) {
      setHasMore(initialHasMore);
    }
  }, [initialHasMore]);

  const handleRetry = useCallback(async () => {
    void loadOrders(appliedQueryRef.current);
  }, [loadOrders]);

  const handleLoadMore = useCallback(
    async (cursor: Cursor | string) => {
      if (isFetchingNextPage || !cursor) return;
      setIsFetchingNextPage(true);
      try {
        const params: ListOrdersParams = {
          cursor: String(cursor),
          query: appliedQueryRef.current,
        };
        const res = await service.listOrders(params);
        const newItems = Array.isArray(res) ? res : (res?.items ?? []);
        const rawNextCursor = Array.isArray(res) ? null : (res?.nextCursor ?? null);
        const resolvedHasMore = Array.isArray(res)
          ? false
          : Boolean(res?.hasMore ?? Boolean(rawNextCursor));
        const { skippedCount: pageSkippedCount, skippedReasons: pageSkippedReasons } =
          extractSkippedInfo(res);
        setOrders((prev) => [...prev, ...newItems]);
        setNextCursor(rawNextCursor ? (rawNextCursor as Cursor) : null);
        setHasMore(resolvedHasMore && Boolean(rawNextCursor));
        setSkippedCount((prev) => prev + pageSkippedCount);
        setSkippedReasons((prev) => [...prev, ...pageSkippedReasons]);
      } catch (err) {
        setError(describeHumanError(err));
      } finally {
        setIsFetchingNextPage(false);
      }
    },
    [isFetchingNextPage, service],
  );

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const handleHashChange = () => {
      const parsed = parseOrdersHash(window.location.hash);
      if (parsed.orderId !== selectedOrderId) {
        setSelectedOrderId(parsed.orderId);
      }
      if (parsed.query !== searchQueryRef.current) {
        searchQueryRef.current = parsed.query;
        setSearchQuery(parsed.query);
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
          window.location.hash = buildOrdersHash({
            orderId: id,
            query: searchQuery,
          });
        } catch {
          // ignore
        }
      }
    },
    [onSelectOrder, searchQuery],
  );

  const handleBackToList = useCallback(() => {
    setSelectedOrderId(null);
    setSingleOrder(null);
    onNavigateBack?.();
    if (typeof window !== 'undefined') {
      try {
        window.location.hash = buildOrdersHash({
          query: searchQuery,
        });
      } catch {
        // ignore
      }
    }
  }, [onNavigateBack, searchQuery]);

  const displayedOrders = useMemo(() => {
    if (initialOrders !== undefined) {
      let result = [...orders];
      if (appliedQuery.trim()) {
        const q = appliedQuery.trim().toLowerCase();
        result = result.filter(
          (o) =>
            (o.orderNumber ?? '').toLowerCase().includes(q) ||
            (o.customerName ?? '').toLowerCase().includes(q) ||
            (o.id ?? '').toLowerCase().includes(q),
        );
      }
      return result;
    }
    return orders;
  }, [orders, initialOrders, appliedQuery]);

  const selectedOrder = useMemo(() => {
    if (!selectedOrderId) return null;
    const found =
      displayedOrders.find((o) => o.id === selectedOrderId) ??
      orders.find((o) => o.id === selectedOrderId);
    return found ?? singleOrder;
  }, [selectedOrderId, displayedOrders, orders, singleOrder]);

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
      <div
        className="krona-orders-toolbar"
        data-testid="orders-toolbar"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '16px',
          marginBottom: '16px',
        }}
      >
        <div style={{ flex: 1, maxWidth: '380px' }}>
          <Input
            id="orders-search-input"
            data-testid="orders-search-input"
            aria-label={t('orders:search.label')}
            placeholder={t('orders:search.placeholder')}
            value={searchQuery}
            onChange={handleSearchChange}
          />
        </div>
      </div>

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
        {isLoading && displayedOrders.length === 0 ? (
          <div style={{ padding: '32px 20px' }}>
            <LoadingState />
          </div>
        ) : error && displayedOrders.length === 0 ? (
          <div style={{ padding: '32px 20px' }}>
            <ErrorState
              title={t('orders:error.title')}
              message={error}
              onRetry={handleRetry}
              retryLabel={t('orders:error.retry')}
            />
          </div>
        ) : displayedOrders.length === 0 ? (
          <div style={{ padding: '32px 20px' }} data-testid="orders-empty-state">
            <EmptyState
              title={t('orders:empty.title')}
              description={t('orders:empty.description')}
            />
          </div>
        ) : (
          <div data-testid="orders-table-wrapper">
            {skippedCount > 0 && (
              <div
                data-testid="orders-skipped-notice"
                role="status"
                style={{
                  padding: '10px 16px',
                  borderBottom: '1px solid var(--krona-border, #D8D5CB)',
                  backgroundColor: 'var(--krona-bg-warning, #FFFBEB)',
                  color: 'var(--krona-text-warning, #92400E)',
                  fontSize: '13px',
                }}
              >
                <span data-testid="skipped-records-notice">
                  {formatSkippedNotice({
                    shown: displayedOrders.length,
                    total: displayedOrders.length + skippedCount,
                    skippedCount,
                    skippedReasons,
                  })}
                </span>
              </div>
            )}
            <DataTable<OrderDto, OrderSortField>
              columns={columns}
              data={displayedOrders}
              getRowId={(row) => row.id}
              onRowClick={(row) => handleSelectOrder(row.id)}
              emptyTitle={t('orders:empty.title')}
              emptyDescription={t('orders:empty.description')}
              isLoading={isLoading}
              error={error}
              onRetry={handleRetry}
              nextCursor={nextCursor}
              hasMore={Boolean(hasMore && nextCursor)}
              onLoadMore={nextCursor ? handleLoadMore : undefined}
              isFetchingNextPage={isFetchingNextPage}
              footer={
                hasMore && nextCursor ? (
                  <span className="krona-sr-only" data-testid="orders-load-more-indicator">
                    {t('orders:pagination.loadMore')}
                  </span>
                ) : undefined
              }
            />
          </div>
        )}
      </Card>
    </div>
  );
}
