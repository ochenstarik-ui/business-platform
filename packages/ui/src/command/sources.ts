/**
 * @krona/ui - Command Palette Source Helpers (W-43)
 * Convenience builders for static commands, navigation sections, and recent objects.
 */

import type { CommandItem, CommandSource } from './types.js';

function matchQuery(item: CommandItem, query: string): boolean {
  if (!query) return true;
  const q = query.toLowerCase().trim();
  if (item.title.toLowerCase().includes(q)) return true;
  if (item.subtitle && item.subtitle.toLowerCase().includes(q)) return true;
  if (item.section && item.section.toLowerCase().includes(q)) return true;
  if (item.keywords && item.keywords.some((k) => k.toLowerCase().includes(q))) return true;
  return false;
}

/**
 * Creates a source from a static collection of command items.
 */
export function createStaticCommandSource(
  id: string,
  name: string,
  items: readonly CommandItem[],
  defaultSection?: string,
): CommandSource {
  return {
    id,
    name,
    section: defaultSection,
    search: (query: string, _signal: AbortSignal) => {
      const filtered = items
        .filter((item) => matchQuery(item, query))
        .map((item) => ({
          ...item,
          section: item.section || defaultSection,
        }));
      return filtered;
    },
  };
}

export type NavigationItemDef = {
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string | undefined;
  readonly path?: string | undefined;
  readonly icon?: React.ReactNode | undefined;
  readonly shortcut?: string | undefined;
  readonly keywords?: readonly string[] | undefined;
  readonly onSelect: () => void | Promise<void>;
};

/**
 * Creates a navigation source for application sections/routes.
 */
export function createNavigationSource(
  items: readonly NavigationItemDef[],
  sectionName = 'Navigation',
): CommandSource {
  return {
    id: 'navigation',
    name: sectionName,
    section: sectionName,
    search: (query: string, _signal: AbortSignal) => {
      return items
        .map((nav) => ({
          id: `nav-${nav.id}`,
          title: nav.title,
          subtitle: nav.subtitle || nav.path,
          section: sectionName,
          icon: nav.icon,
          shortcut: nav.shortcut,
          keywords: nav.keywords,
          onSelect: nav.onSelect,
        }))
        .filter((item) => matchQuery(item, query));
    },
  };
}

export type RecentItemDef = {
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string | undefined;
  readonly badge?: string | undefined;
  readonly icon?: React.ReactNode | undefined;
  readonly onSelect: () => void | Promise<void>;
};

/**
 * Creates a source for recently viewed entities (e.g. contacts, companies, deals).
 */
export function createRecentItemsSource(
  items: readonly RecentItemDef[],
  sectionName = 'Recent',
): CommandSource {
  return {
    id: 'recent',
    name: sectionName,
    section: sectionName,
    search: (query: string, _signal: AbortSignal) => {
      return items
        .map((rec) => ({
          id: `recent-${rec.id}`,
          title: rec.title,
          subtitle: rec.subtitle,
          section: sectionName,
          icon: rec.icon,
          badge: rec.badge,
          onSelect: rec.onSelect,
        }))
        .filter((item) => matchQuery(item, query));
    },
  };
}
