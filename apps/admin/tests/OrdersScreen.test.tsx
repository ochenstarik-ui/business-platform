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
  parseOrdersHash,
  buildOrdersHash,
  type ListOrdersParams,
  type OrdersServiceInterface,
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
    if (typeof window !== 'undefined') {
      window.location.hash = '';
    }
  });

  afterEach(async () => {
    cleanup();
    if (typeof window !== 'undefined') {
      window.location.hash = '';
    }
    await changeLanguage('ru');
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
    setDemoMode(false);
    vi.clearAllTimers();
    vi.useRealTimers();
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

    it('opens the correct order when orderNumber of one matches id of another (collision disambiguation)', () => {
      const orderA: OrderDto = {
        id: 'COLLISION-ALPHA-ID',
        orderNumber: 'COLLISION-BETA-ID',
        customerName: 'Customer Alpha Collision',
        date: '2026-03-01T10:00:00.000Z',
        status: 'new',
        amount: {
          amount_minor: '10000',
          currency_code: 'RUB',
        },
        items: [
          {
            id: 'item-coll-alpha',
            name: 'Unique Item Alpha Specific',
            quantity: 1,
            priceMinor: '10000',
            totalMinor: '10000',
          },
        ],
      };

      const orderB: OrderDto = {
        id: 'COLLISION-BETA-ID',
        orderNumber: 'COLLISION-ALPHA-ID',
        customerName: 'Customer Beta Collision',
        date: '2026-03-02T11:00:00.000Z',
        status: 'completed',
        amount: {
          amount_minor: '20000',
          currency_code: 'RUB',
        },
        items: [
          {
            id: 'item-coll-beta',
            name: 'Unique Item Beta Specific',
            quantity: 1,
            priceMinor: '20000',
            totalMinor: '20000',
          },
        ],
      };

      // Order B is placed first in the list so that orderNumber matches before id in buggy implementations
      const onSelectOrder = vi.fn();
      const { unmount } = renderInteractive(
        <OrdersScreen initialOrders={[orderB, orderA]} onSelectOrder={onSelectOrder} />,
      );

      // 1. Click on Order A (identified by unique customer name in table)
      const alphaRow = screen.getByText('Customer Alpha Collision');
      fireEvent.click(alphaRow);

      // Must display Order A and NOT Order B
      expect(screen.getByText('Customer Alpha Collision')).toBeDefined();
      expect(screen.getByText('Unique Item Alpha Specific')).toBeDefined();
      expect(screen.queryByText('Customer Beta Collision')).toBeNull();
      expect(screen.queryByText('Unique Item Beta Specific')).toBeNull();
      expect(onSelectOrder).toHaveBeenLastCalledWith('COLLISION-ALPHA-ID');

      // Back to list
      const backBtn = screen.getByRole('button', { name: /назад|back/i });
      fireEvent.click(backBtn);

      // 2. Click on Order B
      const betaRow = screen.getByText('Customer Beta Collision');
      fireEvent.click(betaRow);

      // Must display Order B and NOT Order A
      expect(screen.getByText('Customer Beta Collision')).toBeDefined();
      expect(screen.getByText('Unique Item Beta Specific')).toBeDefined();
      expect(screen.queryByText('Customer Alpha Collision')).toBeNull();
      expect(screen.queryByText('Unique Item Alpha Specific')).toBeNull();
      expect(onSelectOrder).toHaveBeenLastCalledWith('COLLISION-BETA-ID');

      unmount();
    });

    it('finds order strictly by id in OrdersApiClient and returns null when queried by orderNumber or #hash', async () => {
      const client = new OrdersApiClient({ demo: true });
      const response = await client.listOrders();
      const orders = Array.isArray(response) ? response : (response as { items: OrderDto[] }).items;
      expect(orders.length).toBeGreaterThan(0);
      const firstOrder = orders[0];

      // Query by id succeeds
      const byId = await client.getOrder(firstOrder.id);
      expect(byId).not.toBeNull();
      expect(byId?.id).toBe(firstOrder.id);

      // Query by orderNumber returns null because lookup is strictly by id (Requirement 4)
      if (firstOrder.orderNumber !== firstOrder.id) {
        const byNumber = await client.getOrder(firstOrder.orderNumber);
        expect(byNumber).toBeNull();

        const byHash = await client.getOrder(`#${firstOrder.orderNumber}`);
        expect(byHash).toBeNull();
      }
    });
  });

  // =========================================================================
  // Status Label & Namespace Isolation (FND-ADM-3 Requirements 1, 2 & Mutation Guard)
  // =========================================================================
  describe('Status Label & Namespace Isolation (FND-ADM-3 Requirements 1, 2)', () => {
    it('uses only single status label source from orders namespace and falls back to raw status when untranslated, never second source', () => {
      // Register a trap translation in the second source namespace (common:dashboard.orders.status)
      i18n.addResourceBundle(
        'ru',
        'common',
        {
          dashboard: {
            orders: {
              status: {
                custom_untranslated_status: 'TRAP_SECOND_SOURCE_LABEL',
              },
            },
          },
        },
        true,
        true,
      );

      const orderWithCustomStatus: OrderDto = {
        id: '01JCUSTOMSTATUS00000000001',
        orderNumber: 'ORD-CUSTOM-01',
        customerName: 'Status Test User',
        date: '2026-03-01T10:00:00.000Z',
        status: 'custom_untranslated_status',
        amount: {
          amount_minor: '5000',
          currency_code: 'RUB',
        },
        items: [],
      };

      // 1. In OrdersScreen table:
      const screenHtml = renderWithProviders(
        <OrdersScreen initialOrders={[orderWithCustomStatus]} />,
      );
      expect(screenHtml).toContain('custom_untranslated_status');
      expect(screenHtml).not.toContain('TRAP_SECOND_SOURCE_LABEL');

      // 2. In OrderDetailsCard:
      const cardHtml = renderWithProviders(
        <OrderDetailsCard order={orderWithCustomStatus} />,
      );
      expect(cardHtml).toContain('custom_untranslated_status');
      expect(cardHtml).not.toContain('TRAP_SECOND_SOURCE_LABEL');
    });

    it('displays localized status labels from canonical orders namespace in ru and en for table and details', async () => {
      await changeLanguage('ru');
      const orderPaid: OrderDto = {
        id: '01JPAID0000000000000000001',
        orderNumber: 'ORD-PAID-01',
        customerName: 'Paid Order User',
        date: '2026-03-01T10:00:00.000Z',
        status: 'paid',
        amount: { amount_minor: '1000', currency_code: 'RUB' },
        items: [],
      };

      const cardHtmlRu = renderWithProviders(<OrderDetailsCard order={orderPaid} />);
      expect(cardHtmlRu).toContain('Оплачен');

      const screenHtmlRu = renderWithProviders(<OrdersScreen initialOrders={[orderPaid]} />);
      expect(screenHtmlRu).toContain('Оплачен');

      await changeLanguage('en');
      const cardHtmlEn = renderWithProviders(<OrderDetailsCard order={orderPaid} />);
      expect(cardHtmlEn).toContain('Paid');

      const screenHtmlEn = renderWithProviders(<OrdersScreen initialOrders={[orderPaid]} />);
      expect(screenHtmlEn).toContain('Paid');
    });
  });

  // =========================================================================
  // Single Currency Key (FND-ADM-3 Requirement 3)
  // =========================================================================
  describe('Single Currency Key (FND-ADM-3 Requirement 3)', () => {
    it('strictly reads currency_code and ignores legacy currency property', () => {
      const orderWithBoth: OrderDto = {
        id: '01JCURR0000000000000000001',
        orderNumber: 'ORD-CURR-01',
        customerName: 'Currency Test User',
        date: '2026-03-01T10:00:00.000Z',
        status: 'new',
        amount: {
          amount_minor: '10000',
          currency_code: 'EUR',
          currency: 'USD',
        } as unknown as OrderDto['amount'],
        items: [
          {
            id: 'it-curr',
            name: 'Currency Item',
            quantity: 1,
            priceMinor: '10000',
            totalMinor: '10000',
          },
        ],
      };

      const html = renderWithProviders(<OrderDetailsCard order={orderWithBoth} />);
      expect(html).toMatch(/€|EUR/);
      expect(html).not.toMatch(/\$|USD/);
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

    it('verifies registration of orders namespace occurs exactly once and no common:dashboard.orders or currency fallbacks exist', () => {
      const ordersSrcDir = fileURLToPath(new URL('../src/orders', import.meta.url));
      const sourceFiles = getFilesRecursively(ordersSrcDir);

      let totalAddResourceBundleCalls = 0;
      let commonNamespaceRegistrations = 0;
      let secondaryStatusLookups = 0;
      let legacyCurrencyLookups = 0;
      let catchSwallowBlocks = 0;

      for (const filePath of sourceFiles) {
        const content = readFileSync(filePath, 'utf8');

        // Check for common:dashboard.orders
        if (content.includes('common:dashboard.orders')) {
          secondaryStatusLookups++;
        }

        // Check for .currency fallback or currency property access on amount
        // e.g. .currency or { currency?: string }
        const currencyMatches = content.match(/\b(?:order\.amount\??\.)?currency\b(?!\w|_code)/g);
        if (currencyMatches) {
          legacyCurrencyLookups += currencyMatches.length;
        }

        // Check addResourceBundle occurrences
        const addBundleMatches = content.match(/addResourceBundle\s*\(/g);
        if (addBundleMatches) {
          totalAddResourceBundleCalls += addBundleMatches.length;
        }

        // Check registration into 'common'
        if (content.match(/addResourceBundle\s*\([^,]+,\s*['"]common['"]/)) {
          commonNamespaceRegistrations++;
        }

        // Check for try/catch swallowing around addResourceBundle
        if (filePath.endsWith('i18n.ts') && /try\s*\{[^}]*addResourceBundle[^}]*\}\s*catch/s.test(content)) {
          catchSwallowBlocks++;
        }
      }

      // Criterion 1: Zero occurrences of common:dashboard.orders
      expect(secondaryStatusLookups, 'Expected zero occurrences of common:dashboard.orders').toBe(0);

      // Criterion 1: Zero occurrences of legacy currency access
      expect(legacyCurrencyLookups, 'Expected zero occurrences of legacy currency access').toBe(0);

      // Criterion 1: Registration of orders namespace exactly once (ru and en => 2 calls total, no common)
      expect(commonNamespaceRegistrations, 'Expected zero registrations of orders in common namespace').toBe(0);
      expect(totalAddResourceBundleCalls, 'Expected exactly 2 addResourceBundle calls (ru and en)').toBe(2);

      // Requirement 5: No try/catch swallowing around i18n registration
      expect(catchSwallowBlocks, 'Expected no try/catch swallowing in i18n registration').toBe(0);
    });
  });

  // =========================================================================
  // FE-3: Search and Cursor Pagination Specification (Requirements 7-12)
  // =========================================================================
  describe('FE-3: Search and Cursor Pagination Specification', () => {
    // -----------------------------------------------------------------------
    // Requirement 7: Search input debouncing (one call after debounce, zero per letter)
    // -----------------------------------------------------------------------
    describe('Requirement 7: Search Debouncing & Single Execution', () => {
      it('delivers search query to list retrieval exactly once after debounce delay, never on every keystroke', async () => {
        vi.useFakeTimers();
        try {
          const listOrders = vi.fn().mockImplementation(async (params?: ListOrdersParams) => {
            if (params?.query === 'Alice') {
              return { items: [mockOrderAlpha], nextCursor: null, hasMore: false };
            }
            return { items: [mockOrderAlpha, mockOrderBeta], nextCursor: null, hasMore: false };
          });
          const mockService: OrdersServiceInterface = {
            listOrders,
            getOrder: vi.fn().mockResolvedValue(null),
          };

          renderInteractive(<OrdersScreen ordersService={mockService} debounceMs={300} />);

          // Initial load
          await vi.advanceTimersByTimeAsync(10);
          const initialCalls = listOrders.mock.calls.length;

          // Find search input
          const input =
            (document.querySelector('input[data-testid="orders-search-input"]') as HTMLInputElement | null) ||
            screen.getByPlaceholderText(/поиск|search/i);

          // Type character by character: 'A', 'Al', 'Ali', 'Alic', 'Alice'
          fireEvent.change(input, { target: { value: 'A' } });
          fireEvent.change(input, { target: { value: 'Al' } });
          fireEvent.change(input, { target: { value: 'Ali' } });
          fireEvent.change(input, { target: { value: 'Alic' } });
          fireEvent.change(input, { target: { value: 'Alice' } });

          // Zero additional calls immediately after keystrokes (mutation: search on every letter)
          expect(
            listOrders.mock.calls.length,
            'Service must not be called immediately on each keystroke',
          ).toBe(initialCalls);

          // Advance 150ms (before debounce expires): still no call
          await vi.advanceTimersByTimeAsync(150);
          expect(
            listOrders.mock.calls.length,
            'Service must not be called before debounce expires',
          ).toBe(initialCalls);

          // Advance past debounce delay (another 200ms => 350ms total)
          await vi.advanceTimersByTimeAsync(200);
          await Promise.resolve();
          await Promise.resolve();

          // Exactly one call occurred
          expect(
            listOrders.mock.calls.length,
            'Search input must reach list service exactly once after debounce',
          ).toBe(initialCalls + 1);

          // Query is passed correctly (mutation: search query not passed to service)
          const lastCallParams = listOrders.mock.calls[listOrders.mock.calls.length - 1]?.[0];
          expect(lastCallParams?.query).toBe('Alice');
        } finally {
          vi.useRealTimers();
        }
      });

      it('interprets empty query as search without filter after debouncing', async () => {
        vi.useFakeTimers();
        try {
          const listOrders = vi.fn().mockResolvedValue({
            items: [mockOrderAlpha, mockOrderBeta],
            nextCursor: null,
            hasMore: false,
          });
          const mockService: OrdersServiceInterface = {
            listOrders,
            getOrder: vi.fn().mockResolvedValue(null),
          };

          renderInteractive(
            <OrdersScreen ordersService={mockService} initialQuery="Alice" debounceMs={200} />,
          );
          await vi.advanceTimersByTimeAsync(10);
          const callsBefore = listOrders.mock.calls.length;

          const input =
            (document.querySelector('input[data-testid="orders-search-input"]') as HTMLInputElement | null) ||
            screen.getByPlaceholderText(/поиск|search/i);

          fireEvent.change(input, { target: { value: '' } });
          await vi.advanceTimersByTimeAsync(250);
          await Promise.resolve();
          await Promise.resolve();

          expect(listOrders.mock.calls.length).toBe(callsBefore + 1);
          const lastParams = listOrders.mock.calls[listOrders.mock.calls.length - 1]?.[0];
          expect(lastParams?.query ?? '').toBe('');
        } finally {
          vi.useRealTimers();
        }
      });
    });

    // -----------------------------------------------------------------------
    // Requirement 8: Filtered list visibility
    // -----------------------------------------------------------------------
    describe('Requirement 8: Filtered Orders List Display', () => {
      it('displays only matching orders after search query is applied', async () => {
        vi.useFakeTimers();
        try {
          const listOrders = vi.fn().mockImplementation(async (params?: ListOrdersParams) => {
            const q = (params?.query ?? '').trim().toLowerCase();
            if (!q) {
              return { items: [mockOrderAlpha, mockOrderBeta], nextCursor: null, hasMore: false };
            }
            const filtered = [mockOrderAlpha, mockOrderBeta].filter(
              (o) =>
                o.orderNumber.toLowerCase().includes(q) ||
                o.customerName.toLowerCase().includes(q),
            );
            return { items: filtered, nextCursor: null, hasMore: false };
          });
          const mockService: OrdersServiceInterface = {
            listOrders,
            getOrder: vi.fn().mockResolvedValue(null),
          };

          renderInteractive(<OrdersScreen ordersService={mockService} debounceMs={150} />);
          await vi.advanceTimersByTimeAsync(20);

          // Both visible initially
          expect(screen.getByText('ORD-2026-001')).toBeDefined();
          expect(screen.getByText('ORD-2026-002')).toBeDefined();

          // Search for Alice
          const input = screen.getByPlaceholderText(/поиск|search/i);
          fireEvent.change(input, { target: { value: 'Alice' } });
          await vi.advanceTimersByTimeAsync(200);
          await Promise.resolve();
          await Promise.resolve();

          expect(screen.getByText('ORD-2026-001')).toBeDefined();
          expect(screen.getByText('Alice Johnson')).toBeDefined();
          expect(screen.queryByText('ORD-2026-002')).toBeNull();
          expect(screen.queryByText('Bob Smith')).toBeNull();

          // Search for ORD-2026-002
          fireEvent.change(input, { target: { value: '002' } });
          await vi.advanceTimersByTimeAsync(200);
          await Promise.resolve();
          await Promise.resolve();

          expect(screen.getByText('ORD-2026-002')).toBeDefined();
          expect(screen.getByText('Bob Smith')).toBeDefined();
          expect(screen.queryByText('ORD-2026-001')).toBeNull();
          expect(screen.queryByText('Alice Johnson')).toBeNull();
        } finally {
          vi.useRealTimers();
        }
      });

      it('filters orders locally when initialOrders and initialQuery are provided', () => {
        const html = renderWithProviders(
          <OrdersScreen
            initialOrders={[mockOrderAlpha, mockOrderBeta]}
            initialQuery="Alice"
          />,
        );

        expect(html).toContain('Alice Johnson');
        expect(html).toContain('ORD-2026-001');
        expect(html).not.toContain('Bob Smith');
        expect(html).not.toContain('ORD-2026-002');
      });
    });

    // -----------------------------------------------------------------------
    // Requirement 9: Cursor-based pagination appends next page
    // -----------------------------------------------------------------------
    describe('Requirement 9: Next Page Navigation & Appending', () => {
      it('requests next page by cursor and appends it to existing list', async () => {
        const page1Cursor = 'cursor-token-page-2';
        const listOrders = vi.fn().mockImplementation(async (params?: ListOrdersParams) => {
          if (params?.cursor === page1Cursor) {
            return {
              items: [mockOrderBeta],
              nextCursor: null,
              hasMore: false,
            };
          }
          return {
            items: [mockOrderAlpha],
            nextCursor: page1Cursor,
            hasMore: true,
          };
        });
        const mockService: OrdersServiceInterface = {
          listOrders,
          getOrder: vi.fn().mockResolvedValue(null),
        };

        renderInteractive(<OrdersScreen ordersService={mockService} />);

        await vi.waitFor(() => {
          expect(screen.getByText('ORD-2026-001')).toBeDefined();
        });
        expect(screen.queryByText('ORD-2026-002')).toBeNull();

        // Find pagination button
        const loadMoreBtn =
          screen.queryByRole('button', { name: /загрузить ещё|load more/i }) ||
          screen.queryByTestId('orders-load-more-btn') ||
          (document.querySelector('.krona-table-pagination-cursor button') as HTMLButtonElement | null);

        expect(loadMoreBtn, 'Pagination button must be visible when nextCursor exists').not.toBeNull();

        // Click load more
        fireEvent.click(loadMoreBtn!);

        // Verify service was called with nextCursor
        await vi.waitFor(() => {
          expect(listOrders).toHaveBeenCalledWith(
            expect.objectContaining({ cursor: page1Cursor }),
          );
        });

        // Verify page 2 is appended, page 1 is preserved
        await vi.waitFor(() => {
          expect(screen.getByText('ORD-2026-001'), 'Page 1 items must be retained').toBeDefined();
          expect(screen.getByText('ORD-2026-002'), 'Page 2 items must be appended').toBeDefined();
        });
      });
    });

    // -----------------------------------------------------------------------
    // Requirement 10: Button not rendered when nextCursor is absent
    // -----------------------------------------------------------------------
    describe('Requirement 10: Pagination Button Hidden Without Cursor', () => {
      it('does not display load more button when nextCursor is absent or null', async () => {
        const listOrders = vi.fn().mockResolvedValue({
          items: [mockOrderAlpha],
          nextCursor: null,
          hasMore: false,
        });
        const mockService: OrdersServiceInterface = {
          listOrders,
          getOrder: vi.fn().mockResolvedValue(null),
        };

        renderInteractive(<OrdersScreen ordersService={mockService} />);
        await vi.waitFor(() => {
          expect(screen.getByText('ORD-2026-001')).toBeDefined();
        });

        const loadMoreBtn =
          screen.queryByRole('button', { name: /загрузить ещё|load more/i }) ||
          screen.queryByTestId('orders-load-more-btn') ||
          document.querySelector('.krona-table-pagination-cursor button');

        expect(loadMoreBtn, 'Button must not be displayed when nextCursor is absent').toBeNull();
      });

      it('does not display load more button in static rendering when initialCursor is null', () => {
        const html = renderWithProviders(
          <OrdersScreen
            initialOrders={[mockOrderAlpha]}
            initialCursor={null}
            initialHasMore={false}
          />,
        );

        expect(html).not.toContain('krona-table-pagination-cursor');
        expect(html).not.toContain('orders-load-more-btn');
      });

      it('displays load more button in static rendering when initialCursor is provided and hasMore is true', () => {
        const html = renderWithProviders(
          <OrdersScreen
            initialOrders={[mockOrderAlpha]}
            initialCursor="01J6H08P7S4V9B2E3D4F5G6H7J"
            initialHasMore={true}
          />,
        );

        expect(html).toMatch(/krona-table-pagination-cursor|orders-load-more-btn|загрузить ещё|load more/i);
      });
    });

    // -----------------------------------------------------------------------
    // Requirement 11: Demo mode zero network calls
    // -----------------------------------------------------------------------
    describe('Requirement 11: Demo Mode Zero Network Calls', () => {
      it('makes zero network fetch calls in demo mode during search and paging interactions', async () => {
        setDemoMode(true);
        process.env.VITE_DEMO = 'true';
        const mockFetch = vi.fn();
        globalThis.fetch = mockFetch;

        vi.useFakeTimers();
        try {
          renderInteractive(<OrdersScreen debounceMs={100} />);
          await vi.advanceTimersByTimeAsync(20);

          expect(mockFetch, 'No fetch calls on mount in demo mode').not.toHaveBeenCalled();

          // Type in search bar
          const input = screen.getByPlaceholderText(/поиск|search/i);
          fireEvent.change(input, { target: { value: '1562' } });
          await vi.advanceTimersByTimeAsync(150);

          expect(mockFetch, 'No fetch calls during search in demo mode').not.toHaveBeenCalled();

          // Clear search
          fireEvent.change(input, { target: { value: '' } });
          await vi.advanceTimersByTimeAsync(150);
          expect(mockFetch, 'No fetch calls on search reset in demo mode').not.toHaveBeenCalled();

          // Click pagination button if present in demo data
          const loadMoreBtn =
            screen.queryByRole('button', { name: /загрузить ещё|load more/i }) ||
            screen.queryByTestId('orders-load-more-btn') ||
            (document.querySelector('.krona-table-pagination-cursor button') as HTMLButtonElement | null);

          if (loadMoreBtn) {
            fireEvent.click(loadMoreBtn);
            await vi.advanceTimersByTimeAsync(100);
            expect(mockFetch, 'No fetch calls during pagination in demo mode').not.toHaveBeenCalled();
          }
        } finally {
          vi.useRealTimers();
        }
      });
    });

    // -----------------------------------------------------------------------
    // Requirement 5: URL hash synchronization
    // -----------------------------------------------------------------------
    describe('Requirement 5: URL Hash Query and Cursor Synchronization', () => {
      it('parses and builds URL hash with search query and cursor', () => {
        expect(parseOrdersHash('#orders')).toEqual({
          orderId: null,
          query: '',
          cursor: null,
        });

        expect(parseOrdersHash('')).toEqual({
          orderId: null,
          query: '',
          cursor: null,
        });

        const parsedQuery = parseOrdersHash('#orders?q=keyboard&cursor=cur-abc');
        expect(parsedQuery).toEqual({
          orderId: null,
          query: 'keyboard',
          cursor: 'cur-abc',
        });

        const parsedDetail = parseOrdersHash('#orders/01JORDER000000000000000001?q=keyboard');
        expect(parsedDetail).toEqual({
          orderId: '01JORDER000000000000000001',
          query: 'keyboard',
          cursor: null,
        });

        expect(buildOrdersHash({})).toBe('#orders');
        expect(buildOrdersHash({ query: 'keyboard' })).toBe('#orders?q=keyboard');
        expect(buildOrdersHash({ query: 'keyboard', cursor: 'cur-abc' })).toBe('#orders?q=keyboard&cursor=cur-abc');
        expect(buildOrdersHash({ orderId: '01JORDER000000000000000001', query: 'keyboard' })).toBe(
          '#orders/01JORDER000000000000000001?q=keyboard',
        );
      });
    });

    // -----------------------------------------------------------------------
    // Acceptance Criteria Mutation Guards (Strictly catches all 6 faults)
    // -----------------------------------------------------------------------
    describe('Acceptance Criteria Mutation Guards', () => {
      it('Mutation guard 1: поиск уходит в службу на каждую букву, без выжидания — роняет прогон', async () => {
        vi.useFakeTimers();
        try {
          const listOrders = vi.fn().mockResolvedValue({
            items: [mockOrderAlpha],
            nextCursor: null,
            hasMore: false,
          });
          const mockService: OrdersServiceInterface = {
            listOrders,
            getOrder: vi.fn().mockResolvedValue(null),
          };

          renderInteractive(<OrdersScreen ordersService={mockService} debounceMs={300} />);
          await vi.advanceTimersByTimeAsync(10);
          const initialCalls = listOrders.mock.calls.length;

          const input = screen.getByPlaceholderText(/поиск|search/i);
          fireEvent.change(input, { target: { value: 'O' } });
          fireEvent.change(input, { target: { value: 'Or' } });
          fireEvent.change(input, { target: { value: 'Ord' } });

          // If mutated to search on each letter: calls count would be initialCalls + 3!
          expect(
            listOrders.mock.calls.length,
            'Поиск не должен дёргать службу на каждую букву без выживания',
          ).toBe(initialCalls);
        } finally {
          vi.useRealTimers();
        }
      });

      it('Mutation guard 2: строка поиска не передаётся в службу вовсе — роняет прогон', async () => {
        vi.useFakeTimers();
        try {
          const listOrders = vi.fn().mockResolvedValue({
            items: [mockOrderAlpha],
            nextCursor: null,
            hasMore: false,
          });
          const mockService: OrdersServiceInterface = {
            listOrders,
            getOrder: vi.fn().mockResolvedValue(null),
          };

          renderInteractive(<OrdersScreen ordersService={mockService} debounceMs={200} />);
          await vi.advanceTimersByTimeAsync(10);

          const input = screen.getByPlaceholderText(/поиск|search/i);
          fireEvent.change(input, { target: { value: 'SearchQueryGuard' } });
          await vi.advanceTimersByTimeAsync(250);
          await Promise.resolve();
          await Promise.resolve();

          const lastCallParams = listOrders.mock.calls[listOrders.mock.calls.length - 1]?.[0];
          // If mutated to omit query: lastCallParams.query is undefined or ''
          expect(lastCallParams?.query).toBe('SearchQueryGuard');
        } finally {
          vi.useRealTimers();
        }
      });

      it('Mutation guard 3: переход по указателю запрашивает ту же страницу заново — роняет прогон', async () => {
        const nextCursorToken = 'distinct-page-2-cursor';
        const listOrders = vi.fn().mockImplementation(async (params?: ListOrdersParams) => {
          if (params?.cursor === nextCursorToken) {
            return { items: [mockOrderBeta], nextCursor: null, hasMore: false };
          }
          return { items: [mockOrderAlpha], nextCursor: nextCursorToken, hasMore: true };
        });
        const mockService: OrdersServiceInterface = {
          listOrders,
          getOrder: vi.fn().mockResolvedValue(null),
        };

        renderInteractive(<OrdersScreen ordersService={mockService} />);
        await vi.waitFor(() => {
          expect(screen.getByText('ORD-2026-001')).toBeDefined();
        });

        const loadMoreBtn =
          screen.queryByRole('button', { name: /загрузить ещё|load more/i }) ||
          screen.queryByTestId('orders-load-more-btn') ||
          (document.querySelector('.krona-table-pagination-cursor button') as HTMLButtonElement | null);

        expect(loadMoreBtn).not.toBeNull();
        fireEvent.click(loadMoreBtn!);

        await vi.waitFor(() => {
          // If mutated to request same page (e.g. cursor is undefined or old cursor):
          expect(listOrders).toHaveBeenCalledWith(
            expect.objectContaining({ cursor: nextCursorToken }),
          );
        });
      });

      it('Mutation guard 4: следующая страница заменяет список вместо добавления — роняет прогон', async () => {
        const pageCursor = 'cursor-append-guard';
        const listOrders = vi.fn().mockImplementation(async (params?: ListOrdersParams) => {
          if (params?.cursor === pageCursor) {
            return { items: [mockOrderBeta], nextCursor: null, hasMore: false };
          }
          return { items: [mockOrderAlpha], nextCursor: pageCursor, hasMore: true };
        });
        const mockService: OrdersServiceInterface = {
          listOrders,
          getOrder: vi.fn().mockResolvedValue(null),
        };

        renderInteractive(<OrdersScreen ordersService={mockService} />);
        await vi.waitFor(() => {
          expect(screen.getByText('ORD-2026-001')).toBeDefined();
        });

        const loadMoreBtn =
          screen.queryByRole('button', { name: /загрузить ещё|load more/i }) ||
          screen.queryByTestId('orders-load-more-btn') ||
          (document.querySelector('.krona-table-pagination-cursor button') as HTMLButtonElement | null);

        fireEvent.click(loadMoreBtn!);

        await vi.waitFor(() => {
          expect(screen.getByText('ORD-2026-002')).toBeDefined();
        });

        // Both page 1 and page 2 must be in the list
        // If mutated to replace list: ORD-2026-001 is gone!
        expect(screen.getByText('ORD-2026-001'), 'Страница 1 обязана оставаться в списке после перехода').toBeDefined();
        expect(screen.getByText('ORD-2026-002'), 'Страница 2 обязана добавиться к списку').toBeDefined();
      });

      it('Mutation guard 5: кнопка перехода показывается при отсутствии указателя — роняет прогон', async () => {
        const listOrders = vi.fn().mockResolvedValue({
          items: [mockOrderAlpha],
          nextCursor: null,
          hasMore: false,
        });
        const mockService: OrdersServiceInterface = {
          listOrders,
          getOrder: vi.fn().mockResolvedValue(null),
        };

        renderInteractive(<OrdersScreen ordersService={mockService} />);
        await vi.waitFor(() => {
          expect(screen.getByText('ORD-2026-001')).toBeDefined();
        });

        const loadMoreBtn =
          screen.queryByRole('button', { name: /загрузить ещё|load more/i }) ||
          screen.queryByTestId('orders-load-more-btn') ||
          document.querySelector('.krona-table-pagination-cursor button');

        // If mutated to show button when pointer is absent:
        expect(loadMoreBtn, 'Кнопка перехода не должна показываться при отсутствии указателя').toBeNull();
      });

      it('Mutation guard 6: в показательном режиме вызывается сетевой клиент — роняет прогон', async () => {
        setDemoMode(true);
        process.env.VITE_DEMO = 'true';
        const mockFetch = vi.fn();
        globalThis.fetch = mockFetch;

        vi.useFakeTimers();
        try {
          renderInteractive(<OrdersScreen debounceMs={100} />);
          await vi.advanceTimersByTimeAsync(50);

          const input = screen.getByPlaceholderText(/поиск|search/i);
          fireEvent.change(input, { target: { value: 'demo-search' } });
          await vi.advanceTimersByTimeAsync(200);

          // If mutated to invoke network client in demo mode:
          expect(mockFetch, 'Сетевой клиент не должен вызываться в показательном режиме').not.toHaveBeenCalled();
        } finally {
          vi.useRealTimers();
        }
      });
    });
  });
});

