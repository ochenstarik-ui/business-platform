import React from 'react';
import { useTranslation } from 'react-i18next';
import { NAV_ITEMS, type RouteId } from '../types/navigation.js';

export interface SidebarProps { activeRoute: RouteId; onNavigate: (route: RouteId) => void; className?: string; }

const ICON_PATHS: Partial<Record<RouteId, string>> = {
  dashboard: 'M3 11.5 12 4l9 7.5M5 10v10h14V10M9 20v-6h6v6',
  crm: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87',
  orders: 'M3 3h2l2.4 11.3a2 2 0 0 0 2 1.7h8.9a2 2 0 0 0 2-1.6L22 7H7M10 21h.01M19 21h.01',
  team: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  inventory: 'm3 7 9-4 9 4-9 4-9-4Zm0 0v10l9 4 9-4V7M12 11v10',
  documents: 'M6 2h8l4 4v16H6zM14 2v5h5M9 12h6M9 16h6',
  finance: 'M12 2v20M17 6.5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H7',
  tasks: 'M9 11l2 2 4-4M5 4h14v16H5z',
  marketing: 'm3 11 15-6v14L3 13zM18 9a3 3 0 0 1 0 6M6 14l2 7h4l-2-8',
  analytics: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  site: 'M3 4h18v16H3zM3 9h18M7 6h.01M10 6h.01',
  'ai-team': 'M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
  modules: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  'module-settings': 'M4 6h16M4 12h16M4 18h16M8 4v4M16 10v4M10 16v4',
  directories: 'M4 4h12a2 2 0 0 1 2 2v14H6a2 2 0 0 1-2-2zM4 18a2 2 0 0 1 2-2h12M8 8h6M8 12h6',
  fields: 'M3 5h18v4H3zM3 10h18v4H3zM3 15h18v4H3zM7 5v14',
  records: 'M3 4h18v16H3zM3 9h18M3 14h18M8 4v16M14 4v16',
  settings: 'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1-2.9 2.9-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21h-4v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1-2.9-2.9.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3v-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1 2.9-2.9.1.1a1.7 1.7 0 0 0 1.8.3 1.7 1.7 0 0 0 1-1.5V3h4v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1 2.9 2.9-.1.1a1.7 1.7 0 0 0-.3 1.8 1.7 1.7 0 0 0 1.5 1h.1v4h-.1a1.7 1.7 0 0 0-1.5 1Z',
};

function NavIcon({ id }: { id: RouteId }): React.JSX.Element {
  const source = id === 'contacts' || id === 'companies' ? 'crm' : id === 'settings/profile' ? 'settings' : id;
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICON_PATHS[source] ?? ICON_PATHS.dashboard} /></svg>;
}

export function Sidebar({ activeRoute, onNavigate, className = '' }: SidebarProps): React.JSX.Element {
  const { t } = useTranslation(['navigation', 'common']);
  return <aside className={`krona-admin-sidebar ${className}`.trim()}>
    <div className="krona-sidebar-brand krona-brand-logo-badge"><img className="krona-brand-logo krona-brand-logo--dark" src="/logo-dark.png" alt="KRONA"/><img className="krona-brand-logo krona-brand-logo--light" src="/logo-light.png" alt=""/><div className="krona-brand-copy"><strong style={{ color: 'var(--krona-gold)' }}>KRONA</strong><span>{t('common:app.subtitle')}</span></div></div>
    <nav aria-label="Main Navigation" className="krona-sidebar-nav"><ul>{NAV_ITEMS.map((item) => {
      const isActive = item.id === activeRoute || (item.id === 'crm' && ['contacts', 'companies'].includes(activeRoute)) || (item.id === 'settings' && activeRoute === 'settings/profile');
      return <li key={item.id}><a data-testid={`nav-item-${item.id}`} aria-current={isActive ? 'page' : undefined} href={item.path} style={isActive ? { borderLeft: '3px solid var(--krona-sidebar-active-indicator)' } : undefined} onClick={(event) => { event.preventDefault(); onNavigate(item.id); }}><NavIcon id={item.id}/><span>{t(item.labelKey)}</span></a></li>;
    })}</ul></nav>
    <div className="krona-sidebar-footer">
      <button className="krona-location-switch" type="button"><span className="krona-location-icon">⌂</span><span><strong>{t('common:app.locationName')}</strong><small>{t('common:dashboard.branch.gorsky')}</small></span><span>⌄</span></button>
      <div className="krona-promo"><span>{t('common:app.promo')}</span></div>
      <small className="krona-version">KRONA v1.0</small>
    </div>
  </aside>;
}
