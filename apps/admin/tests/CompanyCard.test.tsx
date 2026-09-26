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
import { NotificationProvider } from '@krona/ui';

import { CompanyCard } from '../src/crm/CompanyCard.js';
import {
  CompaniesApiClient,
  CompanyHasContactsError,
  type CompanyDto,
} from '../src/crm/companies-api-client.js';
import { type ContactDto } from '../src/crm/contacts-api-client.js';
import { ContactCard } from '../src/crm/ContactCard.js';

const mockCompanyWithContacts: CompanyDto = {
  id: '01JCOMPANY00000000000000001',
  name: 'Acme Corporation',
  tax_number: '7701234567',
  custom_fields: {
    tier: 'Enterprise',
    industry: 'Manufacturing',
  },
  created_at: '2026-01-10T10:00:00.000Z',
  updated_at: '2026-01-15T12:00:00.000Z',
};

const mockCompanyWithoutContacts: CompanyDto = {
  id: '01JCOMPANY00000000000000002',
  name: 'Beta Global Services',
  tax_number: null,
  custom_fields: {},
  created_at: '2026-02-01T09:00:00.000Z',
  updated_at: '2026-02-01T09:00:00.000Z',
};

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

describe('KRONA-DEV-49 Company Card (W-49)', () => {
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
  // CRITICAL INVARIANT 2: Zero localStorage/sessionStorage usage
  // =========================================================================
  describe('Critical Invariant 2: Zero storage usage in CompanyCard', () => {
    it('ensures CompanyCard never touches localStorage or sessionStorage', () => {
      const cardFile = fileURLToPath(new URL('../src/crm/CompanyCard.tsx', import.meta.url));
      const content = readFileSync(cardFile, 'utf8');
      expect(content).not.toContain('localStorage');
      expect(content).not.toContain('sessionStorage');
    });
  });

  // =========================================================================
  // 1. View Mode Rendering (Russian and English)
  // =========================================================================
  describe('1. View Mode Rendering', () => {
    it('renders all company fields in Russian view mode', async () => {
      await changeLanguage('ru');
      const html = renderCompanyCard({
        companyId: mockCompanyWithContacts.id,
        initialCompany: mockCompanyWithContacts,
      });

      expect(html).toContain('data-testid="company-card"');
      expect(html).toContain('data-testid="company-card-title"');
      expect(html).toContain('Карточка компании');
      expect(html).toContain('data-testid="company-back-to-list-btn"');
      expect(html).toContain('Назад к списку');
      expect(html).toContain('data-testid="company-edit-btn"');
      expect(html).toContain('Редактировать');
      expect(html).toContain('data-testid="company-delete-btn"');
      expect(html).toContain('Удалить');

      // Fields
      expect(html).toContain('data-testid="company-field-name"');
      expect(html).toContain('Acme Corporation');
      expect(html).toContain('data-testid="company-field-tax-number"');
      expect(html).toContain('7701234567');

      // Custom fields
      expect(html).toContain('Дополнительные поля');
      expect(html).toContain('tier');
      expect(html).toContain('Enterprise');
      expect(html).toContain('industry');
      expect(html).toContain('Manufacturing');

      // Formatted dates
      const createdFormatted = formatDate(new Date(mockCompanyWithContacts.created_at));
      expect(html).toContain(createdFormatted);

      // Contacts section
      expect(html).toContain('data-testid="company-contacts-section"');
      expect(html).toContain('Связанные контакты');
      expect(html).toContain('data-testid="company-link-contact-btn"');
      expect(html).toContain('Привязать контакт');
    });

    it('keeps unreadable audit dates visible without crashing', async () => {
      await changeLanguage('ru');
      const invalidDate = 'not-a-company-card-date';
      const html = renderCompanyCard({
        companyId: mockCompanyWithContacts.id,
        initialCompany: {
          ...mockCompanyWithContacts,
          created_at: invalidDate,
          updated_at: invalidDate,
        },
      });

      expect(html).toContain(invalidDate);
    });

    it('renders company fields in English view mode', async () => {
      await changeLanguage('en');
      const html = renderCompanyCard({
        companyId: mockCompanyWithContacts.id,
        initialCompany: mockCompanyWithContacts,
      });

      expect(html).toContain('Company Details');
      expect(html).toContain('Back to list');
      expect(html).toContain('Edit');
      expect(html).toContain('Delete');
      expect(html).toContain('Custom fields');
      expect(html).toContain('Linked contacts');
      expect(html).toContain('Link contact');
    });

    it('renders placeholder dash for null tax number', async () => {
      await changeLanguage('ru');
      const html = renderCompanyCard({
        companyId: mockCompanyWithoutContacts.id,
        initialCompany: mockCompanyWithoutContacts,
      });

      expect(html).toContain('data-testid="company-field-tax-number"');
      expect(html).toContain('—');
      expect(html).toContain('Нет дополнительных полей');
    });

    it('renders loading state when initialLoading is true', async () => {
      await changeLanguage('ru');
      const html = renderCompanyCard({
        companyId: '01JCOMPANY00000000000000001',
        initialLoading: true,
      });

      expect(html).toContain('data-testid="company-card-loading"');
      expect(html).toContain('Загрузка компании...');
    });

    it('renders error state with retry on initialError', async () => {
      await changeLanguage('ru');
      const html = renderCompanyCard({
        companyId: '01JCOMPANY00000000000000001',
        initialError: 'Сетевая ошибка',
      });

      expect(html).toContain('data-testid="company-card-error"');
      expect(html).toContain('Ошибка загрузки');
      expect(html).toContain('Сетевая ошибка');
      expect(html).toContain('Повторить');
    });
  });

  // =========================================================================
  // 2. Edit Mode Rendering and Validation
  // =========================================================================
  describe('2. Edit Mode Rendering', () => {
    it('renders editing form inputs and buttons in Russian', async () => {
      await changeLanguage('ru');
      const html = renderCompanyCard({
        companyId: mockCompanyWithContacts.id,
        initialCompany: mockCompanyWithContacts,
        initialEditing: true,
      });

      expect(html).toContain('data-testid="company-edit-mode"');
      expect(html).toContain('data-testid="company-input-name"');
      expect(html).toContain('value="Acme Corporation"');
      expect(html).toContain('data-testid="company-input-tax-number"');
      expect(html).toContain('value="7701234567"');
      expect(html).toContain('data-testid="company-save-btn"');
      expect(html).toContain('Сохранить');
      expect(html).toContain('data-testid="company-cancel-btn"');
      expect(html).toContain('Отмена');
    });

    it('renders editing form in English', async () => {
      await changeLanguage('en');
      const html = renderCompanyCard({
        companyId: mockCompanyWithContacts.id,
        initialCompany: mockCompanyWithContacts,
        initialEditing: true,
      });

      expect(html).toContain('Save');
      expect(html).toContain('Cancel');
      expect(html).toContain('Enter company name');
    });
  });

  // =========================================================================
  // 3. Delete Company with Linked Contacts (CRITICAL INVARIANT 3)
  // =========================================================================
  describe('3. Delete Company and Human-friendly Error Handling (CRITICAL INVARIANT 3)', () => {
    it('verifies that deleting a company with linked contacts throws CompanyHasContactsError and displays human explanation without raw error codes', async () => {
      await changeLanguage('ru');
      const client = new CompaniesApiClient();

      // Attempting deleteCompany on company 1 with linked contacts throws CompanyHasContactsError
      try {
        await client.deleteCompany('01JCOMPANY00000000000000001');
        expect.fail('Should have thrown CompanyHasContactsError');
      } catch (err: unknown) {
        expect(err).toBeInstanceOf(CompanyHasContactsError);
        expect((err as CompanyHasContactsError).code).toBe('contacts_linked');
      }

      // Check the text that CompanyCard renders when deletion is blocked
      const html = renderCompanyCard({
        companyId: '01JCOMPANY00000000000000001',
        initialCompany: mockCompanyWithContacts,
        initialDeleteBlockedOpen: true,
      });

      // The modal title and message keys from i18n
      expect(i18n.t('crm:companies.card.deleteBlockedTitle')).toBe('Невозможно удалить компанию');
      expect(i18n.t('crm:companies.card.deleteBlockedMessage')).toBe(
        'К компании привязаны активные контакты. Сначала отвяжите или перенесите контакты компании, чтобы её удалить.',
      );
      expect(i18n.t('crm:companies.card.goToContacts')).toBe('Перейти к контактам');

      // CRITICAL INVARIANT 3: Ensure NO raw error codes or exception texts are in user strings!
      const userBlockedMessage = i18n.t('crm:companies.card.deleteBlockedMessage');
      expect(userBlockedMessage).not.toContain('contacts_linked');
      expect(userBlockedMessage).not.toContain('409');
      expect(userBlockedMessage).not.toContain('Error');
      expect(userBlockedMessage).not.toContain('ConflictError');

      // The rendered HTML contains the blocked modal elements
      expect(html).toContain('data-testid="company-delete-blocked-title"');
      expect(html).toContain('Невозможно удалить компанию');
      expect(html).toContain('data-testid="company-delete-blocked-message"');
      expect(html).toContain('К компании привязаны активные контакты');
      expect(html).toContain('data-testid="company-delete-blocked-go-to-contacts-btn"');
      expect(html).toContain('Перейти к контактам');
    });

    it('verifies English translation for blocked deletion modal', async () => {
      await changeLanguage('en');
      expect(i18n.t('crm:companies.card.deleteBlockedTitle')).toBe('Cannot delete company');
      expect(i18n.t('crm:companies.card.deleteBlockedMessage')).toContain(
        'This company has active linked contacts. Please unlink or transfer company contacts before deleting it.',
      );
      expect(i18n.t('crm:companies.card.goToContacts')).toBe('Go to contacts');
    });

    it('successfully deletes a company without contacts in CompaniesApiClient', async () => {
      const client = new CompaniesApiClient();
      const created = await client.createCompany({ name: 'Disposable Co' });
      await expect(client.deleteCompany(created.id)).resolves.toBeUndefined();
      const check = await client.getCompany(created.id);
      expect(check).toBeNull();
    });
  });

  // =========================================================================
  // 4. Linked Contacts Section: list, link, unlink
  // =========================================================================
  describe('4. Company Linked Contacts Section', () => {
    it('supports listing, linking and unlinking contacts via CompaniesApiClient', async () => {
      const client = new CompaniesApiClient();

      // List contacts for company 1
      const initialContacts = await client.listCompanyContacts('01JCOMPANY00000000000000001');
      expect(initialContacts.items.length).toBeGreaterThanOrEqual(2);

      const contactId = initialContacts.items[0]!.id;

      // Unlink contact
      const unlinked = await client.unlinkContact(contactId);
      expect(unlinked.company_id).toBeNull();

      // Verify contact is no longer in company contacts list
      const afterUnlink = await client.listCompanyContacts('01JCOMPANY00000000000000001');
      expect(afterUnlink.items.some((c) => c.id === contactId)).toBe(false);

      // Re-link contact
      const relinked = await client.linkContact('01JCOMPANY00000000000000001', contactId);
      expect(relinked.company_id).toBe('01JCOMPANY00000000000000001');

      const afterRelink = await client.listCompanyContacts('01JCOMPANY00000000000000001');
      expect(afterRelink.items.some((c) => c.id === contactId)).toBe(true);
    });

    it('renders linked contacts modal in CompanyCard', async () => {
      await changeLanguage('ru');
      const html = renderCompanyCard({
        companyId: mockCompanyWithContacts.id,
        initialCompany: mockCompanyWithContacts,
        initialLinkModalOpen: true,
      });

      expect(html).toContain('data-testid="company-link-modal-title"');
      expect(html).toContain('Привязать контакт');
      expect(html).toContain('data-testid="company-link-search-input"');
      expect(html).toContain('data-testid="company-link-modal-submit-btn"');
    });
  });

  // =========================================================================
  // 5. ContactCard Integration with Company
  // =========================================================================
  describe('5. ContactCard Integration with Company and Navigation Link', () => {
    const mockContactWithCompany: ContactDto = {
      id: '01JCONTACT00000000000000001',
      name: 'John Doe',
      email: 'john@example.com',
      company_id: '01JCOMPANY00000000000000001',
      company: 'Acme Corporation',
      created_at: '2026-01-15T10:00:00.000Z',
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

    it('renders clickable link to company (#/crm/companies/:id) and action buttons in ContactCard', async () => {
      await changeLanguage('ru');
      const html = renderContactCard({
        contactId: mockContactWithCompany.id,
        initialContact: mockContactWithCompany,
      });

      expect(html).toContain('data-testid="contact-field-company"');
      expect(html).toContain('data-testid="contact-company-link"');
      expect(html).toContain('href="#/crm/companies/01JCOMPANY00000000000000001"');
      expect(html).toContain('Acme Corporation');

      // Change and Unlink buttons
      expect(html).toContain('data-testid="contact-change-company-btn"');
      expect(html).toContain('Изменить компанию');
      expect(html).toContain('data-testid="contact-unlink-company-btn"');
      expect(html).toContain('Отвязать компанию');
    });

    it('renders link company button when contact has no company', async () => {
      await changeLanguage('ru');
      const contactWithoutCompany: ContactDto = {
        id: '01JCONTACT00000000000000002',
        name: 'Bob Smith',
        email: 'bob@example.com',
        created_at: '2026-02-01T10:00:00.000Z',
      };

      const html = renderContactCard({
        contactId: contactWithoutCompany.id,
        initialContact: contactWithoutCompany,
      });

      expect(html).toContain('data-testid="contact-field-company"');
      expect(html).toContain('—');
      expect(html).toContain('data-testid="contact-link-company-btn"');
      expect(html).toContain('Привязать компанию');
    });
  });
});
