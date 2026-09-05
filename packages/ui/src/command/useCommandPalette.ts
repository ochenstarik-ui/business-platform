/**
 * @krona/ui - Command Palette Hook (W-43)
 * Manages shortcut listeners (Ctrl+K / Cmd+K), open state and focus triggers.
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import type { UseCommandPaletteOptions, UseCommandPaletteReturn } from './types.js';

export function useCommandPalette(options: UseCommandPaletteOptions = {}): UseCommandPaletteReturn {
  const { defaultOpen = false, hotkey = 'k', enabled = true } = options;
  const [open, setOpen] = useState(defaultOpen);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const openPalette = useCallback(() => {
    setOpen(true);
  }, []);

  const closePalette = useCallback(() => {
    setOpen(false);
  }, []);

  const toggle = useCallback(() => {
    setOpen((prev) => !prev);
  }, []);

  useEffect(() => {
    if (!enabled) return;

    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === hotkey.toLowerCase()) {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [enabled, hotkey]);

  return {
    open,
    setOpen,
    toggle,
    openPalette,
    closePalette,
    triggerRef,
  };
}
