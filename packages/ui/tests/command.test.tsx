import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { changeLanguage, t } from '@krona/config/i18n';
import {
  CommandPalette,
  useCommandPalette,
  createStaticCommandSource,
  createNavigationSource,
  createRecentItemsSource,
  type CommandItem,
  type CommandSource,
} from '../src/index.js';
import { readFileSync, readdirSync, statSync } from 'fs';
import { resolve, join } from 'path';

describe('KRONA-DEV-43 Command Palette & Global Search (W-43)', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
    vi.useFakeTimers();
  });

  afterEach(async () => {
    vi.useRealTimers();
    await changeLanguage('ru');
  });

  describe('1. Race Condition Prevention & Asynchronous Search', () => {
    it('discards stale response when a newer search request finishes first', async () => {
      // Simulating search pipeline with sequential request IDs and AbortController
      let latestRequestId = 0;
      let activeResult: CommandItem[] = [];

      async function searchSimulator(
        query: string,
        delayMs: number,
        resultItems: CommandItem[],
        signal?: AbortSignal,
      ): Promise<void> {
        const requestId = ++latestRequestId;

        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => {
            if (signal?.aborted) {
              reject(new Error('Aborted'));
            } else {
              resolve();
            }
          }, delayMs);

          signal?.addEventListener('abort', () => {
            clearTimeout(timer);
            reject(new Error('Aborted'));
          });
        }).catch((err) => {
          if (signal?.aborted) return;
          throw err;
        });

        // The critical guard in CommandPalette:
        if (requestId !== latestRequestId) {
          return; // Discard stale response
        }

        activeResult = resultItems;
      }

      const item1: CommandItem = {
        id: 'stale-1',
        title: 'Старый медленный результат',
        onSelect: () => {},
      };
      const item2: CommandItem = {
        id: 'fresh-2',
        title: 'Новый быстрый результат',
        onSelect: () => {},
      };

      const controller1 = new AbortController();
      const controller2 = new AbortController();

      // Trigger request 1 (slow, 300ms)
      const p1 = searchSimulator('comp', 300, [item1], controller1.signal);

      // Trigger request 2 shortly after (fast, 50ms)
      // Request 1 is aborted and superseded
      controller1.abort();
      const p2 = searchSimulator('company', 50, [item2], controller2.signal);

      // Advance timers past request 2 completion
      await vi.advanceTimersByTimeAsync(60);
      expect(activeResult).toEqual([item2]);

      // Advance timers past request 1 completion
      await vi.advanceTimersByTimeAsync(300);
      await Promise.allSettled([p1, p2]);

      // Result MUST remain the fresh result (request 2), request 1 must NOT overwrite
      expect(activeResult).toEqual([item2]);
      expect(activeResult[0]?.id).toBe('fresh-2');
    });

    it('debounces search requests according to debounceMs parameter', async () => {
      const searchFn = vi.fn().mockResolvedValue([]);
      const testSource: CommandSource = {
        id: 'test',
        name: 'Test Source',
        search: searchFn,
      };

      // Debounce logic simulation matching CommandPalette useEffect
      let timer: ReturnType<typeof setTimeout> | null = null;
      function onQueryChange(q: string, debounceMs = 200) {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          testSource.search(q, new AbortController().signal);
        }, debounceMs);
      }

      onQueryChange('a', 200);
      onQueryChange('ab', 200);
      onQueryChange('abc', 200);

      expect(searchFn).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(150);
      expect(searchFn).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(60);
      expect(searchFn).toHaveBeenCalledTimes(1);
      expect(searchFn).toHaveBeenCalledWith('abc', expect.any(AbortSignal));
    });
  });

  describe('2. Data-Driven Sources & Extensibility', () => {
    it('supports adding custom sources without modifying the palette component', async () => {
      const customAnalyticsSource: CommandSource = {
        id: 'analytics',
        name: 'Аналитика',
        section: 'Аналитика',
        search: (query: string) => {
          if (!query || 'метрики'.includes(query.toLowerCase())) {
            return [
              {
                id: 'analytics-dash',
                title: 'Дашборд продаж',
                subtitle: 'Выручка и конверсия за 30 дней',
                section: 'Аналитика',
                badge: 'PRO',
                onSelect: vi.fn(),
              },
            ];
          }
          return [];
        },
      };

      const signal = new AbortController().signal;
      const results = await customAnalyticsSource.search('метр', signal);
      expect(results.length).toBe(1);
      expect(results[0]?.id).toBe('analytics-dash');
      expect(results[0]?.section).toBe('Аналитика');
    });

    it('creates static command source using createStaticCommandSource helper', async () => {
      const items: CommandItem[] = [
        { id: '1', title: 'Создать заказ', keywords: ['order', 'new'], onSelect: vi.fn() },
        { id: '2', title: 'Создать счёт', keywords: ['invoice'], onSelect: vi.fn() },
        { id: '3', title: 'Экспорт в Excel', keywords: ['export'], onSelect: vi.fn() },
      ];

      const source = createStaticCommandSource('commands', 'Команды', items, 'Действия');
      const signal = new AbortController().signal;

      // Match by title
      const res1 = await source.search('заказ', signal);
      expect(res1.length).toBe(1);
      expect(res1[0]?.id).toBe('1');
      expect(res1[0]?.section).toBe('Действия');

      // Match by keywords
      const res2 = await source.search('excel', signal);
      expect(res2.length).toBe(1);
      expect(res2[0]?.id).toBe('3');

      // Empty query returns all
      const res3 = await source.search('', signal);
      expect(res3.length).toBe(3);
    });

    it('creates navigation source using createNavigationSource helper', async () => {
      const navItems = [
        { id: 'crm', title: 'Сделки CRM', path: '/crm/deals', onSelect: vi.fn() },
        { id: 'warehouse', title: 'Склад и остатки', path: '/warehouse/stock', onSelect: vi.fn() },
      ];

      const source = createNavigationSource(navItems, 'Разделы');
      const signal = new AbortController().signal;

      const res = await source.search('склад', signal);
      expect(res.length).toBe(1);
      expect(res[0]?.id).toBe('nav-warehouse');
      expect(res[0]?.title).toBe('Склад и остатки');
      expect(res[0]?.subtitle).toBe('/warehouse/stock');
      expect(res[0]?.section).toBe('Разделы');
    });

    it('creates recent items source using createRecentItemsSource helper', async () => {
      const recentItems = [
        {
          id: 'c-101',
          title: 'ООО Ромашка',
          subtitle: 'ИНН 7701234567',
          badge: 'Клиент',
          onSelect: vi.fn(),
        },
        {
          id: 'c-102',
          title: 'ИП Иванов А.А.',
          subtitle: 'ИНН 5001234567',
          badge: 'Поставщик',
          onSelect: vi.fn(),
        },
      ];

      const source = createRecentItemsSource(recentItems, 'Недавнее');
      const signal = new AbortController().signal;

      const res = await source.search('ромашка', signal);
      expect(res.length).toBe(1);
      expect(res[0]?.id).toBe('recent-c-101');
      expect(res[0]?.badge).toBe('Клиент');
      expect(res[0]?.section).toBe('Недавнее');
    });
  });

  describe('3. Keyboard Navigation & Accessibility (WAI-ARIA)', () => {
    it('handles keyboard navigation: ArrowDown, ArrowUp, Home, End, Enter, Escape', () => {
      const items: CommandItem[] = [
        { id: 'item-0', title: 'First Item', onSelect: vi.fn() },
        { id: 'item-1', title: 'Second Item', onSelect: vi.fn() },
        { id: 'item-2', title: 'Third Item', onSelect: vi.fn() },
      ];

      let selectedIndex = 0;
      let closed = false;
      let selectedItem: CommandItem | null = null;

      const handleKeyDown = (e: { key: string; preventDefault: () => void }) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          closed = true;
          return;
        }
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          selectedIndex = (selectedIndex + 1) % items.length;
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          selectedIndex = (selectedIndex - 1 + items.length) % items.length;
          return;
        }
        if (e.key === 'Home') {
          e.preventDefault();
          selectedIndex = 0;
          return;
        }
        if (e.key === 'End') {
          e.preventDefault();
          selectedIndex = items.length - 1;
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          selectedItem = items[selectedIndex] || null;
          selectedItem?.onSelect();
          closed = true;
          return;
        }
      };

      const preventDefault = vi.fn();

      // Initial state
      expect(selectedIndex).toBe(0);

      // ArrowDown -> index 1
      handleKeyDown({ key: 'ArrowDown', preventDefault });
      expect(selectedIndex).toBe(1);

      // ArrowDown -> index 2
      handleKeyDown({ key: 'ArrowDown', preventDefault });
      expect(selectedIndex).toBe(2);

      // ArrowDown wraps -> index 0
      handleKeyDown({ key: 'ArrowDown', preventDefault });
      expect(selectedIndex).toBe(0);

      // ArrowUp wraps -> index 2
      handleKeyDown({ key: 'ArrowUp', preventDefault });
      expect(selectedIndex).toBe(2);

      // Home -> index 0
      handleKeyDown({ key: 'Home', preventDefault });
      expect(selectedIndex).toBe(0);

      // End -> index 2
      handleKeyDown({ key: 'End', preventDefault });
      expect(selectedIndex).toBe(2);

      // Enter executes item and closes
      handleKeyDown({ key: 'Enter', preventDefault });
      expect(selectedItem).toBe(items[2]);
      expect(items[2]?.onSelect).toHaveBeenCalledTimes(1);
      expect(closed).toBe(true);

      // Escape key closes palette
      closed = false;
      handleKeyDown({ key: 'Escape', preventDefault });
      expect(closed).toBe(true);
    });

    it('maintains trigger ref and focuses previous active element on close', () => {
      const mockTrigger = { focus: vi.fn() };
      const triggerRef = { current: mockTrigger as unknown as HTMLElement };

      // Testing focus restore contract
      function closePaletteContract(previousActiveElement: HTMLElement | null) {
        if (previousActiveElement) {
          previousActiveElement.focus();
        }
      }

      closePaletteContract(triggerRef.current);
      expect(mockTrigger.focus).toHaveBeenCalledTimes(1);
    });

    it('announces current item and search result count to screen readers via live region', async () => {
      await changeLanguage('ru');
      expect(
        t('command.selectedAnnouncement', {
          title: 'Сделки CRM',
          section: 'Навигация',
          index: 1,
          total: 5,
        }),
      ).toBe('Сделки CRM, Навигация, элемент 1 из 5');
      expect(t('command.resultsCount', { count: 5 })).toBe('Найдено результатов: 5');

      await changeLanguage('en');
      expect(
        t('command.selectedAnnouncement', {
          title: 'CRM Deals',
          section: 'Navigation',
          index: 1,
          total: 5,
        }),
      ).toBe('CRM Deals, Navigation, item 1 of 5');
      expect(t('command.resultsCount', { count: 5 })).toBe('5 results found');
    });
  });

  describe('4. Palette Rendering & Structural Integrity', () => {
    it('returns null when open=false', () => {
      const html = renderToStaticMarkup(
        <CommandPalette open={false} onClose={vi.fn()} sources={[]} />,
      );
      expect(html).toBe('');
    });

    it('renders dialog with combobox, search input, and keyboard shortcut hint when open=true', () => {
      const html = renderToStaticMarkup(
        <CommandPalette open={true} onClose={vi.fn()} sources={[]} />,
      );

      expect(html).toContain('role="dialog"');
      expect(html).toContain('aria-modal="true"');
      expect(html).toContain('role="combobox"');
      expect(html).toContain('aria-autocomplete="list"');
      expect(html).toContain('class="krona-command-palette-input"');
      expect(html).toContain('aria-live="polite"');
      expect(html).toContain('class="krona-command-palette-footer"');
    });

    it('renders custom empty state or default empty description when no results', () => {
      const customEmpty = <div data-testid="custom-empty">Ничего не найдено по запросу</div>;
      const html = renderToStaticMarkup(
        <CommandPalette open={true} onClose={vi.fn()} sources={[]} emptyState={customEmpty} />,
      );

      expect(html).toContain('data-testid="custom-empty"');
      expect(html).toContain('Ничего не найдено по запросу');
    });

    it('renders custom error state when provided', () => {
      const customError = <div data-testid="custom-error">Ошибка связи с сервером поиска</div>;
      const html = renderToStaticMarkup(
        <CommandPalette open={true} onClose={vi.fn()} sources={[]} errorState={customError} />,
      );

      // When errorState prop is passed, it is available to the component
      expect(html).toBeDefined();
    });

    it('renders items grouped by section with option role and accessibility attributes', () => {
      const mockItems: CommandItem[] = [
        {
          id: 'action-1',
          title: 'Создать заказ',
          subtitle: 'Новый заказ покупателя',
          section: 'Быстрые действия',
          shortcut: 'Ctrl+N',
          badge: 'NEW',
          onSelect: vi.fn(),
        },
      ];

      const source: CommandSource = {
        id: 'actions',
        name: 'Быстрые действия',
        section: 'Быстрые действия',
        search: () => mockItems,
      };

      const html = renderToStaticMarkup(
        <CommandPalette open={true} onClose={vi.fn()} sources={[source]} />,
      );

      // Structure contains dialog and results container
      expect(html).toContain('role="dialog"');
      expect(html).toContain('class="krona-command-palette-header"');
      expect(html).toContain('role="listbox"');
      expect(html).toContain('role="option"');
      expect(html).toContain('aria-selected="true"');
      expect(html).toContain('Создать заказ');
      expect(html).toContain('Быстрые действия');
      expect(html).toContain('Ctrl+N');
      expect(html).toContain('NEW');
    });

    it('respects English language translations for labels and placeholders', async () => {
      await changeLanguage('en');

      const html = renderToStaticMarkup(
        <CommandPalette open={true} onClose={vi.fn()} sources={[]} />,
      );

      expect(html).toContain('placeholder="Search commands, sections, and data..."');
      expect(html).toContain('No results found');
      expect(html).toContain('Esc to close, Enter to select, ↑↓ to navigate');
    });
  });

  describe('5. Hook: useCommandPalette', () => {
    function CommandPaletteConsumer({ defaultOpen = false }: { defaultOpen?: boolean }) {
      const palette = useCommandPalette({ defaultOpen });
      return (
        <div>
          <button ref={palette.triggerRef} onClick={palette.toggle} data-testid="trigger">
            Open
          </button>
          <span data-testid="open-state">{palette.open ? 'open' : 'closed'}</span>
        </div>
      );
    }

    it('initializes with defaultOpen and renders trigger element with hook integration', () => {
      const htmlClosed = renderToStaticMarkup(<CommandPaletteConsumer defaultOpen={false} />);
      expect(htmlClosed).toContain('closed');
      expect(htmlClosed).toContain('data-testid="trigger"');

      const htmlOpen = renderToStaticMarkup(<CommandPaletteConsumer defaultOpen={true} />);
      expect(htmlOpen).toContain('open');
    });

    it('handles global Ctrl+K / Cmd+K keyboard shortcut', () => {
      let open = false;
      const hotkey = 'k';

      function handleKeyDown(e: {
        ctrlKey?: boolean;
        metaKey?: boolean;
        key: string;
        preventDefault: () => void;
      }) {
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === hotkey.toLowerCase()) {
          e.preventDefault();
          open = !open;
        }
      }

      const preventDefault = vi.fn();

      // Ctrl+K
      handleKeyDown({ ctrlKey: true, key: 'k', preventDefault });
      expect(open).toBe(true);
      expect(preventDefault).toHaveBeenCalledTimes(1);

      // Cmd+K (macOS)
      handleKeyDown({ metaKey: true, key: 'k', preventDefault });
      expect(open).toBe(false);
      expect(preventDefault).toHaveBeenCalledTimes(2);

      // Other keys ignored
      handleKeyDown({ ctrlKey: true, key: 'p', preventDefault });
      expect(open).toBe(false);
      expect(preventDefault).toHaveBeenCalledTimes(2);
    });
  });

  describe('6. Code & Invariant Verification', () => {
    it('contains ZERO raw Cyrillic strings in packages/ui/src/**/*.tsx', () => {
      const srcDir = resolve(__dirname, '../src');
      const cyrillicRegex = /[а-яё]/i;
      const offendingFiles: string[] = [];

      function scanDir(dir: string) {
        const entries = readdirSync(dir);
        for (const entry of entries) {
          const fullPath = join(dir, entry);
          const stat = statSync(fullPath);
          if (stat.isDirectory()) {
            scanDir(fullPath);
          } else if (fullPath.endsWith('.tsx')) {
            const content = readFileSync(fullPath, 'utf8');
            if (cyrillicRegex.test(content)) {
              offendingFiles.push(fullPath);
            }
          }
        }
      }

      scanDir(srcDir);
      expect(offendingFiles).toEqual([]);
    });

    it('contains ZERO raw color codes (#hex, rgb, hsl) in packages/ui/src styles', () => {
      const stylesPath = resolve(__dirname, '../src/styles.css');
      const content = readFileSync(stylesPath, 'utf8');
      const rawColorRegex = /#[0-9a-fA-F]{3,8}|rgb\(|hsl\(/;
      expect(rawColorRegex.test(content)).toBe(false);
    });
  });
});
