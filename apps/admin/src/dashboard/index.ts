export { DashboardScreen } from './DashboardScreen.js';
export type { DashboardScreenProps } from './DashboardScreen.js';

export {
  MockDashboardService,
  defaultDashboardService,
  BASE_MOCK_DASHBOARD_DATA,
} from './dashboard-service.js';
export type { DashboardServiceInterface } from './dashboard-service.js';

export type {
  MoneyTransport,
  PeriodOption,
  BranchOption,
  DashboardKpiItem,
  DashboardKpis,
  HourlyRevenuePoint,
  KitchenStatus,
  OrderFulfillmentType,
  OrderStatusType,
  RecentOrder,
  BranchMetric,
  NotificationType,
  DashboardNotification,
  DashboardData,
  DashboardQueryFilter,
} from './types.js';

export { KpiRow } from './components/KpiRow.js';
export type { KpiRowProps } from './components/KpiRow.js';

export { RevenueChartSlot } from './components/RevenueChartSlot.js';
export type { RevenueChartSlotProps } from './components/RevenueChartSlot.js';

export { KitchenStatusSlot } from './components/KitchenStatusSlot.js';
export type { KitchenStatusSlotProps } from './components/KitchenStatusSlot.js';

export { RecentOrdersCard } from './components/RecentOrdersCard.js';
export type { RecentOrdersCardProps } from './components/RecentOrdersCard.js';

export { QuickActionsCard, getQuickActions } from './components/QuickActionsCard.js';
export type { QuickActionsCardProps, QuickActionItem } from './components/QuickActionsCard.js';

export { BranchMetricsCard } from './components/BranchMetricsCard.js';
export type { BranchMetricsCardProps } from './components/BranchMetricsCard.js';

export { NotificationsCard } from './components/NotificationsCard.js';
export type { NotificationsCardProps } from './components/NotificationsCard.js';

export { DashboardHeader } from './components/DashboardHeader.js';
export type { DashboardHeaderProps } from './components/DashboardHeader.js';
