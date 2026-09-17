import React, { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { RouteId } from '../types/navigation.js';
import { AuthError, defaultAuthClient } from './auth-client.js';
import type {
  AuthClientInterface,
  AuthCredentials,
  AuthState,
  AuthStatus,
  AuthTokens,
  DomainLookupResult,
  SessionUser,
} from './types.js';

export const LAST_DOMAIN_KEY = 'krona_last_domain';

export interface AuthContextValue extends AuthState {
  isAuthenticated: boolean;
  lookupDomain: (domain: string) => Promise<DomainLookupResult>;
  login(): Promise<void>;
  login(credentials: AuthCredentials): Promise<void>;
  login(email: string, password: string): Promise<void>;
  login(domain: string, email: string, password: string): Promise<void>;
  login(
    domainOrEmailOrCredentials?: string | AuthCredentials,
    emailOrPassword?: string,
    password?: string,
  ): Promise<void>;
  logout(): Promise<void>;
  refresh(): Promise<AuthTokens | null>;
  intendedRoute: RouteId | null;
  setIntendedRoute: (route: RouteId | null) => void;
  clearError: () => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export interface AuthProviderProps {
  children: React.ReactNode;
  authClient?: AuthClientInterface | undefined;
  initialUser?: SessionUser | null | undefined;
  initialTokens?: AuthTokens | null | undefined;
  initialStatus?: AuthStatus | undefined;
  initialRoute?: RouteId | null | undefined;
}

export function AuthProvider({
  children,
  authClient = defaultAuthClient,
  initialUser = null,
  initialTokens = null,
  initialStatus,
  initialRoute = null,
}: AuthProviderProps): React.JSX.Element {
  const [user, setUser] = useState<SessionUser | null>(initialUser);
  const [tokens, setTokens] = useState<AuthTokens | null>(initialTokens);
  const [status, setStatus] = useState<AuthStatus>(
    initialStatus ?? (initialTokens ? 'authenticated' : 'unauthenticated'),
  );
  const [error, setError] = useState<string | null>(null);
  const [intendedRoute, setIntendedRoute] = useState<RouteId | null>(initialRoute);

  const userRef = useRef<SessionUser | null>(user);
  userRef.current = user;
  const tokensRef = useRef<AuthTokens | null>(tokens);
  tokensRef.current = tokens;
  const statusRef = useRef<AuthStatus>(status);
  statusRef.current = status;
  const errorRef = useRef<string | null>(error);
  errorRef.current = error;

  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshPromiseRef = useRef<Promise<AuthTokens | null> | null>(null);

  const clearTimer = useCallback(() => {
    if (refreshTimerRef.current !== null) {
      clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }
  }, []);

  const refresh = useCallback(async (): Promise<AuthTokens | null> => {
    // Concurrency guard: return ongoing refresh if one is already active
    if (refreshPromiseRef.current) {
      return refreshPromiseRef.current;
    }

    const currentTokens = tokensRef.current;
    if (!currentTokens?.refreshToken) {
      setUser(null);
      userRef.current = null;
      setTokens(null);
      tokensRef.current = null;
      setStatus('unauthenticated');
      statusRef.current = 'unauthenticated';
      return null;
    }

    setStatus((prev) => (prev === 'authenticated' ? 'refreshing' : prev));
    statusRef.current = statusRef.current === 'authenticated' ? 'refreshing' : statusRef.current;

    const refreshPromise = (async () => {
      try {
        const newTokens = await authClient.refresh(currentTokens.refreshToken);
        setTokens(newTokens);
        tokensRef.current = newTokens;
        setStatus('authenticated');
        statusRef.current = 'authenticated';
        setError(null);
        errorRef.current = null;
        return newTokens;
      } catch (err) {
        clearTimer();
        setUser(null);
        userRef.current = null;
        setTokens(null);
        tokensRef.current = null;
        setStatus('unauthenticated');
        statusRef.current = 'unauthenticated';
        let errCode = 'expired';
        if (err instanceof AuthError) {
          if (err.code === 'session_compromised') {
            errCode = 'compromised';
          } else if (err.code === 'too_many_requests') {
            errCode = 'too_many_requests';
          } else if (err.code === 'invalid_session') {
            errCode = 'expired';
          } else {
            errCode = err.code;
          }
        }
        setError(errCode);
        errorRef.current = errCode;
        throw err;
      } finally {
        refreshPromiseRef.current = null;
      }
    })();

    refreshPromiseRef.current = refreshPromise;
    return refreshPromise;
  }, [authClient, clearTimer]);

  const scheduleRefresh = useCallback(
    (accessExpiresAt: number) => {
      clearTimer();

      const now = Date.now();
      const timeRemaining = accessExpiresAt - now;

      if (timeRemaining <= 0) {
        void refresh();
        return;
      }

      let delay: number;
      if (timeRemaining > 120_000) {
        delay = timeRemaining - 60_000;
      } else if (timeRemaining > 10_000) {
        delay = timeRemaining - 10_000;
      } else {
        delay = Math.max(50, Math.floor(timeRemaining / 2));
      }

      refreshTimerRef.current = setTimeout(() => {
        void refresh().catch(() => {
          // Token refresh failure sets unauthenticated state
        });
      }, delay);
    },
    [clearTimer, refresh],
  );

  // Set up proactive refresh when tokens change
  useEffect(() => {
    if (tokens?.accessExpiresAt && status === 'authenticated') {
      scheduleRefresh(tokens.accessExpiresAt);
    }
    return () => {
      clearTimer();
    };
  }, [tokens?.accessExpiresAt, status, scheduleRefresh, clearTimer]);

  const login = useCallback(
    async (
      domainOrEmailOrCredentials?: string | AuthCredentials,
      maybeEmailOrPassword?: string,
      maybePassword?: string,
    ): Promise<void> => {
      setStatus('authenticating');
      statusRef.current = 'authenticating';
      setError(null);
      errorRef.current = null;

      try {
        let result: { user: SessionUser; tokens: AuthTokens };
        if (typeof domainOrEmailOrCredentials === 'string' && maybePassword !== undefined) {
          result = await authClient.login(
            domainOrEmailOrCredentials,
            maybeEmailOrPassword ?? '',
            maybePassword,
          );
        } else if (typeof domainOrEmailOrCredentials === 'string') {
          result = await authClient.login(domainOrEmailOrCredentials, maybeEmailOrPassword ?? '');
        } else if (domainOrEmailOrCredentials) {
          result = await authClient.login(domainOrEmailOrCredentials);
        } else {
          result = await authClient.login();
        }

        setUser(result.user);
        userRef.current = result.user;
        setTokens(result.tokens);
        tokensRef.current = result.tokens;
        setStatus('authenticated');
        statusRef.current = 'authenticated';
        setError(null);
        errorRef.current = null;

        const effectiveDomain =
          typeof domainOrEmailOrCredentials === 'string' && maybePassword !== undefined
            ? domainOrEmailOrCredentials.trim()
            : typeof domainOrEmailOrCredentials === 'object' && domainOrEmailOrCredentials !== null
              ? domainOrEmailOrCredentials.domain?.trim()
              : undefined;

        if (effectiveDomain) {
          try {
            if (typeof window !== 'undefined' && window.localStorage) {
              window.localStorage.setItem(LAST_DOMAIN_KEY, effectiveDomain);
            }
          } catch {
            // Ignore storage error
          }
        }

        scheduleRefresh(result.tokens.accessExpiresAt);
      } catch (err) {
        setUser(null);
        userRef.current = null;
        setTokens(null);
        tokensRef.current = null;
        setStatus('unauthenticated');
        statusRef.current = 'unauthenticated';
        let errCode = 'invalid_credentials';
        if (err instanceof AuthError) {
          if (err.code === 'session_compromised') {
            errCode = 'compromised';
          } else if (err.code === 'too_many_requests') {
            errCode = 'too_many_requests';
          } else if (err.code === 'tenant_not_found') {
            errCode = 'tenant_not_found';
          } else if (err.code === 'mfa_required') {
            errCode = 'mfa_required';
          } else if (err.code === 'server_error') {
            errCode = 'server_error';
          } else if (err.code === 'network_error') {
            errCode = 'network_error';
          } else {
            errCode = err.code;
          }
        }
        setError(errCode);
        errorRef.current = errCode;
        throw err;
      }
    },
    [authClient, scheduleRefresh],
  );

  const logout = useCallback(async (): Promise<void> => {
    clearTimer();
    refreshPromiseRef.current = null;

    const currentTokens = tokensRef.current;
    if (currentTokens?.accessToken) {
      try {
        await authClient.logout(currentTokens.accessToken);
      } catch {
        // Network errors during logout do not block local cleanup
      }
    }

    setUser(null);
    userRef.current = null;
    setTokens(null);
    tokensRef.current = null;
    setStatus('unauthenticated');
    statusRef.current = 'unauthenticated';
    setError(null);
    errorRef.current = null;
  }, [authClient, clearTimer]);

  const clearError = useCallback(() => {
    setError(null);
    errorRef.current = null;
  }, []);

  const lookupDomain = useCallback(
    async (domain: string): Promise<DomainLookupResult> => {
      if (typeof authClient.lookupDomain === 'function') {
        return await authClient.lookupDomain(domain);
      }
      return await defaultAuthClient.lookupDomain(domain);
    },
    [authClient],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      get user() {
        return userRef.current;
      },
      get tokens() {
        return tokensRef.current;
      },
      get status() {
        return statusRef.current;
      },
      get isAuthenticated() {
        return (
          (statusRef.current === 'authenticated' || statusRef.current === 'refreshing') &&
          userRef.current !== null
        );
      },
      get error() {
        return errorRef.current;
      },
      intendedRoute,
      setIntendedRoute,
      lookupDomain,
      login,
      logout,
      refresh,
      clearError,
    }),
    [
      user,
      tokens,
      status,
      error,
      intendedRoute,
      lookupDomain,
      login,
      logout,
      refresh,
      clearError,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
