import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ThemeProvider } from '@krona/config';
import {
  I18nextProvider,
  changeLanguage,
  formatDate,
  i18n,
} from '@krona/config/i18n';
import { type ContactDto, type Cursor } from '@krona/contracts';
import { MockCRMService } from '@krona/contracts/testing';
import { AuthProvider } from '../src/auth/index.js';

import {
  ContactsScreen,
  ContactCardStub,
  parseCrmHash,
  buildCrmHash,
} from '../src/crm/ContactsScreen.js';
import { RouteView } from '../src/components/RouteView.js';

const mockContacts: readonly ContactDto[] = [
  {
    id: '01JCONTACT00000000000000001',
    name: 'Alice Johnson',
    email: 'alice@example.com',
    phone: '+7 999 111-22-33',
    created_at: '2026-01-15T10:00:00.000Z',
  },
  {
    id: '01JCONTACT00000000000000002',
    name: 'Bob Smith',
    email: 'bob@example.com',
    created_at: '2026-02-20T14:30:00.000Z',
  },
  {
    id: '01JCONTACT00000000000000003',
    name: 'Charlie Brown',
    email: 'charlie@example.com',
    phone: '+7 999 555-66-77',
    created_at: '2026-03-05T09:15:00.000Z',
  },
];

function getSourceFiles(dir: string): string[] {
  const files: string[] = [];
  const entries = readdirSync(dir);
  for (const entry of entries) {
    const fullPath = join(dir, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      files.push(...getSourceFiles(fullPath));
    } else if (entry.endsWith('.ts') || entry.endsWith('.tsx')) {
      files.push(fullPath);
    }
  }
  return files;
}

function renderContactsScreen(props: React.ComponentProps<typeof ContactsScreen> = {}) {
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <AuthProvider
          initialTokens={{
            accessToken: 'test-access-token',
            refreshToken: 'test-refresh-token',
            accessExpiresAt: 4_102_444_800_000,
            refreshExpiresAt: 4_102_444_800_000,
          }}
        >
          <ContactsScreen {...props} />
        </AuthProvider>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

describe('KRONA-DEV-25 Contacts Screen (W-25)', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
    if (typeof window !== 'undefined') {
      window.location.hash = '';
    }
  });

  afterEach(async () => {
    await changeLanguage('ru');
    if (typeof window !== 'undefined') {
      window.location.hash = '';
    }
    vi.restoreAllMocks();
  });

  // =========================================================================
  // CRITICAL INVARIANT 1: Zero cyrillic characters in apps/admin/src/**/*.tsx
  // =========================================================================
  describe('Critical Invariant 1: No hardcoded Cyrillic characters in apps/admin/src/**/*.tsx', () => {
    function getTsxFilesRecursively(dir: string): string[] {
      const files: string[] = [];
      const entries = readdirSync(dir);
      for (const entry of entries) {
        const fullPath = join(dir, entry);
        const stat = statSync(fullPath);
        if (stat.isDirectory()) {
          files.push(...getTsxFilesRecursively(fullPath));
        } else if (entry.endsWith('.tsx')) {
          files.push(fullPath);
        }
      }
      return files;
    }

    it('ensures grep -rniE "[а-яё]" apps/admin/src --include=*.tsx returns 0 matches', () => {
      const srcDir = fileURLToPath(new URL('../src', import.meta.url));
      const tsxFiles = getTsxFilesRecursively(srcDir);

      expect(tsxFiles.length).toBeGreaterThanOrEqual(6);

      const cyrillicPattern = /[а-яё]/i;

      for (const filePath of tsxFiles) {
        const content = readFileSync(filePath, 'utf8');
        const match = cyrillicPattern.exec(content);
        expect(
          match,
          `Forbidden cyrillic character found in ${filePath}: "${match?.[0]}". All UI strings must use t(...) from locales.`,
        ).toBeNull();
      }
    });
  });

  // =========================================================================
  // CRITICAL INVARIANT 2: Filters and sort never stored in localStorage
  // =========================================================================
  describe('Critical Invariant 2: Filters and sort survive strictly via URL hash, never in localStorage/sessionStorage', () => {
    it('ensures contacts filter and sort do not touch localStorage or sessionStorage', () => {
      const crmFile = fileURLToPath(new URL('../src/crm/ContactsScreen.tsx', import.meta.url));
      const content = readFileSync(crmFile, 'utf8');

      expect(content).not.toContain('localStorage');
      expect(content).not.toContain('sessionStorage');

      const srcDir = fileURLToPath(new URL('../src', import.meta.url));
      const allFiles = getSourceFiles(srcDir);

      for (const file of allFiles) {
        const fileContent = readFileSync(file, 'utf8');
        expect(fileContent).not.toMatch(/localStorage\.setItem\(['"](contacts|filter|sort|crm)/i);
        expect(fileContent).not.toMatch(/sessionStorage\.setItem\(['"](contacts|filter|sort|crm)/i);
      }
    });
  });

  describe('Critical Invariant 3: production code never falls back to test doubles', () => {
    it('contains no mock service references under application or package source roots', () => {
      const sourceRoots = [
        fileURLToPath(new URL('../src', import.meta.url)),
        fileURLToPath(new URL('../../../packages/contracts/src', import.meta.url)),
      ];
      const forbiddenMocks = /Mock(?:Projects|CRM|Settings|Update)Service/;

      for (const sourceRoot of sourceRoots) {
        for (const file of getSourceFiles(sourceRoot)) {
          expect(readFileSync(file, 'utf8'), file).not.toMatch(forbiddenMocks);
        }
      }
    });

    it('shows an empty access-denied state without a token or invented contacts', () => {
      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <ThemeProvider>
            <ContactsScreen />
          </ThemeProvider>
        </I18nextProvider>,
      );

      expect(html).toContain('data-testid="contacts-no-access-state"');
      expect(html).toContain('Нет доступа к контактам');
      expect(html).not.toContain('John Doe');
      expect(html).not.toContain('john@example.com');
    });

    it('uses the real API state when an access token is present', () => {
      const html = renderContactsScreen();

      expect(html).not.toContain('data-testid="contacts-no-access-state"');
      expect(html).toContain('data-testid="contacts-loading-badge"');
      expect(html).not.toContain('John Doe');
    });

    it('defines the no-access message in both supported locales', () => {
      const en = readFileSync(
        fileURLToPath(new URL('../../../locales/en/crm.json', import.meta.url)),
        'utf8',
      );
      const ru = readFileSync(
        fileURLToPath(new URL('../../../locales/ru/crm.json', import.meta.url)),
        'utf8',
      );

      expect(JSON.parse(en).contacts.noAccessTitle).toBeTruthy();
      expect(JSON.parse(en).contacts.noAccessDescription).toBeTruthy();
      expect(JSON.parse(ru).contacts.noAccessTitle).toBeTruthy();
      expect(JSON.parse(ru).contacts.noAccessDescription).toBeTruthy();
    });
  });

  // =========================================================================
  // 1. Table rendering with data-driven columns
  // =========================================================================
  describe('1. Table Rendering with Columns and i18n Headers', () => {
    it('renders contacts table with columns: Name, Email, Phone, CreatedAt, Actions in Russian', async () => {
      await changeLanguage('ru');
      const html = renderContactsScreen({
        initialContacts: mockContacts,
        initialLoading: false,
      });

      expect(html).toContain('krona-contacts-screen');
      expect(html).toContain('data-testid="contacts-title"');
      expect(html).toContain('Контакты');

      // Column headers in Russian
      expect(html).toContain('Имя');
      expect(html).toContain('Email');
      expect(html).toContain('Телефон');
      expect(html).toContain('Дата создания');
      expect(html).toContain('Действия');

      // Search and Filter controls
      expect(html).toContain('data-testid="contacts-search-input"');
      expect(html).toContain('placeholder="Поиск по имени или email..."');
      expect(html).toContain('data-testid="contacts-filter-all"');
      expect(html).toContain('Все');
    });

    it('renders column headers in English when language is switched', async () => {
      await changeLanguage('en');
      const html = renderContactsScreen({
        initialContacts: mockContacts,
        initialLoading: false,
      });

      expect(html).toContain('Contacts');
      expect(html).toContain('Name');
      expect(html).toContain('Email');
      expect(html).toContain('Phone');
      expect(html).toContain('Created at');
      expect(html).toContain('Actions');
      expect(html).toContain('placeholder="Search by name or email..."');
      expect(html).toContain('All');
    });
  });

  // =========================================================================
  // 2. Data display from @krona/contracts
  // =========================================================================
  describe('2. Display Contact Data from @krona/contracts', () => {
    it('renders contact rows with correct names, emails, formatted phones and dates', async () => {
      await changeLanguage('ru');
      const html = renderContactsScreen({
        initialContacts: mockContacts,
        initialLoading: false,
      });

      expect(html).toContain('Alice Johnson');
      expect(html).toContain('alice@example.com');
      expect(html).toContain('+7 999 111-22-33');

      expect(html).toContain('Bob Smith');
      expect(html).toContain('bob@example.com');
      // Missing phone rendered as hyphen '-'
      expect(html).toContain('>-<');

      expect(html).toContain('Charlie Brown');
      expect(html).toContain('charlie@example.com');
      expect(html).toContain('+7 999 555-66-77');

      // Date formatted via formatDate
      const formattedDateAlice = formatDate(new Date('2026-01-15T10:00:00.000Z'));
      expect(html).toContain(formattedDateAlice);
    });

    it('works with MockCRMService from @krona/contracts', async () => {
      const mockService = new MockCRMService();
      const page = await mockService.listContacts();

      expect(page).toBeDefined();
      expect(page.items.length).toBeGreaterThan(0);
      expect(page.items[0]?.name).toBe('John Doe');

      const html = renderContactsScreen({
        initialContacts: page.items,
        initialLoading: false,
      });

      expect(html).toContain('John Doe');
      expect(html).toContain('john@example.com');
    });
  });

  // =========================================================================
  // 3. Sorting contacts by allowed fields (name, email, created_at)
  // =========================================================================
  describe('3. Sorting Contacts by Allowed Fields', () => {
    it('sorts contacts by name ascending and descending', () => {
      const htmlAsc = renderContactsScreen({
        initialContacts: mockContacts,
        initialSort: { field: 'name', direction: 'asc' },
        initialLoading: false,
      });

      const aliceIdxAsc = htmlAsc.indexOf('Alice Johnson');
      const bobIdxAsc = htmlAsc.indexOf('Bob Smith');
      const charlieIdxAsc = htmlAsc.indexOf('Charlie Brown');

      expect(aliceIdxAsc).toBeLessThan(bobIdxAsc);
      expect(bobIdxAsc).toBeLessThan(charlieIdxAsc);

      const htmlDesc = renderContactsScreen({
        initialContacts: mockContacts,
        initialSort: { field: 'name', direction: 'desc' },
        initialLoading: false,
      });

      const aliceIdxDesc = htmlDesc.indexOf('Alice Johnson');
      const bobIdxDesc = htmlDesc.indexOf('Bob Smith');
      const charlieIdxDesc = htmlDesc.indexOf('Charlie Brown');

      expect(charlieIdxDesc).toBeLessThan(bobIdxDesc);
      expect(bobIdxDesc).toBeLessThan(aliceIdxDesc);
    });

    it('sorts contacts by email', () => {
      const html = renderContactsScreen({
        initialContacts: mockContacts,
        initialSort: { field: 'email', direction: 'desc' },
        initialLoading: false,
      });

      const charlieIdx = html.indexOf('charlie@example.com');
      const bobIdx = html.indexOf('bob@example.com');
      const aliceIdx = html.indexOf('alice@example.com');

      expect(charlieIdx).toBeLessThan(bobIdx);
      expect(bobIdx).toBeLessThan(aliceIdx);
    });

    it('sorts contacts by created_at', () => {
      const html = renderContactsScreen({
        initialContacts: mockContacts,
        initialSort: { field: 'created_at', direction: 'desc' },
        initialLoading: false,
      });

      const charlieIdx = html.indexOf('Charlie Brown'); // March 2026
      const bobIdx = html.indexOf('Bob Smith'); // Feb 2026
      const aliceIdx = html.indexOf('Alice Johnson'); // Jan 2026

      expect(charlieIdx).toBeLessThan(bobIdx);
      expect(bobIdx).toBeLessThan(aliceIdx);
    });

    it('renders sortable header buttons with appropriate aria-labels and indicators', () => {
      const html = renderContactsScreen({
        initialContacts: mockContacts,
        initialSort: { field: 'name', direction: 'asc' },
        initialLoading: false,
      });

      expect(html).toContain('krona-table-th--sortable');
      expect(html).toContain('krona-table-th--sorted');
      expect(html).toContain('aria-sort="ascending"');
    });
  });

  // =========================================================================
  // 4. Cursor Pagination (nextCursor, hasMore, onLoadMore)
  // =========================================================================
  describe('4. Cursor-Based Pagination', () => {
    it('displays cursor load more button when hasMore is true and nextCursor is present', () => {
      const html = renderContactsScreen({
        initialContacts: mockContacts,
        initialCursor: '01J6H08P7S4V9B2E3D4F5G6H7J' as Cursor,
        initialHasMore: true,
        initialLoading: false,
      });

      expect(html).toContain('krona-table-pagination-cursor');
      expect(html).toContain('krona-btn--secondary');
    });

    it('does not display load more button when hasMore is false', () => {
      const html = renderContactsScreen({
        initialContacts: mockContacts,
        initialCursor: null,
        initialHasMore: false,
        initialLoading: false,
      });

      expect(html).not.toContain('krona-table-pagination-cursor');
    });
  });

  // =========================================================================
  // 5. States: Loading, Empty, Error, and Retry
  // =========================================================================
  describe('5. States: Loading, Empty, Error, and Retry', () => {
    it('renders loading state with skeletons and loading status badge', async () => {
      await changeLanguage('ru');
      const html = renderContactsScreen({
        initialContacts: [],
        initialLoading: true,
      });

      expect(html).toContain('data-testid="contacts-loading-badge"');
      expect(html).toContain('Загрузка контактов...');
      expect(html).toContain('krona-table-row--skeleton');
      expect(html).toContain('krona-skeleton');
    });

    it('renders empty state when there are no contacts and loading is complete', async () => {
      await changeLanguage('ru');
      const html = renderContactsScreen({
        initialContacts: [],
        initialLoading: false,
      });

      expect(html).toContain('krona-empty-state');
      expect(html).toContain('Нет контактов');
      expect(html).toContain('Контакты не найдены');
    });

    it('renders error state with retry button when error occurs', async () => {
      await changeLanguage('ru');
      const html = renderContactsScreen({
        initialContacts: [],
        initialLoading: false,
        initialError: 'Сетевая ошибка',
      });

      expect(html).toContain('data-testid="contacts-error-banner"');
      expect(html).toContain('Ошибка загрузки');
      expect(html).toContain('Сетевая ошибка');
      expect(html).toContain('data-testid="contacts-retry-btn"');
      expect(html).toContain('Повторить');
    });
  });

  // =========================================================================
  // 6. Restoration of Filter and Sort from URL hash
  // =========================================================================
  describe('6. URL Hash Query Synchronization (parseCrmHash & buildCrmHash)', () => {
    it('parses empty or base hash as default values', () => {
      expect(parseCrmHash('#/crm')).toEqual({
        contactId: null,
        query: '',
        sort: null,
      });

      expect(parseCrmHash('')).toEqual({
        contactId: null,
        query: '',
        sort: null,
      });
    });

    it('parses search query and sort parameters from hash', () => {
      const parsed = parseCrmHash('#/crm?q=alice&sort=name&dir=asc');
      expect(parsed).toEqual({
        contactId: null,
        query: 'alice',
        sort: { field: 'name', direction: 'asc' },
      });

      const parsedDesc = parseCrmHash('#/crm?q=bob%20smith&sort=email&dir=desc');
      expect(parsedDesc).toEqual({
        contactId: null,
        query: 'bob smith',
        sort: { field: 'email', direction: 'desc' },
      });
    });

    it('parses contact ID route from hash', () => {
      const parsed = parseCrmHash('#/crm/01JCONTACT00000000000000001');
      expect(parsed.contactId).toBe('01JCONTACT00000000000000001');
      expect(parsed.query).toBe('');
      expect(parsed.sort).toBeNull();
    });

    it('builds canonical hash URLs from query, sort, and contactId', () => {
      expect(buildCrmHash({})).toBe('#/crm');
      expect(buildCrmHash({ query: 'alice' })).toBe('#/crm?q=alice');
      expect(buildCrmHash({ sort: { field: 'name', direction: 'asc' } })).toBe(
        '#/crm?sort=name&dir=asc',
      );
      expect(
        buildCrmHash({
          query: 'alice',
          sort: { field: 'created_at', direction: 'desc' },
        }),
      ).toBe('#/crm?q=alice&sort=created_at&dir=desc');
      expect(buildCrmHash({ contactId: '01JCONTACT00000000000000001' })).toBe(
        '#/crm/01JCONTACT00000000000000001',
      );
    });

    it('filters rows when initialQuery is provided from hash', () => {
      const html = renderContactsScreen({
        initialContacts: mockContacts,
        initialQuery: 'alice',
        initialLoading: false,
      });

      expect(html).toContain('Alice Johnson');
      expect(html).not.toContain('Bob Smith');
      expect(html).not.toContain('Charlie Brown');
    });
  });

  // =========================================================================
  // 7. Contact card stub navigation (#/crm/:id)
  // =========================================================================
  describe('7. Contact Card Stub View (#/crm/:id)', () => {
    it('renders ContactCardStub when contactId is specified', async () => {
      await changeLanguage('ru');
      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <ContactCardStub contactId="01JCONTACT00000000000000001" />
        </I18nextProvider>,
      );

      expect(html).toContain('data-testid="contact-card-stub"');
      expect(html).toContain('data-testid="contact-stub-title"');
      expect(html).toContain('Карточка контакта');
      expect(html).toContain('Просмотр информации о контакте (в разработке)');
      expect(html).toContain('data-testid="contact-stub-id"');
      expect(html).toContain('ID: 01JCONTACT00000000000000001');
      expect(html).toContain('data-testid="contact-back-to-list-btn"');
      expect(html).toContain('Назад к списку');
    });

    it('renders ContactCardStub in English when language is en', async () => {
      await changeLanguage('en');
      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <ContactCardStub contactId="01JCONTACT00000000000000001" />
        </I18nextProvider>,
      );

      expect(html).toContain('Contact Details');
      expect(html).toContain('Contact details view (under development)');
      expect(html).toContain('Back to list');
    });

    it('renders ContactCardStub inside ContactsScreen when contactId prop is passed', () => {
      const html = renderContactsScreen({
        contactId: '01JCONTACT00000000000000002',
      });

      expect(html).toContain('data-testid="contact-card-stub"');
      expect(html).toContain('ID: 01JCONTACT00000000000000002');
      expect(html).not.toContain('krona-contacts-toolbar');
    });

    it('renders ContactsScreen when RouteView is on activeRoute="crm"', () => {
      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <ThemeProvider>
            <RouteView activeRoute="crm" />
          </ThemeProvider>
        </I18nextProvider>,
      );

      expect(html).toContain('krona-contacts-screen');
      expect(html).toContain('data-testid="contacts-screen-container"');
    });

    it('does not expose a contact route without authentication', () => {
      vi.stubGlobal('window', {
        location: { hash: '#/crm/01JCONTACT00000000000000003' },
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      });
      try {
        const html = renderToStaticMarkup(
          <I18nextProvider i18n={i18n}>
            <ThemeProvider>
              <RouteView activeRoute="crm" />
            </ThemeProvider>
          </I18nextProvider>,
        );

        expect(html).toContain('data-testid="contacts-no-access-state"');
        expect(html).toContain('Нет доступа к контактам');
        expect(html).not.toContain('ID: 01JCONTACT00000000000000003');
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });
});
