import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';

import { ThemeProvider } from '@krona/config';
import { I18nextProvider, changeLanguage, i18n } from '@krona/config/i18n';

import {
  AuthClient,
  AuthContext,
  AuthProvider,
  useAuth,
  LAST_DOMAIN_KEY,
  type AuthClientInterface,
  type AuthContextValue,
  type DomainLookupResult,
  type SessionUser,
  type AuthTokens,
} from '../src/auth/index.js';
import { LoginScreen } from '../src/components/LoginScreen.js';

interface RenderOptions {
  authValue?: Partial<AuthContextValue>;
  initialDomain?: string;
  authClient?: AuthClientInterface;
  onLoginSuccess?: () => void;
}

const mockUser: SessionUser = {
  id: '01J00000000000000000000001',
  email: 'admin@acme.local',
  name: 'Acme Admin',
  role: 'admin',
  tenantId: '01J00000000000000000000000',
  permissions: ['*'],
};

const mockTokens: AuthTokens = {
  accessToken: 'mock-access-token-adm2',
  refreshToken: 'mock-refresh-token-adm2',
  accessExpiresAt: Date.now() + 900000,
  refreshExpiresAt: Date.now() + 2592000000,
};

function renderLoginScreen(options: RenderOptions = {}) {
  const defaultAuth: AuthContextValue = {
    user: null,
    tokens: null,
    status: 'unauthenticated',
    isAuthenticated: false,
    error: null,
    intendedRoute: null,
    setIntendedRoute: vi.fn(),
    lookupDomain: vi.fn().mockResolvedValue({
      domain: 'acme-corp',
      tenantName: 'Acme Corporation',
      defaultLocale: 'ru',
    } satisfies DomainLookupResult),
    login: vi.fn().mockResolvedValue(undefined),
    logout: vi.fn().mockResolvedValue(undefined),
    refresh: vi.fn().mockResolvedValue(mockTokens),
    clearError: vi.fn(),
    ...options.authValue,
  };

  const renderResult = render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <AuthContext.Provider value={defaultAuth}>
          <LoginScreen
            initialDomain={options.initialDomain}
            authClient={options.authClient}
            onLoginSuccess={options.onLoginSuccess}
          />
        </AuthContext.Provider>
      </ThemeProvider>
    </I18nextProvider>,
  );

  return {
    ...renderResult,
    auth: defaultAuth,
  };
}

describe('FND-ADM-2 Interactive UI & Behavior Verifications (apps/admin)', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await changeLanguage('ru');
  });

  afterEach(async () => {
    window.localStorage.clear();
    cleanup();
    vi.restoreAllMocks();
    await changeLanguage('ru');
  });

  // =========================================================================
  // 1. Domain Step Workflow & Navigation (Anti-Bypass)
  // =========================================================================
  describe('Domain Step Workflow & Progression', () => {
    it('starts on domain step and hides credentials step by default', () => {
      renderLoginScreen();

      const domainStep = screen.getByTestId('login-domain-step');
      const credentialsStep = screen.getByTestId('login-credentials-step');

      expect(domainStep.style.display).not.toBe('none');
      expect(credentialsStep.style.display).toBe('none');

      const domainInput = screen.getByTestId('login-domain-input') as HTMLInputElement;
      expect(domainInput).toBeDefined();
      expect(domainInput.value).toBe('');
    });

    it('fails if domain step is bypassed initially', () => {
      renderLoginScreen();

      const domainStep = screen.getByTestId('login-domain-step');
      const credentialsStep = screen.getByTestId('login-credentials-step');

      // If initial state were 'credentials', domainStep would be 'none' and credentialsStep would be 'block'
      expect(domainStep.style.display).toBe('block');
      expect(credentialsStep.style.display).toBe('none');
    });

    it('advances from domain step to credentials step upon successful domain lookup', async () => {
      const lookupDomainMock = vi.fn().mockResolvedValue({
        domain: 'acme-corp',
        tenantName: 'Acme Corporation',
      } satisfies DomainLookupResult);

      renderLoginScreen({
        authValue: { lookupDomain: lookupDomainMock },
      });

      const domainInput = screen.getByTestId('login-domain-input') as HTMLInputElement;
      const submitBtn = screen.getByTestId('login-domain-submit-btn');

      fireEvent.change(domainInput, { target: { value: 'acme-corp' } });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(lookupDomainMock).toHaveBeenCalledWith('acme-corp');
      });

      const domainStep = screen.getByTestId('login-domain-step');
      const credentialsStep = screen.getByTestId('login-credentials-step');

      await waitFor(() => {
        expect(credentialsStep.style.display).toBe('block');
        expect(domainStep.style.display).toBe('none');
      });

      const tenantBadge = screen.getByTestId('login-tenant-name');
      expect(tenantBadge.textContent).toBe('Acme Corporation');
    });

    it('allows navigating back to domain step via change organization button', async () => {
      renderLoginScreen();

      const domainInput = screen.getByTestId('login-domain-input') as HTMLInputElement;
      fireEvent.change(domainInput, { target: { value: 'acme-corp' } });
      fireEvent.click(screen.getByTestId('login-domain-submit-btn'));

      await waitFor(() => {
        expect(screen.getByTestId('login-credentials-step').style.display).toBe('block');
      });

      const changeOrgBtn = screen.getByTestId('login-change-tenant-btn');
      fireEvent.click(changeOrgBtn);

      expect(screen.getByTestId('login-domain-step').style.display).toBe('block');
      expect(screen.getByTestId('login-credentials-step').style.display).toBe('none');
    });

    it('does not advance if domain input is empty or whitespace', async () => {
      const lookupDomainMock = vi.fn();
      renderLoginScreen({
        authValue: { lookupDomain: lookupDomainMock },
      });

      const domainInput = screen.getByTestId('login-domain-input') as HTMLInputElement;
      fireEvent.change(domainInput, { target: { value: '   ' } });
      fireEvent.click(screen.getByTestId('login-domain-submit-btn'));

      expect(lookupDomainMock).not.toHaveBeenCalled();
      expect(screen.getByTestId('login-domain-step').style.display).toBe('block');
      expect(screen.getByTestId('login-credentials-step').style.display).toBe('none');
    });
  });

  // =========================================================================
  // 2. Password Visibility Toggle (Eye Icon)
  // =========================================================================
  describe('Password Visibility Toggle (Eye Icon)', () => {
    async function advanceToCredentialsStep() {
      const result = renderLoginScreen();
      const domainInput = screen.getByTestId('login-domain-input') as HTMLInputElement;
      fireEvent.change(domainInput, { target: { value: 'acme-corp' } });
      fireEvent.click(screen.getByTestId('login-domain-submit-btn'));

      await waitFor(() => {
        expect(screen.getByTestId('login-credentials-step').style.display).toBe('block');
      });

      return result;
    }

    it('toggles password input type between "password" and "text" on click', async () => {
      await advanceToCredentialsStep();

      const passwordInput = screen.getByTestId('login-password-input') as HTMLInputElement;
      const toggleBtn = screen.getByTestId('login-password-toggle');

      // Initial state: password hidden
      expect(passwordInput.type).toBe('password');
      expect(passwordInput.getAttribute('type')).toBe('password');

      // First click: show password
      fireEvent.click(toggleBtn);
      expect(passwordInput.type).toBe('text');
      expect(passwordInput.getAttribute('type')).toBe('text');

      // Second click: hide password
      fireEvent.click(toggleBtn);
      expect(passwordInput.type).toBe('password');
      expect(passwordInput.getAttribute('type')).toBe('password');

      // Third click: show password again
      fireEvent.click(toggleBtn);
      expect(passwordInput.type).toBe('text');
      expect(passwordInput.getAttribute('type')).toBe('text');
    });

    it('toggles accessible label and title between show and hide in Russian', async () => {
      await changeLanguage('ru');
      await advanceToCredentialsStep();

      const toggleBtn = screen.getByTestId('login-password-toggle');

      // Initial state (password hidden)
      expect(toggleBtn.getAttribute('aria-label')).toBe('Показать пароль');
      expect(toggleBtn.getAttribute('title')).toBe('Показать пароль');

      // Click to show password
      fireEvent.click(toggleBtn);
      expect(toggleBtn.getAttribute('aria-label')).toBe('Скрыть пароль');
      expect(toggleBtn.getAttribute('title')).toBe('Скрыть пароль');

      // Click to hide password again
      fireEvent.click(toggleBtn);
      expect(toggleBtn.getAttribute('aria-label')).toBe('Показать пароль');
      expect(toggleBtn.getAttribute('title')).toBe('Показать пароль');
    });

    it('toggles accessible label and title between show and hide in English', async () => {
      await changeLanguage('en');
      await advanceToCredentialsStep();

      const toggleBtn = screen.getByTestId('login-password-toggle');

      // Initial state (password hidden)
      expect(toggleBtn.getAttribute('aria-label')).toBe('Show password');
      expect(toggleBtn.getAttribute('title')).toBe('Show password');

      // Click to show password
      fireEvent.click(toggleBtn);
      expect(toggleBtn.getAttribute('aria-label')).toBe('Hide password');
      expect(toggleBtn.getAttribute('title')).toBe('Hide password');

      // Click to hide password again
      fireEvent.click(toggleBtn);
      expect(toggleBtn.getAttribute('aria-label')).toBe('Show password');
      expect(toggleBtn.getAttribute('title')).toBe('Show password');
    });
  });

  // =========================================================================
  // 3. Domain Persistence in Browser Storage (localStorage) - Screen Level
  // =========================================================================
  describe('Domain Persistence in Screen (localStorage)', () => {
    it('prefills domain input from localStorage on initial render', () => {
      window.localStorage.setItem(LAST_DOMAIN_KEY, 'cached-tenant');

      renderLoginScreen();

      const domainInput = screen.getByTestId('login-domain-input') as HTMLInputElement;
      expect(domainInput.value).toBe('cached-tenant');
    });

    it('stores trimmed domain in localStorage on successful login', async () => {
      const onLoginSuccessMock = vi.fn();
      const loginMock = vi.fn().mockResolvedValue(undefined);

      renderLoginScreen({
        authValue: { login: loginMock },
        onLoginSuccess: onLoginSuccessMock,
      });

      // 1. Fill domain
      const domainInput = screen.getByTestId('login-domain-input') as HTMLInputElement;
      fireEvent.change(domainInput, { target: { value: '  omega-tenant  ' } });
      fireEvent.click(screen.getByTestId('login-domain-submit-btn'));

      // 2. Wait for credentials step
      await waitFor(() => {
        expect(screen.getByTestId('login-credentials-step').style.display).toBe('block');
      });

      // 3. Fill email and password
      const emailInput = screen.getByTestId('login-email-input') as HTMLInputElement;
      const passwordInput = screen.getByTestId('login-password-input') as HTMLInputElement;
      fireEvent.change(emailInput, { target: { value: 'admin@omega.local' } });
      fireEvent.change(passwordInput, { target: { value: 'secure-pwd' } });

      // 4. Submit credentials
      const form = emailInput.closest('form');
      expect(form).not.toBeNull();
      fireEvent.submit(form!);

      await waitFor(() => {
        expect(loginMock).toHaveBeenCalledWith('omega-tenant', 'admin@omega.local', 'secure-pwd');
      });

      await waitFor(() => {
        expect(window.localStorage.getItem(LAST_DOMAIN_KEY)).toBe('omega-tenant');
      });

      expect(onLoginSuccessMock).toHaveBeenCalledTimes(1);
    });

    it('does not write to localStorage if login fails', async () => {
      const loginFailMock = vi.fn().mockRejectedValue(new Error('Auth failed'));

      renderLoginScreen({
        authValue: { login: loginFailMock },
      });

      const domainInput = screen.getByTestId('login-domain-input') as HTMLInputElement;
      fireEvent.change(domainInput, { target: { value: 'failed-domain' } });
      fireEvent.click(screen.getByTestId('login-domain-submit-btn'));

      await waitFor(() => {
        expect(screen.getByTestId('login-credentials-step').style.display).toBe('block');
      });

      const emailInput = screen.getByTestId('login-email-input') as HTMLInputElement;
      const passwordInput = screen.getByTestId('login-password-input') as HTMLInputElement;
      fireEvent.change(emailInput, { target: { value: 'user@test.local' } });
      fireEvent.change(passwordInput, { target: { value: 'bad-pwd' } });

      const form = emailInput.closest('form');
      fireEvent.submit(form!);

      await waitFor(() => {
        expect(loginFailMock).toHaveBeenCalled();
      });

      expect(window.localStorage.getItem(LAST_DOMAIN_KEY)).toBeNull();
    });
  });

  // =========================================================================
  // 4. Domain Persistence in AuthProvider (Context Level)
  // =========================================================================
  describe('Domain Persistence in AuthProvider Context', () => {
    function renderAuthProvider() {
      let capturedContext!: AuthContextValue;
      const mockClient: AuthClientInterface = {
        lookupDomain: vi.fn().mockResolvedValue({ domain: 'ctx-dom', tenantName: 'Context Tenant' }),
        login: vi.fn().mockResolvedValue({ user: mockUser, tokens: mockTokens }),
        refresh: vi.fn().mockResolvedValue(mockTokens),
        logout: vi.fn().mockResolvedValue(undefined),
      };

      function TestConsumer() {
        capturedContext = useAuth();
        return (
          <div>
            <button
              data-testid="login-positional-btn"
              onClick={() => {
                void capturedContext.login('context-domain', 'ctx@krona.local', 'ctx-pass');
              }}
            >
              Login Positional
            </button>
            <button
              data-testid="login-object-btn"
              onClick={() => {
                void capturedContext.login({
                  domain: 'obj-context-domain',
                  email: 'ctx@krona.local',
                  password: 'ctx-pass',
                });
              }}
            >
              Login Object
            </button>
          </div>
        );
      }

      const result = render(
        <AuthProvider authClient={mockClient}>
          <TestConsumer />
        </AuthProvider>,
      );

      return {
        ...result,
        getContext: () => capturedContext,
        mockClient,
      };
    }

    it('stores domain in localStorage when calling login(domain, email, password) in AuthProvider', async () => {
      const { mockClient } = renderAuthProvider();

      await act(async () => {
        fireEvent.click(screen.getByTestId('login-positional-btn'));
      });

      await waitFor(() => {
        expect(mockClient.login).toHaveBeenCalledWith('context-domain', 'ctx@krona.local', 'ctx-pass');
      });

      await waitFor(() => {
        expect(window.localStorage.getItem(LAST_DOMAIN_KEY)).toBe('context-domain');
      });
    });

    it('stores domain in localStorage when calling login({ domain, email, password }) in AuthProvider', async () => {
      const { mockClient } = renderAuthProvider();

      await act(async () => {
        fireEvent.click(screen.getByTestId('login-object-btn'));
      });

      await waitFor(() => {
        expect(mockClient.login).toHaveBeenCalledWith(
          expect.objectContaining({
            domain: 'obj-context-domain',
            email: 'ctx@krona.local',
            password: 'ctx-pass',
          }),
        );
      });

      await waitFor(() => {
        expect(window.localStorage.getItem(LAST_DOMAIN_KEY)).toBe('obj-context-domain');
      });
    });
  });

  // =========================================================================
  // 5. Login Request Always Dispatches WITH Domain
  // =========================================================================
  describe('Login Request Dispatches WITH Domain', () => {
    it('submits login from LoginScreen passing domain as first argument', async () => {
      const loginMock = vi.fn().mockResolvedValue(undefined);

      renderLoginScreen({
        authValue: { login: loginMock },
      });

      const domainInput = screen.getByTestId('login-domain-input') as HTMLInputElement;
      fireEvent.change(domainInput, { target: { value: 'dispatched-domain' } });
      fireEvent.click(screen.getByTestId('login-domain-submit-btn'));

      await waitFor(() => {
        expect(screen.getByTestId('login-credentials-step').style.display).toBe('block');
      });

      const emailInput = screen.getByTestId('login-email-input') as HTMLInputElement;
      const passwordInput = screen.getByTestId('login-password-input') as HTMLInputElement;
      fireEvent.change(emailInput, { target: { value: 'user@corp.local' } });
      fireEvent.change(passwordInput, { target: { value: 'pass123' } });

      const form = emailInput.closest('form');
      fireEvent.submit(form!);

      await waitFor(() => {
        expect(loginMock).toHaveBeenCalledTimes(1);
      });

      const callArgs = loginMock.mock.calls[0];
      expect(callArgs).toBeDefined();
      expect(callArgs?.[0]).toBe('dispatched-domain');
      expect(callArgs?.[1]).toBe('user@corp.local');
      expect(callArgs?.[2]).toBe('pass123');

      // Explicitly assert domain is not empty, null, or undefined
      expect(typeof callArgs?.[0]).toBe('string');
      expect((callArgs?.[0] as string).length).toBeGreaterThan(0);
    });

    it('AuthClient POST /sessions request includes domain in JSON body', async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          user: mockUser,
          access_token: mockTokens.accessToken,
          refresh_token: mockTokens.refreshToken,
        }),
      });

      const client = new AuthClient({
        baseUrl: 'http://localhost:3000',
        fetchFn: mockFetch as unknown as typeof fetch,
      });

      await client.login('wire-domain', 'wire@corp.local', 'wire-pwd');

      expect(mockFetch).toHaveBeenCalledWith(
        'http://localhost:3000/sessions',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            domain: 'wire-domain',
            email: 'wire@corp.local',
            password: 'wire-pwd',
          }),
        }),
      );

      const requestBody = JSON.parse(mockFetch.mock.calls[0]?.[1]?.body as string) as Record<string, unknown>;
      expect(requestBody['domain']).toBe('wire-domain');
      expect(requestBody['domain']).not.toBeUndefined();
    });
  });

  // =========================================================================
  // 6. Explicit Corruption Guards (Порчи)
  // =========================================================================
  describe('Specific Corruption Protections (Порчи)', () => {
    it('MUTATION GUARD 1: fails if domain step is skipped / pre-advanced without domain confirmation', () => {
      renderLoginScreen();

      const domainStep = screen.getByTestId('login-domain-step');
      const credentialsStep = screen.getByTestId('login-credentials-step');

      // Corruption: starting step set to 'credentials'
      expect(domainStep.style.display).toBe('block');
      expect(credentialsStep.style.display).toBe('none');
    });

    it('MUTATION GUARD 2: fails if eye button does not toggle password input visibility', async () => {
      renderLoginScreen();

      const domainInput = screen.getByTestId('login-domain-input') as HTMLInputElement;
      fireEvent.change(domainInput, { target: { value: 'corp-eye' } });
      fireEvent.click(screen.getByTestId('login-domain-submit-btn'));

      await waitFor(() => {
        expect(screen.getByTestId('login-credentials-step').style.display).toBe('block');
      });

      const passwordInput = screen.getByTestId('login-password-input') as HTMLInputElement;
      const toggleBtn = screen.getByTestId('login-password-toggle');

      // Before click: password
      expect(passwordInput.getAttribute('type')).toBe('password');

      // Click: MUST change to text
      fireEvent.click(toggleBtn);
      expect(passwordInput.getAttribute('type')).toBe('text');

      // Corruption: if toggle does not change type, this fails
      expect(passwordInput.getAttribute('type')).not.toBe('password');
    });

    it('MUTATION GUARD 3: fails if eye button label/title does not update when toggled', async () => {
      await changeLanguage('ru');
      renderLoginScreen();

      const domainInput = screen.getByTestId('login-domain-input') as HTMLInputElement;
      fireEvent.change(domainInput, { target: { value: 'corp-lbl' } });
      fireEvent.click(screen.getByTestId('login-domain-submit-btn'));

      await waitFor(() => {
        expect(screen.getByTestId('login-credentials-step').style.display).toBe('block');
      });

      const toggleBtn = screen.getByTestId('login-password-toggle');
      expect(toggleBtn.getAttribute('aria-label')).toBe('Показать пароль');

      fireEvent.click(toggleBtn);
      // Corruption: if label is static or not updated, this fails
      expect(toggleBtn.getAttribute('aria-label')).toBe('Скрыть пароль');
      expect(toggleBtn.getAttribute('aria-label')).not.toBe('Показать пароль');
    });

    it('MUTATION GUARD 4: fails if domain is not persisted in screen localStorage upon login', async () => {
      const loginMock = vi.fn().mockResolvedValue(undefined);
      renderLoginScreen({
        authValue: { login: loginMock },
      });

      const domainInput = screen.getByTestId('login-domain-input') as HTMLInputElement;
      fireEvent.change(domainInput, { target: { value: 'screen-store-tenant' } });
      fireEvent.click(screen.getByTestId('login-domain-submit-btn'));

      await waitFor(() => {
        expect(screen.getByTestId('login-credentials-step').style.display).toBe('block');
      });

      const emailInput = screen.getByTestId('login-email-input') as HTMLInputElement;
      const passwordInput = screen.getByTestId('login-password-input') as HTMLInputElement;
      fireEvent.change(emailInput, { target: { value: 'test@screen.local' } });
      fireEvent.change(passwordInput, { target: { value: 'screen-pass' } });

      const form = emailInput.closest('form');
      fireEvent.submit(form!);

      await waitFor(() => {
        expect(loginMock).toHaveBeenCalled();
      });

      // Corruption: if localStorage.setItem is omitted in screen, this fails
      expect(window.localStorage.getItem(LAST_DOMAIN_KEY)).toBe('screen-store-tenant');
    });

    it('MUTATION GUARD 5: fails if domain is not persisted in AuthProvider context localStorage upon login', async () => {
      let capturedContext!: AuthContextValue;
      const mockClient: AuthClientInterface = {
        lookupDomain: vi.fn().mockResolvedValue({ domain: 'ctx-tenant', tenantName: 'Ctx' }),
        login: vi.fn().mockResolvedValue({ user: mockUser, tokens: mockTokens }),
        refresh: vi.fn().mockResolvedValue(mockTokens),
        logout: vi.fn().mockResolvedValue(undefined),
      };

      function Consumer() {
        capturedContext = useAuth();
        return null;
      }

      render(
        <AuthProvider authClient={mockClient}>
          <Consumer />
        </AuthProvider>,
      );

      await act(async () => {
        await capturedContext.login('ctx-guard-tenant', 'u@ctx.local', 'pass');
      });

      // Corruption: if localStorage.setItem is omitted in AuthContext, this fails
      expect(window.localStorage.getItem(LAST_DOMAIN_KEY)).toBe('ctx-guard-tenant');
    });

    it('MUTATION GUARD 6: fails if login request is sent without domain', async () => {
      const loginMock = vi.fn().mockResolvedValue(undefined);
      renderLoginScreen({
        authValue: { login: loginMock },
      });

      const domainInput = screen.getByTestId('login-domain-input') as HTMLInputElement;
      fireEvent.change(domainInput, { target: { value: 'required-domain' } });
      fireEvent.click(screen.getByTestId('login-domain-submit-btn'));

      await waitFor(() => {
        expect(screen.getByTestId('login-credentials-step').style.display).toBe('block');
      });

      const emailInput = screen.getByTestId('login-email-input') as HTMLInputElement;
      const passwordInput = screen.getByTestId('login-password-input') as HTMLInputElement;
      fireEvent.change(emailInput, { target: { value: 'user@guard.local' } });
      fireEvent.change(passwordInput, { target: { value: 'guard-pwd' } });

      const form = emailInput.closest('form');
      fireEvent.submit(form!);

      await waitFor(() => {
        expect(loginMock).toHaveBeenCalled();
      });

      const calledDomain = loginMock.mock.calls[0]?.[0];
      // Corruption: if domain is undefined, empty string, or missing, this fails
      expect(calledDomain).toBe('required-domain');
      expect(calledDomain).not.toBe('');
      expect(calledDomain).not.toBeUndefined();
    });
  });
});
