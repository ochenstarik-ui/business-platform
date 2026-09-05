import React, { useEffect, useState } from 'react';
import { ThemeProvider } from '@krona/config';
import { I18nextProvider, i18n } from '@krona/config/i18n';
import '@krona/ui/styles.css';

import { Header } from './components/Header.js';
import { RouteView } from './components/RouteView.js';
import { Sidebar } from './components/Sidebar.js';
import { DEFAULT_ROUTE, parseRouteFromHash, type RouteId } from './types/navigation.js';

export interface AppLayoutProps {
  initialRoute?: RouteId;
}

export function AppLayout({ initialRoute }: AppLayoutProps): React.JSX.Element {
  const [activeRoute, setActiveRoute] = useState<RouteId>(() => {
    if (initialRoute) return initialRoute;
    if (typeof window !== 'undefined') {
      return parseRouteFromHash(window.location.hash);
    }
    return DEFAULT_ROUTE;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const handleHashChange = () => {
      const route = parseRouteFromHash(window.location.hash);
      setActiveRoute(route);
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => {
      window.removeEventListener('hashchange', handleHashChange);
    };
  }, []);

  const handleNavigate = (route: RouteId) => {
    setActiveRoute(route);
    if (typeof window !== 'undefined') {
      window.location.hash = `#/${route}`;
    }
  };

  return (
    <div
      className="krona-admin-shell"
      style={{
        display: 'flex',
        minHeight: '100vh',
        backgroundColor: 'var(--krona-bg-workspace, #F3F1EB)',
        color: 'var(--krona-text-primary, #252824)',
        fontFamily:
          'var(--krona-font-sans, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif)',
      }}
    >
      <Sidebar activeRoute={activeRoute} onNavigate={handleNavigate} />
      <div
        style={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          minWidth: 0,
          height: '100vh',
          overflow: 'hidden',
        }}
      >
        <Header activeRoute={activeRoute} />
        <main
          style={{
            flex: 1,
            overflowY: 'auto',
            backgroundColor: 'var(--krona-bg-workspace, #F3F1EB)',
          }}
        >
          <RouteView activeRoute={activeRoute} onNavigate={handleNavigate} />
        </main>
      </div>
    </div>
  );
}

export function App(): React.JSX.Element {
  return (
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <AppLayout />
      </ThemeProvider>
    </I18nextProvider>
  );
}
