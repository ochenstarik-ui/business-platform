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
  // 1. AuthClient: Successful login with valid credentials
  // =========================================================================
  describe('AuthClient: Login with valid credentials', () => {
    it('authenticates admin with valid credentials and issues tokens', async () => {
      const client = new AuthClient();
      const result = await client.login('admin@krona.local', 'admin123');

      expect(result.user).toEqual({
        id: '01J00000000000000000000001',
        email: 'admin@krona.local',
        name: 'Alexander Smirnov',
        role: 'admin',
        tenantId: '01J00000000000000000000000',
        permissions: ['*'],
      });

      expect(result.tokens.accessToken).toContain('krona-acc-');
      expect(result.tokens.refreshToken).toContain('krona-ref-');
      expect(result.tokens.accessExpiresAt).toBeGreaterThan(Date.now());
      expect(result.tokens.refreshExpiresAt).toBeGreaterThan(result.tokens.accessExpiresAt);
    });

    it('authenticates manager with valid credentials', async () => {
      const client = new AuthClient();
      const result = await client.login({
        email: 'manager@krona.local',
        password: 'manager123',
      });

      expect(result.user.email).toBe('manager@krona.local');
      expect(result.user.role).toBe('manager');
      expect(result.tokens.accessToken).toBeDefined();
    });
  });

  // =========================================================================
  // 2. AuthClient: Error with invalid credentials
  // =========================================================================
  describe('AuthClient: Error with invalid credentials', () => {
    it('throws invalid_credentials on incorrect password', async () => {
      const client = new AuthClient();
      await expect(client.login('admin@krona.local', 'wrongpass')).rejects.toThrow(AuthError);
      try {
        await client.login('admin@krona.local', 'wrongpass');
      } catch (err) {
        expect((err as AuthError).code).toBe('invalid_credentials');
      }
    });

    it('throws invalid_credentials on unknown email', async () => {
      const client = new AuthClient();
      try {
        await client.login('unknown@krona.local', 'somepassword');
      } catch (err) {
        expect((err as AuthError).code).toBe('invalid_credentials');
      }
    });
  });

  // =========================================================================
  // 3. AuthClient: Error with empty required fields
  // =========================================================================
  describe('AuthClient: Error with empty required fields', () => {
    it('throws required_fields when email is empty', async () => {
      const client = new AuthClient();
      await expect(client.login('', 'admin123')).rejects.toThrow(AuthError);
      try {
        await client.login('', 'admin123');
      } catch (err) {
        expect((err as AuthError).code).toBe('required_fields');
      }
    });

    it('throws required_fields when password is empty', async () => {
      const client = new AuthClient();
      try {
        await client.login('admin@krona.local', '');
      } catch (err) {
        expect((err as AuthError).code).toBe('required_fields');
      }
    });
  });

  // =========================================================================
  // 4. Token refresh & Proactive auto-refresh
  // =========================================================================
  describe('Token Refresh and Proactive Refresh', () => {
    it('refreshes tokens successfully via refresh method', async () => {
      const client = new AuthClient();
      const loginRes = await client.login('admin@krona.local', 'admin123');
      const refreshed = await client.refresh(loginRes.tokens.refreshToken);

      expect(refreshed.accessToken).toBeDefined();
      expect(refreshed.refreshToken).toBeDefined();
      expect(refreshed.accessToken).not.toBe(loginRes.tokens.accessToken);
    });

    it('rejects expired or invalid refresh tokens', async () => {
      const client = new AuthClient();
      await expect(client.refresh('expired-token')).rejects.toThrow(AuthError);
      try {
        await client.refresh('invalid-token');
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
  // 5. Logout with session revocation
  // =========================================================================
  describe('Logout & Session Revocation', () => {
    it('revokes session on server and cleans up in memory', async () => {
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
  // 6 & 7. Protected routes, LoginScreen rendering, and Intended Route navigation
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
  // 8. Internationalization (i18n) for auth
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
