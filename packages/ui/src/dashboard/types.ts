/**
 * @krona/ui - Dashboard Widgets (W-45)
 * Type definitions for metric tiles, dual-axis charts, donut charts,
 * recent activity lists, and quick actions.
 */

import type { ReactNode } from 'react';
import type { MoneyTransport } from '@krona/core';
import type { BadgeVariant } from '../components/Badge.js';

export type MetricChangeType = 'increase' | 'decrease' | 'neutral';

export type MetricChange = {
  readonly value?: string | number | undefined;
  readonly percent?: number | undefined;
  readonly type?: MetricChangeType | undefined;
  readonly label?: string | undefined;
};

export type MetricComparison = {
  readonly label?: string | undefined;
  readonly value: ReactNode;
};

export type MetricTileProps = {
  readonly title: string;
  readonly value?: ReactNode | undefined;
  readonly money?: MoneyTransport | undefined;
  readonly change?: MetricChange | undefined;
  readonly comparison?: MetricComparison | undefined;
  readonly icon?: ReactNode | undefined;
  readonly loading?: boolean | undefined;
  readonly error?: Error | string | null | undefined;
  readonly onRetry?: (() => void) | undefined;
  readonly empty?: boolean | undefined;
  readonly emptyText?: string | undefined;
  readonly className?: string | undefined;
  readonly testId?: string | undefined;
};

export type RevenueOrdersDataPoint = {
  readonly date: string;
  readonly revenueMinor: bigint | number | string;
  readonly ordersCount: number;
  readonly revenueFormatted?: string | undefined;
  readonly label?: string | undefined;
};

export type RevenueOrdersChartProps = {
  readonly data: readonly RevenueOrdersDataPoint[];
  readonly title?: string | undefined;
  readonly currencyCode?: string | undefined;
  readonly loading?: boolean | undefined;
  readonly error?: Error | string | null | undefined;
  readonly onRetry?: (() => void) | undefined;
  readonly emptyText?: string | undefined;
  readonly height?: number | undefined;
  readonly className?: string | undefined;
  readonly ariaLabel?: string | undefined;
  readonly ariaDescription?: string | undefined;
  readonly showTableToggle?: boolean | undefined;
};

export type DonutChartSegment = {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly color?: string | undefined;
  readonly formattedValue?: string | undefined;
};

export type DonutChartProps = {
  readonly data: readonly DonutChartSegment[];
  readonly title?: string | undefined;
  readonly centerLabel?: string | undefined;
  readonly centerValue?: string | number | undefined;
  readonly loading?: boolean | undefined;
  readonly error?: Error | string | null | undefined;
  readonly onRetry?: (() => void) | undefined;
  readonly emptyText?: string | undefined;
  readonly size?: number | undefined;
  readonly thickness?: number | undefined;
  readonly className?: string | undefined;
  readonly ariaLabel?: string | undefined;
};

export type RecentActivityItem = {
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string | undefined;
  readonly timestamp?: string | undefined;
  readonly amount?: ReactNode | undefined;
  readonly money?: MoneyTransport | undefined;
  readonly status?: string | undefined;
  readonly statusVariant?: BadgeVariant | undefined;
  readonly icon?: ReactNode | undefined;
  readonly onClick?: (() => void) | undefined;
};

export type RecentActivityListProps = {
  readonly items: readonly RecentActivityItem[];
  readonly title?: string | undefined;
  readonly loading?: boolean | undefined;
  readonly error?: Error | string | null | undefined;
  readonly onRetry?: (() => void) | undefined;
  readonly emptyText?: string | undefined;
  readonly className?: string | undefined;
  readonly viewAllAction?: {
    readonly label: string;
    readonly onClick: () => void;
  } | undefined;
};

export type QuickActionItem = {
  readonly id: string;
  readonly label: string;
  readonly icon: ReactNode;
  readonly subtitle?: string | undefined;
  readonly shortcut?: string | undefined;
  readonly disabled?: boolean | undefined;
  readonly onClick: () => void;
};

export type QuickActionTileProps = {
  readonly action: QuickActionItem;
  readonly className?: string | undefined;
};

export type QuickActionsGridProps = {
  readonly actions: readonly QuickActionItem[];
  readonly title?: string | undefined;
  readonly loading?: boolean | undefined;
  readonly error?: Error | string | null | undefined;
  readonly onRetry?: (() => void) | undefined;
  readonly emptyText?: string | undefined;
  readonly columns?: number | undefined;
  readonly className?: string | undefined;
};
