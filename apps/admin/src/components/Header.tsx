import React from 'react';
import { useTranslation } from 'react-i18next';
import { useTheme, type ThemePreference } from '@krona/config';
import {
  changeLanguage,
  getCurrentLocale,
  localizeRole,
  type SupportedLocale,
} from '@krona/config/i18n';
import { Avatar, Button, Select, type SelectOption } from '@krona/ui';

import { useAuthSafe } from '../auth/index.js';
import type { RouteId } from '../types/navigation.js';

export interface HeaderProps {
  activeRoute: RouteId;
  className?: string;
}

export function Header({ activeRoute, className = '' }: HeaderProps): React.JSX.Element {
  const { t } = useTranslation(['navigation', 'common']);
  const { preference, setTheme } = useTheme();
  const currentLocale = getCurrentLocale();
  const auth = useAuthSafe();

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

  const userName = auth?.user?.name || t('common:app.user.name');
  const userRole = auth?.user?.role ? localizeRole(auth.user.role) : t('common:app.user.role');

  return (
    <header
      className={`krona-admin-header ${className}`.trim()}
      style={{
        height: '64px',
        minHeight: '64px',
        backgroundColor: 'var(--krona-surface, #F8F6F0)',
        borderBottom: '1px solid var(--krona-border, #D8D5CB)',
        padding: '0 24px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        boxSizing: 'border-box',
      }}
    >
      <div
        className="krona-header-left"
        style={{ display: 'flex', alignItems: 'center', gap: '16px' }}
      >
        <h1
          data-testid="header-active-route-title"
          style={{
            margin: 0,
            fontSize: '18px',
            fontWeight: 600,
            color: 'var(--krona-text-primary, #252824)',
          }}
        >
          {t(`navigation:${activeRoute}`)}
        </h1>
      </div>

      <div
        className="krona-header-right"
        style={{ display: 'flex', alignItems: 'center', gap: '16px' }}
      >
        <div style={{ minWidth: '130px' }}>
          <Select
            id="theme-select"
            data-testid="theme-select"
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
            id="language-select"
            data-testid="language-select"
            aria-label={t('common:app.language.label')}
            value={currentLocale}
            onChange={(e) => {
              void changeLanguage(e.target.value as SupportedLocale);
            }}
            options={languageOptions}
          />
        </div>

        <div
          className="krona-header-divider"
          style={{
            width: '1px',
            height: '24px',
            backgroundColor: 'var(--krona-divider, #DEDBD2)',
          }}
        />

        <div
          className="krona-header-user-profile"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          <Avatar name={userName} size="md" />
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              lineHeight: 1.2,
            }}
          >
            <span
              style={{
                fontSize: '13px',
                fontWeight: 600,
                color: 'var(--krona-text-primary, #252824)',
              }}
            >
              {userName}
            </span>
            <span
              style={{
                fontSize: '11px',
                color: 'var(--krona-text-muted, #8A8D86)',
              }}
            >
              {userRole}
            </span>
          </div>
        </div>

        <Button
          variant="tertiary"
          size="sm"
          data-testid="header-logout-btn"
          onClick={() => {
            if (auth?.logout) {
              void auth.logout();
            }
          }}
        >
          {t('common:auth.logout')}
        </Button>
      </div>
    </header>
  );
}
