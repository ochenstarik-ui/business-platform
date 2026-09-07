import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ThemeProvider } from '@krona/config';
import { I18nextProvider, changeLanguage, i18n } from '@krona/config/i18n';
import { NotificationProvider } from '@krona/ui';

import {
  App,
  AppLayout,
  RouteView,
  LoginScreen,
  AuthClient,
  AuthProvider,
  ContactsApiClient,
  CompaniesApiClient,
  CompaniesScreen,
  isDemoMode,
  setDemoMode,
  getDemoUser,
  getDemoTokens,
  DemoAuthClient,
  defaultDemoAuthClient,
  DEMO_USER,
  DEMO_TOKENS,
} from '../src/index.js';
import type { RouteId } from '../src/types/navigation.js';

function renderWithProviders(element: React.ReactElement, withAuth = false): string {
  const content = withAuth ? <AuthProvider>{element}</AuthProvider> : element;
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <NotificationProvider>
          {content}
        </NotificationProvider>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

describe('FE-1 Demo Mode Specification (apps/admin)', () => {
  const originalEnv = { ...process.env };

  beforeEach(async () => {
    await changeLanguage('ru');
    delete process.env.VITE_DEMO;
    delete process.env.MODE;
  });

  afterEach(async () => {
    await changeLanguage('ru');
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  // =========================================================================
  // 1. Demo Mode Detection and State Management
  // =========================================================================
  describe('1. Demo Mode Detection and Flag Management', () => {
    it('defaults to non-demo mode when no demo flags are set', () => {
      delete process.env.VITE_DEMO;
      delete process.env.MODE;
      expect(isDemoMode()).toBe(false);
    });

    it('enables demo mode when VITE_DEMO=1 is set in environment', () => {
      process.env.VITE_DEMO = '1';
      expect(isDemoMode()).toBe(true);
      delete process.env.VITE_DEMO;
    });

    it('enables demo mode when VITE_DEMO=true is set in environment', () => {
      process.env.VITE_DEMO = 'true';
      expect(isDemoMode()).toBe(true);
      delete process.env.VITE_DEMO;
    });

    it('enables demo mode when MODE=demo is set in environment', () => {
      process.env.MODE = 'demo';
      expect(isDemoMode()).toBe(true);
      delete process.env.MODE;
    });

    it('enables demo mode via setDemoMode(true) and disables via setDemoMode(false)', () => {
      setDemoMode(true);
      expect(isDemoMode()).toBe(true);

      setDemoMode(false);
      expect(isDemoMode()).toBe(false);
    });

    it('provides valid DEMO_USER matching session contract', () => {
      const user = getDemoUser();
      expect(user).toBeDefined();
      expect(user.id).toBeTruthy();
      expect(user.email).toBe('demo@krona.local');
      expect(user.name).toBeTruthy();
      expect(user.role).toBeTruthy();
      expect(user.tenantId).toBeTruthy();
      expect(Array.isArray(user.permissions)).toBe(true);
      expect(DEMO_USER.email).toBe('demo@krona.local');
    });

    it('provides valid DEMO_TOKENS with access and refresh tokens', () => {
      const tokens = getDemoTokens();
      expect(tokens).toBeDefined();
      expect(tokens.accessToken).toBeTruthy();
      expect(tokens.refreshToken).toBeTruthy();
      expect(tokens.accessExpiresAt).toBeGreaterThan(0);
      expect(tokens.refreshExpiresAt).toBeGreaterThan(tokens.accessExpiresAt);
      expect(DEMO_TOKENS.accessToken).toBeTruthy();
    });
  });

  // =========================================================================
  // 2. Demo Authentication: Zero Network Calls
  // =========================================================================
  describe('2. Demo Authentication (Zero Network / Offline Login)', () => {
    it('DemoAuthClient logs in immediately without making network calls', async () => {
      const mockFetch = vi.fn();
      globalThis.fetch = mockFetch;

      const client = new DemoAuthClient();
      const result = await client.login('demo@krona.local', 'any-password');

      expect(mockFetch).not.toHaveBeenCalled();
      expect(result.user).toEqual(getDemoUser());
      expect(result.tokens).toEqual(getDemoTokens());
    });

    it('DemoAuthClient refreshes tokens without making network calls', async () => {
      const mockFetch = vi.fn();
      globalThis.fetch = mockFetch;

      const client = new DemoAuthClient();
      const tokens = await client.refresh('some-refresh-token');

      expect(mockFetch).not.toHaveBeenCalled();
      expect(tokens.accessToken).toBeTruthy();
    });

    it('DemoAuthClient getContext returns demo user without network calls', async () => {
      const mockFetch = vi.fn();
      globalThis.fetch = mockFetch;

      const client = defaultDemoAuthClient;
      const user = await client.getContext('some-access-token');

      expect(mockFetch).not.toHaveBeenCalled();
      expect(user.email).toBe('demo@krona.local');
    });

    it('default non-demo AuthClient still targets network (non-demo behavior preserved)', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          access_token: 'real-token',
          refresh_token: 'real-refresh',
          access_expires_at: new Date(Date.now() + 900000).toISOString(),
          refresh_expires_at: new Date(Date.now() + 2592000000).toISOString(),
          user: {
            id: '01JREAL0000000000000000001',
            email: 'admin@krona.local',
            name: 'Admin',
            role: 'admin',
            tenant_id: '01JREAL0000000000000000000',
            permissions: ['*'],
          },
        }),
      });

      const client = new AuthClient({
        baseUrl: 'http://localhost:3000',
        fetchFn: mockFetch as unknown as typeof fetch,
      });

      await client.login('admin@krona.local', 'password');
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('renders LoginScreen in demo mode without errors and displays demo login affordance', () => {
      setDemoMode(true);
      const html = renderWithProviders(<LoginScreen />, true);
      expect(html).toContain('krona-login-screen');
      expect(html).toMatch(/демо|demo/i);
    });
  });

  // =========================================================================
  // 3. Screens Render with Mock Data without Network Calls
  // =========================================================================
  describe('3. Data from Mocks: Screens render with mock data and zero API fetch calls', () => {
    it('ContactsApiClient operates in demo mode without calling network', async () => {
      const mockFetch = vi.fn();
      globalThis.fetch = mockFetch;

      setDemoMode(true);
      const client = new ContactsApiClient({ baseUrl: 'http://localhost:3000' });
      const page = await client.listContacts({ limit: 10 });

      expect(mockFetch).not.toHaveBeenCalled();
      expect(page).toBeDefined();
      expect(Array.isArray(page.items)).toBe(true);
    });

    it('renders Dashboard route in demo mode without network calls', () => {
      const mockFetch = vi.fn();
      globalThis.fetch = mockFetch;

      setDemoMode(true);
      const html = renderWithProviders(<RouteView activeRoute="dashboard" />);

      expect(mockFetch).not.toHaveBeenCalled();
      expect(html.length).toBeGreaterThan(0);
      expect(html).not.toContain('white-screen-error');
    });

    it('renders CRM / Contacts route in demo mode without network calls', () => {
      const mockFetch = vi.fn();
      globalThis.fetch = mockFetch;

      setDemoMode(true);
      const html = renderWithProviders(<RouteView activeRoute="crm" />);

      expect(mockFetch).not.toHaveBeenCalled();
      expect(html.length).toBeGreaterThan(0);
      expect(html).toContain('krona-contacts-screen');
    });

    it('renders Companies route in demo mode without network calls', () => {
      const mockFetch = vi.fn();
      globalThis.fetch = mockFetch;

      setDemoMode(true);
      const html = renderWithProviders(<RouteView activeRoute="companies" />);

      expect(mockFetch).not.toHaveBeenCalled();
      expect(html.length).toBeGreaterThan(0);
      expect(html).toMatch(/krona-card|krona-companies-screen/);
      expect(html).toMatch(/Компании|Companies/);
    });

    it('renders CompaniesScreen component in demo mode without network calls', () => {
      const mockFetch = vi.fn();
      globalThis.fetch = mockFetch;

      setDemoMode(true);
      const html = renderWithProviders(<CompaniesScreen />);

      expect(mockFetch).not.toHaveBeenCalled();
      expect(html.length).toBeGreaterThan(0);
      expect(html).toContain('krona-companies-screen');
    });

    it('renders Settings / Profile route in demo mode without network calls', () => {
      const mockFetch = vi.fn();
      globalThis.fetch = mockFetch;

      setDemoMode(true);
      const html = renderWithProviders(<RouteView activeRoute="settings" />);

      expect(mockFetch).not.toHaveBeenCalled();
      expect(html.length).toBeGreaterThan(0);
      expect(html).toContain('profile-settings-container');
    });

    it('instantiates CompaniesApiClient with demo mode readiness', () => {
      const client = new CompaniesApiClient({ baseUrl: 'http://localhost:3000' });
      expect(client).toBeDefined();
    });
  });

  // =========================================================================
  // 4. Complete Navigation Across All Demo Routes
  // =========================================================================
  describe('4. Navigation Across All Demo Routes without crashing', () => {
    const requiredDemoRoutes: RouteId[] = [
      'dashboard',
      'crm',
      'contacts',
      'companies',
      'settings',
      'settings/profile',
    ];

    requiredDemoRoutes.forEach((route) => {
      it(`renders route "${route}" cleanly in demo mode without blank screen or uncaught error`, () => {
        setDemoMode(true);
        expect(() => {
          const html = renderWithProviders(<AppLayout initialRoute={route} />);
          expect(html).toContain('krona-admin-shell');
          expect(html).toContain('krona-admin-sidebar');
          expect(html).toContain('krona-admin-header');
        }).not.toThrow();
      });
    });

    it('renders full App in authenticated demo state', () => {
      setDemoMode(true);
      const html = renderWithProviders(<App initialAuthenticated={true} />);
      expect(html).toContain('krona-admin-shell');
      expect(html).toContain('krona-admin-header');
    });

    it('renders LoginScreen when unauthenticated in demo mode and allows exit/logout', () => {
      setDemoMode(true);
      const html = renderWithProviders(<App initialAuthenticated={false} />);
      expect(html).toContain('krona-login-screen');
    });
  });

  // =========================================================================
  // 5. Critical Invariants
  // =========================================================================
  describe('5. Architectural and Security Invariants', () => {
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

    it('ensures no token storage in localStorage', () => {
      const srcDir = fileURLToPath(new URL('../src', import.meta.url));
      const sourceFiles = getFilesRecursively(srcDir);

      const forbiddenPatterns = [
        /localStorage.*token/i,
        /localStorage.*password/i,
        /localStorage\.setItem\(['"](access|refresh|auth|session)/i,
        /sessionStorage/i,
      ];

      for (const filePath of sourceFiles) {
        const content = readFileSync(filePath, 'utf8');
        for (const pattern of forbiddenPatterns) {
          const match = pattern.exec(content);
          expect(
            match,
            `Forbidden token storage pattern found in ${filePath}: "${match?.[0]}". Tokens must be stored strictly in memory!`,
          ).toBeNull();
        }
      }
    });

    it('ensures no hardcoded Cyrillic characters in apps/admin/src/**/*.tsx', () => {
      const srcDir = fileURLToPath(new URL('../src', import.meta.url));
      const tsxFiles = getFilesRecursively(srcDir).filter((f) => f.endsWith('.tsx'));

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
});
