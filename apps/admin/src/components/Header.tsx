import React from 'react';
import { useTranslation } from 'react-i18next';
import { useTheme, type ThemePreference } from '@krona/config';
import { changeLanguage, getCurrentLocale, localizeRole, type SupportedLocale } from '@krona/config/i18n';
import { Avatar, Select, type SelectOption } from '@krona/ui';
import { useAuthSafe } from '../auth/index.js';
import type { RouteId } from '../types/navigation.js';

export interface HeaderProps { activeRoute: RouteId; className?: string; }

export function Header({ activeRoute, className = '' }: HeaderProps): React.JSX.Element {
  const { t } = useTranslation(['navigation', 'common']);
  const { preference, setTheme } = useTheme();
  const auth = useAuthSafe();
  const userName = auth?.user?.name || t('common:app.user.name');
  const userRole = auth?.user?.role ? localizeRole(auth.user.role) : t('common:app.user.role');
  const themeOptions: SelectOption[] = [{ value: 'light', label: t('common:app.theme.light') }, { value: 'soft-light', label: t('common:app.theme.softLight') }, { value: 'dark', label: t('common:app.theme.dark') }, { value: 'system', label: t('common:app.theme.system') }];
  const languageOptions: SelectOption[] = [{ value: 'ru', label: 'RU' }, { value: 'en', label: 'EN' }];
  return <header className={`krona-admin-header ${className}`.trim()}>
    <h1 className="krona-visually-hidden" data-testid="header-active-route-title">{t(`navigation:${activeRoute}`)}</h1>
    <label className="krona-global-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg><input aria-label={t('common:app.search')} placeholder={t('common:app.search')}/><kbd>⌘ K</kbd></label>
    <div className="krona-header-actions">
      <div className="krona-compact-select"><Select id="theme-select" data-testid="theme-select" aria-label={t('common:app.theme.label')} value={preference} onChange={(event) => setTheme(event.target.value as ThemePreference)} options={themeOptions}/></div>
      <div className="krona-language-select"><Select id="language-select" data-testid="language-select" aria-label={t('common:app.language.label')} value={getCurrentLocale()} onChange={(event) => void changeLanguage(event.target.value as SupportedLocale)} options={languageOptions}/></div>
      <button className="krona-notification-button" type="button" aria-label={t('common:app.notifications')}><svg viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg><span>3</span></button>
      <div className="krona-header-user-profile"><Avatar name={userName} size="md"/><span><strong>{userName}</strong><small>{userRole}</small></span><button type="button" data-testid="header-logout-btn" aria-label={t('common:auth.logout')} onClick={() => void auth?.logout?.()}>⌄</button></div>
    </div>
  </header>;
}
