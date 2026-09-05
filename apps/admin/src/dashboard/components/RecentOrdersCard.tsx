import React from 'react';
import { useTranslation } from 'react-i18next';
import { Avatar, Badge, Card, MoneyValue, type BadgeVariant } from '@krona/ui';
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

  return (
    <Card
      className={`krona-recent-orders-card ${className}`.trim()}
      data-testid="recent-orders-card"
      header={
        <div
          style={{
            padding: '16px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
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
            data-testid="recent-orders-title"
          >
            {t('dashboard.orders.recentTitle')}
          </h3>

          <button
            type="button"
            onClick={() => onNavigate?.('orders')}
            data-testid="recent-orders-view-all-btn"
            style={{
              background: 'none',
              border: 'none',
              padding: 0,
              color: 'var(--krona-accent, #1B4D3E)',
              fontSize: '13px',
              fontWeight: 500,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            {t('dashboard.orders.viewAll')}
          </button>
        </div>
      }
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
        }}
        data-testid="recent-orders-list"
      >
        {orders.map((order, idx) => {
          const badgeVariant = getBadgeVariant(order.status);
          const isLast = idx === orders.length - 1;

          return (
            <div
              key={order.id}
              data-testid={`recent-order-item-${order.id}`}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 20px',
                borderBottom: isLast ? 'none' : '1px solid var(--krona-border, #F3F4F6)',
                gap: '12px',
              }}
            >
              {/* Order Number and Time */}
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  minWidth: '60px',
                }}
              >
                <span
                  style={{
                    fontSize: '13px',
                    fontWeight: 600,
                    color: 'var(--krona-text-primary, #1F2937)',
                  }}
                  data-testid={`order-number-${order.id}`}
                >
                  {order.orderNumber}
                </span>
                <span
                  style={{
                    fontSize: '11px',
                    color: 'var(--krona-text-secondary, #6B7280)',
                  }}
                  data-testid={`order-time-${order.id}`}
                >
                  {order.time}
                </span>
              </div>

              {/* Customer and Fulfillment */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '10px',
                  flex: 1,
                  minWidth: 0,
                }}
              >
                <Avatar
                  name={order.customerName}
                  {...(order.avatarUrl ? { src: order.avatarUrl } : {})}
                  size="sm"
                  data-testid={`order-avatar-${order.id}`}
                />
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    overflow: 'hidden',
                  }}
                >
                  <span
                    style={{
                      fontSize: '13px',
                      fontWeight: 500,
                      color: 'var(--krona-text-primary, #1F2937)',
                      whiteSpace: 'nowrap',
                      textOverflow: 'ellipsis',
                      overflow: 'hidden',
                    }}
                    data-testid={`order-customer-${order.id}`}
                  >
                    {order.customerName}
                  </span>
                  <span
                    style={{
                      fontSize: '11px',
                      color: 'var(--krona-text-secondary, #6B7280)',
                    }}
                    data-testid={`order-fulfillment-${order.id}`}
                  >
                    {t(`dashboard.orders.fulfillment.${order.fulfillment}`)}
                  </span>
                </div>
              </div>

              {/* Amount and Status Badge */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '12px',
                }}
              >
                <span
                  style={{
                    fontSize: '13px',
                    fontWeight: 600,
                    color: 'var(--krona-text-primary, #1F2937)',
                    whiteSpace: 'nowrap',
                  }}
                  data-testid={`order-amount-${order.id}`}
                >
                  <MoneyValue value={order.amount} />
                </span>

                <Badge
                  variant={badgeVariant}
                  data-testid={`order-status-${order.id}`}
                >
                  {t(`dashboard.orders.status.${order.status}`)}
                </Badge>
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
