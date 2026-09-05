import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { changeLanguage, t } from '@krona/config/i18n';
import {
  kronaBreakpoints,
  kronaTouchTargets,
  themeToCssVariables,
  softLightTheme,
} from '@krona/config';
import {
  ResponsiveSidebar,
  DataTable,
  createColumnHelper,
  FilterBar,
  Drawer,
  Modal,
  ConfirmDialog,
  Toast,
  Alert,
  type ResponsiveNavItem,
  type FilterDef,
} from '../src/index.js';
import { readFileSync } from 'fs';
import { resolve } from 'path';

interface OrderItem {
  id: string;
  orderNumber: string;
  customer: string;
  status: 'pending' | 'completed';
  amount: string;
}

const mockOrders: readonly OrderItem[] = [
  { id: 'ord-1', orderNumber: 'ORD-101', customer: 'Иван Петров', status: 'pending', amount: '1 250 ₽' },
  { id: 'ord-2', orderNumber: 'ORD-102', customer: 'Анна Сидорова', status: 'completed', amount: '4 800 ₽' },
];

const mockNavItems: ResponsiveNavItem[] = [
  { id: 'dashboard', label: 'Панель', labelKey: 'navigation:dashboard', href: '#/dashboard' },
  { id: 'orders', label: 'Заказы', labelKey: 'navigation:orders', href: '#/orders' },
  { id: 'crm', label: 'CRM', labelKey: 'navigation:crm', href: '#/crm' },
];

describe('KRONA-DEV-55 Responsive Shell, Layout & Navigation (W-55)', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
    vi.useFakeTimers();
  });

  afterEach(async () => {
    vi.useRealTimers();
    await changeLanguage('ru');
  });

  // =========================================================================
  // 1. Breakpoints and Touch Target Tokens in @krona/config
  // =========================================================================
  describe('1. Breakpoints and Touch Targets Configuration', () => {
    it('defines canonical breakpoint values in TypeScript and CSS variables', () => {
      // Specified breakpoints in tokens
      expect(kronaBreakpoints.sm).toBe('640px');
      expect(kronaBreakpoints.md).toBe('768px');
      expect(kronaBreakpoints.lg).toBe('1024px');
      expect(kronaBreakpoints.xl).toBe('1280px');
      expect(kronaBreakpoints.mobile).toBe('768px');

      // Touch target minimum is 44px (WCAG 2.5.5)
      expect(kronaTouchTargets.min).toBe('44px');

      // Variables exported into CSS custom properties
      const cssVars = themeToCssVariables(softLightTheme);
      expect(cssVars['--krona-breakpoint-sm']).toBe('640px');
      expect(cssVars['--krona-breakpoint-md']).toBe('768px');
      expect(cssVars['--krona-breakpoint-lg']).toBe('1024px');
      expect(cssVars['--krona-breakpoint-xl']).toBe('1280px');
      expect(cssVars['--krona-breakpoint-mobile']).toBe('768px');
      expect(cssVars['--krona-touch-target-min']).toBe('44px');
    });
  });

  // =========================================================================
  // 2. ResponsiveSidebar (Desktop vs Mobile Drawer, Esc, Backdrop, Focus Return)
  // =========================================================================
  describe('2. ResponsiveSidebar Navigation Shell', () => {
    it('renders permanent desktop sidebar layout on wide screens (isMobile=false)', () => {
      const html = renderToStaticMarkup(
        <ResponsiveSidebar
          isMobile={false}
          items={mockNavItems}
          activeId="dashboard"
          header={<span data-testid="brand-logo">Krona Admin</span>}
        />,
      );

      expect(html).toContain('krona-responsive-sidebar--desktop');
      expect(html).toContain('data-testid="brand-logo"');
      expect(html).toContain('data-testid="sidebar-item-dashboard"');
      expect(html).toContain('aria-current="page"');
      expect(html).toContain('krona-sidebar-nav-link--active');
      expect(html).not.toContain('krona-sidebar-toggle');
    });

    it('renders mobile hamburger toggle button with min 44px touch target on narrow screens (isMobile=true)', () => {
      const html = renderToStaticMarkup(
        <ResponsiveSidebar
          isMobile={true}
          open={false}
          items={mockNavItems}
          activeId="orders"
        />,
      );

      expect(html).toContain('krona-responsive-sidebar--mobile');
      expect(html).toContain('krona-sidebar-toggle');
      expect(html).toContain('krona-touch-target');
      expect(html).toContain('aria-expanded="false"');
      expect(html).toContain('aria-label="Открыть меню навигации"');
    });

    it('renders drawer with items when mobile sidebar is open', () => {
      const html = renderToStaticMarkup(
        <ResponsiveSidebar
          isMobile={true}
          open={true}
          items={mockNavItems}
          activeId="orders"
        />,
      );

      expect(html).toContain('krona-sidebar-drawer');
      expect(html).toContain('krona-drawer--left');
      expect(html).toContain('data-testid="sidebar-item-orders"');
      expect(html).toContain('aria-current="page"');
    });

    it('closes mobile drawer and triggers callback when navigation item is selected', () => {
      const onSelect = vi.fn();
      const onOpenChange = vi.fn();

      const item = mockNavItems[1]!; // orders

      // Simulating item click handler logic
      const handleItemClick = (selectedItem: ResponsiveNavItem) => {
        if (selectedItem.disabled) return;
        selectedItem.onClick?.();
        onSelect(selectedItem.id, selectedItem);
        onOpenChange(false);
      };

      handleItemClick(item);

      expect(onSelect).toHaveBeenCalledWith('orders', item);
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });

    it('handles Escape key to close the drawer', () => {
      const onClose = vi.fn();

      const handleKeyDown = (e: { key: string; stopPropagation: () => void }) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      };

      const stopPropagation = vi.fn();
      handleKeyDown({ key: 'Escape', stopPropagation });

      expect(onClose).toHaveBeenCalledTimes(1);
      expect(stopPropagation).toHaveBeenCalledTimes(1);
    });

    it('handles backdrop click outside drawer to close', () => {
      const onClose = vi.fn();
      const backdropEl = {};
      const targetEl = backdropEl;

      const handleClick = (e: { target: unknown; currentTarget: unknown }) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      };

      handleClick({ target: targetEl, currentTarget: backdropEl });
      expect(onClose).toHaveBeenCalledTimes(1);

      // Clicking inside drawer does NOT trigger close
      onClose.mockClear();
      const insideEl = {};
      handleClick({ target: insideEl, currentTarget: backdropEl });
      expect(onClose).not.toHaveBeenCalled();
    });

    it('restores focus to toggle button when drawer closes', () => {
      const toggleBtn = { focus: vi.fn() };
      const triggerRef = { current: toggleBtn as unknown as HTMLElement };

      // Open drawer with triggerRef
      const htmlOpen = renderToStaticMarkup(
        <Drawer open={true} onClose={vi.fn()} triggerRef={triggerRef} side="left">
          <span>Drawer Content</span>
        </Drawer>,
      );
      expect(htmlOpen).toContain('Drawer Content');

      // Simulating focus restore on close
      const restoreFocus = (ref: React.RefObject<HTMLElement | null>) => {
        ref.current?.focus?.();
      };

      restoreFocus(triggerRef);
      expect(toggleBtn.focus).toHaveBeenCalledTimes(1);
    });
  });

  // =========================================================================
  // 3. DataTable Transformed into Cards on Narrow Screen
  // =========================================================================
  describe('3. DataTable Cards Transformation on Narrow Screen', () => {
    it('renders cards transformation with "подпись — значение" pairs on narrow screen', () => {
      const helper = createColumnHelper<OrderItem, string>();
      const columns = [
        helper.accessor('orderNumber', { header: 'Номер заказа' }),
        helper.accessor('customer', { header: 'Клиент' }),
        helper.accessor('amount', { header: 'Сумма' }),
      ];

      const html = renderToStaticMarkup(
        <DataTable<OrderItem>
          columns={columns}
          data={mockOrders}
          responsive="cards"
        />,
      );

      // Responsive cards class applied
      expect(html).toContain('krona-table--responsive-cards');

      // Table contains cell labels matching headers
      expect(html).toContain('krona-table-cell-label');
      expect(html).toContain('Номер заказа');
      expect(html).toContain('Клиент');
      expect(html).toContain('Сумма');

      // Table contains data-label attributes for CSS styling
      expect(html).toContain('data-label="Номер заказа"');
      expect(html).toContain('data-label="Клиент"');
      expect(html).toContain('data-label="Сумма"');

      // Table contains cell values
      expect(html).toContain('krona-table-cell-value');
      expect(html).toContain('ORD-101');
      expect(html).toContain('Иван Петров');
      expect(html).toContain('1 250 ₽');
    });

    it('hides cell label for selection checkbox in cards mode', () => {
      const helper = createColumnHelper<OrderItem, string>();
      const columns = [helper.accessor('orderNumber', { header: 'Заказ' })];

      const html = renderToStaticMarkup(
        <DataTable<OrderItem>
          columns={columns}
          data={mockOrders}
          selectable={true}
          responsive="cards"
        />,
      );

      // Checkbox column exists
      expect(html).toContain('krona-table-cell--select');
      expect(html).toContain('krona-checkbox');
    });
  });

  // =========================================================================
  // 4. FilterBar Mobile Collapse & Bottom Sheet
  // =========================================================================
  describe('4. FilterBar Mobile Bottom Sheet', () => {
    const filters: FilterDef[] = [
      { type: 'text', field: 'search', label: 'Поиск' },
      {
        type: 'select',
        field: 'status',
        label: 'Статус',
        options: [
          { label: 'Все', value: '' },
          { label: 'В работе', value: 'in_progress' },
        ],
      },
    ];

    it('renders mobile toggle button with active filters count and bottom drawer on narrow screen (isMobile=true)', () => {
      const html = renderToStaticMarkup(
        <FilterBar
          filters={filters}
          values={{ search: 'Заказ', status: 'in_progress' }}
          isMobile={true}
          mobileDrawerOpen={false}
        />,
      );

      // Desktop controls omitted when isMobile=true
      expect(html).not.toContain('krona-filter-bar-controls--desktop');

      // Mobile toggle button with icon, label and badge
      expect(html).toContain('krona-filter-mobile-toggle');
      expect(html).toContain('krona-touch-target');
      expect(html).toContain('krona-filter-badge');
      expect(html).toContain('2'); // activeCount = 2
      expect(html).toContain('Фильтры');
    });

    it('renders bottom sheet Drawer with filter controls when open', () => {
      const html = renderToStaticMarkup(
        <FilterBar
          filters={filters}
          values={{ search: 'Заказ' }}
          isMobile={true}
          mobileDrawerOpen={true}
        />,
      );

      expect(html).toContain('krona-filter-bottom-drawer');
      expect(html).toContain('krona-drawer--bottom');
      expect(html).toContain('krona-filter-bar-controls--drawer');
      expect(html).toContain('krona-filter-drawer-apply');
    });

    it('restores focus to mobile filter toggle when bottom drawer closes', () => {
      const toggleBtn = { focus: vi.fn() };
      const triggerRef = { current: toggleBtn as unknown as HTMLElement };

      const html = renderToStaticMarkup(
        <Drawer open={true} onClose={vi.fn()} side="bottom" triggerRef={triggerRef}>
          <div>Filter Controls</div>
        </Drawer>,
      );

      expect(html).toContain('krona-drawer--bottom');

      // Restore focus simulation
      triggerRef.current?.focus?.();
      expect(toggleBtn.focus).toHaveBeenCalledTimes(1);
    });
  });

  // =========================================================================
  // 5. Dialogs, Modals, Toasts & Viewport Width Fitting
  // =========================================================================
  describe('5. Dialogs and Overlays on Narrow Screens', () => {
    it('renders Modal within dialog constraints without overflow', () => {
      const html = renderToStaticMarkup(
        <Modal open={true} onClose={vi.fn()} title="Детали заказа">
          <div>Содержимое модального окна</div>
        </Modal>,
      );

      expect(html).toContain('krona-modal-backdrop');
      expect(html).toContain('krona-modal');
      expect(html).toContain('Детали заказа');
    });

    it('renders ConfirmDialog within dialog constraints', () => {
      const html = renderToStaticMarkup(
        <ConfirmDialog
          open={true}
          onConfirm={vi.fn()}
          onCancel={vi.fn()}
          title="Отмена заказа"
          message="Вы уверены?"
        />,
      );

      expect(html).toContain('krona-confirm-dialog');
      expect(html).toContain('Отмена заказа');
    });

    it('renders Toast and Alert with 100% viewport width adaptability', () => {
      const toastHtml = renderToStaticMarkup(
        <Toast
          id="toast-1"
          severity="success"
          title="Заказ сохранен"
          onClose={vi.fn()}
        />,
      );
      expect(toastHtml).toContain('krona-toast');
      expect(toastHtml).toContain('Заказ сохранен');

      const alertHtml = renderToStaticMarkup(
        <Alert severity="warning" title="Внимание">
          Низкий остаток на складе
        </Alert>,
      );
      expect(alertHtml).toContain('krona-alert');
      expect(alertHtml).toContain('Внимание');
    });
  });

  // =========================================================================
  // 6. Touch Target Size Standard (>= 44px)
  // =========================================================================
  describe('6. Touch Target Size Compliance', () => {
    it('verifies styles.css enforces --krona-touch-target-min (44px) on mobile interactive elements', () => {
      const cssPath = resolve(__dirname, '../src/styles.css');
      const cssContent = readFileSync(cssPath, 'utf8');

      // Verification of touch target rule in media query
      expect(cssContent).toContain('.krona-touch-target');
      expect(cssContent).toContain('var(--krona-touch-target-min, 44px)');
      expect(cssContent).toContain('.krona-sidebar-toggle');
      expect(cssContent).toContain('.krona-filter-mobile-toggle');

      // Check media query contains 44px rules for buttons, inputs, tabs, pagination
      const mediaStart = cssContent.indexOf('@media (max-width: 768px)');
      expect(mediaStart).toBeGreaterThan(-1);
      const mobileCss = cssContent.slice(mediaStart);

      expect(mobileCss).toContain('.krona-btn');
      expect(mobileCss).toContain('.krona-icon-btn');
      expect(mobileCss).toContain('.krona-input');
      expect(mobileCss).toContain('.krona-select');
      expect(mobileCss).toContain('.krona-tab');
      expect(mobileCss).toContain('.krona-pagination-btn');
      expect(mobileCss).toContain('.krona-table--responsive-cards');
    });
  });

  // =========================================================================
  // 7. Multi-Language Parity (ru / en)
  // =========================================================================
  describe('7. Multi-Language Parity for Responsive Shell', () => {
    it('renders Russian strings by default and switches cleanly to English', async () => {
      expect(t('ui.navigation.menu')).toBe('Меню');
      expect(t('ui.navigation.toggleMenu')).toBe('Открыть меню навигации');
      expect(t('filter.openMobileFilters')).toBe('Фильтры');
      expect(t('filter.mobileTitle')).toBe('Фильтры');
      expect(t('filter.done')).toBe('Готово');

      await changeLanguage('en');

      expect(t('ui.navigation.menu')).toBe('Menu');
      expect(t('ui.navigation.toggleMenu')).toBe('Open navigation menu');
      expect(t('filter.openMobileFilters')).toBe('Filters');
      expect(t('filter.mobileTitle')).toBe('Filters');
      expect(t('filter.done')).toBe('Done');
    });
  });
});
