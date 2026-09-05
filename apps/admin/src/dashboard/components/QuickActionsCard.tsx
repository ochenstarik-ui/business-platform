import React from 'react';
import { useTranslation } from 'react-i18next';
import { Card } from '@krona/ui';
import type { RouteId } from '../../types/navigation.js';

export interface QuickActionsCardProps {
  onNavigate?: ((route: RouteId) => void) | undefined;
  className?: string;
}

export interface QuickActionItem {
  id: string;
  title: string;
  onClick: () => void;
  icon: React.ReactNode;
}

export function getQuickActions(
  t: (key: string) => string,
  onNavigate?: ((route: RouteId) => void) | undefined,
): QuickActionItem[] {
  return [
    {
      id: 'new-order',
      title: t('dashboard.actions.newOrder'),
      onClick: () => {
        onNavigate?.('pos' as RouteId);
      },
      icon: (
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="8" cy="21" r="1" />
          <circle cx="19" cy="21" r="1" />
          <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" />
        </svg>
      ),
    },
    {
      id: 'add-client',
      title: t('dashboard.actions.addClient'),
      onClick: () => {
        onNavigate?.('crm');
      },
      icon: (
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <line x1="19" y1="8" x2="19" y2="14" />
          <line x1="22" y1="11" x2="16" y2="11" />
        </svg>
      ),
    },
    {
      id: 'create-invoice',
      title: t('dashboard.actions.createInvoice'),
      onClick: () => {
        onNavigate?.('documents' as RouteId);
      },
      icon: (
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="16" y1="13" x2="8" y2="13" />
          <line x1="16" y1="17" x2="8" y2="17" />
          <polyline points="10 9 9 9 8 9" />
        </svg>
      ),
    },
    {
      id: 'run-inventory',
      title: t('dashboard.actions.runInventory'),
      onClick: () => {
        onNavigate?.('inventory' as RouteId);
      },
      icon: (
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M16.5 9.4 7.55 4.24a1.78 1.78 0 0 0-2.5 1.55v12.42a1.78 1.78 0 0 0 2.5 1.55L16.5 14.6a1.78 1.78 0 0 0 0-3.2z" />
          <path d="m21 16-4-2.5V8.5L21 6" />
          <path d="M3 8v8" />
        </svg>
      ),
    },
  ];
}

export function QuickActionsCard({
  onNavigate,
  className = '',
}: QuickActionsCardProps): React.JSX.Element {
  const { t } = useTranslation('common');
  const actions = getQuickActions(t, onNavigate);

  return (
    <Card
      className={`krona-quick-actions-card ${className}`.trim()}
      data-testid="quick-actions-card"
      header={
        <div
          style={{
            padding: '16px 20px',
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
            data-testid="quick-actions-title"
          >
            {t('dashboard.actions.title')}
          </h3>
        </div>
      }
    >
      <div
        style={{
          padding: '20px',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
          gap: '16px',
        }}
        data-testid="quick-actions-grid"
      >
        {actions.map((action) => (
          <button
            key={action.id}
            type="button"
            onClick={action.onClick}
            data-testid={`quick-action-${action.id}`}
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '12px',
              padding: '20px 12px',
              background: 'var(--krona-bg-surface-secondary, #F9FAFB)',
              border: '1px solid var(--krona-border, #E5E7EB)',
              borderRadius: '8px',
              cursor: 'pointer',
              color: 'var(--krona-text-primary, #1F2937)',
              transition: 'background-color 0.15s ease, border-color 0.15s ease',
              textAlign: 'center',
            }}
          >
            <div
              style={{
                color: 'var(--krona-accent, #1B4D3E)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {action.icon}
            </div>
            <span
              style={{
                fontSize: '13px',
                fontWeight: 500,
                lineHeight: 1.3,
              }}
            >
              {action.title}
            </span>
          </button>
        ))}
      </div>
    </Card>
  );
}
