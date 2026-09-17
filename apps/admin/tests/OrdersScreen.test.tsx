import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ThemeProvider } from '@krona/config';
import { I18nextProvider, changeLanguage, i18n } from '@krona/config/i18n';
import { NotificationProvider } from '@krona/ui';

import {
  OrdersScreen,
  OrderDetailsCard,
  OrdersApiClient,
  calculateOrderTotalMinor,
  type OrderDto,
  RouteView,
  AppLayout,
  setDemoMode,
} from '../src/index.js';

function renderWithProviders(element: React.ReactElement): string {
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <NotificationProvider>
          {element}
        </NotificationProvider>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

function renderInteractive(element: React.ReactElement) {
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <NotificationProvider>
          {element}
        </NotificationProvider>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

const mockOrderAlpha: OrderDto = {
  id: '01JORDER000000000000000001',
  orderNumber: 'ORD-2026-001',
  customerName: 'Alice Johnson',
  date: '2026-03-01T10:00:00.000Z',
  status: 'new',
  amount: {
    amount_minor: '25000',
    currency_code: 'RUB',
  },
  items: [
    {
      id: 'item-101',
      name: 'Wireless Keyboard',
      quantity: 2,
      priceMinor: '10000',
      totalMinor: '20000',
    },
    {
      id: 'item-102',
      name: 'Optical Mouse',
      quantity: 1,
      priceMinor: '5000',
      totalMinor: '5000',
    },
  ],
};

const mockOrderBeta: OrderDto = {
  id: '01JORDER000000000000000002',
  orderNumber: 'ORD-2026-002',
  customerName: 'Bob Smith',
  date: '2026-03-02T14:30:00.000Z',
  status: 'completed',
  amount: {
    amount_minor: '180000',
    currency_code: 'RUB',
  },
  items: [
    {
      id: 'item-201',
      name: 'Mechanical Monitor Arm',
      quantity: 1,
      priceMinor: '180000',
      totalMinor: '180000',
    },
  ],
};

describe('FE-2 Orders Screen Specification (apps/admin)', () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  beforeEach(async () => {
    await changeLanguage('ru');
    delete process.env.VITE_DEMO;
    delete process.env.MODE;
    setDemoMode(false);
  });

  afterEach(async () => {
    cleanup();
    await changeLanguage('ru');
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
    setDemoMode(false);
    vi.restoreAllMocks();
  });

  // =========================================================================
  // 1. Orders List Rendering & All Columns Visible (Requirement 7)
  // =========================================================================
  describe('1. Orders List Rendering & Column Visibility', () => {
    it('renders orders list with demo data and all required columns present', () => {
      setDemoMode(true);
      const html = renderWithProviders(<OrdersScreen />);

      expect(html.length).toBeGreaterThan(0);
      expect(html).toMatch(/order|заказ/i);

      // Verify columns: number, customer, date, status, amount
      expect(html).toMatch(/номер|№|order/i);
      expect(html).toMatch(/покупатель|клиент|customer/i);
      expect(html).toMatch(/дата|date/i);
      expect(html).toMatch(/состояние|статус|status/i);
      expect(html).toMatch(/сумма|итого|amount/i);
    });

    it('renders orders provided via initialOrders with each order details and columns', () => {
      const html = renderWithProviders(
        <OrdersScreen initialOrders={[mockOrderAlpha, mockOrderBeta]} />,
      );

      // Order Alpha row fields
      expect(html).toContain('ORD-2026-001');
      expect(html).toContain('Alice Johnson');
      expect(html).toMatch(/250|250,00|250\.00/);

      // Order Beta row fields
      expect(html).toContain('ORD-2026-002');
      expect(html).toContain('Bob Smith');
      expect(html).toMatch(/1\s?800|1800,00|1800\.00/);
    });

    it('renders column headers in English when language is en', async () => {
      await changeLanguage('en');
      const html = renderWithProviders(
        <OrdersScreen initialOrders={[mockOrderAlpha]} />,
      );

      expect(html).toMatch(/number|order/i);
      expect(html).toMatch(/customer|buyer/i);
      expect(html).toMatch(/date/i);
      expect(html).toMatch(/status|state/i);
      expect(html).toMatch(/amount|total/i);
      expect(html).toContain('ORD-2026-001');
      expect(html).toContain('Alice Johnson');
    });
  });

  // =========================================================================
  // 2. Order Selection & Details Card (Requirement 8 & Mutation Guards)
  // =========================================================================
  describe('2. Order Selection and Details Card', () => {
    it('opens details of the clicked order and not another order', () => {
      renderInteractive(
        <OrdersScreen initialOrders={[mockOrderAlpha, mockOrderBeta]} />,
      );

      // Click on Order Alpha row
      const alphaRowOrCell = screen.getByText('ORD-2026-001');
      fireEvent.click(alphaRowOrCell);

      // Details card must show Order Alpha details
      expect(screen.getByText(/ORD-2026-001/)).toBeDefined();
      expect(screen.getByText(/Alice Johnson/)).toBeDefined();
      expect(screen.getByText('Wireless Keyboard')).toBeDefined();
      expect(screen.getByText('Optical Mouse')).toBeDefined();

      // Mutation catch: "нажатие на строку открывает подробности другого заказа"
      expect(screen.queryByText('Mechanical Monitor Arm')).toBeNull();
    });

    it('displays the exact set of items in OrderDetailsCard', () => {
      const onBack = vi.fn();
      renderInteractive(
        <OrderDetailsCard order={mockOrderAlpha} onBack={onBack} />,
      );

      // Verify each item's name, quantity, price, and total
      expect(screen.getByText('Wireless Keyboard')).toBeDefined();
      expect(screen.getByText('Optical Mouse')).toBeDefined();

      // Mutation catch: "в подробностях показан не тот набор позиций"
      expect(screen.queryByText('Mechanical Monitor Arm')).toBeNull();
      expect(screen.queryByText('Nonexistent Position')).toBeNull();

      // Verify back button works
      const backBtn = screen.getByRole('button', { name: /назад|back/i });
      fireEvent.click(backBtn);
      expect(onBack).toHaveBeenCalledTimes(1);
    });

    it('calculates order total including all positions without omitting any', () => {
      const multiItemOrder: OrderDto = {
        id: '01JMULTI000000000000000001',
        orderNumber: 'ORD-MULTI-1',
        customerName: 'Multi Item Customer',
        date: '2026-03-05T12:00:00.000Z',
        status: 'new',
        amount: {
          amount_minor: '6000',
          currency_code: 'RUB',
        },
        items: [
          {
            id: 'it-1',
            name: 'Item One',
            quantity: 1,
            priceMinor: '1000',
            totalMinor: '1000',
          },
          {
            id: 'it-2',
            name: 'Item Two',
            quantity: 1,
            priceMinor: '2000',
            totalMinor: '2000',
          },
          {
            id: 'it-3',
            name: 'Item Three',
            quantity: 1,
            priceMinor: '3000',
            totalMinor: '3000',
          },
        ],
      };

      const html = renderWithProviders(
        <OrderDetailsCard order={multiItemOrder} />,
      );

      // Total must be 60.00 (6000 minor units)
      expect(calculateOrderTotalMinor(multiItemOrder.items)).toBe('6000');
      expect(html).toMatch(/60[,.]00/);

      // Mutation catch: "итог заказа посчитан без одной позиции"
      expect(html).toContain('Item One');
      expect(html).toContain('Item Two');
      expect(html).toContain('Item Three');
    });
  });

  // =========================================================================
  // 3. Precision Beyond Safe Integer via BigInt (Requirement 11)
  // =========================================================================
  describe('3. BigInt Total Precision Beyond Safe Integer', () => {
    it('computes and displays order total exceeding MAX_SAFE_INTEGER with exact precision', () => {
      // 9007199254740992n + 1n = 9007199254740993n
      // In float double precision: 9007199254740992 + 1 === 9007199254740992 (ends in 92, loses 1)
      // In BigInt: 9007199254740993n (ends in 93, exact)
      const bigOrder: OrderDto = {
        id: '01JBIG00000000000000000001',
        orderNumber: 'ORD-BIG-SAFEINT',
        customerName: 'Enterprise Client',
        date: '2026-03-01T00:00:00.000Z',
        status: 'completed',
        amount: {
          amount_minor: '9007199254740993',
          currency_code: 'RUB',
        },
        items: [
          {
            id: 'item-big-1',
            name: 'Massive Equipment A',
            quantity: 1,
            priceMinor: '9007199254740992',
            totalMinor: '9007199254740992',
          },
          {
            id: 'item-big-2',
            name: 'Precision Shims B',
            quantity: 1,
            priceMinor: '1',
            totalMinor: '1',
          },
        ],
      };

      const html = renderWithProviders(
        <OrderDetailsCard order={bigOrder} />,
      );

      // Mutation catch: "итог заказа посчитан дробями вместо целых больших чисел (потеря точности на большой сумме)"
      // The total must contain the precise ending digits ...93 (or 93 kopecks)
      expect(html).toMatch(/9007199254740993|90\s?071\s?199\s?254\s?740[,.]93|93/);
      // And must NOT truncate / lose the digit by rounding to ...92
      expect(html).not.toMatch(/9007199254740992[,.]00/);
    });
  });

  // =========================================================================
  // 4. Empty State Handling (Requirement 9)
  // =========================================================================
  describe('4. Empty State Handling', () => {
    it('does not crash when initialOrders is an empty array', () => {
      // Mutation catch: "пустой список роняет экран"
      expect(() => {
        const html = renderWithProviders(<OrdersScreen initialOrders={[]} />);
        expect(html.length).toBeGreaterThan(0);
        expect(html).not.toContain('white-screen-error');
      }).not.toThrow();
    });

    it('renders empty state gracefully in interactive mode without throwing', () => {
      expect(() => {
        renderInteractive(<OrdersScreen initialOrders={[]} />);
      }).not.toThrow();
    });
  });

  // =========================================================================
  // 5. Zero Network Calls in Demo Mode (Requirement 10)
  // =========================================================================
  describe('5. Zero Network Calls in Demo Mode', () => {
    it('ensures OrdersApiClient makes zero network calls when demo mode is active', async () => {
      const mockFetch = vi.fn();
      globalThis.fetch = mockFetch;

      setDemoMode(true);
      const client = new OrdersApiClient({ demo: true });
      const result = await client.listOrders();

      // Mutation catch: "в показательном режиме вызывается сетевой клиент"
      expect(mockFetch).not.toHaveBeenCalled();
      expect(result).toBeDefined();

      const items = Array.isArray(result) ? result : result.items;
      expect(Array.isArray(items)).toBe(true);
      expect(items.length).toBeGreaterThan(0);
    });

    it('renders OrdersScreen in demo mode with zero network fetch calls', () => {
      const mockFetch = vi.fn();
      globalThis.fetch = mockFetch;

      setDemoMode(true);
      const html = renderWithProviders(<OrdersScreen />);

      expect(mockFetch).not.toHaveBeenCalled();
      expect(html.length).toBeGreaterThan(0);
    });

    it('renders RouteView for orders in demo mode with zero network calls', () => {
      const mockFetch = vi.fn();
      globalThis.fetch = mockFetch;

      setDemoMode(true);
      const html = renderWithProviders(<RouteView activeRoute="orders" />);

      expect(mockFetch).not.toHaveBeenCalled();
      expect(html.length).toBeGreaterThan(0);
    });
  });

  // =========================================================================
  // 6. Navigation and Menu Integration (Requirement 3)
  // =========================================================================
  describe('6. Navigation and Menu Integration', () => {
    it('renders OrdersScreen through RouteView when activeRoute is orders', () => {
      setDemoMode(true);
      const html = renderWithProviders(<RouteView activeRoute="orders" />);

      // Must NOT be the fallback placeholder EmptyState
      expect(html).not.toContain('route-empty-action-btn');
      expect(html).toMatch(/order|заказ/i);
    });

    it('renders orders route within AppLayout navigation without crashing', () => {
      setDemoMode(true);
      expect(() => {
        const html = renderWithProviders(<AppLayout initialRoute="orders" />);
        expect(html).toContain('krona-admin-shell');
        expect(html).toContain('krona-admin-sidebar');
        expect(html).toMatch(/nav-item-orders/);
      }).not.toThrow();
    });
  });

  // =========================================================================
  // 7. Architectural & Quality Gate Invariants (Requirements 4, 5, 6)
  // =========================================================================
  describe('7. Architectural & Code Invariants', () => {
    function getFilesRecursively(dir: string): string[] {
      const files: string[] = [];
      const entries = readdirSync(dir);
      for (const entry of entries) {
        const fullPath = join(dir, entry);
        const stat = statSync(fullPath);
        if (stat.isDirectory()) {
          files.push(...getFilesRecursively(fullPath));
        } else if (entry.endsWith('.ts') || entry.endsWith('.tsx')) {
          files.push(fullPath);
        }
      }
      return files;
    }

    it('ensures no hardcoded Cyrillic characters in apps/admin/src/orders/**/*.tsx', () => {
      const ordersSrcDir = fileURLToPath(new URL('../src/orders', import.meta.url));
      const tsxFiles = getFilesRecursively(ordersSrcDir).filter((f) => f.endsWith('.tsx'));

      const cyrillicPattern = /[а-яё]/i;

      for (const filePath of tsxFiles) {
        const content = readFileSync(filePath, 'utf8');
        const match = cyrillicPattern.exec(content);
        expect(
          match,
          `Forbidden Cyrillic character found in ${filePath}: "${match?.[0]}". All UI strings must use i18n translation keys!`,
        ).toBeNull();
      }
    });

    it('ensures no Number(), parseFloat(), or toFixed() on monetary values in apps/admin/src/orders', () => {
      const ordersSrcDir = fileURLToPath(new URL('../src/orders', import.meta.url));
      const sourceFiles = getFilesRecursively(ordersSrcDir);

      const forbiddenMoneyMath = [
        /(?:Number|parseFloat)\s*\([^)]*(?:amount|price|minor|total|money)[^)]*\)/i,
        /(?:amount|price|minor|total|money)[^.]*\.toFixed\s*\(/i,
      ];

      for (const filePath of sourceFiles) {
        const content = readFileSync(filePath, 'utf8');
        for (const pattern of forbiddenMoneyMath) {
          const match = pattern.exec(content);
          expect(
            match,
            `Forbidden float math operation found on money in ${filePath}: "${match?.[0]}". Money must be kept as string minor units and calculated with BigInt!`,
          ).toBeNull();
        }
      }
    });

    it('ensures MoneyValue or formatMoneyTransport are imported only via public @krona/ui entry', () => {
      const ordersSrcDir = fileURLToPath(new URL('../src/orders', import.meta.url));
      const sourceFiles = getFilesRecursively(ordersSrcDir);

      const deepUiImportPattern = /from\s+['"]@krona\/ui\/(?:src|dist|components)/;

      for (const filePath of sourceFiles) {
        const content = readFileSync(filePath, 'utf8');
        const match = deepUiImportPattern.exec(content);
        expect(
          match,
          `Forbidden deep import from @krona/ui found in ${filePath}: "${match?.[0]}". Must import via public '@krona/ui' package entry!`,
        ).toBeNull();
      }
    });
  });
});
