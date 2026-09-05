import React from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Card, type BadgeVariant } from '@krona/ui';
import type { RouteId } from '../../types/navigation.js';
import type { DashboardNotification, NotificationType } from '../types.js';

export interface NotificationsCardProps {
  notifications: DashboardNotification[];
  onNavigate?: ((route: RouteId) => void) | undefined;
  className?: string;
}

function getNotificationBadgeVariant(severity?: string): BadgeVariant {
  switch (severity) {
    case 'danger':
      return 'danger';
    case 'warning':
      return 'warning';
    case 'info':
      return 'info';
    case 'success':
      return 'success';
    default:
      return 'default';
  }
}

function getNotificationIcon(type: NotificationType): React.JSX.Element {
  switch (type) {
    case 'lowIngredients':
      return (
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="var(--krona-color-danger, #DC2626)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
          <line x1="12" y1="9" x2="12" y2="13" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      );
    case 'needConfirmation':
      return (
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="var(--krona-color-warning, #D97706)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="10" />
          <polyline points="12 6 12 12 16 14" />
        </svg>
      );
    case 'newReviews':
      return (
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="var(--krona-color-info, #2563EB)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
      );
    case 'plannedInventory':
    default:
      return (
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="var(--krona-accent, #1B4D3E)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
        </svg>
      );
  }
}

export function NotificationsCard({
  notifications,
  onNavigate,
  className = '',
}: NotificationsCardProps): React.JSX.Element {
  const { t } = useTranslation('common');

  return (
    <Card
      className={`krona-notifications-card ${className}`.trim()}
      data-testid="notifications-card"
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
            data-testid="notifications-title"
          >
            {t('dashboard.notifications.title')}
          </h3>

          <button
            type="button"
            onClick={() => onNavigate?.('notifications' as RouteId)}
            data-testid="notifications-view-all-btn"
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
            {t('dashboard.notifications.viewAll')}
          </button>
        </div>
      }
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
        }}
        data-testid="notifications-list"
      >
        {notifications.map((item, idx) => {
          const isLast = idx === notifications.length - 1;
          const badgeVariant = getNotificationBadgeVariant(item.severity);

          return (
            <div
              key={item.id}
              data-testid={`notification-item-${item.id}`}
              style={{
                padding: '14px 20px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderBottom: isLast ? 'none' : '1px solid var(--krona-border, #F3F4F6)',
                gap: '12px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div style={{ display: 'flex', alignItems: 'center' }}>
                  {getNotificationIcon(item.type)}
                </div>
                <span
                  style={{
                    fontSize: '13px',
                    fontWeight: 500,
                    color: 'var(--krona-text-primary, #1F2937)',
                  }}
                  data-testid={`notification-title-${item.id}`}
                >
                  {t(item.titleKey)}
                </span>
              </div>

              <Badge
                variant={badgeVariant}
                data-testid={`notification-count-${item.id}`}
              >
                {item.count}
              </Badge>
            </div>
          );
        })}
      </div>
    </Card>
  );
}
