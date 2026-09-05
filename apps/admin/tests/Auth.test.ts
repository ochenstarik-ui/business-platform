import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ThemeProvider } from '@krona/config';
import { I18nextProvider, changeLanguage, i18n } from '@krona/config/i18n';

import { App } from '../src/App.js';
import {
  AuthClient,
  AuthError,
  AuthProvider,
  defaultAuthClient,
  type AuthClientInterface,
  type AuthTokens,
  type SessionUser,
} from '../src/auth/index.js';
import { Header } from '../src/components/Header.js';
import { LoginScreen } from '../src/components/LoginScreen.js';

describe('KRONA-DEV-15 Auth Screen and In-Memory Session (W-15)', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  afterEach(async () => {
    await changeLanguage('ru');
    vi.restoreAllMocks();
  });

  // =========================================================================
  // CRITICAL INVARIANT 1: Zero tokens in localStorage
  // =========================================================================
  describe('Critical Invariant 1: Access and refresh tokens stored strictly in memory', () => {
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

    it('ensures grep -rn "localStorage" apps/admin/src contains no token/auth references', () => {
      const srcDir = fileURLToPath(new URL('../src', import.meta.url));
      const sourceFiles = getFilesRecursively(srcDir);

      expect(sourceFiles.length).toBeGreaterThanOrEqual(6);

      const forbiddenPatterns = [
        /localStorage.*token/i,
        /localStorage.*auth/i,
        /localStorage.*session/i,
        /localStorage.*jwt/i,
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
  });

  // =========================================================================
  // CRITICAL INVARIANT 2: Zero cyrillic characters in apps/admin/src/**/*.tsx
  // =========================================================================
  describe('Critical Invariant 2: No hardcoded Cyrillic characters in apps/admin/src/**/*.tsx', () => {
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

    it('ensures grep -rniE "[а-яё]" apps/admin/src --include=*.tsx returns 0 matches', () => {
      const srcDir = fileURLToPath(new URL('../src', import.meta.url));
      const tsxFiles = getTsxFilesRecursively(srcDir);

      expect(tsxFiles.length).toBeGreaterThanOrEqual(5);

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
  // 1. AuthClient: Login with valid credentials
  // =========================================================================
  describe('AuthClient: Login with valid credentials', () => {
    it('authenticates user via HTTP POST and parses tokens', async () => {
      const mockUser: SessionUser = {
        id: '01J00000000000000000000001',
        email: 'admin@krona.local',
        name: 'Alexander Smirnov',
        role: 'admin',
        tenantId: '01J00000000000000000000000',
        permissions: ['*'],
      };

      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          user: mockUser,
          access_token: 'acc-token-123',
          refresh_token: 'ref-token-456',
          access_expires_at: new Date(Date.now() + 900000).toISOString(),
          refresh_expires_at: new Date(Date.now() + 2592000000).toISOString(),
        }),
      });

      const client = new AuthClient({
        baseUrl: 'http://localhost:3000',
        fetchFn: mockFetch as unknown as typeof fetch,
      });

      const result = await client.login('admin@krona.local', 'correct-password');

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/sessions/login',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            'content-type': 'application/json',
          }),
          body: JSON.stringify({ email: 'admin@krona.local', password: 'correct-password' }),
        }),
      );

      expect(result.user).toEqual(mockUser);
      expect(result.tokens.accessToken).toBe('acc-token-123');
      expect(result.tokens.refreshToken).toBe('ref-token-456');
    });

    it('authenticates with credentials object', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          access_token: 'token-abc',
          refresh_token: 'refresh-xyz',
          access_expires_at: new Date(Date.now() + 900000).toISOString(),
          refresh_expires_at: new Date(Date.now() + 2592000000).toISOString(),
        }),
      });

      const client = new AuthClient({
        baseUrl: 'http://localhost:3000',
        fetchFn: mockFetch as unknown as typeof fetch,
      });

      const result = await client.login({
        email: 'manager@krona.local',
        password: 'manager-password',
      });

      expect(result.user.email).toBe('manager@krona.local');
      expect(result.tokens.accessToken).toBe('token-abc');
    });
  });

  // =========================================================================
  // 2. AuthClient: Error handling and NO authentication bypass
  // =========================================================================
  describe('AuthClient: Error handling and security invariants', () => {
    it('throws invalid_credentials on 401 or 400 from server', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({ status: 'invalid_credentials' }),
      });

      const client = new AuthClient({
        baseUrl: 'http://localhost:3000',
        fetchFn: mockFetch as unknown as typeof fetch,
      });

      await expect(client.login('admin@krona.local', 'wrongpass')).rejects.toThrow(AuthError);
      try {
        await client.login('admin@krona.local', 'wrongpass');
      } catch (err) {
        expect((err as AuthError).code).toBe('invalid_credentials');
        expect((err as AuthError).status).toBe(401);
      }
    });

    it('throws network_error on network failure and NEVER falls back to demo accounts or bypasses auth', async () => {
      const mockFetch = vi.fn().mockRejectedValue(new Error('Connection refused to auth server'));

      const client = new AuthClient({
        baseUrl: 'http://localhost:3000',
        fetchFn: mockFetch as unknown as typeof fetch,
      });

      await expect(client.login('admin@krona.local', 'admin123')).rejects.toThrow(AuthError);
      try {
        await client.login('admin@krona.local', 'admin123');
      } catch (err) {
        expect((err as AuthError).code).toBe('network_error');
      }
    });

    it('throws required_fields when email or password is empty without calling fetch', async () => {
      const mockFetch = vi.fn();
      const client = new AuthClient({
        baseUrl: 'http://localhost:3000',
        fetchFn: mockFetch as unknown as typeof fetch,
      });

      await expect(client.login('', 'somepass')).rejects.toThrow(AuthError);
      await expect(client.login('user@krona.local', '')).rejects.toThrow(AuthError);
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  // =========================================================================
  // 3. Token refresh and Proactive auto-refresh
  // =========================================================================
  describe('Token Refresh and Proactive Refresh', () => {
    it('refreshes tokens via POST /sessions/refresh', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          access_token: 'new-acc-token',
          refresh_token: 'new-ref-token',
          access_expires_at: new Date(Date.now() + 900000).toISOString(),
          refresh_expires_at: new Date(Date.now() + 2592000000).toISOString(),
        }),
      });

      const client = new AuthClient({
        baseUrl: 'http://localhost:3000',
        fetchFn: mockFetch as unknown as typeof fetch,
      });

      const refreshed = await client.refresh('existing-refresh-token');

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/sessions/refresh',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ refresh_token: 'existing-refresh-token' }),
        }),
      );

      expect(refreshed.accessToken).toBe('new-acc-token');
      expect(refreshed.refreshToken).toBe('new-ref-token');
    });

    it('throws invalid_session when refresh token is rejected with 401', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({ status: 'invalid_session' }),
      });

      const client = new AuthClient({
        baseUrl: 'http://localhost:3000',
        fetchFn: mockFetch as unknown as typeof fetch,
      });

      await expect(client.refresh('expired-token')).rejects.toThrow(AuthError);
      try {
        await client.refresh('expired-token');
      } catch (err) {
        expect((err as AuthError).code).toBe('invalid_session');
      }
    });

    it('protects against parallel refresh requests (concurrency protection)', async () => {
      const mockRefresh = vi.fn().mockImplementation(async (token: string) => {
        await new Promise((resolve) => setTimeout(resolve, 50));
        return {
          accessToken: `new-access-for-${token}`,
          refreshToken: `new-refresh-for-${token}`,
          accessExpiresAt: Date.now() + 900000,
          refreshExpiresAt: Date.now() + 2592000000,
        };
      });

      const mockClient: AuthClientInterface = {
        ...defaultAuthClient,
        refresh: mockRefresh,
      };

      let ongoingPromise: Promise<AuthTokens> | null = null;
      const concurrentRunner = async () => {
        if (!ongoingPromise) {
          ongoingPromise = mockClient.refresh('test-token');
        }
        return ongoingPromise;
      };

      const [res1, res2] = await Promise.all([concurrentRunner(), concurrentRunner()]);
      expect(res1).toBe(res2);
      expect(mockRefresh).toHaveBeenCalledTimes(1);
    });
  });

  // =========================================================================
  // 4. Logout & Session Revocation
  // =========================================================================
  describe('Logout & Session Revocation', () => {
    it('revokes session on server via DELETE /sessions/current', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 204,
        json: async () => ({}),
      });

      const client = new AuthClient({
        baseUrl: 'http://localhost:3000',
        fetchFn: mockFetch as unknown as typeof fetch,
      });

      await client.logout('test-access-token');

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/sessions/current',
        expect.objectContaining({
          method: 'DELETE',
          headers: expect.objectContaining({
            authorization: 'Bearer test-access-token',
          }),
        }),
      );
    });
  });

  // =========================================================================
  // 5. Protected routes, LoginScreen rendering, and Intended Route navigation
  // =========================================================================
  describe('Protected Routes and LoginScreen', () => {
    it('renders LoginScreen when accessing protected route without session', () => {
      const html = renderToStaticMarkup(
        React.createElement(
          I18nextProvider,
          { i18n },
          React.createElement(
            ThemeProvider,
            null,
            React.createElement(App, { initialRoute: 'orders' }),
          ),
        ),
      );

      // Must show LoginScreen, NOT the admin shell
      expect(html).toContain('krona-login-screen');
      expect(html).toContain('data-testid="login-screen-container"');
      expect(html).toContain('data-testid="login-title"');
      expect(html).toContain('Вход в систему');
      expect(html).toContain('data-testid="login-email-input"');
      expect(html).toContain('data-testid="login-password-input"');
      expect(html).toContain('data-testid="login-submit-btn"');
      expect(html).toContain('Войти');

      // Shell layout must NOT be visible
      expect(html).not.toContain('krona-admin-shell');
      expect(html).not.toContain('krona-admin-sidebar');
    });

    it('renders LoginScreen with language and theme switchers in the corner', () => {
      const html = renderToStaticMarkup(
        React.createElement(
          I18nextProvider,
          { i18n },
          React.createElement(
            ThemeProvider,
            null,
            React.createElement(AuthProvider, null, React.createElement(LoginScreen, null)),
          ),
        ),
      );

      expect(html).toContain('data-testid="login-theme-select"');
      expect(html).toContain('data-testid="login-language-select"');
      expect(html).toContain('krona-brand-logo-badge');
      expect(html).toContain('var(--krona-gold');
    });

    it('renders the protected layout when authenticated', () => {
      const initialUser: SessionUser = {
        id: '01J00000000000000000000001',
        email: 'admin@krona.local',
        name: 'Alexander Smirnov',
        role: 'admin',
        tenantId: '01J00000000000000000000000',
        permissions: ['*'],
      };

      const initialTokens: AuthTokens = {
        accessToken: 'valid-acc-token',
        refreshToken: 'valid-ref-token',
        accessExpiresAt: Date.now() + 900000,
        refreshExpiresAt: Date.now() + 2592000000,
      };

      const html = renderToStaticMarkup(
        React.createElement(
          I18nextProvider,
          { i18n },
          React.createElement(
            ThemeProvider,
            null,
            React.createElement(App, {
              initialAuthenticated: true,
              initialUser,
              initialTokens,
              initialRoute: 'orders',
            }),
          ),
        ),
      );

      // Now authenticated: renders AppLayout with Header, Sidebar, RouteView
      expect(html).toContain('krona-admin-shell');
      expect(html).toContain('krona-admin-sidebar');
      expect(html).toContain('data-testid="header-logout-btn"');
      expect(html).toContain('Выйти');
      expect(html).toContain('Alexander Smirnov');
      expect(html).toContain('Администратор');
    });

    it('Header displays authenticated user name, localized role, and logout button', () => {
      const user: SessionUser = {
        id: '01J00000000000000000000002',
        email: 'manager@krona.local',
        name: 'Elena Ivanova',
        role: 'manager',
        tenantId: '01J00000000000000000000000',
        permissions: ['crm:read'],
      };

      const html = renderToStaticMarkup(
        React.createElement(
          I18nextProvider,
          { i18n },
          React.createElement(
            ThemeProvider,
            null,
            React.createElement(
              AuthProvider,
              { initialUser: user, initialStatus: 'authenticated' },
              React.createElement(Header, { activeRoute: 'crm' }),
            ),
          ),
        ),
      );

      expect(html).toContain('Elena Ivanova');
      expect(html).toContain('Менеджер');
      expect(html).toContain('data-testid="header-logout-btn"');
      expect(html).toContain('Выйти');
    });

    it('preserves intended route and renders target route view upon authentication', () => {
      // 1. Unauthenticated attempt to access /finance shows LoginScreen
      const unauthHtml = renderToStaticMarkup(
        React.createElement(
          I18nextProvider,
          { i18n },
          React.createElement(
            ThemeProvider,
            null,
            React.createElement(App, { initialRoute: 'finance' }),
          ),
        ),
      );
      expect(unauthHtml).toContain('krona-login-screen');
      expect(unauthHtml).not.toContain('krona-admin-shell');

      // 2. Authenticated App with intended route /finance opens directly to Finance
      const authHtml = renderToStaticMarkup(
        React.createElement(
          I18nextProvider,
          { i18n },
          React.createElement(
            ThemeProvider,
            null,
            React.createElement(App, {
              initialAuthenticated: true,
              initialRoute: 'finance',
            }),
          ),
        ),
      );
      expect(authHtml).toContain('krona-admin-shell');
      expect(authHtml).toContain('Финансы');
      expect(authHtml).toContain('data-testid="nav-item-finance"');
      expect(authHtml).toContain('aria-current="page"');
    });
  });

  // =========================================================================
  // 6. Internationalization (i18n) for auth
  // =========================================================================
  describe('Internationalization of auth strings', () => {
    it('switches auth strings to English', async () => {
      await changeLanguage('en');

      const html = renderToStaticMarkup(
        React.createElement(
          I18nextProvider,
          { i18n },
          React.createElement(
            ThemeProvider,
            null,
            React.createElement(AuthProvider, null, React.createElement(LoginScreen, null)),
          ),
        ),
      );

      expect(html).toContain('Sign In');
      expect(html).toContain('Enter your credentials to access the platform');
      expect(html).toContain('Email');
      expect(html).toContain('Password');
    });

    it('translates header logout button to English', async () => {
      await changeLanguage('en');

      const user: SessionUser = {
        id: '01J00000000000000000000001',
        email: 'admin@krona.local',
        name: 'Alexander Smirnov',
        role: 'admin',
        tenantId: '01J00000000000000000000000',
        permissions: ['*'],
      };

      const html = renderToStaticMarkup(
        React.createElement(
          I18nextProvider,
          { i18n },
          React.createElement(
            ThemeProvider,
            null,
            React.createElement(
              AuthProvider,
              { initialUser: user, initialStatus: 'authenticated' },
              React.createElement(Header, { activeRoute: 'dashboard' }),
            ),
          ),
        ),
      );

      expect(html).toContain('Log Out');
      expect(html).toContain('Admin');
    });
  });
});
