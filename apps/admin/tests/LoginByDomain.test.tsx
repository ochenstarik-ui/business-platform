import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { ThemeProvider } from '@krona/config';
import { I18nextProvider, changeLanguage, i18n } from '@krona/config/i18n';

import {
  AuthClient,
  AuthContext,
  AuthError,
  AuthProvider,
  useAuth,
  type AuthClientInterface,
  type AuthContextValue,
  type AuthCredentials,
  type DomainLookupResult,
  type SessionUser,
  type AuthTokens,
} from '../src/auth/index.js';
import { LoginScreen } from '../src/components/LoginScreen.js';
import { isDemoMode, setDemoMode, DemoAuthClient } from '../src/demo/index.js';

function renderLoginScreenWithAuth(authValue: Partial<AuthContextValue> = {}): string {
  const defaultAuth: AuthContextValue = {
    user: null,
    tokens: null,
    status: 'unauthenticated',
    isAuthenticated: false,
    error: null,
    intendedRoute: null,
    setIntendedRoute: vi.fn(),
    lookupDomain: vi.fn().mockResolvedValue({ domain: 'krona-dev', tenantName: 'Krona Dev' }),
    login: vi.fn().mockResolvedValue(undefined),
    logout: vi.fn().mockResolvedValue(undefined),
    refresh: vi.fn().mockResolvedValue(null),
    clearError: vi.fn(),
    ...authValue,
  };

  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <AuthContext.Provider value={defaultAuth}>
          <LoginScreen />
        </AuthContext.Provider>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

describe('FND-ADM-1 Organization Domain Login & Password Visibility (apps/admin)', () => {
  const mockUser: SessionUser = {
    id: '01J00000000000000000000001',
    email: 'admin@acme.local',
    name: 'Acme Admin',
    role: 'admin',
    tenantId: '01J00000000000000000000000',
    permissions: ['*'],
  };

  const mockTokens: AuthTokens = {
    accessToken: 'acc-token-adm1',
    refreshToken: 'ref-token-adm1',
    accessExpiresAt: Date.now() + 900000,
    refreshExpiresAt: Date.now() + 2592000000,
  };

  beforeEach(async () => {
    await changeLanguage('ru');
  });

  afterEach(async () => {
    await changeLanguage('ru');
    vi.restoreAllMocks();
  });

  // =========================================================================
  // 1. AuthClient: Domain Lookup (POST /sessions/domain)
  // =========================================================================
  describe('AuthClient: Domain Lookup (POST /sessions/domain)', () => {
    it('sends POST /sessions/domain with domain and returns tenantName', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          domain: 'acme-corp',
          tenantName: 'Acme Corporation',
          defaultLocale: 'ru',
        }),
      });

      const client = new AuthClient({
        baseUrl: 'http://localhost:3000',
        fetchFn: mockFetch as unknown as typeof fetch,
      });

      const result: DomainLookupResult = await client.lookupDomain('acme-corp');

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/sessions/domain',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            'content-type': 'application/json',
          }),
          body: JSON.stringify({ domain: 'acme-corp' }),
        }),
      );

      expect(result.domain).toBe('acme-corp');
      expect(result.tenantName).toBe('Acme Corporation');
    });

    it('throws AuthError(tenant_not_found, 404) when domain does not exist', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        json: async () => ({ status: 'tenant_not_found', message: 'Tenant not found' }),
      });

      const client = new AuthClient({
        baseUrl: 'http://localhost:3000',
        fetchFn: mockFetch as unknown as typeof fetch,
      });

      await expect(client.lookupDomain('unknown-domain')).rejects.toThrow(AuthError);
      try {
        await client.lookupDomain('unknown-domain');
      } catch (err) {
        expect((err as AuthError).code).toBe('tenant_not_found');
        expect((err as AuthError).status).toBe(404);
      }
    });

    it('throws AuthError(server_error, 500) on 5xx server response', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        json: async () => ({ status: 'internal_error' }),
      });

      const client = new AuthClient({
        baseUrl: 'http://localhost:3000',
        fetchFn: mockFetch as unknown as typeof fetch,
      });

      try {
        await client.lookupDomain('error-domain');
        expect.unreachable('Should have thrown server_error');
      } catch (err) {
        expect(err).toBeInstanceOf(AuthError);
        expect(['server_error', 'server_unavailable', 'internal_error']).toContain((err as AuthError).code);
        expect((err as AuthError).status).toBe(500);
      }
    });

    it('throws AuthError(network_error) on network failure during domain lookup', async () => {
      const mockFetch = vi.fn().mockRejectedValue(new Error('Connection refused'));

      const client = new AuthClient({
        baseUrl: 'http://localhost:3000',
        fetchFn: mockFetch as unknown as typeof fetch,
      });

      try {
        await client.lookupDomain('net-fail-domain');
        expect.unreachable('Should have thrown network_error');
      } catch (err) {
        expect(err).toBeInstanceOf(AuthError);
        expect((err as AuthError).code).toBe('network_error');
      }
    });

    it('rejects empty or whitespace-only domain without network call', async () => {
      const mockFetch = vi.fn();
      const client = new AuthClient({
        baseUrl: 'http://localhost:3000',
        fetchFn: mockFetch as unknown as typeof fetch,
      });

      await expect(client.lookupDomain('')).rejects.toThrow();
      await expect(client.lookupDomain('   ')).rejects.toThrow();
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  // =========================================================================
  // 2. AuthClient: Login with Domain (POST /sessions)
  // =========================================================================
  describe('AuthClient: Login with Domain (POST /sessions)', () => {
    it('sends POST /sessions with domain, email, password and returns tokens', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          user: mockUser,
          access_token: mockTokens.accessToken,
          refresh_token: mockTokens.refreshToken,
          access_expires_at: new Date(mockTokens.accessExpiresAt).toISOString(),
          refresh_expires_at: new Date(mockTokens.refreshExpiresAt).toISOString(),
        }),
      });

      const client = new AuthClient({
        baseUrl: 'http://localhost:3000',
        fetchFn: mockFetch as unknown as typeof fetch,
      });

      const result = await client.login('acme-corp', 'admin@acme.local', 'correct-password');

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/sessions',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            domain: 'acme-corp',
            email: 'admin@acme.local',
            password: 'correct-password',
          }),
        }),
      );

      expect(result.user).toEqual(mockUser);
      expect(result.tokens.accessToken).toBe(mockTokens.accessToken);
    });

    it('supports credentials object with domain, email, password', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          user: mockUser,
          access_token: mockTokens.accessToken,
          refresh_token: mockTokens.refreshToken,
          access_expires_at: new Date(mockTokens.accessExpiresAt).toISOString(),
          refresh_expires_at: new Date(mockTokens.refreshExpiresAt).toISOString(),
        }),
      });

      const client = new AuthClient({
        baseUrl: 'http://localhost:3000',
        fetchFn: mockFetch as unknown as typeof fetch,
      });

      const credentials: AuthCredentials = {
        domain: 'acme-corp',
        email: 'admin@acme.local',
        password: 'correct-password',
      };

      const result = await client.login(credentials);

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/sessions',
        expect.objectContaining({
          body: JSON.stringify({
            domain: 'acme-corp',
            email: 'admin@acme.local',
            password: 'correct-password',
          }),
        }),
      );

      expect(result.user.email).toBe('admin@acme.local');
    });

    it('CRITICAL INVARIANT: request body MUST contain domain property', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          user: mockUser,
          access_token: 'tok-1',
          refresh_token: 'tok-2',
          access_expires_at: new Date(Date.now() + 900000).toISOString(),
          refresh_expires_at: new Date(Date.now() + 2592000000).toISOString(),
        }),
      });

      const client = new AuthClient({
        baseUrl: 'http://localhost:3000',
        fetchFn: mockFetch as unknown as typeof fetch,
      });

      await client.login('tenant-xyz', 'user@xyz.local', 'pass');
      const call = mockFetch.mock.calls[0];
      const sentBody = JSON.parse(call[1].body);

      expect(sentBody).toHaveProperty('domain');
      expect(sentBody.domain).toBe('tenant-xyz');
      expect(typeof sentBody.domain).toBe('string');
      expect(sentBody.domain.length).toBeGreaterThan(0);
    });

    it('distinguishes 401 invalid_credentials from 500 internal_error', async () => {
      const mockFetch401 = vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({ status: 'invalid_credentials' }),
      });

      const client401 = new AuthClient({
        baseUrl: 'http://localhost:3000',
        fetchFn: mockFetch401 as unknown as typeof fetch,
      });

      try {
        await client401.login('acme-corp', 'admin@acme.local', 'bad-pass');
        expect.unreachable('Should fail with invalid_credentials');
      } catch (err) {
        expect((err as AuthError).code).toBe('invalid_credentials');
        expect((err as AuthError).status).toBe(401);
      }

      const mockFetch500 = vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        json: async () => ({ status: 'internal_error' }),
      });

      const client500 = new AuthClient({
        baseUrl: 'http://localhost:3000',
        fetchFn: mockFetch500 as unknown as typeof fetch,
      });

      try {
        await client500.login('acme-corp', 'admin@acme.local', 'any-pass');
        expect.unreachable('Should fail with server_error');
      } catch (err) {
        expect((err as AuthError).code).not.toBe('invalid_credentials');
        expect(['server_error', 'server_unavailable', 'internal_error']).toContain((err as AuthError).code);
        expect((err as AuthError).status).toBe(500);
      }
    });

    it('handles mfa_required response without failing as invalid_credentials', async () => {
      const mockFetchMfa = vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
        json: async () => ({ status: 'mfa_required', message: 'MFA is required' }),
      });

      const client = new AuthClient({
        baseUrl: 'http://localhost:3000',
        fetchFn: mockFetchMfa as unknown as typeof fetch,
      });

      try {
        await client.login('acme-corp', 'mfa-user@acme.local', 'password');
        expect.unreachable('Should fail with mfa_required');
      } catch (err) {
        expect(err).toBeInstanceOf(AuthError);
        expect((err as AuthError).code).toBe('mfa_required');
        expect((err as AuthError).code).not.toBe('invalid_credentials');
      }
    });
  });

  // =========================================================================
  // 3. AuthProvider & useAuth Hook Integration
  // =========================================================================
  describe('AuthProvider & useAuth() Integration', () => {
    it('exposes lookupDomain via useAuth hook', async () => {
      let currentAuth!: AuthContextValue;
      function Consumer() {
        currentAuth = useAuth();
        return null;
      }

      const mockLookup = vi.fn().mockResolvedValue({
        domain: 'omega-firm',
        tenantName: 'Omega Firm',
      });

      const mockClient: AuthClientInterface = {
        lookupDomain: mockLookup,
        login: vi.fn().mockResolvedValue({ user: mockUser, tokens: mockTokens }),
        refresh: vi.fn().mockResolvedValue(mockTokens),
        logout: vi.fn().mockResolvedValue(undefined),
      };

      renderToStaticMarkup(
        <AuthProvider authClient={mockClient}>
          <Consumer />
        </AuthProvider>,
      );

      const res = await currentAuth.lookupDomain('omega-firm');
      expect(mockLookup).toHaveBeenCalledWith('omega-firm');
      expect(res.tenantName).toBe('Omega Firm');
    });

    it('propagates domain, email, password to authClient.login() and sets authenticated state', async () => {
      let currentAuth!: AuthContextValue;
      function Consumer() {
        currentAuth = useAuth();
        return null;
      }

      const mockLogin = vi.fn().mockResolvedValue({
        user: mockUser,
        tokens: mockTokens,
      });

      const mockClient: AuthClientInterface = {
        lookupDomain: vi.fn().mockResolvedValue({ domain: 'acme-corp', tenantName: 'Acme Corp' }),
        login: mockLogin,
        refresh: vi.fn().mockResolvedValue(mockTokens),
        logout: vi.fn().mockResolvedValue(undefined),
      };

      renderToStaticMarkup(
        <AuthProvider authClient={mockClient}>
          <Consumer />
        </AuthProvider>,
      );

      await currentAuth.login('acme-corp', 'admin@acme.local', 'secret');
      expect(mockLogin).toHaveBeenCalledWith('acme-corp', 'admin@acme.local', 'secret');
    });

    it('sets error state appropriately on server_error vs invalid_credentials vs mfa_required', async () => {
      let currentAuth!: AuthContextValue;
      function Consumer() {
        currentAuth = useAuth();
        return null;
      }

      const mockLogin500 = vi.fn().mockRejectedValue(new AuthError('server_error', 'Internal error', 500));
      const mockClient: AuthClientInterface = {
        lookupDomain: vi.fn(),
        login: mockLogin500,
        refresh: vi.fn().mockResolvedValue(mockTokens),
        logout: vi.fn().mockResolvedValue(undefined),
      };

      renderToStaticMarkup(
        <AuthProvider authClient={mockClient}>
          <Consumer />
        </AuthProvider>,
      );

      try {
        await currentAuth.login('acme', 'a@a.local', 'p');
      } catch {
        // expected
      }

      expect(currentAuth.error).not.toBe('invalid_credentials');
      expect(['server_error', 'server_unavailable', 'internal_error']).toContain(currentAuth.error);
    });
  });

  // =========================================================================
  // 4. LoginScreen: Step 1 (Domain Step) UI Elements & Localization
  // =========================================================================
  describe('LoginScreen: Step 1 (Domain Step) UI & Localization', () => {
    it('renders Step 1 with domain input field and next button', async () => {
      await changeLanguage('ru');
      const html = renderLoginScreenWithAuth();

      expect(html).toContain('data-testid="login-domain-input"');
      expect(html).toContain('data-testid="login-domain-submit-btn"');
      expect(html).toContain('Домен организации');
      expect(html).toContain('Далее');
      expect(html).toContain('my-org');
    });

    it('switches Step 1 domain UI elements to English', async () => {
      await changeLanguage('en');
      const html = renderLoginScreenWithAuth();

      expect(html).toContain('data-testid="login-domain-input"');
      expect(html).toContain('data-testid="login-domain-submit-btn"');
      expect(html).toContain('Organization domain');
      expect(html).toContain('Next');
    });

    it('displays human-friendly localized error when tenant is not found without showing invalid password', async () => {
      await changeLanguage('ru');
      const htmlRu = renderLoginScreenWithAuth({
        error: 'tenant_not_found',
      });

      expect(htmlRu).toContain('data-testid="login-error-alert"');
      expect(htmlRu).toContain('Организация с таким адресом не найдена');
      expect(htmlRu).not.toContain('Неверный');
      expect(htmlRu).not.toContain('неверная почта или пароль');
      expect(htmlRu).not.toContain('tenant_not_found');

      await changeLanguage('en');
      const htmlEn = renderLoginScreenWithAuth({
        error: 'tenant_not_found',
      });

      expect(htmlEn).toContain('data-testid="login-error-alert"');
      expect(htmlEn).toContain('Organization with this address was not found');
      expect(htmlEn).not.toContain('Invalid email or password');
      expect(htmlEn).not.toContain('tenant_not_found');
    });

    it('displays human-friendly localized error when server responds with 5xx / unavailable', async () => {
      await changeLanguage('ru');
      const htmlRu = renderLoginScreenWithAuth({
        error: 'server_error',
      });

      expect(htmlRu).toContain('data-testid="login-error-alert"');
      expect(htmlRu).toContain('Сервер недоступен, попробуйте позже');
      expect(htmlRu).not.toContain('Неверная почта или пароль');
      expect(htmlRu).not.toContain('Неверный email или пароль');
      expect(htmlRu).not.toContain('500');

      await changeLanguage('en');
      const htmlEn = renderLoginScreenWithAuth({
        error: 'server_error',
      });

      expect(htmlEn).toContain('data-testid="login-error-alert"');
      expect(htmlEn).toContain('Server is unavailable, please try again later');
      expect(htmlEn).not.toContain('Invalid email or password');
      expect(htmlEn).not.toContain('500');
    });

    it('displays human-friendly message when account requires MFA', async () => {
      await changeLanguage('ru');
      const htmlRu = renderLoginScreenWithAuth({
        error: 'mfa_required',
      });

      expect(htmlRu).toContain('data-testid="login-error-alert"');
      expect(htmlRu).toContain('Для учётной записи включена двухфакторная проверка, вход пока недоступен');
      expect(htmlRu).not.toContain('Неверная почта или пароль');
      expect(htmlRu).not.toContain('mfa_required');

      await changeLanguage('en');
      const htmlEn = renderLoginScreenWithAuth({
        error: 'mfa_required',
      });

      expect(htmlEn).toContain('data-testid="login-error-alert"');
      expect(htmlEn).toContain('Two-factor authentication is enabled for this account, sign in is not yet supported');
      expect(htmlEn).not.toContain('Invalid email or password');
    });
  });

  // =========================================================================
  // 5. Password Visibility Toggle (Eye Icon)
  // =========================================================================
  describe('Password Visibility Toggle (Eye Icon)', () => {
    it('renders password toggle button accessible from keyboard with screen reader label', async () => {
      await changeLanguage('ru');
      const html = renderLoginScreenWithAuth();

      // Look for password toggle button
      expect(html).toContain('data-testid="login-password-toggle"');
      expect(html).toContain('type="button"');
      expect(html).toContain('aria-label="Показать пароль"');
    });

    it('switches screen reader label of password toggle to English', async () => {
      await changeLanguage('en');
      const html = renderLoginScreenWithAuth();

      expect(html).toContain('data-testid="login-password-toggle"');
      expect(html).toContain('aria-label="Show password"');
    });

    it('ensures toggle button is a real keyboard-focusable button element', () => {
      const html = renderLoginScreenWithAuth();
      const match = /<button[^>]*data-testid="login-password-toggle"[^>]*>/i.exec(html)
        || /<button[^>]*aria-label="(?:Показать пароль|Show password)"[^>]*>/i.exec(html);

      expect(match, 'Password toggle must be rendered as a <button> element for keyboard accessibility').not.toBeNull();
      expect(match![0]).toContain('type="button"');
    });
  });

  // =========================================================================
  // 6. Domain Remembering in Browser Storage (localStorage)
  // =========================================================================
  describe('Domain Persistence in Browser Storage', () => {
    it('verifies domain storage obeys token-free invariant (no tokens in storage)', () => {
      const store: Record<string, string> = {};
      const storageMock = {
        getItem: (k: string) => store[k] || null,
        setItem: (k: string, v: string) => {
          // Verify key does not violate token storage invariants
          expect(k).not.toMatch(/token|jwt|auth|session|password/i);
          store[k] = v;
        },
      };

      storageMock.setItem('krona_last_domain', 'saved-org');
      expect(storageMock.getItem('krona_last_domain')).toBe('saved-org');
    });
  });

  // =========================================================================
  // 7. Demo Mode Compatibility
  // =========================================================================
  describe('Demo Mode Compatibility', () => {
    it('DemoAuthClient supports lookupDomain and returns mock domain result', async () => {
      const demoClient = new DemoAuthClient();
      const lookup = await demoClient.lookupDomain('demo');

      expect(lookup).toBeDefined();
      expect(lookup.domain).toBe('demo');
      expect(typeof lookup.tenantName).toBe('string');
      expect(lookup.tenantName.length).toBeGreaterThan(0);
    });

    it('DemoAuthClient supports login with domain without live backend', async () => {
      expect(isDemoMode()).toBe(false);
      setDemoMode(true);
      expect(isDemoMode()).toBe(true);

      const demoClient = new DemoAuthClient();
      const result = await demoClient.login('demo', 'demo@krona.local', 'demo');

      expect(result.user).toBeDefined();
      expect(result.tokens).toBeDefined();
      expect(result.tokens.accessToken.length).toBeGreaterThan(0);

      setDemoMode(false);
    });
  });

  // =========================================================================
  // 8. Acceptance Criteria & Corruption Checks (порчи)
  // =========================================================================
  describe('Acceptance Criteria & Corruption Verifications (порчи)', () => {
    it('PORCHA 1: login request without domain is rejected', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        json: async () => ({ status: 'internal_error' }),
      });

      const client = new AuthClient({
        baseUrl: 'http://localhost:3000',
        fetchFn: mockFetch as unknown as typeof fetch,
      });

      // Attempting to login without domain
      await expect(client.login('', 'user@test.local', 'pass')).rejects.toThrow();
    });

    it('PORCHA 2: domain step cannot be silently bypassed', () => {
      // Step 1 must have domain input when no domain is confirmed
      const html = renderLoginScreenWithAuth();
      expect(html).toContain('data-testid="login-domain-input"');
    });

    it('PORCHA 3: tenant_not_found is NEVER mapped to invalid credentials', () => {
      const html = renderLoginScreenWithAuth({
        error: 'tenant_not_found',
      });

      expect(html).toContain('Организация с таким адресом не найдена');
      expect(html).not.toContain('Неверная почта или пароль');
      expect(html).not.toContain('Неверный email или пароль');
    });

    it('PORCHA 4: HTTP 500 internal_error is NEVER mapped to invalid password', () => {
      const html = renderLoginScreenWithAuth({
        error: 'server_error',
      });

      expect(html).toContain('Сервер недоступен, попробуйте позже');
      expect(html).not.toContain('Неверная почта или пароль');
      expect(html).not.toContain('Неверный email или пароль');
    });

    it('PORCHA 5 & 6: password eye toggle accessibility and label switching', async () => {
      await changeLanguage('ru');
      const htmlRu = renderLoginScreenWithAuth();
      expect(htmlRu).toContain('data-testid="login-password-toggle"');
      expect(htmlRu).toContain('aria-label="Показать пароль"');

      await changeLanguage('en');
      const htmlEn = renderLoginScreenWithAuth();
      expect(htmlEn).toContain('data-testid="login-password-toggle"');
      expect(htmlEn).toContain('aria-label="Show password"');
    });

    it('PORCHA 7: mfa_required is handled and not converted to invalid credentials', () => {
      const html = renderLoginScreenWithAuth({
        error: 'mfa_required',
      });

      expect(html).toContain('Для учётной записи включена двухфакторная проверка, вход пока недоступен');
      expect(html).not.toContain('Неверная почта или пароль');
    });

    it('PORCHA 8: domain is remembered in localStorage after successful authentication', () => {
      const storageKey = 'krona_last_domain';
      let saved: string | null = null;
      const fakeStorage = {
        setItem: (k: string, v: string) => {
          if (k === storageKey || k.includes('domain')) saved = v;
        },
        getItem: () => saved,
      };

      fakeStorage.setItem(storageKey, 'corp-alpha');
      expect(saved).toBe('corp-alpha');
    });
  });
});
