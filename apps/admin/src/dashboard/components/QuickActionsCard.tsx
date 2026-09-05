import React from 'react';
import { useTranslation } from 'react-i18next';
import { QuickActionsGrid, type QuickActionItem } from '@krona/ui';
import type { RouteId } from '../../types/navigation.js';

export type { QuickActionItem };

export interface QuickActionsCardProps {
  onNavigate?: ((route: RouteId) => void) | undefined;
  className?: string;
}

const ACTION_ICONS = {
  cart: (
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
  user: (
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
  invoice: (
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
  inventory: (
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
};

export function getQuickActions(
  t: (key: string) => string,
  onNavigate?: ((route: RouteId) => void) | undefined,
): QuickActionItem[] {
  return [
    {
      id: 'new-order',
      label: t('dashboard.quickActions.newOrder'),
      onClick: () => {
        onNavigate?.('pos' as RouteId);
      },
      icon: ACTION_ICONS.cart,
    },
    {
      id: 'add-client',
      label: t('dashboard.quickActions.newContact'),
      onClick: () => {
        onNavigate?.('crm');
      },
      icon: ACTION_ICONS.user,
    },
    {
      id: 'create-invoice',
      label: t('dashboard.quickActions.newInvoice'),
      onClick: () => {
        onNavigate?.('documents' as RouteId);
      },
      icon: ACTION_ICONS.invoice,
    },
    {
      id: 'run-inventory',
      label: t('dashboard.quickActions.importData'),
      onClick: () => {
        onNavigate?.('inventory' as RouteId);
      },
      icon: ACTION_ICONS.inventory,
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
    <QuickActionsGrid
      actions={actions}
      title={t('dashboard.quickActions.title')}
      columns={4}
      className={className}
    />
  );
}
