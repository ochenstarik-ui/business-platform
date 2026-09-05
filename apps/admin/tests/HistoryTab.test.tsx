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
  i18n,
} from '@krona/config/i18n';
import { NotificationProvider, HistoryTimeline, type TimelineEntry } from '@krona/ui';
import type { Ulid, UtcInstant } from '@krona/core';

import { ContactCard, type ContactDetails } from '../src/crm/ContactCard.js';
import { CompanyCard } from '../src/crm/CompanyCard.js';
import {
  ContactsApiClient,
  mockContactHistory,
} from '../src/crm/contacts-api-client.js';
import {
  CompaniesApiClient,
  mockCompanyHistory,
  type CompanyDto,
} from '../src/crm/companies-api-client.js';

const mockContact: ContactDetails = {
  id: '01JCONTACT00000000000000001',
  name: 'Alice Johnson',
  email: 'alice@example.com',
  phone: '+7 999 111-22-33',
  company: 'Acme Corporation',
  created_at: '2026-01-15T10:00:00.000Z',
  updated_at: '2026-02-20T14:30:00.000Z',
};

const mockCompany: CompanyDto = {
  id: '01JCOMPANY00000000000000001',
  name: 'Acme Corporation',
  tax_number: '7701234567',
  created_at: '2026-01-10T10:00:00.000Z',
  updated_at: '2026-01-15T12:00:00.000Z',
};

function renderContactCard(props: React.ComponentProps<typeof ContactCard>) {
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <NotificationProvider>
          <ContactCard {...props} />
        </NotificationProvider>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

function renderCompanyCard(props: React.ComponentProps<typeof CompanyCard>) {
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <NotificationProvider>
          <CompanyCard {...props} />
        </NotificationProvider>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

describe('KRONA-DEV-56 History Tab in CRM Cards (W-56)', () => {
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
  describe('Critical Invariant 1: No hardcoded Cyrillic in apps/admin/src/**/*.tsx', () => {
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

      expect(tsxFiles.length).toBeGreaterThanOrEqual(8);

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
  // CRITICAL INVARIANT 2: Zero localStorage/sessionStorage usage in apps/admin/src/crm
  // =========================================================================
  describe('Critical Invariant 2: Zero localStorage / sessionStorage in apps/admin/src/crm', () => {
    function getCrmFilesRecursively(dir: string): string[] {
      const files: string[] = [];
      const entries = readdirSync(dir);
      for (const entry of entries) {
        const fullPath = join(dir, entry);
        const stat = statSync(fullPath);
        if (stat.isDirectory()) {
          files.push(...getCrmFilesRecursively(fullPath));
        } else if (entry.endsWith('.ts') || entry.endsWith('.tsx')) {
          files.push(fullPath);
        }
      }
      return files;
    }

    it('ensures no storage access in apps/admin/src/crm', () => {
      const crmDir = fileURLToPath(new URL('../src/crm', import.meta.url));
      const files = getCrmFilesRecursively(crmDir);

      for (const filePath of files) {
        const content = readFileSync(filePath, 'utf8');
        expect(content).not.toContain('localStorage');
        expect(content).not.toContain('sessionStorage');
      }
    });
  });

  // =========================================================================
  // 1. ContactCard Tabs & History Timeline
  // =========================================================================
  describe('1. ContactCard Tabs and History Timeline', () => {
    it('renders Details and History tabs in ContactCard in Russian', async () => {
      await changeLanguage('ru');
      const html = renderContactCard({
        contactId: mockContact.id,
        initialContact: mockContact,
      });

      // Role tablist and tab buttons
      expect(html).toContain('role="tablist"');
      expect(html).toContain('role="tab"');
      expect(html).toContain('Основное');
      expect(html).toContain('История изменений');

      // By default, details tab is active and visible
      expect(html).toContain('data-testid="contact-view-mode"');
      expect(html).toContain('Alice Johnson');
    });

    it('renders Details and History tabs in ContactCard in English', async () => {
      await changeLanguage('en');
      const html = renderContactCard({
        contactId: mockContact.id,
        initialContact: mockContact,
      });

      expect(html).toContain('Details');
      expect(html).toContain('Change history');
    });

    it('renders HistoryTimeline when initialTab is set to history', async () => {
      await changeLanguage('ru');
      const client = new ContactsApiClient();
      const html = renderContactCard({
        contactId: mockContact.id,
        initialContact: mockContact,
        initialTab: 'history',
        initialHistory: mockContactHistory,
        crmService: client,
      });

      expect(html).toContain('data-testid="contact-history-section"');
      expect(html).toContain('krona-timeline');
      // Should display items from mockContactHistory
      expect(html).toContain('krona-timeline-item');
      expect(html).toContain('Email');
    });
  });

  // =========================================================================
  // 2. CompanyCard Tabs & History Timeline
  // =========================================================================
  describe('2. CompanyCard Tabs and History Timeline', () => {
    it('renders all three tabs (Details, Linked Contacts, History) in Russian', async () => {
      await changeLanguage('ru');
      const html = renderCompanyCard({
        companyId: mockCompany.id,
        initialCompany: mockCompany,
      });

      expect(html).toContain('role="tablist"');
      expect(html).toContain('Основное');
      expect(html).toContain('Связанные контакты');
      expect(html).toContain('История изменений');

      // Default active tab is details
      expect(html).toContain('data-testid="company-view-mode"');
      expect(html).toContain('Acme Corporation');
    });

    it('renders all three tabs in English', async () => {
      await changeLanguage('en');
      const html = renderCompanyCard({
        companyId: mockCompany.id,
        initialCompany: mockCompany,
      });

      expect(html).toContain('Details');
      expect(html).toContain('Linked contacts');
      expect(html).toContain('Change history');
    });

    it('renders HistoryTimeline in CompanyCard when initialTab is history', async () => {
      await changeLanguage('ru');
      const client = new CompaniesApiClient();
      const html = renderCompanyCard({
        companyId: mockCompany.id,
        initialCompany: mockCompany,
        initialTab: 'history',
        initialHistory: mockCompanyHistory,
        companiesService: client,
      });

      expect(html).toContain('data-testid="company-history-section"');
      expect(html).toContain('krona-timeline');
      expect(html).toContain('krona-timeline-item');
      expect(html).toContain('ИНН');
      expect(html).toContain('New Company Name');
    });
  });

  // =========================================================================
  // 3. Cursor Pagination in API Clients
  // =========================================================================
  describe('3. Cursor pagination in getContactHistory and getCompanyHistory', () => {
    it('supports cursor-based pagination in ContactsApiClient.getContactHistory', async () => {
      const customMockHistory: TimelineEntry[] = [
        {
          field: 'first_name',
          actorId: '01JACTOR00000000000000001' as Ulid,
          occurredAt: new Date('2026-03-05T12:00:00.000Z') as UtcInstant,
          eventId: '01JEVENT00000000000000001' as Ulid,
          from: { kind: 'value', value: 'Alice' },
          to: { kind: 'value', value: 'Alicia' },
          collapsedCount: 1,
        },
        {
          field: 'phone',
          actorId: '01JACTOR00000000000000001' as Ulid,
          occurredAt: new Date('2026-03-01T10:00:00.000Z') as UtcInstant,
          eventId: '01JEVENT00000000000000002' as Ulid,
          from: { kind: 'absent' },
          to: { kind: 'value', value: '+7 999 111-22-33' },
          collapsedCount: 1,
        },
      ];

      const client = new ContactsApiClient({
        mockHistory: customMockHistory,
      });

      // Page 1
      const page1 = await client.getContactHistory('test-id', { limit: 1 });
      expect(page1.items).toHaveLength(1);
      expect(page1.items[0]?.field).toBe('first_name');
      expect(page1.hasMore).toBe(true);
      expect(page1.nextCursor).toBeTruthy();

      // Page 2
      const page2 = await client.getContactHistory('test-id', {
        limit: 1,
        cursor: page1.nextCursor,
      });
      expect(page2.items).toHaveLength(1);
      expect(page2.items[0]?.field).toBe('phone');
      expect(page2.hasMore).toBe(false);
    });

    it('supports cursor-based pagination in CompaniesApiClient.getCompanyHistory', async () => {
      const customCompanyMock: TimelineEntry[] = [
        {
          field: 'name',
          actorId: '01JACTOR00000000000000001' as Ulid,
          occurredAt: new Date('2026-03-05T12:00:00.000Z') as UtcInstant,
          eventId: '01JEVENTCOMP00000000000001' as Ulid,
          from: { kind: 'value', value: 'Alpha' },
          to: { kind: 'value', value: 'Beta' },
          collapsedCount: 1,
        },
        {
          field: 'tax_number',
          actorId: '01JACTOR00000000000000001' as Ulid,
          occurredAt: new Date('2026-03-01T10:00:00.000Z') as UtcInstant,
          eventId: '01JEVENTCOMP00000000000002' as Ulid,
          from: { kind: 'absent' },
          to: { kind: 'value', value: '1234567890' },
          collapsedCount: 1,
        },
      ];

      const client = new CompaniesApiClient({
        mockHistory: customCompanyMock,
      });

      const page1 = await client.getCompanyHistory('comp-id', { limit: 1 });
      expect(page1.items).toHaveLength(1);
      expect(page1.items[0]?.field).toBe('name');
      expect(page1.hasMore).toBe(true);

      const page2 = await client.getCompanyHistory('comp-id', {
        limit: 1,
        cursor: page1.nextCursor,
      });
      expect(page2.items).toHaveLength(1);
      expect(page2.items[0]?.field).toBe('tax_number');
      expect(page2.hasMore).toBe(false);
    });

    it('renders load more footer when hasMore is true in HistoryTimeline', () => {
      const entries: TimelineEntry[] = [
        {
          field: 'email',
          actorId: '01JACTOR00000000000000001' as Ulid,
          occurredAt: new Date('2026-03-01T10:00:00.000Z') as UtcInstant,
          eventId: '01JEVENT00000000000000001' as Ulid,
          from: { kind: 'value', value: 'old@test.com' },
          to: { kind: 'value', value: 'new@test.com' },
          collapsedCount: 1,
        },
      ];

      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <HistoryTimeline entries={entries} hasMore={true} />
        </I18nextProvider>,
      );

      expect(html).toContain('krona-timeline-footer');
      expect(html).toContain('Загрузить более старые записи');
    });
  });

  // =========================================================================
  // 4. Empty History State
  // =========================================================================
  describe('4. Empty History State', () => {
    it('renders distinct EmptyState when entity has no changes recorded', async () => {
      await changeLanguage('ru');
      const emptyClient = new ContactsApiClient({
        mockHistory: [],
      });

      const html = renderContactCard({
        contactId: mockContact.id,
        initialContact: mockContact,
        initialTab: 'history',
        crmService: emptyClient,
      });

      expect(html).toContain('krona-timeline--empty');
      expect(html).toContain('История пуста');
      expect(html).toContain('Пока нет зафиксированных изменений для этой записи');
      expect(html).not.toContain('undefined');
    });

    it('renders empty state in English', async () => {
      await changeLanguage('en');
      const emptyClient = new ContactsApiClient({
        mockHistory: [],
      });

      const html = renderContactCard({
        contactId: mockContact.id,
        initialContact: mockContact,
        initialTab: 'history',
        crmService: emptyClient,
      });

      expect(html).toContain('History is empty');
      expect(html).toContain('No changes recorded for this item yet');
    });
  });

  // =========================================================================
  // 5. Redacted / Sensitive Fields
  // =========================================================================
  describe('5. Redacted / Sensitive Fields without leakage', () => {
    it('safely renders redacted fields without leaking sensitive values', () => {
      const redactedEntry: TimelineEntry = {
        field: 'tax_number',
        fieldLabel: 'ИНН',
        actorId: '01JACTOR00000000000000001' as Ulid,
        occurredAt: new Date('2026-03-01T10:00:00.000Z') as UtcInstant,
        eventId: '01JEVENT00000000000000001' as Ulid,
        from: { kind: 'redacted' },
        to: { kind: 'redacted' },
        collapsedCount: 1,
      };

      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <HistoryTimeline entries={[redactedEntry]} />
        </I18nextProvider>,
      );

      expect(html).toContain('krona-timeline-item--redacted');
      expect(html).toContain('krona-timeline-redacted');
      expect(html).toContain('Значение скрыто');
      expect(html).toContain('Чувствительные данные защищены политикой безопасности');

      // Value must never leak into HTML
      expect(html).not.toContain('secret');
      expect(html).not.toContain('undefined');
    });
  });

  // =========================================================================
  // 6. Loading Error State and Retry
  // =========================================================================
  describe('6. Loading Error State and Retry Callback', () => {
    it('renders ErrorState with onRetry callback when history loading fails', () => {
      const onRetryMock = vi.fn();
      const errorMessage = 'Не удалось загрузить историю изменений';

      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <HistoryTimeline error={errorMessage} onRetry={onRetryMock} />
        </I18nextProvider>,
      );

      expect(html).toContain('krona-timeline--error');
      expect(html).toContain(errorMessage);
      expect(html).toContain('Повторить');
    });
  });
});
