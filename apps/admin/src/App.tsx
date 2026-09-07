import React, { useEffect, useState } from 'react';
import { ThemeProvider } from '@krona/config';
import { I18nextProvider, i18n } from '@krona/config/i18n';
import { NotificationProvider } from '@krona/ui';

import {
  AuthProvider,
  useAuth,
  type AuthClientInterface,
  type AuthStatus,
  type AuthTokens,
  type SessionUser,
} from './auth/index.js';
import { Header } from './components/Header.js';
import { LoginScreen } from './components/LoginScreen.js';
import { RouteView } from './components/RouteView.js';
import { Sidebar } from './components/Sidebar.js';
import { getDemoTokens, getDemoUser, isDemoMode, setDemoMode } from './demo/index.js';
import { DEFAULT_ROUTE, parseRouteFromHash, type RouteId } from './types/navigation.js';

export interface AppLayoutProps {
  initialRoute?: RouteId | undefined;
  activeRoute?: RouteId | undefined;
  onNavigate?: ((route: RouteId) => void) | undefined;
  crmService?: import('@krona/contracts').CRMService | import('./crm/contacts-api-client.js').ContactsApiClient | undefined;
  companiesService?: import('./crm/companies-api-client.js').CompaniesApiClient | undefined;
  settingsClient?: import('./settings/index.js').SettingsClientInterface | undefined;
  dashboardService?: import('./dashboard/index.js').DashboardServiceInterface | undefined;
}

export function AppLayout({
  initialRoute,
  activeRoute: controlledRoute,
  onNavigate: controlledOnNavigate,
  crmService,
  companiesService,
  settingsClient,
  dashboardService,
}: AppLayoutProps): React.JSX.Element {
  const [internalRoute, setInternalRoute] = useState<RouteId>(() => {
    if (initialRoute) return initialRoute;
    if (typeof window !== 'undefined') {
      return parseRouteFromHash(window.location.hash);
    }
    return DEFAULT_ROUTE;
  });

  const activeRoute = controlledRoute ?? internalRoute;

  useEffect(() => {
    if (typeof window === 'undefined' || controlledRoute !== undefined) return undefined;

    const handleHashChange = () => {
      const route = parseRouteFromHash(window.location.hash);
      setInternalRoute(route);
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => {
      window.removeEventListener('hashchange', handleHashChange);
    };
  }, [controlledRoute]);

  const handleNavigate = (route: RouteId) => {
    if (controlledOnNavigate) {
      controlledOnNavigate(route);
    } else {
      setInternalRoute(route);
    }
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
          <RouteView
            activeRoute={activeRoute}
            onNavigate={handleNavigate}
            crmService={crmService}
            companiesService={companiesService}
            settingsClient={settingsClient}
            dashboardService={dashboardService}
          />
        </main>
      </div>
    </div>
  );
}

export interface AppContentProps {
  initialRoute?: RouteId | undefined;
  crmService?: import('@krona/contracts').CRMService | import('./crm/contacts-api-client.js').ContactsApiClient | undefined;
  companiesService?: import('./crm/companies-api-client.js').CompaniesApiClient | undefined;
  settingsClient?: import('./settings/index.js').SettingsClientInterface | undefined;
  dashboardService?: import('./dashboard/index.js').DashboardServiceInterface | undefined;
  demo?: boolean | undefined;
}

export function AppContent({
  initialRoute,
  crmService,
  companiesService,
  settingsClient,
  dashboardService,
  demo,
}: AppContentProps): React.JSX.Element {
  const { isAuthenticated, intendedRoute, setIntendedRoute, logout } = useAuth();

  const [currentRoute, setCurrentRoute] = useState<RouteId>(() => {
    if (initialRoute) return initialRoute;
    if (typeof window !== 'undefined') {
      return parseRouteFromHash(window.location.hash);
    }
    return DEFAULT_ROUTE;
  });

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const handleHashChange = () => {
      const hash = window.location.hash;
      if (hash.startsWith('#/logout') || hash === '#logout') {
        void logout();
        return;
      }
      const parsed = parseRouteFromHash(hash);
      if (!isAuthenticated) {
        setIntendedRoute(parsed);
      } else {
        setCurrentRoute(parsed);
      }
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => {
      window.removeEventListener('hashchange', handleHashChange);
    };
  }, [isAuthenticated, setIntendedRoute, logout]);

  // Route guard: preserve requested route in AuthProvider via effect instead of during render
  useEffect(() => {
    if (!isAuthenticated && !intendedRoute) {
      const requested =
        typeof window !== 'undefined'
          ? parseRouteFromHash(window.location.hash)
          : (initialRoute ?? DEFAULT_ROUTE);

      if (requested) {
        setIntendedRoute(requested);
      }
    }
  }, [isAuthenticated, intendedRoute, initialRoute, setIntendedRoute]);

  // Route guard: if not authenticated, render LoginScreen and preserve intended route
  if (!isAuthenticated) {
    const requested =
      typeof window !== 'undefined'
        ? parseRouteFromHash(window.location.hash)
        : (initialRoute ?? DEFAULT_ROUTE);

    const handleLoginSuccess = () => {
      const target = intendedRoute ?? requested ?? DEFAULT_ROUTE;
      setCurrentRoute(target);
      if (typeof window !== 'undefined') {
        window.location.hash = `#/${target}`;
      }
      setIntendedRoute(null);
    };

    return <LoginScreen demo={demo} onLoginSuccess={handleLoginSuccess} />;
  }

  return (
    <AppLayout
      activeRoute={currentRoute}
      onNavigate={(nextRoute) => {
        setCurrentRoute(nextRoute);
        if (typeof window !== 'undefined') {
          window.location.hash = `#/${nextRoute}`;
        }
      }}
      crmService={crmService}
      companiesService={companiesService}
      settingsClient={settingsClient}
      dashboardService={dashboardService}
    />
  );
}

export interface AppProps {
  initialRoute?: RouteId | undefined;
  authClient?: AuthClientInterface | undefined;
  initialUser?: SessionUser | null | undefined;
  initialTokens?: AuthTokens | null | undefined;
  initialStatus?: AuthStatus | undefined;
  initialAuthenticated?: boolean | undefined;
  crmService?: import('@krona/contracts').CRMService | import('./crm/contacts-api-client.js').ContactsApiClient | undefined;
  companiesService?: import('./crm/companies-api-client.js').CompaniesApiClient | undefined;
  settingsClient?: import('./settings/index.js').SettingsClientInterface | undefined;
  dashboardService?: import('./dashboard/index.js').DashboardServiceInterface | undefined;
  demo?: boolean | undefined;
}

export function App({
  initialRoute,
  authClient,
  initialUser,
  initialTokens,
  initialStatus,
  initialAuthenticated,
  crmService,
  companiesService,
  settingsClient,
  dashboardService,
  demo,
}: AppProps = {}): React.JSX.Element {
  if (demo !== undefined) {
    setDemoMode(demo);
  }
  useEffect(() => {
    if (demo !== undefined) {
      setDemoMode(demo);
    }
  }, [demo]);

  const isDemo = demo !== undefined ? demo : isDemoMode();

  const resolvedInitialTokens =
    initialTokens ??
    (initialAuthenticated
      ? (isDemo
          ? getDemoTokens()
          : {
              accessToken: 'mock-initial-token',
              refreshToken: 'mock-initial-refresh',
              accessExpiresAt: Date.now() + 15 * 60 * 1000,
              refreshExpiresAt: Date.now() + 30 * 24 * 60 * 60 * 1000,
            })
      : null);

  const resolvedInitialUser =
    initialUser ??
    (initialAuthenticated
      ? (isDemo
          ? getDemoUser()
          : {
              id: '01J00000000000000000000001',
              email: 'admin@krona.local',
              name: 'Alexander Smirnov',
              role: 'admin',
              tenantId: '01J00000000000000000000000',
              permissions: ['*'],
            })
      : null);

  return (
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <NotificationProvider>
          <AuthProvider
            authClient={authClient}
            initialTokens={resolvedInitialTokens}
            initialUser={resolvedInitialUser}
            initialStatus={initialStatus}
            initialRoute={initialRoute}
          >
            <AppContent
              initialRoute={initialRoute}
              crmService={crmService}
              companiesService={companiesService}
              settingsClient={settingsClient}
              dashboardService={dashboardService}
              demo={demo}
            />
          </AuthProvider>
        </NotificationProvider>
      </ThemeProvider>
    </I18nextProvider>
  );
}
