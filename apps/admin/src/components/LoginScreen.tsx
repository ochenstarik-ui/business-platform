import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useTheme, type ThemePreference } from '@krona/config';
import { changeLanguage, getCurrentLocale, type SupportedLocale } from '@krona/config/i18n';
import { Alert, Button, Card, Input, Select, type SelectOption } from '@krona/ui';

import { AuthError } from '../auth/auth-client.js';
import { useAuth } from '../auth/useAuth.js';
import { DEMO_USER, isDemoMode, setDemoMode } from '../demo/index.js';

export interface LoginScreenProps {
  onLoginSuccess?: () => void;
  className?: string;
  demo?: boolean | undefined;
}

export function LoginScreen({
  onLoginSuccess,
  className = '',
  demo,
}: LoginScreenProps): React.JSX.Element {
  if (demo !== undefined) {
    setDemoMode(demo);
  }
  useEffect(() => {
    if (demo !== undefined) {
      setDemoMode(demo);
    }
  }, [demo]);
  const { t } = useTranslation(['common']);
  const { preference, setTheme } = useTheme();
  const currentLocale = getCurrentLocale();
  const { login, status, error: authError, clearError } = useAuth();

  const [email, setEmail] = useState(() => (demo || isDemoMode() ? DEMO_USER.email : ''));
  const [password, setPassword] = useState(() => (demo || isDemoMode() ? 'demo-password' : ''));
  const [localError, setLocalError] = useState<string | null>(null);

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
    const activeErr = localError ?? authError;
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
    if (activeErr === 'invalid' || activeErr === 'invalid_credentials') {
      return t('common:auth.errors.invalid');
    }
    if (activeErr === 'expired' || activeErr === 'invalid_session') {
      return t('common:auth.errors.expired');
    }
    if (activeErr === 'network' || activeErr === 'network_error') {
      return t('common:auth.errors.network');
    }

    return t('common:auth.errors.invalid');
  };

  const errorMessage = resolveErrorMessage();
  const isLoading = status === 'authenticating';

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    clearError();
    setLocalError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setLocalError('required_fields');
      return;
    }

    try {
      await login(trimmedEmail, password);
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
    clearError();
    try {
      await login(DEMO_USER.email, 'demo-password');
      onLoginSuccess?.();
    } catch (err) {
      if (err instanceof AuthError) {
        setLocalError(err.code);
      } else {
        setLocalError('invalid_credentials');
      }
    }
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
                  clearError();
                }}
              >
                {errorMessage}
              </Alert>
            )}

            {/* Login form */}
            <form
              onSubmit={handleSubmit}
              noValidate
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '16px',
              }}
            >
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

              <Input
                id="login-password"
                name="password"
                type="password"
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
                  onClick={handleDemoLogin}
                  data-testid="demo-login-btn"
                  style={{ width: '100%' }}
                >
                  {t('common:auth.demoLogin')}
                </Button>
              </div>
            </form>
          </div>
        </Card>
      </div>
    </div>
  );
}
