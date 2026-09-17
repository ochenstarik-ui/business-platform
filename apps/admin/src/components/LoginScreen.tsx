import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useTheme, type ThemePreference } from '@krona/config';
import { changeLanguage, getCurrentLocale, type SupportedLocale } from '@krona/config/i18n';
import { Alert, Button, Card, Input, Select, type SelectOption } from '@krona/ui';

import { AuthError, defaultAuthClient } from '../auth/auth-client.js';
import { registerAuthResources } from '../auth/i18n-resources.js';
import type { AuthClientInterface, DomainLookupResult } from '../auth/types.js';
import { useAuthSafe } from '../auth/useAuth.js';
import { DEMO_USER, isDemoMode, setDemoMode } from '../demo/index.js';

export interface LoginScreenProps {
  onLoginSuccess?: () => void;
  className?: string;
  demo?: boolean | undefined;
  authClient?: AuthClientInterface | undefined;
  initialDomain?: string | undefined;
}

const LAST_DOMAIN_KEY = 'krona_last_domain';

const getInitialDomain = (propDomain?: string): string => {
  if (propDomain) return propDomain;
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(LAST_DOMAIN_KEY) ?? '';
    }
  } catch {
    // LocalStorage access may fail in sandboxed environments
  }
  return '';
};

export function LoginScreen({
  onLoginSuccess,
  className = '',
  demo,
  authClient,
  initialDomain,
}: LoginScreenProps): React.JSX.Element {
  if (demo !== undefined) {
    setDemoMode(demo);
  }
  useEffect(() => {
    if (demo !== undefined) {
      setDemoMode(demo);
    }
  }, [demo]);

  const { t, i18n: activeI18n } = useTranslation(['common']);
  registerAuthResources(activeI18n);

  const { preference, setTheme } = useTheme();
  const currentLocale = getCurrentLocale();
  const authSafe = useAuthSafe();

  const [step, setStep] = useState<'domain' | 'credentials'>('domain');
  const [domain, setDomain] = useState<string>(() => getInitialDomain(initialDomain));
  const [tenantName, setTenantName] = useState<string>('');
  const [email, setEmail] = useState(() => (demo || isDemoMode() ? DEMO_USER.email : ''));
  const [password, setPassword] = useState(() => (demo || isDemoMode() ? 'demo-password' : ''));
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [isDomainLoading, setIsDomainLoading] = useState<boolean>(false);

  const clearAuthError = () => {
    if (authSafe) {
      authSafe.clearError();
    }
  };

  const themeOptions: SelectOption[] = [
    { value: 'soft-light', label: t('common:app.theme.softLight') },
    { value: 'light', label: t('common:app.theme.light') },
    { value: 'dark', label: t('common:app.theme.dark') },
    { value: 'system', label: t('common:app.theme.system') },
  ];

  const languageOptions: SelectOption[] = [
    { value: 'ru', label: t('common:app.language.ru') },
    { value: 'en', label: t('common:app.language.en') },
  ];

  const resolveErrorMessage = (): string | null => {
    const activeErr = localError ?? authSafe?.error;
    if (!activeErr) return null;

    if (activeErr === 'compromised' || activeErr === 'session_compromised') {
      return t('common:auth.errors.compromised');
    }
    if (activeErr === 'too_many_requests' || activeErr === 'rate_limited' || activeErr === '429') {
      return t('common:auth.errors.tooManyRequests');
    }
    if (activeErr === 'required' || activeErr === 'required_fields') {
      return t('common:auth.errors.required');
    }
    if (activeErr === 'tenant_not_found' || activeErr === '404') {
      return t('common:auth.errors.tenantNotFound');
    }
    if (activeErr === 'mfa_required') {
      return t('common:auth.errors.mfaRequired');
    }
    if (
      activeErr === 'server_error' ||
      activeErr === 'internal_error' ||
      activeErr === '500' ||
      activeErr === 'network' ||
      activeErr === 'network_error'
    ) {
      return t('common:auth.errors.serverUnavailable');
    }
    if (activeErr === 'invalid' || activeErr === 'invalid_credentials' || activeErr === '401') {
      return t('common:auth.errors.invalid');
    }

    return t('common:auth.errors.invalid');
  };

  const errorMessage = resolveErrorMessage();
  const isLoading = authSafe?.status === 'authenticating' || isDomainLoading;

  const handleDomainSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    clearAuthError();
    setLocalError(null);

    const trimmedDomain = domain.trim();
    if (!trimmedDomain) {
      setLocalError('required_fields');
      return;
    }

    setIsDomainLoading(true);
    try {
      let res: DomainLookupResult;
      if (authClient?.lookupDomain) {
        res = await authClient.lookupDomain(trimmedDomain);
      } else if (authSafe?.lookupDomain) {
        res = await authSafe.lookupDomain(trimmedDomain);
      } else {
        res = await defaultAuthClient.lookupDomain(trimmedDomain);
      }

      setTenantName(res.tenantName || trimmedDomain);
      setStep('credentials');
      setLocalError(null);
      clearAuthError();
    } catch (err) {
      if (err instanceof AuthError) {
        setLocalError(err.code);
      } else {
        setLocalError('tenant_not_found');
      }
    } finally {
      setIsDomainLoading(false);
    }
  };

  const handleCredentialsSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    clearAuthError();
    setLocalError(null);

    const trimmedDomain = domain.trim();
    if (!trimmedDomain) {
      setStep('domain');
      setLocalError('required_fields');
      return;
    }

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setLocalError('required_fields');
      return;
    }

    try {
      if (authSafe) {
        await authSafe.login(trimmedDomain, trimmedEmail, password);
      } else if (authClient) {
        await authClient.login(trimmedDomain, trimmedEmail, password);
      } else {
        await defaultAuthClient.login(trimmedDomain, trimmedEmail, password);
      }

      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.setItem(LAST_DOMAIN_KEY, trimmedDomain);
        }
      } catch {
        // Ignore storage error
      }

      onLoginSuccess?.();
    } catch (err) {
      if (err instanceof AuthError) {
        setLocalError(err.code);
      } else {
        setLocalError('invalid_credentials');
      }
    }
  };

  const handleDemoLogin = async () => {
    setDemoMode(true);
    setLocalError(null);
    clearAuthError();
    try {
      if (authSafe) {
        await authSafe.login(DEMO_USER.email, 'demo-password');
      } else if (authClient) {
        await authClient.login(DEMO_USER.email, 'demo-password');
      } else {
        await defaultAuthClient.login(DEMO_USER.email, 'demo-password');
      }
      onLoginSuccess?.();
    } catch (err) {
      if (err instanceof AuthError) {
        setLocalError(err.code);
      } else {
        setLocalError('invalid_credentials');
      }
    }
  };

  const handleBackToDomain = () => {
    setStep('domain');
    setLocalError(null);
    clearAuthError();
  };

  return (
    <div
      className={`krona-login-screen ${className}`.trim()}
      data-testid="login-screen-container"
      style={{
        position: 'relative',
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'var(--krona-bg-workspace, #F3F1EB)',
        padding: '24px',
        boxSizing: 'border-box',
        fontFamily:
          'var(--krona-font-sans, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif)',
      }}
    >
      {/* Top right language & theme controls */}
      <div
        className="krona-login-controls"
        style={{
          position: 'absolute',
          top: '20px',
          right: '24px',
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          zIndex: 10,
        }}
      >
        <div style={{ minWidth: '130px' }}>
          <Select
            id="login-theme-select"
            data-testid="login-theme-select"
            aria-label={t('common:app.theme.label')}
            value={preference}
            onChange={(e) => {
              setTheme(e.target.value as ThemePreference);
            }}
            options={themeOptions}
          />
        </div>

        <div style={{ minWidth: '110px' }}>
          <Select
            id="login-language-select"
            data-testid="login-language-select"
            aria-label={t('common:app.language.label')}
            value={currentLocale}
            onChange={(e) => {
              void changeLanguage(e.target.value as SupportedLocale);
            }}
            options={languageOptions}
          />
        </div>
      </div>

      {/* Main card */}
      <div style={{ width: '100%', maxWidth: '420px' }}>
        <Card className="krona-login-card">
          <div
            style={{
              padding: '36px 32px',
              display: 'flex',
              flexDirection: 'column',
              gap: '24px',
            }}
          >
            {/* Brand and titles */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                textAlign: 'center',
                gap: '12px',
              }}
            >
              <div
                className="krona-brand-logo-badge"
                style={{
                  width: '48px',
                  height: '48px',
                  borderRadius: '12px',
                  backgroundColor: 'rgba(183, 131, 53, 0.15)',
                  border: '1px solid var(--krona-gold, #B78335)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--krona-gold, #B78335)',
                }}
              >
                <svg
                  width="28"
                  height="28"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path d="M2 19h20v2H2v-2zM4 17l2-10 4 5 2-6 2 6 4-5 2 10H4z" />
                </svg>
              </div>

              <div>
                <h1
                  data-testid="login-title"
                  style={{
                    margin: '0 0 6px 0',
                    fontSize: '20px',
                    fontWeight: 700,
                    color: 'var(--krona-text-primary, #252824)',
                  }}
                >
                  {t('common:auth.title')}
                </h1>
                <p
                  data-testid="login-subtitle"
                  style={{
                    margin: 0,
                    fontSize: '13px',
                    color: 'var(--krona-text-muted, #8A8D86)',
                    lineHeight: 1.4,
                  }}
                >
                  {t('common:auth.subtitle')}
                </p>
              </div>
            </div>

            {/* Error alert */}
            {errorMessage && (
              <Alert
                severity="danger"
                data-testid="login-error-alert"
                dismissible
                onClose={() => {
                  setLocalError(null);
                  clearAuthError();
                }}
              >
                {errorMessage}
              </Alert>
            )}

            {/* Step 1: Organization Domain */}
            <div
              data-testid="login-domain-step"
              style={{
                display: step === 'domain' ? 'block' : 'none',
              }}
            >
              <form
                onSubmit={handleDomainSubmit}
                noValidate
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '16px',
                }}
              >
                <Input
                  id="login-domain"
                  name="domain"
                  type="text"
                  label={t('common:auth.domain')}
                  placeholder={t('common:auth.domainPlaceholder')}
                  value={domain}
                  onChange={(e) => {
                    setDomain(e.target.value);
                    if (localError) setLocalError(null);
                  }}
                  disabled={isLoading}
                  required
                  data-testid="login-domain-input"
                />

                <div style={{ marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <Button
                    type="submit"
                    variant="primary"
                    loading={isLoading}
                    disabled={isLoading}
                    data-testid="login-domain-submit-btn"
                    style={{ width: '100%' }}
                  >
                    {isLoading ? t('common:auth.loading') : t('common:auth.next')}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={isLoading}
                    onClick={handleDemoLogin}
                    data-testid="demo-login-btn"
                    style={{ width: '100%' }}
                  >
                    {t('common:auth.demoLogin')}
                  </Button>
                </div>
              </form>
            </div>

            {/* Step 2: Email & Password */}
            <div
              data-testid="login-credentials-step"
              style={{
                display: step === 'credentials' ? 'block' : 'none',
              }}
            >
              <form
                onSubmit={handleCredentialsSubmit}
                noValidate
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '16px',
                }}
              >
                {/* Organization badge */}
                <div
                  data-testid="login-tenant-badge"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '10px 14px',
                    backgroundColor: 'var(--krona-bg-surface-secondary, rgba(0, 0, 0, 0.04))',
                    border: '1px solid var(--krona-border, #E2E0D8)',
                    borderRadius: '8px',
                    fontSize: '13px',
                  }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    <span
                      style={{
                        fontSize: '11px',
                        textTransform: 'uppercase',
                        letterSpacing: '0.5px',
                        color: 'var(--krona-text-muted, #8A8D86)',
                      }}
                    >
                      {t('common:auth.organization')}
                    </span>
                    <span
                      data-testid="login-tenant-name"
                      style={{
                        fontWeight: 600,
                        color: 'var(--krona-text-primary, #252824)',
                      }}
                    >
                      {tenantName || domain}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleBackToDomain}
                    data-testid="login-change-tenant-btn"
                    aria-label={t('common:auth.changeOrganization')}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--krona-primary, #1B4D3E)',
                      cursor: 'pointer',
                      fontSize: '12px',
                      fontWeight: 600,
                      textDecoration: 'underline',
                      padding: '4px 8px',
                    }}
                  >
                    {t('common:auth.changeOrganization')}
                  </button>
                </div>

                <Input
                  id="login-email"
                  name="email"
                  type="email"
                  label={t('common:auth.email')}
                  placeholder={t('common:auth.emailPlaceholder')}
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (localError) setLocalError(null);
                  }}
                  disabled={isLoading}
                  required
                  data-testid="login-email-input"
                />

                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: '8px' }}>
                    <div style={{ flex: 1 }}>
                      <Input
                        id="login-password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        label={t('common:auth.password')}
                        placeholder={t('common:auth.passwordPlaceholder')}
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (localError) setLocalError(null);
                        }}
                        disabled={isLoading}
                        required
                        data-testid="login-password-input"
                      />
                    </div>
                    <button
                      type="button"
                      aria-label={
                        showPassword
                          ? t('common:auth.hidePassword')
                          : t('common:auth.showPassword')
                      }
                      title={
                        showPassword
                          ? t('common:auth.hidePassword')
                          : t('common:auth.showPassword')
                      }
                      onClick={() => setShowPassword((prev) => !prev)}
                      data-testid="login-password-toggle"
                      disabled={isLoading}
                      style={{
                        height: '38px',
                        minWidth: '40px',
                        padding: '0 10px',
                        marginBottom: '1px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                        backgroundColor: 'transparent',
                        border: '1px solid var(--krona-border, #E2E0D8)',
                        borderRadius: '8px',
                        color: 'var(--krona-text-secondary, #5C6059)',
                      }}
                    >
                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        {showPassword ? (
                          <>
                            <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
                            <line x1="1" y1="1" x2="23" y2="23" />
                          </>
                        ) : (
                          <>
                            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                            <circle cx="12" cy="12" r="3" />
                          </>
                        )}
                      </svg>
                    </button>
                  </div>
                </div>

                <div style={{ marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <Button
                    type="submit"
                    variant="primary"
                    loading={isLoading}
                    disabled={isLoading}
                    data-testid="login-submit-btn"
                    style={{ width: '100%' }}
                  >
                    {isLoading ? t('common:auth.loading') : t('common:auth.submit')}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={isLoading}
                    onClick={handleBackToDomain}
                    data-testid="login-change-domain-btn"
                    style={{ width: '100%' }}
                  >
                    {t('common:auth.changeOrganization')}
                  </Button>
                </div>
              </form>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
