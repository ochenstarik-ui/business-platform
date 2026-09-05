/**
 * @krona/ui - Command Palette Component (W-43)
 * Full keyboard navigation, non-blocking debounced search with race condition prevention,
 * focus trap, return focus, and WAI-ARIA combobox/listbox compliance.
 */

import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
  type KeyboardEvent,
  type ChangeEvent,
} from 'react';
import { t } from '@krona/config/i18n';
import type { CommandItem, CommandPaletteProps } from './types.js';

export function CommandPalette({
  open,
  onClose,
  sources,
  placeholder,
  debounceMs = 200,
  triggerRef,
  ariaLabel,
  className = '',
  initialQuery = '',
  emptyState,
  errorState,
  loadingState,
  onSelect,
}: CommandPaletteProps): React.JSX.Element | null {
  const [query, setQuery] = useState(initialQuery);
  const [items, setItems] = useState<readonly CommandItem[]>(() => {
    if (!open) return [];
    const syncItems: CommandItem[] = [];
    const controller = new AbortController();
    for (const source of sources) {
      try {
        const res = source.search(initialQuery, controller.signal);
        if (Array.isArray(res)) {
          syncItems.push(...res);
        }
      } catch {
        // ignore in sync initializer
      }
    }
    return syncItems;
  });
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  const inputRef = useRef<HTMLInputElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);
  const previousActiveElementRef = useRef<HTMLElement | null>(null);
  const isFirstSearchRef = useRef(true);

  // Stale request protection
  const latestRequestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Group items by section
  const sections = useMemo(() => {
    const map = new Map<string, CommandItem[]>();
    for (const item of items) {
      const sec = item.section || t('command.sections.other');
      const list = map.get(sec) || [];
      list.push(item);
      map.set(sec, list);
    }
    return Array.from(map.entries()).map(([name, sectionItems]) => ({
      name,
      items: sectionItems,
    }));
  }, [items]);

  // Flattened items for keyboard indexing
  const flatItems = useMemo(() => {
    return sections.flatMap((s) => s.items);
  }, [sections]);

  // Execute search across all sources with race condition protection
  const executeSearch = useCallback(
    async (searchQuery: string) => {
      // Cancel prior ongoing request
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const abortController = new AbortController();
      abortControllerRef.current = abortController;

      const requestId = ++latestRequestIdRef.current;
      setIsLoading(true);
      setHasError(false);

      try {
        const promises = sources.map(async (source) => {
          try {
            return await Promise.resolve(source.search(searchQuery, abortController.signal));
          } catch (err) {
            if (
              abortController.signal.aborted ||
              (err instanceof Error && err.name === 'AbortError')
            ) {
              return [];
            }
            throw err;
          }
        });

        const settled = await Promise.allSettled(promises);

        // Discard stale responses if a newer request was dispatched
        if (requestId !== latestRequestIdRef.current) {
          return;
        }

        const collected: CommandItem[] = [];
        let anyFailed = false;

        for (const res of settled) {
          if (res.status === 'fulfilled') {
            collected.push(...res.value);
          } else {
            anyFailed = true;
          }
        }

        if (anyFailed && collected.length === 0) {
          setHasError(true);
          setItems([]);
        } else {
          setItems(collected);
          setSelectedIndex(0);
          setLiveAnnouncement(t('command.resultsCount', { count: collected.length }));
        }
      } catch {
        if (requestId === latestRequestIdRef.current) {
          setHasError(true);
          setItems([]);
        }
      } finally {
        if (requestId === latestRequestIdRef.current) {
          setIsLoading(false);
        }
      }
    },
    [sources],
  );

  // Debounce search input
  useEffect(() => {
    if (!open) {
      isFirstSearchRef.current = true;
      return;
    }

    if (isFirstSearchRef.current || debounceMs <= 0) {
      isFirstSearchRef.current = false;
      void executeSearch(query);
      return;
    }

    const timer = setTimeout(() => {
      void executeSearch(query);
    }, debounceMs);

    return () => {
      clearTimeout(timer);
    };
  }, [query, debounceMs, executeSearch, open]);

  // Lifecycle: open/close focus management and reset
  useEffect(() => {
    if (open) {
      previousActiveElementRef.current =
        (triggerRef && triggerRef.current) || (document.activeElement as HTMLElement | null);

      setQuery(initialQuery);
      setSelectedIndex(0);
      setHasError(false);

      // Auto-focus input after render
      const focusTimer = setTimeout(() => {
        inputRef.current?.focus();
      }, 0);

      return () => {
        clearTimeout(focusTimer);
        // Abort any pending search when closing or unmounting
        if (abortControllerRef.current) {
          abortControllerRef.current.abort();
          abortControllerRef.current = null;
        }
        // Return focus to previous active element upon close or unmount
        if (previousActiveElementRef.current) {
          previousActiveElementRef.current.focus();
          previousActiveElementRef.current = null;
        }
      };
    }

    // When closed while remaining mounted, return focus if not yet restored
    if (previousActiveElementRef.current) {
      previousActiveElementRef.current.focus();
      previousActiveElementRef.current = null;
    }
    return undefined;
  }, [open, initialQuery, triggerRef]);

  // Update screen reader live announcement when selected index changes
  useEffect(() => {
    if (!open || flatItems.length === 0) return;
    const currentItem = flatItems[selectedIndex];
    if (currentItem) {
      setLiveAnnouncement(
        t('command.selectedAnnouncement', {
          title: currentItem.title,
          section: currentItem.section || '',
          index: selectedIndex + 1,
          total: flatItems.length,
        }),
      );
    }
  }, [selectedIndex, flatItems, open]);

  // Scroll active item into view
  useEffect(() => {
    if (!open || !listRef.current) return;
    const selectedElem = listRef.current.querySelector(
      `[data-index="${selectedIndex}"]`,
    ) as HTMLElement | null;
    if (selectedElem) {
      selectedElem.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedIndex, open]);

  // Select item action handler
  const handleSelectItem = useCallback(
    (item: CommandItem) => {
      if (item.disabled) return;
      onSelect?.(item);
      void item.onSelect();
      onClose();
    },
    [onClose, onSelect],
  );

  // Keyboard navigation
  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (flatItems.length === 0) return;
        setSelectedIndex((prev) => (prev + 1) % flatItems.length);
        return;
      }

      if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (flatItems.length === 0) return;
        setSelectedIndex((prev) => (prev - 1 + flatItems.length) % flatItems.length);
        return;
      }

      if (e.key === 'Home') {
        e.preventDefault();
        setSelectedIndex(0);
        return;
      }

      if (e.key === 'End') {
        e.preventDefault();
        if (flatItems.length > 0) {
          setSelectedIndex(flatItems.length - 1);
        }
        return;
      }

      if (e.key === 'Enter') {
        e.preventDefault();
        const activeItem = flatItems[selectedIndex];
        if (activeItem) {
          handleSelectItem(activeItem);
        }
        return;
      }

      // Focus trap for Tab / Shift+Tab inside dialog
      if (e.key === 'Tab') {
        if (!dialogRef.current) return;
        const focusableElements = dialogRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        );
        if (focusableElements.length === 0) return;

        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];

        if (e.shiftKey) {
          if (document.activeElement === firstElement && lastElement) {
            e.preventDefault();
            lastElement.focus();
          }
        } else {
          if (document.activeElement === lastElement && firstElement) {
            e.preventDefault();
            firstElement.focus();
          }
        }
      }
    },
    [flatItems, selectedIndex, handleSelectItem, onClose],
  );

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    setQuery(e.target.value);
  };

  const handleClear = () => {
    setQuery('');
    inputRef.current?.focus();
  };

  if (!open) {
    return null;
  }

  const activeItem = flatItems[selectedIndex];
  const activeDescendantId = activeItem ? `krona-command-item-${activeItem.id}` : undefined;

  let flatCounter = 0;

  return (
    <div
      className="krona-command-palette-backdrop"
      onClick={onClose}
      onKeyDown={handleKeyDown}
      role="presentation"
    >
      {/* Screen Reader Live Region */}
      <div
        aria-live="polite"
        aria-atomic="true"
        className="krona-sr-only"
        style={{
          position: 'absolute',
          width: '1px',
          height: '1px',
          padding: 0,
          margin: '-1px',
          overflow: 'hidden',
          clip: 'rect(0, 0, 0, 0)',
          whiteSpace: 'nowrap',
          border: 0,
        }}
      >
        {liveAnnouncement}
      </div>

      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel || t('command.palette')}
        className={`krona-command-palette ${className}`.trim()}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Header */}
        <div className="krona-command-palette-header">
          <svg
            className="krona-command-palette-search-icon"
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
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>

          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-haspopup="listbox"
            aria-autocomplete="list"
            aria-controls="krona-command-palette-results"
            aria-activedescendant={activeDescendantId}
            aria-label={t('command.inputLabel')}
            placeholder={placeholder || t('command.placeholder')}
            value={query}
            onChange={handleInputChange}
            className="krona-command-palette-input"
            autoComplete="off"
            autoCorrect="off"
            spellCheck="false"
          />

          {isLoading && (
            <div
              className="krona-command-palette-loading-spinner"
              aria-label={t('command.searching')}
            >
              <div className="krona-spinner-mini" />
            </div>
          )}

          {query && (
            <button
              type="button"
              className="krona-command-palette-clear-btn"
              onClick={handleClear}
              aria-label={t('command.clearInput')}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          )}

          <button
            type="button"
            className="krona-command-palette-close-btn"
            onClick={onClose}
            aria-label={t('command.close')}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {/* Content Body */}
        <div className="krona-command-palette-body">
          {hasError ? (
            errorState || (
              <div className="krona-command-palette-error" role="alert">
                <div className="krona-command-palette-state-icon">
                  <svg
                    width="32"
                    height="32"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <line x1="12" y1="8" x2="12" y2="12" />
                    <line x1="12" y1="16" x2="12.01" y2="16" />
                  </svg>
                </div>
                <div className="krona-command-palette-state-title">{t('command.errorTitle')}</div>
                <div className="krona-command-palette-state-desc">
                  {t('command.errorDescription')}
                </div>
                <button
                  type="button"
                  className="krona-btn krona-btn--secondary krona-btn--sm"
                  onClick={() => executeSearch(query)}
                >
                  {t('command.retry')}
                </button>
              </div>
            )
          ) : isLoading && flatItems.length === 0 ? (
            loadingState || (
              <div className="krona-command-palette-loading">
                <div className="krona-spinner-mini" />
                <span>{t('command.searching')}</span>
              </div>
            )
          ) : flatItems.length === 0 ? (
            emptyState || (
              <div className="krona-command-palette-empty">
                <div className="krona-command-palette-state-icon">
                  <svg
                    width="32"
                    height="32"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <circle cx="11" cy="11" r="8" />
                    <line x1="21" y1="21" x2="16.65" y2="16.65" />
                  </svg>
                </div>
                <div className="krona-command-palette-state-title">{t('command.emptyTitle')}</div>
                <div className="krona-command-palette-state-desc">
                  {t('command.emptyDescription', { query })}
                </div>
              </div>
            )
          ) : (
            <ul
              ref={listRef}
              id="krona-command-palette-results"
              role="listbox"
              aria-label={t('command.resultsList')}
              className="krona-command-palette-list"
            >
              {sections.map((section) => (
                <li
                  key={`sec-${section.name}`}
                  role="presentation"
                  className="krona-command-palette-section"
                >
                  <div className="krona-command-palette-section-header" role="presentation">
                    {section.name}
                  </div>
                  <ul
                    role="group"
                    aria-label={section.name}
                    className="krona-command-palette-group"
                  >
                    {section.items.map((item) => {
                      const itemIndex = flatCounter++;
                      const isSelected = itemIndex === selectedIndex;
                      return (
                        <li
                          key={item.id}
                          id={`krona-command-item-${item.id}`}
                          role="option"
                          aria-selected={isSelected}
                          aria-disabled={item.disabled}
                          data-index={itemIndex}
                          className={`krona-command-palette-item ${
                            isSelected ? 'krona-command-palette-item--selected' : ''
                          } ${item.disabled ? 'krona-command-palette-item--disabled' : ''}`.trim()}
                          onClick={() => handleSelectItem(item)}
                          onMouseEnter={() => setSelectedIndex(itemIndex)}
                        >
                          {item.icon && (
                            <div className="krona-command-palette-item-icon">{item.icon}</div>
                          )}
                          <div className="krona-command-palette-item-content">
                            <div className="krona-command-palette-item-title">{item.title}</div>
                            {item.subtitle && (
                              <div className="krona-command-palette-item-subtitle">
                                {item.subtitle}
                              </div>
                            )}
                          </div>
                          {item.badge && (
                            <span className="krona-badge krona-badge--default">{item.badge}</span>
                          )}
                          {item.shortcut && (
                            <kbd className="krona-command-palette-item-shortcut">
                              {item.shortcut}
                            </kbd>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Keyboard Hints Footer */}
        <div className="krona-command-palette-footer" aria-hidden="true">
          <span>{t('command.shortcutHint')}</span>
        </div>
      </div>
    </div>
  );
}
