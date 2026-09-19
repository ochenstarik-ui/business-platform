import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ThemeProvider } from '@krona/config';
import { I18nextProvider, changeLanguage, getCurrentLocale, i18n } from '@krona/config/i18n';

import { App, AppLayout } from '../src/App.js';
import { Header } from '../src/components/Header.js';
import { RouteView } from '../src/components/RouteView.js';
import { Sidebar } from '../src/components/Sidebar.js';
import {
  NAV_ITEMS,
  buildDirectoryHash,
  parseDirectoryHash,
  parseRouteFromHash,
  type RouteId,
} from '../src/types/navigation.js';

describe('KRONA-DEV-10 App Shell (Layout, Routing, Providers)', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  afterEach(async () => {
    await changeLanguage('ru');
  });

  // =========================================================================
  // CRITICAL INVARIANT: Zero cyrillic characters in apps/admin/src/*.tsx
  // =========================================================================
  describe('Critical Invariant: No hardcoded Cyrillic characters in apps/admin/src/*.tsx', () => {
    function getFilesRecursively(dir: string): string[] {
      const files: string[] = [];
      const entries = readdirSync(dir);
      for (const entry of entries) {
        const fullPath = join(dir, entry);
        const stat = statSync(fullPath);
        if (stat.isDirectory()) {
          files.push(...getFilesRecursively(fullPath));
        } else if (entry.endsWith('.tsx')) {
          files.push(fullPath);
        }
      }
      return files;
    }

    it('ensures grep -rniE "[а-яё]" apps/admin/src --include=*.tsx returns 0 matches', () => {
      const srcDir = fileURLToPath(new URL('../src', import.meta.url));
      const tsxFiles = getFilesRecursively(srcDir);

      expect(tsxFiles.length).toBeGreaterThanOrEqual(4);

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
  // Navigation & Routing helpers
  // =========================================================================
  describe('Navigation & Route Helpers', () => {
    it('defines all required shell routes in NAV_ITEMS', () => {
      const routeIds = NAV_ITEMS.map((item) => item.id);
      expect(routeIds).toEqual([
        'dashboard', 'crm', 'orders', 'team', 'roles', 'inventory', 'documents', 'finance',
        'tasks', 'marketing', 'analytics', 'site', 'ai-team', 'settings', 'directories',
      ]);
      expect(routeIds).toHaveLength(15);
      expect(new Set(routeIds).size).toBe(routeIds.length);
    });

    // ADM-8: modules and their settings are the platform owner's business, and fields and
    // records live inside a directory. None of the four is a menu item of the tenant cabinet.
    it('offers no menu item for modules, module settings, fields or records', () => {
      const routeIds = NAV_ITEMS.map((item) => String(item.id));
      const paths = NAV_ITEMS.map((item) => item.path);
      const labelKeys = NAV_ITEMS.map((item) => item.labelKey);
      for (const gone of ['modules', 'module-settings', 'fields', 'records']) {
        expect(routeIds).not.toContain(gone);
        expect(paths).not.toContain(`#/${gone}`);
        expect(labelKeys).not.toContain(`navigation:${gone}`);
        expect(parseRouteFromHash(`#/${gone}`)).toBe('dashboard');
        expect(parseRouteFromHash(`#/${gone}/anything`)).toBe('dashboard');
      }
      expect(labelKeys).not.toContain('navigation:moduleSettings');
      expect(routeIds.indexOf('directories')).toBe(routeIds.indexOf('settings') + 1);
      expect(routeIds.indexOf('directories')).toBe(routeIds.length - 1);

      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <Sidebar activeRoute="directories" onNavigate={() => {}} />
        </I18nextProvider>,
      );
      const testIds = Array.from(html.matchAll(/data-testid="nav-item-([^"]+)"/g)).map((m) => m[1]);
      expect(testIds).toEqual(routeIds);
      expect(html).not.toContain('Модули');
      expect(html).not.toContain('Настройки модулей');
      expect(html).not.toContain('>Поля<');
      expect(html).not.toContain('>Записи<');
      expect(html).toContain('Справочники');
      expect(html).toContain('href="#/directories"');
      expect(html).not.toContain('href="#/fields"');
      expect(html).not.toContain('href="#/records"');
      expect(html).not.toContain('href="#/modules"');
      expect(html).not.toContain('href="#/module-settings"');
    });

    it('resolves a directory page address to the directories route', () => {
      expect(parseRouteFromHash('#/directories')).toBe('directories');
      expect(parseRouteFromHash('#/directories/')).toBe('directories');
      expect(parseRouteFromHash('#/directories/booking')).toBe('directories');
      expect(parseRouteFromHash('#/directories/booking/records')).toBe('directories');
      expect(parseRouteFromHash('#/directories/booking/records?x=1')).toBe('directories');

      expect(parseDirectoryHash('')).toEqual({ slug: null, section: 'fields' });
      expect(parseDirectoryHash('#/directories')).toEqual({ slug: null, section: 'fields' });
      expect(parseDirectoryHash('#/directories/')).toEqual({ slug: null, section: 'fields' });
      expect(parseDirectoryHash('#/directories/booking')).toEqual({ slug: 'booking', section: 'fields' });
      expect(parseDirectoryHash('#/directories/booking/')).toEqual({ slug: 'booking', section: 'fields' });
      expect(parseDirectoryHash('#/directories/booking/records')).toEqual({
        slug: 'booking',
        section: 'records',
      });
      expect(parseDirectoryHash('#/directories/booking/records/')).toEqual({
        slug: 'booking',
        section: 'records',
      });
      expect(parseDirectoryHash('#/directories/booking/fields')).toEqual({ slug: 'booking', section: 'fields' });
      expect(parseDirectoryHash('#/directories/booking?demo=1')).toEqual({ slug: 'booking', section: 'fields' });
      expect(parseDirectoryHash('#/directories/unit%5F2')).toEqual({ slug: 'unit_2', section: 'fields' });
      expect(parseDirectoryHash('#/fields')).toEqual({ slug: null, section: 'fields' });
      expect(parseDirectoryHash('#/records/booking')).toEqual({ slug: null, section: 'fields' });
      expect(parseDirectoryHash('#/crm/companies/booking')).toEqual({ slug: null, section: 'fields' });

      expect(buildDirectoryHash('booking')).toBe('#/directories/booking');
      expect(buildDirectoryHash('booking', 'fields')).toBe('#/directories/booking');
      expect(buildDirectoryHash('booking', 'records')).toBe('#/directories/booking/records');
      expect(parseDirectoryHash(buildDirectoryHash('units', 'records'))).toEqual({
        slug: 'units',
        section: 'records',
      });
    });

    it('correctly parses routes from URL hashes', () => {
      expect(parseRouteFromHash('#/dashboard')).toBe('dashboard');
      expect(parseRouteFromHash('#/crm')).toBe('crm');
      expect(parseRouteFromHash('#/orders')).toBe('orders');
      expect(parseRouteFromHash('#/inventory')).toBe('inventory');
      expect(parseRouteFromHash('#/finance')).toBe('finance');
      expect(parseRouteFromHash('#/settings')).toBe('settings');

      // Edge cases & fallbacks
      expect(parseRouteFromHash('')).toBe('dashboard');
      expect(parseRouteFromHash('#')).toBe('dashboard');
      expect(parseRouteFromHash('#/unknown-route')).toBe('dashboard');
      expect(parseRouteFromHash('#/orders/123')).toBe('orders');
    });
  });

  // =========================================================================
  // App Shell & Layout Rendering
  // =========================================================================
  describe('App Shell Layout & Provider Tree', () => {
    it('renders the complete App component inside I18nextProvider & ThemeProvider', () => {
      const html = renderToStaticMarkup(<App initialAuthenticated={true} />);

      expect(html).toContain('krona-admin-shell');
      expect(html).toContain('krona-admin-sidebar');
      expect(html).toContain('krona-admin-header');
      expect(html).toContain('krona-route-view');
      expect(html).toContain('var(--krona-bg-workspace');
    });

    it('renders Sidebar with gold brand accent and all 6 navigation items', () => {
      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <Sidebar activeRoute="dashboard" onNavigate={() => {}} />
        </I18nextProvider>,
      );

      // Gold brand badge
      expect(html).toContain('var(--krona-gold');
      expect(html).toContain('krona-brand-logo-badge');
      expect(html).toContain('KRONA');
      expect(html).toContain('Business Platform');

      // Navigation items with Russian labels
      expect(html).toContain('Главная');
      expect(html).toContain('CRM');
      expect(html).toContain('Продажи');
      expect(html).toContain('Склад');
      expect(html).toContain('Финансы');
      expect(html).toContain('Настройки');

      // Active indicator on active route (dashboard)
      expect(html).toContain('data-testid="nav-item-dashboard"');
      expect(html).toContain('aria-current="page"');
      expect(html).toContain('--krona-sidebar-active-indicator');
    });

    it('renders Header with active title, theme select, language select and user profile', () => {
      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <ThemeProvider>
            <Header activeRoute="orders" />
          </ThemeProvider>
        </I18nextProvider>,
      );

      // Active section title in header
      expect(html).toContain('data-testid="header-active-route-title"');
      expect(html).toContain('Продажи');

      // Theme switcher options
      expect(html).toContain('data-testid="theme-select"');
      expect(html).toContain('Мягкая светлая');
      expect(html).toContain('Светлая');
      expect(html).toContain('Тёмная');
      expect(html).toContain('Системная');

      // Language switcher options
      expect(html).toContain('data-testid="language-select"');
      expect(html).toContain('RU');
      expect(html).toContain('EN');

      // User profile & Avatar
      expect(html).toContain('krona-avatar');
      expect(html).toContain('Александр Смирнов');
      expect(html).toContain('Администратор');
    });

    it('renders RouteView with Card and EmptyState placeholders', () => {
      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <RouteView activeRoute="finance" onNavigate={() => {}} />
        </I18nextProvider>,
      );

      expect(html).toContain('krona-card');
      expect(html).toContain('data-testid="route-card-title"');
      expect(html).toContain('Финансы');

      expect(html).toContain('krona-empty-state');
      expect(html).toContain('Раздел находится в разработке');
      expect(html).toContain(
        'Функционал этого раздела будет доступен в следующих релизах платформы.',
      );
      expect(html).toContain('data-testid="route-empty-action-btn"');
      expect(html).toContain('Вернуться на главную');
    });
  });

  // =========================================================================
  // Navigation state switching
  // =========================================================================
  describe('Route Switching', () => {
    const routes: RouteId[] = ['dashboard', 'crm', 'orders', 'inventory', 'finance', 'settings'];

    routes.forEach((route) => {
      it(`renders correctly for route "${route}"`, () => {
        const html = renderToStaticMarkup(
          <I18nextProvider i18n={i18n}>
            <ThemeProvider>
              <AppLayout initialRoute={route} />
            </ThemeProvider>
          </I18nextProvider>,
        );

        const itemIdx = html.indexOf(`data-testid="nav-item-${route}"`);
        expect(itemIdx).toBeGreaterThanOrEqual(0);
        const itemSnippet = html.slice(itemIdx, itemIdx + 120);
        expect(itemSnippet).toContain('aria-current="page"');

        // Non-active items must NOT have aria-current="page"
        const nonActive = routes.filter((r) => r !== route);
        for (const other of nonActive) {
          const otherIdx = html.indexOf(`data-testid="nav-item-${other}"`);
          const otherSnippet = html.slice(otherIdx, otherIdx + 120);
          expect(otherSnippet).not.toContain('aria-current="page"');
        }
      });
    });
  });

  // =========================================================================
  // Internationalization (i18n) & Language switching
  // =========================================================================
  describe('Language switching (RU <-> EN)', () => {
    it('switches application UI to English', async () => {
      await changeLanguage('en');
      expect(getCurrentLocale()).toBe('en');

      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <ThemeProvider>
            <AppLayout initialRoute="orders" />
          </ThemeProvider>
        </I18nextProvider>,
      );

      // Header and Sidebar navigation in English
      expect(html).toContain('Sales');
      expect(html).toContain('Home');
      expect(html).toContain('Inventory');
      expect(html).toContain('Finance');
      expect(html).toContain('Settings');

      // Empty state texts in English
      expect(html).toContain('Section under development');
      expect(html).toContain(
        'This section functionality will be available in upcoming platform releases.',
      );
      expect(html).toContain('Return to Dashboard');

      // User profile in English
      expect(html).toContain('Alexander Smirnov');
      expect(html).toContain('Administrator');
    });

    it('switches back to Russian seamlessly', async () => {
      await changeLanguage('en');
      await changeLanguage('ru');
      expect(getCurrentLocale()).toBe('ru');

      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <ThemeProvider>
            <AppLayout initialRoute="orders" />
          </ThemeProvider>
        </I18nextProvider>,
      );

      expect(html).toContain('Продажи');
      expect(html).toContain('Главная');
      expect(html).toContain('Раздел находится в разработке');
      expect(html).toContain('Александр Смирнов');
      expect(html).toContain('Администратор');
    });
  });

  // =========================================================================
  // Theme Provider integration
  // =========================================================================
  describe('Theme integration', () => {
    it('supports forcedTheme and renders theme options', () => {
      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <ThemeProvider forcedTheme="dark">
            <AppLayout />
          </ThemeProvider>
        </I18nextProvider>,
      );

      expect(html).toContain('data-testid="theme-select"');
      expect(html).toContain('value="soft-light"');
      expect(html).toContain('value="light"');
      expect(html).toContain('value="dark"');
      expect(html).toContain('value="system"');
    });
  });

  // =========================================================================
  // Unauthenticated Route Guard & Render Warning Safety (W-31 finding)
  // =========================================================================
  describe('Unauthenticated Route Guard (W-31 Review Finding)', () => {
    it('renders unauthenticated App without updating AuthProvider during render', () => {
      const consoleErrors: string[] = [];
      const originalError = console.error;
      console.error = (...args: unknown[]) => {
        consoleErrors.push(args.map(String).join(' '));
      };

      try {
        const html = renderToStaticMarkup(<App initialAuthenticated={false} initialRoute="crm" />);
        expect(html).toContain('krona-login-screen');
        const hasRenderWarning = consoleErrors.some((err) =>
          err.includes('Cannot update a component'),
        );
        expect(hasRenderWarning).toBe(false);
      } finally {
        console.error = originalError;
      }
    });
  });
});
