/**
 * @krona/ui - Command Palette & Global Search (W-43)
 * Type definitions for items, sources, and props.
 */

import type { ReactNode, RefObject } from 'react';

export type CommandItem = {
  /** Unique item identifier */
  readonly id: string;
  /** Primary label */
  readonly title: string;
  /** Optional secondary label / description */
  readonly subtitle?: string | undefined;
  /** Grouping section name (e.g. "Navigation", "Commands", "Recent") */
  readonly section?: string | undefined;
  /** Optional icon element */
  readonly icon?: ReactNode | undefined;
  /** Visual shortcut hint (e.g. "Ctrl+N", "⌘K") */
  readonly shortcut?: string | undefined;
  /** Search keywords for client-side matching */
  readonly keywords?: readonly string[] | undefined;
  /** Whether the command is currently disabled */
  readonly disabled?: boolean | undefined;
  /** Optional badge text or status tag */
  readonly badge?: string | undefined;
  /** Action executed when selected */
  readonly onSelect: () => void | Promise<void>;
  /** Arbitrary metadata */
  readonly metadata?: Readonly<Record<string, unknown>> | undefined;
};

export type CommandSource = {
  /** Unique source identifier */
  readonly id: string;
  /** Human-readable source name */
  readonly name?: string | undefined;
  /** Default section name for items produced by this source */
  readonly section?: string | undefined;
  /**
   * Search method. Can be sync or async.
   * Receives search query and AbortSignal for cancellation.
   */
  readonly search: (
    query: string,
    signal: AbortSignal,
  ) => Promise<readonly CommandItem[]> | readonly CommandItem[];
};

export type CommandPaletteProps = {
  /** Controlled open state */
  readonly open: boolean;
  /** Callback to close the palette */
  readonly onClose: () => void;
  /** List of data-driven result sources */
  readonly sources: readonly CommandSource[];
  /** Search input placeholder text */
  readonly placeholder?: string | undefined;
  /** Debounce delay in milliseconds before triggering search. Default: 200ms */
  readonly debounceMs?: number | undefined;
  /** Custom hotkey letter for Ctrl/Cmd+<key>. Default: 'k' */
  readonly hotkey?: string | undefined;
  /** Whether hotkey listener is active. Default: true */
  readonly enableHotkey?: boolean | undefined;
  /** Ref to return focus to upon closing */
  readonly triggerRef?: RefObject<HTMLElement | null> | undefined;
  /** Accessible label for dialog */
  readonly ariaLabel?: string | undefined;
  /** Additional CSS class names */
  readonly className?: string | undefined;
  /** Initial search query when opened */
  readonly initialQuery?: string | undefined;
  /** Custom empty state content */
  readonly emptyState?: ReactNode | undefined;
  /** Custom error state content */
  readonly errorState?: ReactNode | undefined;
  /** Custom loading indicator */
  readonly loadingState?: ReactNode | undefined;
  /** Callback fired whenever an item is selected */
  readonly onSelect?: ((item: CommandItem) => void) | undefined;
};

export type UseCommandPaletteOptions = {
  /** Initial open state */
  readonly defaultOpen?: boolean | undefined;
  /** Shortcut key letter. Default: 'k' */
  readonly hotkey?: string | undefined;
  /** Enable global keyboard listener. Default: true */
  readonly enabled?: boolean | undefined;
};

export type UseCommandPaletteReturn = {
  readonly open: boolean;
  readonly setOpen: (open: boolean) => void;
  readonly toggle: () => void;
  readonly openPalette: () => void;
  readonly closePalette: () => void;
  readonly triggerRef: RefObject<HTMLButtonElement | null>;
};
