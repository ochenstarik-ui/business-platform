import React from 'react';
import { useTranslation } from 'react-i18next';
import { NAV_ITEMS, type RouteId } from '../types/navigation.js';

export interface SidebarProps {
  activeRoute: RouteId;
  onNavigate: (route: RouteId) => void;
  className?: string;
}

function renderNavIcon(id: RouteId): React.JSX.Element {
  switch (id) {
    case 'dashboard':
      return (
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
          <rect x="3" y="3" width="7" height="9" rx="1" />
          <rect x="14" y="3" width="7" height="5" rx="1" />
          <rect x="14" y="12" width="7" height="9" rx="1" />
          <rect x="3" y="16" width="7" height="5" rx="1" />
        </svg>
      );
    case 'crm':
      return (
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
          <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case 'orders':
      return (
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
          <circle cx="9" cy="21" r="1" />
          <circle cx="20" cy="21" r="1" />
          <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
        </svg>
      );
    case 'inventory':
      return (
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
          <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
          <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
          <line x1="12" y1="22.08" x2="12" y2="12" />
        </svg>
      );
    case 'finance':
      return (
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
          <line x1="12" y1="1" x2="12" y2="23" />
          <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
        </svg>
      );
    case 'settings':
      return (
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
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      );
    case 'contacts':
    case 'companies':
      return renderNavIcon('crm');
    case 'settings/profile':
      return renderNavIcon('settings');
    default:
      return renderNavIcon('dashboard');
  }
}

export function Sidebar({
  activeRoute,
  onNavigate,
  className = '',
}: SidebarProps): React.JSX.Element {
  const { t } = useTranslation(['navigation', 'common']);

  return (
    <aside
      className={`krona-admin-sidebar ${className}`.trim()}
      style={{
        width: '260px',
        minWidth: '260px',
        height: '100vh',
        backgroundColor: 'var(--krona-sidebar-background, var(--krona-sidebar, #252722))',
        borderRight: '1px solid var(--krona-sidebar-border, #3A3D35)',
        display: 'flex',
        flexDirection: 'column',
        userSelect: 'none',
      }}
    >
      <div
        className="krona-sidebar-brand"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          padding: '20px 24px',
          borderBottom: '1px solid var(--krona-sidebar-border, #3A3D35)',
        }}
      >
        <div
          className="krona-brand-logo-badge"
          style={{
            width: '36px',
            height: '36px',
            borderRadius: '8px',
            backgroundColor: 'rgba(183, 131, 53, 0.15)',
            border: '1px solid var(--krona-gold, #B78335)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--krona-gold, #B78335)',
            flexShrink: 0,
          }}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M2 19h20v2H2v-2zM4 17l2-10 4 5 2-6 2 6 4-5 2 10H4z" />
          </svg>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <span
            style={{
              fontSize: '18px',
              fontWeight: 700,
              letterSpacing: '0.04em',
              color: 'var(--krona-sidebar-text-active, #F5F0E5)',
            }}
          >
            {t('common:app.title')}
          </span>
          <span
            style={{
              fontSize: '11px',
              letterSpacing: '0.05em',
              textTransform: 'uppercase',
              color: 'var(--krona-sidebar-text-muted, #858980)',
            }}
          >
            {t('common:app.subtitle')}
          </span>
        </div>
      </div>

      <nav
        aria-label="Main Navigation"
        style={{
          flex: 1,
          padding: '16px 12px',
          overflowY: 'auto',
        }}
      >
        <ul
          style={{
            listStyle: 'none',
            margin: 0,
            padding: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          {NAV_ITEMS.map((item) => {
            const isActive =
              item.id === activeRoute ||
              (item.id === 'crm' && (activeRoute === 'contacts' || activeRoute === 'companies')) ||
              (item.id === 'settings' && activeRoute === 'settings/profile');
            return (
              <li key={item.id}>
                <a
                  data-testid={`nav-item-${item.id}`}
                  aria-current={isActive ? 'page' : undefined}
                  href={item.path}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate(item.id);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    padding: '10px 14px',
                    borderRadius: '6px',
                    textDecoration: 'none',
                    fontSize: '14px',
                    fontWeight: isActive ? 600 : 500,
                    color: isActive
                      ? 'var(--krona-sidebar-text-active, #F5F0E5)'
                      : 'var(--krona-sidebar-text, #D8D8D0)',
                    backgroundColor: isActive
                      ? 'var(--krona-sidebar-active, #34382F)'
                      : 'transparent',
                    borderLeft: isActive
                      ? '3px solid var(--krona-sidebar-active-indicator, var(--krona-gold, #B78335))'
                      : '3px solid transparent',
                    transition: 'all 0.15s ease-in-out',
                    cursor: 'pointer',
                  }}
                >
                  <span
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: isActive
                        ? 'var(--krona-sidebar-icon-active, var(--krona-gold, #B78335))'
                        : 'var(--krona-sidebar-icon, var(--krona-sidebar-text-muted, #858980))',
                    }}
                  >
                    {renderNavIcon(item.id)}
                  </span>
                  <span>{t(item.labelKey)}</span>
                </a>
              </li>
            );
          })}
        </ul>
      </nav>
    </aside>
  );
}
