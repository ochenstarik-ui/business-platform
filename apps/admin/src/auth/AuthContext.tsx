import React, { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { RouteId } from '../types/navigation.js';
import { AuthError, defaultAuthClient } from './auth-client.js';
import type {
  AuthClientInterface,
  AuthCredentials,
  AuthState,
  AuthStatus,
  AuthTokens,
  SessionUser,
} from './types.js';

export interface AuthContextValue extends AuthState {
  isAuthenticated: boolean;
  login(credentials: AuthCredentials): Promise<void>;
  login(email: string, password: string): Promise<void>;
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

  const tokensRef = useRef<AuthTokens | null>(tokens);
  tokensRef.current = tokens;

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
      setTokens(null);
      tokensRef.current = null;
      setStatus('unauthenticated');
      return null;
    }

    setStatus((prev) => (prev === 'authenticated' ? 'refreshing' : prev));

    const refreshPromise = (async () => {
      try {
        const newTokens = await authClient.refresh(currentTokens.refreshToken);
        setTokens(newTokens);
        tokensRef.current = newTokens;
        setStatus('authenticated');
        setError(null);
        return newTokens;
      } catch (err) {
        clearTimer();
        setUser(null);
        setTokens(null);
        tokensRef.current = null;
        setStatus('unauthenticated');
        setError('expired');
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
    async (emailOrCredentials: string | AuthCredentials, maybePassword?: string): Promise<void> => {
      setStatus('authenticating');
      setError(null);

      try {
        const result =
          typeof emailOrCredentials === 'string'
            ? await authClient.login(emailOrCredentials, maybePassword ?? '')
            : await authClient.login(emailOrCredentials);

        setUser(result.user);
        setTokens(result.tokens);
        tokensRef.current = result.tokens;
        setStatus('authenticated');
        setError(null);
        scheduleRefresh(result.tokens.accessExpiresAt);
      } catch (err) {
        setUser(null);
        setTokens(null);
        tokensRef.current = null;
        setStatus('unauthenticated');
        const errCode = err instanceof AuthError ? err.code : 'invalid_credentials';
        setError(errCode);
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
    setTokens(null);
    tokensRef.current = null;
    setStatus('unauthenticated');
    setError(null);
  }, [authClient, clearTimer]);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const isAuthenticated = (status === 'authenticated' || status === 'refreshing') && user !== null;

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      tokens,
      status,
      isAuthenticated,
      error,
      intendedRoute,
      setIntendedRoute,
      login,
      logout,
      refresh,
      clearError,
    }),
    [
      user,
      tokens,
      status,
      isAuthenticated,
      error,
      intendedRoute,
      login,
      logout,
      refresh,
      clearError,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
