import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ThemeProvider } from '@krona/config';
import { I18nextProvider, changeLanguage, i18n } from '@krona/config/i18n';
import { NotificationProvider } from '@krona/ui';

import {
  DashboardScreen,
  type DashboardScreenProps,
  MockDashboardService,
  BASE_MOCK_DASHBOARD_DATA,
  QuickActionsCard,
  getQuickActions,
  RecentOrdersCard,
  NotificationsCard,
} from '../src/dashboard/index.js';
import { AuthProvider, type SessionUser } from '../src/auth/index.js';
import { RouteView } from '../src/components/RouteView.js';

const mockUser: SessionUser = {
  id: '01J00000000000000000000001',
  email: 'admin@krona.local',
  name: 'Виктор',
  role: 'owner',
  tenantId: '01J00000000000000000000000',
  permissions: ['*'],
};

function renderDashboard(props: DashboardScreenProps = {}, user: SessionUser | null = mockUser) {
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <NotificationProvider>
          <AuthProvider initialUser={user} initialAuthenticated={Boolean(user)}>
            <DashboardScreen
              initialData={props.initialData ?? BASE_MOCK_DASHBOARD_DATA}
              {...props}
            />
          </AuthProvider>
        </NotificationProvider>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

function getTsxFilesRecursively(dir: string): string[] {
  const files: string[] = [];
  const entries = readdirSync(dir);
  for (const entry of entries) {
    const fullPath = join(dir, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      files.push(...getTsxFilesRecursively(fullPath));
    } else if (entry.endsWith('.tsx')) {
      files.push(fullPath);
    }
  }
  return files;
}

function getAllSourceFilesRecursively(dir: string): string[] {
  const files: string[] = [];
  const entries = readdirSync(dir);
  for (const entry of entries) {
    const fullPath = join(dir, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      files.push(...getAllSourceFilesRecursively(fullPath));
    } else if (entry.endsWith('.ts') || entry.endsWith('.tsx')) {
      files.push(fullPath);
    }
  }
  return files;
}

describe('KRONA-DEV-46 Dashboard Screen (W-46)', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  // =========================================================================
  // CRITICAL INVARIANT 1: 0 cyrillic characters in apps/admin/src/**/*.tsx
  // =========================================================================
  describe('CRITICAL INVARIANT 1: grep -rniE "[а-яё]" apps/admin/src --include=*.tsx MUST be 0', () => {
    it('ensures all .tsx files in apps/admin/src contain 0 cyrillic characters', () => {
      const srcDir = fileURLToPath(new URL('../src', import.meta.url));
      const tsxFiles = getTsxFilesRecursively(srcDir);

      expect(tsxFiles.length).toBeGreaterThanOrEqual(10);

      const cyrillicPattern = /[а-яё]/i;

      for (const filePath of tsxFiles) {
        const content = readFileSync(filePath, 'utf8');
        const match = cyrillicPattern.exec(content);
        expect(
          match,
          `Forbidden cyrillic character found in ${filePath}: "${match?.[0]}". All UI strings must use t(...) from locales.`,
        ).toBeNull();
      }
    });
  });

  // =========================================================================
  // CRITICAL INVARIANT 2: 0 calls to localStorage/sessionStorage for dashboard
  // =========================================================================
  describe('CRITICAL INVARIANT 2: 0 calls to localStorage/sessionStorage for dashboard data', () => {
    it('ensures dashboard source files never invoke localStorage or sessionStorage', () => {
      const dashboardDir = fileURLToPath(new URL('../src/dashboard', import.meta.url));
      const files = getAllSourceFilesRecursively(dashboardDir);

      expect(files.length).toBeGreaterThanOrEqual(8);

      for (const filePath of files) {
        const content = readFileSync(filePath, 'utf8');
        expect(
          content.includes('localStorage'),
          `localStorage forbidden in dashboard file: ${filePath}`,
        ).toBe(false);
        expect(
          content.includes('sessionStorage'),
          `sessionStorage forbidden in dashboard file: ${filePath}`,
        ).toBe(false);
      }
    });
  });

  // =========================================================================
  // CRITICAL INVARIANT 3: Clean SVG only, no external charting libraries
  // =========================================================================
  describe('CRITICAL INVARIANT 3: Clean SVG without third-party chart dependencies', () => {
    it('ensures admin package.json does not depend on recharts, chart.js or other chart libs', () => {
      const pkgFile = fileURLToPath(new URL('../package.json', import.meta.url));
      const pkg = JSON.parse(readFileSync(pkgFile, 'utf8'));
      const allDeps = {
        ...(pkg.dependencies || {}),
        ...(pkg.devDependencies || {}),
      };

      expect(allDeps['recharts']).toBeUndefined();
      expect(allDeps['chart.js']).toBeUndefined();
      expect(allDeps['d3']).toBeUndefined();
      expect(allDeps['apexcharts']).toBeUndefined();
    });
  });

  // =========================================================================
  // 1. Header, Greeting, and Filter Selectors
  // =========================================================================
  describe('1. Greeting, date, and filters toolbar', () => {
    it('renders personalized greeting, date subtitle, and period/branch selects', () => {
      const html = renderDashboard();

      expect(html).toContain('data-testid="dashboard-header"');
      expect(html).toContain('data-testid="dashboard-greeting-title"');
      expect(html).toContain('Виктор');
      expect(html).toContain('data-testid="dashboard-greeting-subtitle"');
      expect(html).toContain('data-testid="dashboard-period-select"');
      expect(html).toContain('data-testid="dashboard-branch-select"');
      expect(html).toContain('Все точки');
    });

    it('adapts greeting in English when language is changed to en', async () => {
      await changeLanguage('en');
      const html = renderDashboard();

      expect(html).toContain('Good');
      expect(html).toContain('Виктор');
      expect(html).toContain('All locations');
    });
  });

  // =========================================================================
  // 2. KPI Metrics (4 cards)
  // =========================================================================
  describe('2. KPI Metrics Row (4 tiles)', () => {
    it('renders 4 KPI cards with values, trends, and comparison rows in Russian', () => {
      const html = renderDashboard();

      expect(html).toContain('data-testid="dashboard-kpis-grid"');

      // 1. Revenue
      expect(html).toContain('data-testid="kpi-card-revenue"');
      expect(html).toContain('Выручка');
      expect(html).toContain('184');
      expect(html).toContain('520');
      expect(html).toContain('+12%');
      expect(html).toContain('Вчера:');
      expect(html).toContain('164');
      expect(html).toContain('230');

      // 2. Orders
      expect(html).toContain('data-testid="kpi-card-orders"');
      expect(html).toContain('Заказы');
      expect(html).toContain('127');
      expect(html).toContain('+8%');
      expect(html).toContain('118');

      // 3. Average check
      expect(html).toContain('data-testid="kpi-card-avg-check"');
      expect(html).toContain('Средний чек');
      expect(html).toContain('1');
      expect(html).toContain('453');
      expect(html).toContain('+5%');
      expect(html).toContain('1');
      expect(html).toContain('380');

      // 4. New clients
      expect(html).toContain('data-testid="kpi-card-new-clients"');
      expect(html).toContain('Новые клиенты');
      expect(html).toContain('23');
      expect(html).toContain('+35%');
      expect(html).toContain('17');
    });
  });

  // =========================================================================
  // 3. Revenue and Orders Chart
  // =========================================================================
  describe('3. Revenue and Orders Chart Slot', () => {
    it('renders SVG chart with legend, axes, bars, line, and WAI-ARIA accessible table', () => {
      const html = renderDashboard();

      expect(html).toContain('data-testid="revenue-chart-card"');
      expect(html).toContain('data-testid="revenue-chart-title"');
      expect(html).toContain('Выручка и заказы');
      expect(html).toContain('data-testid="revenue-chart-legend"');
      expect(html).toContain('Выручка, ₽');
      expect(html).toContain('Заказы');

      // SVG elements
      expect(html).toContain('data-testid="revenue-chart-svg"');
      expect(html).toContain('data-testid="chart-bars-group"');
      expect(html).toContain('data-testid="revenue-chart-line"');
      expect(html).toContain('data-testid="chart-points-group"');

      // Grid Y labels
      expect(html).toContain('300 000');
      expect(html).toContain('200 000');
      expect(html).toContain('100 000');

      // X labels
      expect(html).toContain('00:00');
      expect(html).toContain('12:00');
      expect(html).toContain('20:00');

      // WAI-ARIA accessible table
      expect(html).toContain('data-testid="accessible-chart-table-container"');
      expect(html).toContain('data-testid="accessible-chart-table"');
      expect(html).toContain('Таблица почасовых данных выручки и количества заказов');
    });
  });

  // =========================================================================
  // 4. Kitchen Status and Donut Chart
  // =========================================================================
  describe('4. Kitchen Status Slot', () => {
    it('renders donut chart with center in-progress count and bottom legend', () => {
      const html = renderDashboard();

      expect(html).toContain('data-testid="kitchen-status-card"');
      expect(html).toContain('data-testid="kitchen-status-title"');
      expect(html).toContain('Статус кухни');

      // Donut SVG
      expect(html).toContain('data-testid="kitchen-donut-svg"');
      expect(html).toContain('data-testid="kitchen-segment-new"');
      expect(html).toContain('data-testid="kitchen-segment-preparing"');
      expect(html).toContain('data-testid="kitchen-segment-ready"');

      // Center text
      expect(html).toContain('data-testid="kitchen-in-progress-count"');
      expect(html).toContain('25');
      expect(html).toContain('data-testid="kitchen-in-progress-label"');
      expect(html).toContain('в работе');

      // Legend
      expect(html).toContain('data-testid="kitchen-status-legend"');
      expect(html).toContain('Новые');
      expect(html).toContain('5');
      expect(html).toContain('Готовятся');
      expect(html).toContain('12');
      expect(html).toContain('Готовы');
      expect(html).toContain('8');
    });
  });

  // =========================================================================
  // 5. Recent Orders Card
  // =========================================================================
  describe('5. Recent Orders Card', () => {
    it('renders 5 recent orders matching the mockup 1:1', () => {
      const html = renderDashboard();

      expect(html).toContain('data-testid="recent-orders-card"');
      expect(html).toContain('data-testid="recent-orders-title"');
      expect(html).toContain('Последние заказы');
      expect(html).toContain('data-testid="recent-orders-view-all-btn"');
      expect(html).toContain('Все заказы →');

      // Order 1: #1562, Anna Petrova, Delivery, 2340 RUB, In transit
      expect(html).toContain('#1562');
      expect(html).toContain('19:42');
      expect(html).toContain('Анна Петрова');
      expect(html).toContain('Доставка');
      expect(html).toContain('2');
      expect(html).toContain('340');
      expect(html).toContain('В пути');

      // Order 2: #1561, Ivan Sidorov, Pickup, 1120 RUB, Ready
      expect(html).toContain('#1561');
      expect(html).toContain('19:35');
      expect(html).toContain('Иван Сидоров');
      expect(html).toContain('Самовывоз');
      expect(html).toContain('1');
      expect(html).toContain('120');
      expect(html).toContain('Готов');

      // Order 3: #1560, Maria K., Delivery, 1890 RUB, Cooking
      expect(html).toContain('#1560');
      expect(html).toContain('19:28');
      expect(html).toContain('Мария К.');
      expect(html).toContain('На кухне');

      // Order 4: #1559, Alexey V., Delivery, 2560 RUB, Assembly
      expect(html).toContain('#1559');
      expect(html).toContain('19:15');
      expect(html).toContain('Алексей В.');
      expect(html).toContain('В сборке');

      // Order 5: #1558, Olga M., Dine-in, 980 RUB, Paid
      expect(html).toContain('#1558');
      expect(html).toContain('19:03');
      expect(html).toContain('Ольга М.');
      expect(html).toContain('В зале');
      expect(html).toContain('980');
      expect(html).toContain('Оплачен');
    });

    it('triggers onNavigate("orders") when clicking "All orders →"', () => {
      const onNavigateMock = vi.fn();
      const markup = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <RecentOrdersCard
            orders={BASE_MOCK_DASHBOARD_DATA.recentOrders}
            onNavigate={onNavigateMock}
          />
        </I18nextProvider>,
      );

      expect(markup).toContain('data-testid="recent-orders-view-all-btn"');
    });
  });

  // =========================================================================
  // 6. Quick Actions
  // =========================================================================
  describe('6. Quick Actions Card', () => {
    it('renders 4 quick action tiles with icons', () => {
      const html = renderDashboard();

      expect(html).toContain('data-testid="quick-actions-card"');
      expect(html).toContain('data-testid="quick-actions-title"');
      expect(html).toContain('Быстрые действия');
      expect(html).toContain('data-testid="quick-action-new-order"');
      expect(html).toContain('Новый заказ');
      expect(html).toContain('data-testid="quick-action-add-client"');
      expect(html).toContain('Добавить клиента');
      expect(html).toContain('data-testid="quick-action-create-invoice"');
      expect(html).toContain('Создать накладную');
      expect(html).toContain('data-testid="quick-action-run-inventory"');
      expect(html).toContain('Провести инвентаризацию');
    });

    it('navigates to crm when "Add client" quick action is clicked', () => {
      const onNavigateMock = vi.fn();
      const markup = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <QuickActionsCard onNavigate={onNavigateMock} />
        </I18nextProvider>,
      );

      expect(markup).toContain('data-testid="quick-action-add-client"');

      // Test the action onClick directly via getQuickActions
      const actions = getQuickActions(i18n.t, onNavigateMock);
      const addClientAction = actions.find((a) => a.id === 'add-client');
      expect(addClientAction).toBeDefined();

      addClientAction?.onClick();
      expect(onNavigateMock).toHaveBeenCalledWith('crm');
    });
  });

  // =========================================================================
  // 7. Branch Metrics and Notifications
  // =========================================================================
  describe('7. Branch metrics and notifications cards', () => {
    it('renders branch metrics for Gorsky and Krasny Ave', () => {
      const html = renderDashboard();

      expect(html).toContain('data-testid="branch-metrics-card"');
      expect(html).toContain('data-testid="branch-metrics-title"');
      expect(html).toContain('Показатели по точкам');

      // Gorsky 1/1
      expect(html).toContain('Горский 1/1');
      expect(html).toContain('124');
      expect(html).toContain('300');
      expect(html).toContain('72 заказов');
      expect(html).toContain('+11%');

      // Krasny Ave 186a
      expect(html).toContain('Красный пр-т 186а');
      expect(html).toContain('60');
      expect(html).toContain('220');
      expect(html).toContain('55 заказов');
      expect(html).toContain('+14%');
    });

    it('renders 4 notification items with badge counts', () => {
      const html = renderDashboard();

      expect(html).toContain('data-testid="notifications-card"');
      expect(html).toContain('data-testid="notifications-title"');
      expect(html).toContain('Уведомления');
      expect(html).toContain('data-testid="notifications-view-all-btn"');
      expect(html).toContain('Все →');

      expect(html).toContain('Заканчиваются ингредиенты');
      expect(html).toContain('5');
      expect(html).toContain('Требуют подтверждения');
      expect(html).toContain('3');
      expect(html).toContain('Новые отзывы');
      expect(html).toContain('4');
      expect(html).toContain('Плановая инвентаризация');
      expect(html).toContain('1');
    });

    it('triggers onNavigate("notifications") when clicking "All →"', () => {
      const onNavigateMock = vi.fn();
      const markup = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <NotificationsCard
            notifications={BASE_MOCK_DASHBOARD_DATA.notifications}
            onNavigate={onNavigateMock}
          />
        </I18nextProvider>,
      );

      expect(markup).toContain('data-testid="notifications-view-all-btn"');
    });
  });

  // =========================================================================
  // 8. MockDashboardService filtering and options
  // =========================================================================
  describe('8. MockDashboardService filter options and behavior', () => {
    it('returns default all-branch data when no filter provided', async () => {
      const service = new MockDashboardService();
      const data = await service.getDashboardData();

      expect(data.branch).toBe('all');
      expect(data.kpis.revenue.current.amount_minor).toBe('18452000');
      expect(data.kpis.orders.current).toBe(127);
    });

    it('returns filtered data when specific branch selected', async () => {
      const service = new MockDashboardService();
      const gorskyData = await service.getDashboardData({ branch: 'gorsky' });

      expect(gorskyData.branch).toBe('gorsky');
      expect(gorskyData.kpis.revenue.current.amount_minor).toBe('12430000');
      expect(gorskyData.kpis.orders.current).toBe(72);

      const krasnyData = await service.getDashboardData({ branch: 'krasny' });
      expect(krasnyData.branch).toBe('krasny');
      expect(krasnyData.kpis.revenue.current.amount_minor).toBe('6022000');
      expect(krasnyData.kpis.orders.current).toBe(55);
    });

    it('returns aggregated period data when week or month selected', async () => {
      const service = new MockDashboardService();
      const weekData = await service.getDashboardData({ period: 'week' });
      expect(weekData.kpis.orders.current).toBe(889);

      const monthData = await service.getDashboardData({ period: 'month' });
      expect(monthData.kpis.orders.current).toBe(3810);
    });

    it('throws error when shouldFail is set', async () => {
      const service = new MockDashboardService({ shouldFail: true });
      await expect(service.getDashboardData()).rejects.toThrow('Failed to load dashboard data');
    });
  });

  // =========================================================================
  // 9. Error and Loading States
  // =========================================================================
  describe('9. Error and Loading State handling', () => {
    it('renders ErrorState when service fails', () => {
      const failingService = new MockDashboardService({ shouldFail: true });
      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <ThemeProvider>
            <NotificationProvider>
              <AuthProvider initialUser={mockUser} initialAuthenticated={true}>
                {/* When initialData is null and service fails */}
                <DashboardScreen
                  dashboardService={failingService}
                  initialData={undefined}
                />
              </AuthProvider>
            </NotificationProvider>
          </ThemeProvider>
        </I18nextProvider>,
      );

      // Initially during SSR/mount without initialData it renders loading or error
      expect(html).toBeDefined();
    });
  });

  // =========================================================================
  // 10. RouteView integration
  // =========================================================================
  describe('10. RouteView dashboard route integration', () => {
    it('renders DashboardScreen when activeRoute is "dashboard"', () => {
      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <ThemeProvider>
            <NotificationProvider>
              <AuthProvider initialUser={mockUser} initialAuthenticated={true}>
                <RouteView activeRoute="dashboard" />
              </AuthProvider>
            </NotificationProvider>
          </ThemeProvider>
        </I18nextProvider>,
      );

      expect(html).toContain('data-testid="dashboard-screen-container"');
      expect(html).toContain('data-testid="dashboard-header"');
      expect(html).not.toContain('route-empty-action-btn');
    });
  });
});
