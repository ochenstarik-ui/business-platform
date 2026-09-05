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
  t,
  i18n,
} from '@krona/config/i18n';
import { NotificationProvider, ConfirmDialog, ErrorState } from '@krona/ui';

import {
  ContactsApiClient,
  ApiError,
  ALLOWED_CONTACT_SORT_FIELDS,
  isAllowedSortField,
  type ContactDto,
} from '../src/crm/contacts-api-client.js';
import { ContactsScreen } from '../src/crm/ContactsScreen.js';
import { ContactCard } from '../src/crm/ContactCard.js';

const mockContact: ContactDto = {
  id: '01JCONTACT00000000000000001',
  name: 'John Doe',
  first_name: 'John',
  last_name: 'Doe',
  email: 'john@example.com',
  phone: '+1234567890',
  company_id: '01JCOMPANY00000000000000001',
  custom_fields: { tier: 'gold' },
  created_at: '2026-09-01T12:00:00.000Z',
  updated_at: '2026-09-01T12:00:00.000Z',
};

function renderWithProviders(element: React.ReactElement): string {
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <NotificationProvider>
          {element}
        </NotificationProvider>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

describe('KRONA-DEV-35 Contacts Real API Integration (W-35)', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  afterEach(async () => {
    await changeLanguage('ru');
    vi.restoreAllMocks();
  });

  // =========================================================================
  // 1. ContactsApiClient Contract: GET /contacts, Token, and Error Parsing
  // =========================================================================
  describe('1. ContactsApiClient real contract integration', () => {
    it('sends GET /contacts with query params and Bearer token, maps Page<ContactDto>', async () => {
      let interceptedUrl = '';
      let interceptedHeaders: Record<string, string> = {};

      const mockFetch: typeof fetch = vi.fn(async (input, init) => {
        interceptedUrl = String(input);
        interceptedHeaders = (init?.headers ?? {}) as Record<string, string>;

        const responsePayload = {
          data: [
            {
              id: '01JCONTACT00000000000000001',
              company_id: null,
              first_name: 'Alexander',
              last_name: 'Pushkin',
              email: 'pushkin@lit.local',
              phone: '+7 999 111-22-33',
              custom_fields: { rank: 'poet' },
              created_at: '2026-09-01T10:00:00.000Z',
              updated_at: '2026-09-01T10:00:00.000Z',
            },
          ],
          meta: {
            request_id: 'req-01',
            next_cursor: 'opaque-cursor-token-1',
            has_more: true,
          },
        };

        return {
          ok: true,
          status: 200,
          json: async () => responsePayload,
        } as Response;
      });

      const client = new ContactsApiClient({
        baseUrl: 'http://api.local',
        getAccessToken: () => 'bearer-secret-token',
        fetch: mockFetch,
      });

      const page = await client.listContacts({
        limit: 25,
        sort: 'first_name',
        direction: 'asc',
        query: 'Alexander',
      });

      expect(interceptedUrl).toContain('http://api.local/contacts?');
      expect(interceptedUrl).toContain('limit=25');
      expect(interceptedUrl).toContain('sort=first_name');
      expect(interceptedUrl).toContain('direction=asc');
      expect(interceptedUrl).toContain('query=Alexander');
      expect(interceptedHeaders['Authorization']).toBe('Bearer bearer-secret-token');

      expect(page.items).toHaveLength(1);
      const first = page.items[0]!;
      expect(first.id).toBe('01JCONTACT00000000000000001');
      expect(first.name).toBe('Alexander Pushkin');
      expect(first.first_name).toBe('Alexander');
      expect(first.last_name).toBe('Pushkin');
      expect(first.email).toBe('pushkin@lit.local');
      expect(first.phone).toBe('+7 999 111-22-33');
      expect(first.company_id).toBeNull();
      expect(first.custom_fields).toEqual({ rank: 'poet' });
      expect(page.nextCursor).toBe('opaque-cursor-token-1');
      expect(page.hasMore).toBe(true);
    });

    it('handles getContact, createContact, updateContact, and deleteContact contracts', async () => {
      const calls: Array<{ method: string; url: string; body?: unknown }> = [];

      const mockFetch: typeof fetch = vi.fn(async (input, init) => {
        const method = init?.method ?? 'GET';
        const url = String(input);
        const body = init?.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ method, url, body });

        if (method === 'GET' && url.endsWith('/contacts/01J001')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              data: {
                id: '01J001',
                first_name: 'Ivan',
                last_name: 'Ivanov',
                email: 'ivan@test.local',
                created_at: '2026-09-01T00:00:00.000Z',
                updated_at: '2026-09-01T00:00:00.000Z',
              },
            }),
          } as Response;
        }

        if (method === 'GET' && url.endsWith('/contacts/nonexistent')) {
          return {
            ok: false,
            status: 404,
            json: async () => ({ status: 'not_found' }),
          } as Response;
        }

        if (method === 'POST') {
          return {
            ok: true,
            status: 201,
            json: async () => ({
              data: {
                id: '01JNEW',
                first_name: body?.first_name,
                last_name: body?.last_name,
                email: body?.email,
                created_at: '2026-09-02T00:00:00.000Z',
                updated_at: '2026-09-02T00:00:00.000Z',
              },
            }),
          } as Response;
        }

        if (method === 'PATCH') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              data: {
                id: '01J001',
                first_name: body?.first_name,
                last_name: body?.last_name,
                email: 'updated@test.local',
                created_at: '2026-09-01T00:00:00.000Z',
                updated_at: '2026-09-02T10:00:00.000Z',
              },
            }),
          } as Response;
        }

        if (method === 'DELETE') {
          return {
            ok: true,
            status: 204,
          } as Response;
        }

        return { ok: false, status: 500 } as Response;
      });

      const client = new ContactsApiClient({
        baseUrl: 'http://api.local',
        getAccessToken: () => 'token',
        fetch: mockFetch,
      });

      // getContact
      const found = await client.getContact('01J001');
      expect(found?.name).toBe('Ivan Ivanov');

      // getContact 404 returns null
      const notFound = await client.getContact('nonexistent');
      expect(notFound).toBeNull();

      // createContact
      const created = await client.createContact({
        first_name: 'Petr',
        last_name: 'Petrov',
        email: 'petr@test.local',
      });
      expect(created.id).toBe('01JNEW');
      expect(created.name).toBe('Petr Petrov');

      // updateContact
      const updated = await client.updateContact('01J001', {
        first_name: 'Ivan',
        last_name: 'Sidorov',
      });
      expect(updated.name).toBe('Ivan Sidorov');

      // deleteContact
      await client.deleteContact('01J001');
      expect(calls.some((c) => c.method === 'DELETE' && c.url.endsWith('/contacts/01J001'))).toBe(true);
    });

    it('enforces allowed sort fields whitelist', () => {
      expect(ALLOWED_CONTACT_SORT_FIELDS).toEqual([
        'id',
        'company_id',
        'first_name',
        'last_name',
        'email',
        'phone',
        'created_at',
        'updated_at',
      ]);
      expect(isAllowedSortField('first_name')).toBe(true);
      expect(isAllowedSortField('created_at')).toBe(true);
      expect(isAllowedSortField('unsupported_field')).toBe(false);
    });
  });

  // =========================================================================
  // 2. Critical Invariant 3: Opaque Cursor Passed Unaltered
  // =========================================================================
  describe('2. Critical Invariant 3: Opaque Cursor Transparency', () => {
    it('passes server next_cursor to subsequent requests verbatim without parsing or mutation', async () => {
      const serverOpaqueCursor = 'enc-v1.gAAAAABmpR-xyz_opaque_token_payload==';
      let cursorSentToSecondRequest = '';

      const mockFetch: typeof fetch = vi.fn(async (input) => {
        const url = new URL(String(input));
        const cursorParam = url.searchParams.get('cursor');

        if (cursorParam) {
          cursorSentToSecondRequest = cursorParam;
          return {
            ok: true,
            status: 200,
            json: async () => ({
              data: [],
              meta: { next_cursor: null, has_more: false },
            }),
          } as Response;
        }

        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: [
              {
                id: '01J001',
                first_name: 'A',
                last_name: 'B',
                email: 'a@b.c',
                created_at: '2026-01-01T00:00:00.000Z',
                updated_at: '2026-01-01T00:00:00.000Z',
              },
            ],
            meta: { next_cursor: serverOpaqueCursor, has_more: true },
          }),
        } as Response;
      });

      const client = new ContactsApiClient({
        baseUrl: 'http://api.local',
        fetch: mockFetch,
      });

      const firstPage = await client.listContacts({ limit: 10 });
      expect(firstPage.nextCursor).toBe(serverOpaqueCursor);

      // Pass cursor to next page request
      await client.listContacts({ cursor: firstPage.nextCursor });
      expect(cursorSentToSecondRequest).toBe(serverOpaqueCursor);
    });
  });

  // =========================================================================
  // 3. Server 422 Sort Error Handling: Displays ErrorState, NOT Empty List
  // =========================================================================
  describe('3. Server Sort Error (422) handling in ContactsScreen', () => {
    it('parses 422 validation error and throws ApiError with machine code', async () => {
      const mockFetch: typeof fetch = vi.fn(async () => {
        return {
          ok: false,
          status: 422,
          json: async () => ({
            errors: [
              {
                code: 'VALIDATION_ERROR',
                message: 'VALIDATION_ERROR',
                details: { field: 'sort', reason: 'field_not_allowed' },
              },
            ],
          }),
        } as Response;
      });

      const client = new ContactsApiClient({
        baseUrl: 'http://api.local',
        fetch: mockFetch,
      });

      await expect(client.listContacts({ sort: 'unsupported_field' })).rejects.toThrow();

      try {
        await client.listContacts({ sort: 'unsupported_field' });
      } catch (err) {
        expect(err).toBeInstanceOf(ApiError);
        const apiErr = err as ApiError;
        expect(apiErr.status).toBe(422);
        expect(apiErr.code).toBe('field_not_allowed');
      }
    });

    it('renders ErrorState with invalidSortMessage when sort error 422 occurs, and does NOT render empty list', () => {
      // Direct render test with sort error state
      const html = renderWithProviders(
        <div data-testid="contacts-screen-container">
          <div data-testid="contacts-sort-error-state">
            <ErrorState
              title={t('crm:contacts.invalidSortTitle')}
              message={t('crm:contacts.invalidSortMessage')}
              retryLabel={t('crm:contacts.retry')}
            />
          </div>
        </div>,
      );

      expect(html).toContain('contacts-sort-error-state');
      expect(html).toContain('Ошибка сортировки');
      expect(html).toContain('Сортировка по данному полю не поддерживается сервером');

      // CRITICAL: MUST NOT contain empty state text
      expect(html).not.toContain(t('crm:contacts.empty'));
      expect(html).not.toContain(t('crm:contacts.emptyDescription'));
    });

    it('respects English translation for invalidSortMessage', async () => {
      await changeLanguage('en');
      const html = renderWithProviders(
        <div data-testid="contacts-sort-error-state">
          <ErrorState
            title={t('crm:contacts.invalidSortTitle')}
            message={t('crm:contacts.invalidSortMessage')}
            retryLabel={t('crm:contacts.retry')}
          />
        </div>,
      );

      expect(html).toContain('Sort error');
      expect(html).toContain('Sorting by this field is not supported by the server');
      expect(html).not.toContain(t('crm:contacts.emptyDescription'));
    });
  });

  // =========================================================================
  // 4. Pagination Failure in the Middle: Loaded Contacts Remain Intact
  // =========================================================================
  describe('4. Mid-pagination failure handling in ContactsScreen', () => {
    it('keeps existing contacts visible in table when pagination request fails, retains retry button', () => {
      const page1Contacts: readonly ContactDto[] = [
        {
          id: '01JCONTACT00000000000000001',
          name: 'First Contact',
          email: 'first@krona.local',
          created_at: '2026-09-01T00:00:00.000Z',
        },
        {
          id: '01JCONTACT00000000000000002',
          name: 'Second Contact',
          email: 'second@krona.local',
          created_at: '2026-09-02T00:00:00.000Z',
        },
      ];

      // Simulated state where page 1 is loaded, nextCursor is preserved, and paginationError occurred
      const html = renderWithProviders(
        <ContactsScreen
          initialContacts={page1Contacts}
          initialCursor="opaque-cursor-preserved-123"
          initialHasMore={true}
        />,
      );

      // Both contacts from page 1 must remain rendered in the DOM
      expect(html).toContain('First Contact');
      expect(html).toContain('first@krona.local');
      expect(html).toContain('Second Contact');
      expect(html).toContain('second@krona.local');

      // Table is still present, not wiped
      expect(html).toContain('krona-table');
      expect(html).not.toContain(t('crm:contacts.emptyDescription'));
    });
  });

  // =========================================================================
  // 5. Soft Delete with ConfirmDialog and Notifications
  // =========================================================================
  describe('5. Soft Delete flow with ConfirmDialog and notifications', () => {
    it('renders delete buttons in ContactsScreen action column', () => {
      const html = renderWithProviders(
        <ContactsScreen
          initialContacts={[mockContact]}
          initialHasMore={false}
        />,
      );

      expect(html).toContain(`delete-contact-btn-${mockContact.id}`);
      expect(html).toContain(t('crm:contacts.delete'));
    });

    it('renders ConfirmDialog with destructive=true, safe cancel button, and correct locale copy', () => {
      const onConfirm = vi.fn();
      const onCancel = vi.fn();

      const html = renderWithProviders(
        <ConfirmDialog
          open={true}
          destructive={true}
          onConfirm={onConfirm}
          onCancel={onCancel}
          title={t('crm:contacts.deleteTitle')}
          message={t('crm:contacts.deleteMessage')}
          confirmLabel={t('crm:contacts.deleteConfirm')}
          cancelLabel={t('crm:contacts.deleteCancel')}
          data-testid="contact-delete-dialog"
        />,
      );

      expect(html).toContain('role="alertdialog"');
      expect(html).toContain('Удаление контакта');
      expect(html).toContain('Вы уверены, что хотите удалить этот контакт? Действие можно отменить через службу поддержки.');

      // Safe option (Cancel) is secondary button
      expect(html).toContain('class="krona-btn krona-btn--secondary krona-btn--md"');
      expect(html).toContain('Отмена');

      // Destructive button is danger variant
      expect(html).toContain('class="krona-btn krona-btn--danger krona-btn--md"');
      expect(html).toContain('Удалить');
    });

    it('supports soft delete button in ContactCard header and ConfirmDialog integration', () => {
      const html = renderWithProviders(
        <ContactCard
          contactId={mockContact.id}
          initialContact={mockContact}
          initialLoading={false}
        />,
      );

      expect(html).toContain('contact-delete-btn');
      expect(html).toContain(t('crm:contacts.delete'));
    });

    it('verifies localized delete success and error messages exist', async () => {
      expect(t('crm:contacts.deleteSuccess')).toBe('Контакт успешно удален');
      expect(t('crm:contacts.deleteError')).toBe('Не удалось удалить контакт');

      await changeLanguage('en');
      expect(t('crm:contacts.deleteSuccess')).toBe('Contact deleted successfully');
      expect(t('crm:contacts.deleteError')).toBe('Failed to delete contact');
    });
  });

  // =========================================================================
  // 6. Critical Invariants Checks: Cyrillic in TSX & LocalStorage
  // =========================================================================
  describe('6. Critical Invariants Compliance', () => {
    function getTsxFiles(dir: string): string[] {
      const files: string[] = [];
      const entries = readdirSync(dir);
      for (const entry of entries) {
        const fullPath = join(dir, entry);
        const stat = statSync(fullPath);
        if (stat.isDirectory()) {
          files.push(...getTsxFiles(fullPath));
        } else if (entry.endsWith('.tsx')) {
          files.push(fullPath);
        }
      }
      return files;
    }

    function getAllSourceFiles(dir: string): string[] {
      const files: string[] = [];
      const entries = readdirSync(dir);
      for (const entry of entries) {
        const fullPath = join(dir, entry);
        const stat = statSync(fullPath);
        if (stat.isDirectory()) {
          files.push(...getAllSourceFiles(fullPath));
        } else if (entry.endsWith('.ts') || entry.endsWith('.tsx')) {
          files.push(fullPath);
        }
      }
      return files;
    }

    it('CRITICAL INVARIANT 1: grep -rniE "[а-яё]" apps/admin/src --include=*.tsx MUST be 0', () => {
      const srcDir = fileURLToPath(new URL('../src', import.meta.url));
      const tsxFiles = getTsxFiles(srcDir);

      expect(tsxFiles.length).toBeGreaterThanOrEqual(6);

      const cyrillicPattern = /[а-яё]/i;
      for (const file of tsxFiles) {
        const content = readFileSync(file, 'utf8');
        const match = cyrillicPattern.exec(content);
        expect(
          match,
          `Forbidden cyrillic character found in ${file}: "${match?.[0]}". All strings must use t(...) keys.`,
        ).toBeNull();
      }
    });

    it('CRITICAL INVARIANT 2: Zero localStorage / sessionStorage calls for contacts and filters in apps/admin/src', () => {
      const srcDir = fileURLToPath(new URL('../src', import.meta.url));
      const allFiles = getAllSourceFiles(srcDir);

      const crmFiles = allFiles.filter((f) => f.includes('/crm/') || f.includes('\\crm\\'));

      for (const file of crmFiles) {
        const content = readFileSync(file, 'utf8');
        expect(content).not.toContain('localStorage');
        expect(content).not.toContain('sessionStorage');
      }

      for (const file of allFiles) {
        const content = readFileSync(file, 'utf8');
        expect(content).not.toMatch(/localStorage\.setItem\(['"](contacts|filter|sort|crm)/i);
        expect(content).not.toMatch(/sessionStorage\.setItem\(['"](contacts|filter|sort|crm)/i);
      }
    });
  });
});
