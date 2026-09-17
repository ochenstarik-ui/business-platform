import React from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Card, MoneyValue, type BadgeVariant } from '@krona/ui';
import type { OrderDto, OrderItemDto } from './types.js';
import { calculateOrderTotalMinor } from './types.js';

export interface OrderDetailsCardProps {
  order: OrderDto;
  onBack?: (() => void) | undefined;
  className?: string | undefined;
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

export function OrderDetailsCard({
  order,
  onBack,
  className = '',
}: OrderDetailsCardProps): React.JSX.Element {
  const { t } = useTranslation(['orders', 'common']);

  const currency =
    order.amount?.currency_code ??
    (order.amount as unknown as { currency?: string })?.currency ??
    'RUB';
  const items: readonly OrderItemDto[] = order.items ?? [];
  const calculatedTotal =
    items.length > 0 ? calculateOrderTotalMinor(items) : (order.amount?.amount_minor ?? '0');

  const statusLabel =
    t(`orders:status.${order.status}`, { defaultValue: '' }) ||
    t(`common:dashboard.orders.status.${order.status}`, { defaultValue: '' }) ||
    order.status;

  return (
    <div
      className={`krona-order-details ${className}`.trim()}
      data-testid="order-details-card"
      style={{
        padding: '24px',
        maxWidth: '1200px',
        margin: '0 auto',
        width: '100%',
        boxSizing: 'border-box',
      }}
    >
      <div style={{ marginBottom: '16px' }}>
        <Button
          variant="secondary"
          size="sm"
          data-testid="order-back-to-list-btn"
          onClick={onBack}
        >
          {t('orders:details.backToList')}
        </Button>
      </div>

      <Card
        header={
          <div
            style={{
              padding: '16px 20px',
              borderBottom: '1px solid var(--krona-border, #D8D5CB)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px',
            }}
          >
            <div>
              <h2
                data-testid="order-details-title"
                style={{
                  margin: 0,
                  fontSize: '18px',
                  fontWeight: 600,
                  color: 'var(--krona-text-primary, #252824)',
                }}
              >
                {t('orders:details.title')} {order.orderNumber}
              </h2>
              <div
                data-testid="order-details-meta"
                style={{
                  marginTop: '4px',
                  fontSize: '14px',
                  color: 'var(--krona-text-muted, #72776E)',
                  display: 'flex',
                  gap: '16px',
                  flexWrap: 'wrap',
                }}
              >
                <span data-testid="order-customer-name">{order.customerName}</span>
                <span data-testid="order-date">{order.date}</span>
              </div>
            </div>
            <div data-testid="order-status-badge">
              <Badge variant={getStatusBadgeVariant(order.status)}>
                {statusLabel}
              </Badge>
            </div>
          </div>
        }
      >
        <div style={{ padding: '20px' }}>
          <h3
            style={{
              margin: '0 0 16px 0',
              fontSize: '16px',
              fontWeight: 600,
              color: 'var(--krona-text-primary, #252824)',
            }}
          >
            {t('orders:details.items')}
          </h3>

          <div
            style={{
              width: '100%',
              overflowX: 'auto',
            }}
          >
            <table
              data-testid="order-items-table"
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                textAlign: 'left',
                fontSize: '14px',
              }}
            >
              <thead>
                <tr
                  style={{
                    borderBottom: '1px solid var(--krona-border, #D8D5CB)',
                    color: 'var(--krona-text-muted, #72776E)',
                  }}
                >
                  <th style={{ padding: '10px 12px', fontWeight: 500 }}>
                    {t('orders:details.item')}
                  </th>
                  <th style={{ padding: '10px 12px', fontWeight: 500, textAlign: 'center' }}>
                    {t('orders:details.quantity')}
                  </th>
                  <th style={{ padding: '10px 12px', fontWeight: 500, textAlign: 'right' }}>
                    {t('orders:details.price')}
                  </th>
                  <th style={{ padding: '10px 12px', fontWeight: 500, textAlign: 'right' }}>
                    {t('orders:details.total')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const lineTotalMinor =
                    item.totalMinor !== undefined && item.totalMinor !== null && item.totalMinor !== ''
                      ? item.totalMinor
                      : (BigInt(item.priceMinor ?? '0') * BigInt(item.quantity?.toString() ?? '1')).toString();

                  return (
                    <tr
                      key={item.id}
                      data-testid={`order-item-row-${item.id}`}
                      style={{
                        borderBottom: '1px solid var(--krona-border-subtle, #EDEBE8)',
                      }}
                    >
                      <td style={{ padding: '12px', color: 'var(--krona-text-primary, #252824)' }}>
                        {item.name}
                      </td>
                      <td style={{ padding: '12px', textAlign: 'center', color: 'var(--krona-text-primary, #252824)' }}>
                        {String(item.quantity)}
                      </td>
                      <td style={{ padding: '12px', textAlign: 'right' }}>
                        <MoneyValue amountMinor={item.priceMinor} currencyCode={currency} />
                      </td>
                      <td style={{ padding: '12px', textAlign: 'right', fontWeight: 500 }}>
                        <MoneyValue amountMinor={lineTotalMinor} currencyCode={currency} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div
            data-testid="order-grand-total"
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              alignItems: 'baseline',
              gap: '16px',
              marginTop: '24px',
              paddingTop: '16px',
              borderTop: '2px solid var(--krona-border, #D8D5CB)',
            }}
          >
            <span
              style={{
                fontSize: '16px',
                fontWeight: 600,
                color: 'var(--krona-text-primary, #252824)',
              }}
            >
              {t('orders:details.grandTotal')}:
            </span>
            <span
              data-testid="order-grand-total-value"
              style={{
                fontSize: '20px',
                fontWeight: 700,
                color: 'var(--krona-text-primary, #252824)',
              }}
            >
              <MoneyValue amountMinor={calculatedTotal} currencyCode={currency} />
            </span>
          </div>
        </div>
      </Card>
    </div>
  );
}
