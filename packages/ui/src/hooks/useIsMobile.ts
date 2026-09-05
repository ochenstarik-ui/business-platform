import { useEffect, useState } from 'react';
import { kronaBreakpoints } from '@krona/config';

/**
 * Hook detecting if the current viewport is narrower than or equal to the mobile breakpoint.
 * Uses the canonical mobile breakpoint token from @krona/config (768px).
 */
export function useIsMobile(breakpoint = kronaBreakpoints.mobile): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return false;
    }
    try {
      return window.matchMedia(`(max-width: ${breakpoint})`).matches;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return undefined;
    }

    try {
      const mediaQuery = window.matchMedia(`(max-width: ${breakpoint})`);
      const handler = (e: MediaQueryListEvent | MediaQueryList) => {
        setIsMobile(e.matches);
      };

      setIsMobile(mediaQuery.matches);

      if (typeof mediaQuery.addEventListener === 'function') {
        mediaQuery.addEventListener('change', handler);
        return () => mediaQuery.removeEventListener('change', handler);
      } else if (typeof mediaQuery.addListener === 'function') {
        mediaQuery.addListener(handler);
        return () => mediaQuery.removeListener(handler);
      }
    } catch {
      // Ignore matchMedia listener failures
    }
    return undefined;
  }, [breakpoint]);

  return isMobile;
}
