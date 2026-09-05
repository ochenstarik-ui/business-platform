import type { MoneyTransport as CoreMoneyTransport } from '@krona/contracts';

export type MoneyTransport = CoreMoneyTransport & {
  readonly amount?: string;
  readonly currency?: string;
};

export type PeriodOption = 'today' | 'week' | 'month';
export type BranchOption = 'all' | 'gorsky' | 'krasny';

export interface DashboardKpiItem<T> {
  current: T;
  changePercent: number;
  yesterday: T;
}

export interface DashboardKpis {
  revenue: DashboardKpiItem<MoneyTransport>;
  orders: DashboardKpiItem<number>;
  avgCheck: DashboardKpiItem<MoneyTransport>;
  newClients: DashboardKpiItem<number>;
}

export interface HourlyRevenuePoint {
  time: string;
  revenue: number;
  orders: number;
  revenueMoney?: MoneyTransport;
}

export interface KitchenStatus {
  inProgress: number;
  newCount: number;
  preparingCount: number;
  readyCount: number;
}

export type OrderFulfillmentType = 'delivery' | 'pickup' | 'dineIn';
export type OrderStatusType = 'inTransit' | 'ready' | 'cooking' | 'assembly' | 'paid';

export interface RecentOrder {
  id: string;
  orderNumber: string;
  time: string;
  customerName: string;
  avatarUrl?: string;
  fulfillment: OrderFulfillmentType;
  amount: MoneyTransport;
  status: OrderStatusType;
}

export interface BranchMetric {
  id: string;
  nameKey: string;
  nameFallback: string;
  revenue: MoneyTransport;
  ordersCount: number;
  changePercent: number;
}

export type NotificationType =
  | 'lowIngredients'
  | 'needConfirmation'
  | 'newReviews'
  | 'plannedInventory';

export interface DashboardNotification {
  id: string;
  type: NotificationType;
  titleKey: string;
  count: number;
  severity?: 'warning' | 'info' | 'success' | 'danger' | 'neutral';
}

export interface DashboardData {
  period: PeriodOption;
  branch: BranchOption;
  kpis: DashboardKpis;
  hourlyRevenue: HourlyRevenuePoint[];
  kitchenStatus: KitchenStatus;
  recentOrders: RecentOrder[];
  branchMetrics: BranchMetric[];
  notifications: DashboardNotification[];
  updatedAt: string;
}

export interface DashboardQueryFilter {
  period?: PeriodOption;
  branch?: BranchOption;
}
