import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { changeLanguage } from '@krona/config/i18n';
import {
  MetricTile,
  RevenueOrdersChart,
  DonutChart,
  RecentActivityList,
  QuickActionTile,
  QuickActionsGrid,
  type RevenueOrdersDataPoint,
  type DonutChartSegment,
  type RecentActivityItem,
  type QuickActionItem,
} from '../src/index.js';
import { readFileSync, readdirSync, statSync } from 'fs';
import { resolve, join } from 'path';

describe('KRONA-DEV-45 Dashboard Widgets (W-45)', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  afterEach(async () => {
    await changeLanguage('ru');
  });

  describe('1. MetricTile: Values, Changes, Comparisons and States', () => {
    it('renders basic metric tile with title, value, and icon', () => {
      const html = renderToStaticMarkup(
        <MetricTile
          title="Выручка"
          value="1 250 000 ₽"
          icon={<span data-testid="metric-icon">💰</span>}
        />,
      );

      expect(html).toContain('role="region"');
      expect(html).toContain('aria-label="Выручка"');
      expect(html).toContain('Выручка');
      expect(html).toContain('1 250 000 ₽');
      expect(html).toContain('data-testid="metric-icon"');
    });

    it('renders money via MoneyTransport using MoneyValue without float math', () => {
      const money = {
        amount_minor: '145000000', // 1,450,000.00 RUB
        currency_code: 'RUB',
      };

      const html = renderToStaticMarkup(
        <MetricTile title="Оборот" money={money} />,
      );

      expect(html).toContain('class="krona-money-value"');
      expect(html).toContain('1\u00a0450\u00a0000,00\u00a0₽');
    });

    it('renders positive change with increase arrow, positive sign, and accessible text', () => {
      const html = renderToStaticMarkup(
        <MetricTile
          title="Заказы"
          value="480"
          change={{ percent: 12.5 }}
        />,
      );

      expect(html).toContain('krona-metric-change--increase');
      expect(html).toContain('▲');
      expect(html).toContain('+12.5%');
      expect(html).toContain('aria-label="Рост на 12.5 процентов"');
    });

    it('renders negative change with decrease arrow, minus sign, and accessible text', () => {
      const html = renderToStaticMarkup(
        <MetricTile
          title="Отказы"
          value="14"
          change={{ percent: -4.2 }}
        />,
      );

      expect(html).toContain('krona-metric-change--decrease');
      expect(html).toContain('▼');
      expect(html).toContain('-4.2%');
      expect(html).toContain('aria-label="Снижение на 4.2 процентов"');

      // Also verify neutral change
      const neutralHtml = renderToStaticMarkup(
        <MetricTile
          title="Возвраты"
          value="0"
          change={{ percent: 0 }}
        />,
      );
      expect(neutralHtml).toContain('krona-metric-change--neutral');
      expect(neutralHtml).toContain('―');
      expect(neutralHtml).toContain('0%');
      expect(neutralHtml).toContain('aria-label="Без изменений"');
    });

    it('renders comparison period line (Yesterday / Previous period)', () => {
      const html = renderToStaticMarkup(
        <MetricTile
          title="Новые клиенты"
          value="32"
          comparison={{ label: 'Вчера', value: '28' }}
        />,
      );

      expect(html).toContain('class="krona-metric-comparison"');
      expect(html).toContain('Вчера:');
      expect(html).toContain('28');

      // Also verify default fallback when label is omitted
      const htmlDefault = renderToStaticMarkup(
        <MetricTile
          title="Новые клиенты"
          value="32"
          comparison={{ value: '28' }}
        />,
      );
      expect(htmlDefault).toContain('Вчера:');
      expect(htmlDefault).toContain('28');
    });

    it('renders skeleton loading state maintaining fixed layout', () => {
      const html = renderToStaticMarkup(
        <MetricTile title="Загрузка" loading={true} />,
      );

      expect(html).toContain('krona-metric-tile-body--loading');
      expect(html).toContain('krona-skeleton');
    });

    it('renders error state with retry button', () => {
      const onRetry = vi.fn();
      const html = renderToStaticMarkup(
        <MetricTile
          title="Сбой"
          error="Ошибка соединения с базой"
          onRetry={onRetry}
        />,
      );

      expect(html).toContain('role="alert"');
      expect(html).toContain('Ошибка соединения с базой');
      expect(html).toContain('Повторить');
    });

    it('renders empty state when empty=true', () => {
      const html = renderToStaticMarkup(
        <MetricTile title="Нет данных" empty={true} emptyText="Данные отсутствуют" />,
      );

      expect(html).toContain('krona-metric-tile-body--empty');
      expect(html).toContain('Данные отсутствуют');
    });
  });

  describe('2. RevenueOrdersChart: Dual-Axis SVG & Screen Reader Accessibility', () => {
    const sampleData: RevenueOrdersDataPoint[] = [
      { date: '01.09', revenueMinor: '12000000', ordersCount: 24, revenueFormatted: '120 000 ₽' },
      { date: '02.09', revenueMinor: '18000000', ordersCount: 38, revenueFormatted: '180 000 ₽' },
      { date: '03.09', revenueMinor: '15000000', ordersCount: 31, revenueFormatted: '150 000 ₽' },
      { date: '04.09', revenueMinor: '21000000', ordersCount: 45, revenueFormatted: '210 000 ₽' },
    ];

    it('renders dual-axis chart with SVG lines (revenue) and columns (orders)', () => {
      const html = renderToStaticMarkup(
        <RevenueOrdersChart data={sampleData} />,
      );

      expect(html).toContain('role="region"');
      expect(html).toContain('class="krona-chart-card"');
      expect(html).toContain('class="krona-chart-svg"');
      expect(html).toContain('class="krona-chart-bar"');
      expect(html).toContain('class="krona-chart-line"');
      expect(html).toContain('class="krona-chart-point"');
      expect(html).toContain('var(--krona-chart-1)'); // Green line
      expect(html).toContain('var(--krona-chart-2)'); // Gold bars
      expect(html).toContain('Выручка');
      expect(html).toContain('Заказы');
    });

    it('provides accessible companion data table for screen readers', () => {
      const html = renderToStaticMarkup(
        <RevenueOrdersChart
          data={sampleData}
          ariaDescription="Статистика продаж за первые дни сентября"
        />,
      );

      // SVG references table via aria-describedby
      expect(html).toContain('aria-describedby="krona-chart-table-');
      // Screen reader table exists with structured semantics
      expect(html).toContain('class="krona-chart-data-table"');
      expect(html).toContain('<th scope="col">Дата</th>');
      expect(html).toContain('<th scope="col">Выручка</th>');
      expect(html).toContain('<th scope="col">Заказы</th>');
      expect(html).toContain('<td>01.09</td>');
      expect(html).toContain('<td>120 000 ₽</td>');
      expect(html).toContain('<td>24</td>');

      // Also verify formatting with currencyCode when revenueFormatted is absent
      const unformattedData = [
        { date: '05.09', revenueMinor: '5000000', ordersCount: 10 },
      ];
      const htmlCurrency = renderToStaticMarkup(
        <RevenueOrdersChart data={unformattedData} currencyCode="RUB" />,
      );
      expect(htmlCurrency).toContain('50\u00a0000,00\u00a0₽');
    });

    it('provides toggle button to view table visually for sighted keyboard users', () => {
      const html = renderToStaticMarkup(
        <RevenueOrdersChart data={sampleData} showTableToggle={true} />,
      );

      expect(html).toContain('class="krona-chart-toggle-table-btn"');
      expect(html).toContain('Показать таблицу данных');
    });

    it('renders loading, empty, and error states for RevenueOrdersChart', () => {
      // Loading
      const loadingHtml = renderToStaticMarkup(<RevenueOrdersChart data={[]} loading={true} />);
      expect(loadingHtml).toContain('krona-chart-body--loading');
      expect(loadingHtml).toContain('krona-skeleton');

      // Empty
      const emptyHtml = renderToStaticMarkup(<RevenueOrdersChart data={[]} />);
      expect(emptyHtml).toContain('krona-chart-body--empty');
      expect(emptyHtml).toContain('Нет данных за выбранный период');

      // Error
      const onRetry = vi.fn();
      const errorHtml = renderToStaticMarkup(
        <RevenueOrdersChart data={[]} error="Сбой загрузки данных" onRetry={onRetry} />,
      );
      expect(errorHtml).toContain('krona-chart-body--error');
      expect(errorHtml).toContain('Сбой загрузки данных');
      expect(errorHtml).toContain('Повторить');
    });
  });

  describe('3. DonutChart: Ring Chart & Detailed Legend', () => {
    const donutData: DonutChartSegment[] = [
      { id: 'retail', label: 'Розница', value: 450, formattedValue: '450 000 ₽' },
      { id: 'wholesale', label: 'Опт', value: 350, formattedValue: '350 000 ₽' },
      { id: 'online', label: 'Онлайн', value: 200, formattedValue: '200 000 ₽' },
    ];

    it('renders SVG ring chart with center value, center label, and segments', () => {
      const html = renderToStaticMarkup(
        <DonutChart
          data={donutData}
          centerValue="1.0M ₽"
          centerLabel="Всего"
        />,
      );

      expect(html).toContain('class="krona-donut-card"');
      expect(html).toContain('class="krona-donut-svg"');
      expect(html).toContain('class="krona-donut-segment"');
      expect(html).toContain('class="krona-donut-center-value"');
      expect(html).toContain('1.0M ₽');
      expect(html).toContain('Всего');
    });

    it('renders legend with color swatches, labels, values, and percentage shares', () => {
      const html = renderToStaticMarkup(
        <DonutChart data={donutData} />,
      );

      expect(html).toContain('class="krona-donut-legend"');
      expect(html).toContain('Розница');
      expect(html).toContain('45%'); // 450 / 1000
      expect(html).toContain('Опт');
      expect(html).toContain('35%'); // 350 / 1000
      expect(html).toContain('Онлайн');
      expect(html).toContain('20%'); // 200 / 1000
    });

    it('provides accessible companion table for screen readers', () => {
      const html = renderToStaticMarkup(
        <DonutChart data={donutData} />,
      );

      expect(html).toContain('class="krona-donut-data-table"');
      expect(html).toContain('<th scope="col">Категория</th>');
      expect(html).toContain('<th scope="col">Доля</th>');
      expect(html).toContain('<th scope="col">Сумма</th>');
      expect(html).toContain('<td>Розница</td>');
      expect(html).toContain('<td>45%</td>');
      expect(html).toContain('<td>450 000 ₽</td>');
    });

    it('renders loading, empty, and error states for DonutChart', () => {
      // Loading
      const loadingHtml = renderToStaticMarkup(<DonutChart data={[]} loading={true} />);
      expect(loadingHtml).toContain('krona-donut-body--loading');

      // Empty
      const emptyHtml = renderToStaticMarkup(<DonutChart data={[]} />);
      expect(emptyHtml).toContain('krona-donut-body--empty');

      // Error
      const onRetry = vi.fn();
      const errorHtml = renderToStaticMarkup(
        <DonutChart data={[]} error="Ошибка диаграммы" onRetry={onRetry} />,
      );
      expect(errorHtml).toContain('krona-donut-body--error');
      expect(errorHtml).toContain('Ошибка диаграммы');
      expect(errorHtml).toContain('Повторить');
    });
  });

  describe('4. RecentActivityList: Transactions & Statuses', () => {
    const sampleItems: RecentActivityItem[] = [
      {
        id: 'rec-1',
        title: 'Заказ #1042',
        subtitle: 'ООO «Север»',
        timestamp: '10 мин назад',
        amount: '48 200 ₽',
        status: 'Оплачен',
        statusVariant: 'success',
      },
      {
        id: 'rec-2',
        title: 'Заказ #1041',
        subtitle: 'ИП Смирнов',
        timestamp: '25 мин назад',
        amount: '12 500 ₽',
        status: 'В обработке',
        statusVariant: 'warning',
      },
    ];

    it('renders recent records with title, subtitle, timestamp, amount, and status badge', () => {
      const html = renderToStaticMarkup(
        <RecentActivityList items={sampleItems} />,
      );

      expect(html).toContain('role="region"');
      expect(html).toContain('role="list"');
      expect(html).toContain('role="listitem"');
      expect(html).toContain('Заказ #1042');
      expect(html).toContain('ООO «Север»');
      expect(html).toContain('10 мин назад');
      expect(html).toContain('48 200 ₽');
      expect(html).toContain('Оплачен');
      expect(html).toContain('krona-badge--success');
    });

    it('renders view all action button', () => {
      const onAll = vi.fn();
      const html = renderToStaticMarkup(
        <RecentActivityList
          items={sampleItems}
          viewAllAction={{ label: 'Все операции', onClick: onAll }}
        />,
      );

      expect(html).toContain('class="krona-recent-view-all-btn"');
      expect(html).toContain('Все операции');
    });

    it('renders loading, empty, and error states for RecentActivityList', () => {
      // Loading
      const loadingHtml = renderToStaticMarkup(<RecentActivityList items={[]} loading={true} />);
      expect(loadingHtml).toContain('krona-recent-body--loading');
      expect(loadingHtml).toContain('krona-recent-skeleton-row');

      // Empty
      const emptyHtml = renderToStaticMarkup(<RecentActivityList items={[]} />);
      expect(emptyHtml).toContain('krona-recent-body--empty');
      expect(emptyHtml).toContain('Нет недавних операций');

      // Error
      const onRetry = vi.fn();
      const errorHtml = renderToStaticMarkup(
        <RecentActivityList items={[]} error="Сбой загрузки" onRetry={onRetry} />,
      );
      expect(errorHtml).toContain('krona-recent-body--error');
      expect(errorHtml).toContain('Сбой загрузки');
      expect(errorHtml).toContain('Повторить');
    });
  });

  describe('5. QuickActionTile & QuickActionsGrid: Primary Navigation Actions', () => {
    const sampleActions: QuickActionItem[] = [
      { id: 'new-order', label: 'Новый заказ', icon: '🛒', shortcut: 'N', onClick: vi.fn() },
      { id: 'new-client', label: 'Новый клиент', icon: '👤', shortcut: 'C', onClick: vi.fn() },
      { id: 'new-invoice', label: 'Выставить счёт', icon: '📄', disabled: true, onClick: vi.fn() },
    ];

    it('renders quick action tile with icon, label, and keyboard shortcut badge', () => {
      const html = renderToStaticMarkup(
        <QuickActionTile action={sampleActions[0]!} />,
      );

      expect(html).toContain('class="krona-quick-action-tile');
      expect(html).toContain('🛒');
      expect(html).toContain('Новый заказ');
      expect(html).toContain('class="krona-quick-action-shortcut"');
      expect(html).toContain('N');
    });

    it('respects disabled attribute on quick action tile', () => {
      const html = renderToStaticMarkup(
        <QuickActionTile action={sampleActions[2]!} />,
      );

      expect(html).toContain('krona-quick-action-tile--disabled');
      expect(html).toContain('disabled=""');
    });

    it('renders quick actions grid with responsive columns and title', () => {
      const html = renderToStaticMarkup(
        <QuickActionsGrid actions={sampleActions} columns={3} />,
      );

      expect(html).toContain('role="region"');
      expect(html).toContain('class="krona-quick-actions-grid krona-quick-actions-grid--cols-3"');
      expect(html).toContain('Новый заказ');
      expect(html).toContain('Новый клиент');
      expect(html).toContain('Выставить счёт');
    });
  });

  describe('6. Internationalization (I18n) Parity', () => {
    it('respects English translations for widgets', async () => {
      await changeLanguage('en');

      const htmlTile = renderToStaticMarkup(
        <MetricTile title="Revenue" value="100$" change={{ percent: 5 }} empty={true} />,
      );
      expect(htmlTile).toContain('No data for selected period');

      const htmlChart = renderToStaticMarkup(
        <RevenueOrdersChart data={[]} />,
      );
      expect(htmlChart).toContain('Revenue &amp; Orders');
      expect(htmlChart).toContain('Revenue');
      expect(htmlChart).toContain('Orders');
      expect(htmlChart).toContain('No data for selected period');

      const htmlRecent = renderToStaticMarkup(
        <RecentActivityList items={[]} />,
      );
      expect(htmlRecent).toContain('Recent Activity');
      expect(htmlRecent).toContain('No recent transactions');

      const htmlGrid = renderToStaticMarkup(
        <QuickActionsGrid actions={[]} />,
      );
      expect(htmlGrid).toContain('Quick Actions');
      expect(htmlGrid).toContain('No available actions');
    });
  });

  describe('7. Code & Invariant Verification', () => {
    it('contains ZERO raw Cyrillic characters in packages/ui/src/**/*.tsx', () => {
      const srcDir = resolve(__dirname, '../src');
      const cyrillicRegex = /[а-яё]/i;
      const offendingFiles: string[] = [];

      function scanDir(dir: string) {
        const entries = readdirSync(dir);
        for (const entry of entries) {
          const fullPath = join(dir, entry);
          const stat = statSync(fullPath);
          if (stat.isDirectory()) {
            scanDir(fullPath);
          } else if (fullPath.endsWith('.tsx')) {
            const content = readFileSync(fullPath, 'utf8');
            if (cyrillicRegex.test(content)) {
              offendingFiles.push(fullPath);
            }
          }
        }
      }

      scanDir(srcDir);
      expect(offendingFiles).toEqual([]);
    });

    it('contains ZERO raw color codes (#hex, rgb, hsl) in packages/ui/src styles', () => {
      const stylesPath = resolve(__dirname, '../src/styles.css');
      const content = readFileSync(stylesPath, 'utf8');
      const rawColorRegex = /#[0-9a-fA-F]{3,8}|rgb\(|hsl\(/;
      expect(rawColorRegex.test(content)).toBe(false);
    });
  });
});
