import React, { createContext, useEffect, useMemo, useState } from 'react';
import type { KronaThemeTokens, ResolvedTheme, ThemePreference } from './types.js';
import { themes } from './themes.js';
import { themeToCssVariables } from './tokens.js';

export interface ThemeContextValue {
  preference: ThemePreference;
  theme: ResolvedTheme;
  resolvedTheme: ResolvedTheme;
  tokens: KronaThemeTokens;
  setTheme: (preference: ThemePreference) => void;
}

export const ThemeContext = createContext<ThemeContextValue | null>(null);

export interface ThemeProviderProps {
  children: React.ReactNode;
  defaultPreference?: ThemePreference;
  storageKey?: string;
  forcedTheme?: ResolvedTheme;
}

export const DEFAULT_THEME_STORAGE_KEY = 'krona-theme';

/**
 * Resolves a ThemePreference ('soft-light' | 'light' | 'dark' | 'system') into
 * a concrete ResolvedTheme ('soft-light' | 'light' | 'dark').
 *
 * When preference is 'system', resolves to 'dark' if system prefers dark,
 * or 'soft-light' (Krona default) otherwise.
 */
export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark = false,
): ResolvedTheme {
  if (preference === 'system') {
    return systemPrefersDark ? 'dark' : 'soft-light';
  }
  if (preference === 'light' || preference === 'dark' || preference === 'soft-light') {
    return preference;
  }
  return 'soft-light';
}

/**
 * SSR-safe ThemeProvider that manages active theme, localStorage persistence,
 * system preference listening, data-theme attribute, and CSS custom properties from themeToCssVariables on document.documentElement.
 */
export const ThemeProvider: React.FC<ThemeProviderProps> = ({
  children,
  defaultPreference = 'soft-light',
  storageKey = DEFAULT_THEME_STORAGE_KEY,
  forcedTheme,
}) => {
  const [preference, setPreferenceState] = useState<ThemePreference>(() => {
    if (typeof window === 'undefined') return defaultPreference;
    try {
      const stored = localStorage.getItem(storageKey);
      if (
        stored === 'soft-light' ||
        stored === 'light' ||
        stored === 'dark' ||
        stored === 'system'
      ) {
        return stored;
      }
    } catch {
      // Ignore localStorage access failures (sandboxed iframes, cookies disabled)
    }
    return defaultPreference;
  });

  const [systemDark, setSystemDark] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    try {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined;
    }

    try {
      const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      const updateSystemDark = (e: MediaQueryListEvent | MediaQueryList) => {
        setSystemDark(e.matches);
      };

      setSystemDark(mediaQuery.matches);

      if (typeof mediaQuery.addEventListener === 'function') {
        mediaQuery.addEventListener('change', updateSystemDark);
        return () => {
          mediaQuery.removeEventListener('change', updateSystemDark);
        };
      } else if (typeof mediaQuery.addListener === 'function') {
        // Fallback for older browsers
        mediaQuery.addListener(updateSystemDark);
        return () => {
          mediaQuery.removeListener(updateSystemDark);
        };
      }
    } catch {
      // Ignore matchMedia listener failure
    }
    return undefined;
  }, []);

  const resolvedTheme: ResolvedTheme = useMemo(() => {
    if (forcedTheme) return forcedTheme;
    return resolveTheme(preference, systemDark);
  }, [forcedTheme, preference, systemDark]);

  useEffect(() => {
    if (typeof document === 'undefined') {
      return;
    }
    try {
      const root = document.documentElement;
      root.setAttribute('data-theme', resolvedTheme);

      const cssVars = themeToCssVariables(themes[resolvedTheme]);
      for (const [name, value] of Object.entries(cssVars)) {
        root.style.setProperty(name, value);
      }
    } catch {
      // Ignore document access issues
    }
  }, [resolvedTheme]);

  const setTheme = (newPref: ThemePreference) => {
    setPreferenceState(newPref);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(storageKey, newPref);
      } catch {
        // Ignore storage write failures
      }
    }
  };

  const tokens = themes[resolvedTheme];

  const value = useMemo<ThemeContextValue>(
    () => ({
      preference,
      theme: resolvedTheme,
      resolvedTheme,
      tokens,
      setTheme,
    }),
    [preference, resolvedTheme, tokens],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};
