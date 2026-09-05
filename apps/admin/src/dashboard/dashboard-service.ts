import type {
  BranchOption,
  DashboardData,
  DashboardQueryFilter,
  MoneyTransport,
  PeriodOption,
} from './types.js';

export interface DashboardServiceInterface {
  getDashboardData(filter?: DashboardQueryFilter): Promise<DashboardData>;
}

function money(minor: string): MoneyTransport {
  return {
    amount_minor: minor,
    currency_code: 'RUB',
    amount: minor,
    currency: 'RUB',
  };
}

export const BASE_MOCK_DASHBOARD_DATA: DashboardData = {
  period: 'today',
  branch: 'all',
  kpis: {
    revenue: {
      current: money('18452000'),
      changePercent: 12,
      yesterday: money('16423000'),
    },
    orders: {
      current: 127,
      changePercent: 8,
      yesterday: 118,
    },
    avgCheck: {
      current: money('145300'),
      changePercent: 5,
      yesterday: money('138000'),
    },
    newClients: {
      current: 23,
      changePercent: 35,
      yesterday: 17,
    },
  },
  hourlyRevenue: [
    { time: '00:00', revenue: 4200, orders: 3, revenueMoney: money('420000') },
    { time: '02:00', revenue: 6800, orders: 5, revenueMoney: money('680000') },
    { time: '04:00', revenue: 14200, orders: 11, revenueMoney: money('1420000') },
    { time: '06:00', revenue: 26500, orders: 20, revenueMoney: money('2650000') },
    { time: '08:00', revenue: 52000, orders: 38, revenueMoney: money('5200000') },
    { time: '10:00', revenue: 89000, orders: 62, revenueMoney: money('8900000') },
    { time: '12:00', revenue: 128400, orders: 86, revenueMoney: money('12840000') },
    { time: '14:00', revenue: 145000, orders: 97, revenueMoney: money('14500000') },
    { time: '16:00', revenue: 168900, orders: 112, revenueMoney: money('16890000') },
    { time: '18:00', revenue: 178200, orders: 121, revenueMoney: money('17820000') },
    { time: '20:00', revenue: 184520, orders: 127, revenueMoney: money('18452000') },
  ],
  kitchenStatus: {
    inProgress: 25,
    newCount: 5,
    preparingCount: 12,
    readyCount: 8,
  },
  recentOrders: [
    {
      id: 'ord-1562',
      orderNumber: '#1562',
      time: '19:42',
      customerName: 'Анна Петрова',
      fulfillment: 'delivery',
      amount: money('234000'),
      status: 'inTransit',
    },
    {
      id: 'ord-1561',
      orderNumber: '#1561',
      time: '19:35',
      customerName: 'Иван Сидоров',
      fulfillment: 'pickup',
      amount: money('112000'),
      status: 'ready',
    },
    {
      id: 'ord-1560',
      orderNumber: '#1560',
      time: '19:28',
      customerName: 'Мария К.',
      fulfillment: 'delivery',
      amount: money('189000'),
      status: 'cooking',
    },
    {
      id: 'ord-1559',
      orderNumber: '#1559',
      time: '19:15',
      customerName: 'Алексей В.',
      fulfillment: 'delivery',
      amount: money('256000'),
      status: 'assembly',
    },
    {
      id: 'ord-1558',
      orderNumber: '#1558',
      time: '19:03',
      customerName: 'Ольга М.',
      fulfillment: 'dineIn',
      amount: money('98000'),
      status: 'paid',
    },
  ],
  branchMetrics: [
    {
      id: 'gorsky',
      nameKey: 'dashboard.branch.gorsky',
      nameFallback: 'Горский 1/1',
      revenue: money('12430000'),
      ordersCount: 72,
      changePercent: 11,
    },
    {
      id: 'krasny',
      nameKey: 'dashboard.branch.krasny',
      nameFallback: 'Красный пр-т 186а',
      revenue: money('6022000'),
      ordersCount: 55,
      changePercent: 14,
    },
  ],
  notifications: [
    {
      id: 'notif-low-ingredients',
      type: 'lowIngredients',
      titleKey: 'dashboard.notifications.lowIngredients',
      count: 5,
      severity: 'danger',
    },
    {
      id: 'notif-need-confirmation',
      type: 'needConfirmation',
      titleKey: 'dashboard.notifications.needConfirmation',
      count: 3,
      severity: 'warning',
    },
    {
      id: 'notif-new-reviews',
      type: 'newReviews',
      titleKey: 'dashboard.notifications.newReviews',
      count: 4,
      severity: 'info',
    },
    {
      id: 'notif-planned-inventory',
      type: 'plannedInventory',
      titleKey: 'dashboard.notifications.plannedInventory',
      count: 1,
      severity: 'neutral',
    },
  ],
  updatedAt: '2026-09-04T20:00:00.000Z',
};

export class MockDashboardService implements DashboardServiceInterface {
  private readonly delayMs: number;
  private shouldFail: boolean;

  constructor(options: { delayMs?: number; shouldFail?: boolean } = {}) {
    this.delayMs = options.delayMs ?? 0;
    this.shouldFail = options.shouldFail ?? false;
  }

  setShouldFail(value: boolean): void {
    this.shouldFail = value;
  }

  async getDashboardData(filter?: DashboardQueryFilter): Promise<DashboardData> {
    if (this.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    }

    if (this.shouldFail) {
      throw new Error('Failed to load dashboard data from service');
    }

    const period: PeriodOption = filter?.period ?? 'today';
    const branch: BranchOption = filter?.branch ?? 'all';

    // Clone base data and adjust based on filter
    const data: DashboardData = JSON.parse(JSON.stringify(BASE_MOCK_DASHBOARD_DATA));
    data.period = period;
    data.branch = branch;

    if (branch === 'gorsky') {
      data.kpis.revenue.current = money('12430000');
      data.kpis.revenue.yesterday = money('11198000');
      data.kpis.revenue.changePercent = 11;
      data.kpis.orders.current = 72;
      data.kpis.orders.yesterday = 66;
      data.kpis.orders.changePercent = 9;
      data.kpis.avgCheck.current = money('172600');
      data.kpis.avgCheck.yesterday = money('169600');
      data.kpis.avgCheck.changePercent = 2;
      data.kpis.newClients.current = 14;
      data.kpis.newClients.yesterday = 10;
      data.kpis.newClients.changePercent = 40;
    } else if (branch === 'krasny') {
      data.kpis.revenue.current = money('6022000');
      data.kpis.revenue.yesterday = money('5225000');
      data.kpis.revenue.changePercent = 14;
      data.kpis.orders.current = 55;
      data.kpis.orders.yesterday = 52;
      data.kpis.orders.changePercent = 6;
      data.kpis.avgCheck.current = money('109500');
      data.kpis.avgCheck.yesterday = money('100500');
      data.kpis.avgCheck.changePercent = 9;
      data.kpis.newClients.current = 9;
      data.kpis.newClients.yesterday = 7;
      data.kpis.newClients.changePercent = 28;
    }

    if (period === 'week') {
      data.kpis.revenue.current = money('129164000');
      data.kpis.revenue.yesterday = money('115320000');
      data.kpis.orders.current = 889;
      data.kpis.orders.yesterday = 820;
    } else if (period === 'month') {
      data.kpis.revenue.current = money('553560000');
      data.kpis.revenue.yesterday = money('498200000');
      data.kpis.orders.current = 3810;
      data.kpis.orders.yesterday = 3520;
    }

    return data;
  }
}

export const defaultDashboardService = new MockDashboardService();
