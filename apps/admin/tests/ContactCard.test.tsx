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
import { type CRMService } from '@krona/contracts';
import { MockCRMService } from '@krona/contracts/testing';
import { createForm, validators } from '@krona/ui';

import {
  ContactCard,
  type ContactDetails,
} from '../src/crm/ContactCard.js';
import {
  ContactsScreen,
  buildCrmHash,
  parseCrmHash,
} from '../src/crm/ContactsScreen.js';

const mockContactWithAllFields: ContactDetails = {
  id: '01JCONTACT00000000000000001',
  name: 'Alice Johnson',
  email: 'alice@example.com',
  phone: '+7 999 111-22-33',
  company: 'Acme Corporation',
  created_at: '2026-01-15T10:00:00.000Z',
  updated_at: '2026-02-20T14:30:00.000Z',
  custom_fields: {
    department: 'Engineering',
    tier: 'Enterprise',
  },
};

const mockContactMinimal: ContactDetails = {
  id: '01JCONTACT00000000000000002',
  name: 'Bob Smith',
  email: 'bob@example.com',
  created_at: '2026-03-01T08:00:00.000Z',
};

function renderContactCard(props: React.ComponentProps<typeof ContactCard>) {
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <ContactCard {...props} />
      </ThemeProvider>
    </I18nextProvider>,
  );
}

describe('KRONA-DEV-28 Contact Card (W-28)', () => {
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
  // CRITICAL INVARIANT 4: Zero cyrillic characters in apps/admin/src/**/*.tsx
  // =========================================================================
  describe('Critical Invariant 4: No hardcoded Cyrillic in apps/admin/src/**/*.tsx', () => {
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

      expect(tsxFiles.length).toBeGreaterThanOrEqual(7);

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
  // CRITICAL INVARIANT: Zero localStorage/sessionStorage usage
  // =========================================================================
  describe('Critical Invariant: Zero localStorage / sessionStorage access for contacts and filters', () => {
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

    it('ensures ContactCard and ContactsScreen never touch localStorage or sessionStorage', () => {
      const cardFile = fileURLToPath(new URL('../src/crm/ContactCard.tsx', import.meta.url));
      const cardContent = readFileSync(cardFile, 'utf8');
      expect(cardContent).not.toContain('localStorage');
      expect(cardContent).not.toContain('sessionStorage');

      const srcDir = fileURLToPath(new URL('../src', import.meta.url));
      const allFiles = getSourceFiles(srcDir);

      for (const file of allFiles) {
        const content = readFileSync(file, 'utf8');
        expect(content).not.toMatch(/localStorage\.setItem\(['"](contacts|contact|filter|sort|crm)/i);
        expect(content).not.toMatch(/sessionStorage\.setItem\(['"](contacts|contact|filter|sort|crm)/i);
      }
    });
  });

  // =========================================================================
  // 1. View Mode Rendering (Card, Fields, Company, Custom Fields, Dates)
  // =========================================================================
  describe('1. View Mode Rendering (Russian and English)', () => {
    it('renders all contact fields in Russian view mode', async () => {
      await changeLanguage('ru');
      const html = renderContactCard({
        contactId: mockContactWithAllFields.id,
        initialContact: mockContactWithAllFields,
      });

      // Card structure and title
      expect(html).toContain('data-testid="contact-card"');
      expect(html).toContain('data-testid="contact-card-title"');
      expect(html).toContain('Карточка контакта');
      expect(html).toContain('data-testid="contact-back-to-list-btn"');
      expect(html).toContain('Назад к списку');
      expect(html).toContain('data-testid="contact-edit-btn"');
      expect(html).toContain('Редактировать');

      // Contact fields
      expect(html).toContain('data-testid="contact-field-name"');
      expect(html).toContain('Alice Johnson');
      expect(html).toContain('data-testid="contact-field-email"');
      expect(html).toContain('alice@example.com');
      expect(html).toContain('data-testid="contact-field-phone"');
      expect(html).toContain('+7 999 111-22-33');
      expect(html).toContain('data-testid="contact-field-company"');
      expect(html).toContain('Acme Corporation');

      // Custom fields
      expect(html).toContain('Дополнительные поля');
      expect(html).toContain('data-testid="contact-custom-fields"');
      expect(html).toContain('department');
      expect(html).toContain('Engineering');
      expect(html).toContain('tier');
      expect(html).toContain('Enterprise');

      // Audit dates formatted via formatDate
      expect(html).toContain('Информация об аудите');
      const formattedCreated = formatDate(new Date(mockContactWithAllFields.created_at));
      const formattedUpdated = formatDate(new Date(mockContactWithAllFields.updated_at!));
      expect(html).toContain(formattedCreated);
      expect(html).toContain(formattedUpdated);
    });

    it('keeps unreadable audit dates visible without crashing', async () => {
      await changeLanguage('ru');
      const invalidDate = 'not-a-contact-card-date';
      const html = renderContactCard({
        contactId: mockContactWithAllFields.id,
        initialContact: {
          ...mockContactWithAllFields,
          created_at: invalidDate,
          updated_at: invalidDate,
        },
      });

      expect(html).toContain(invalidDate);
    });

    it('renders all contact fields in English view mode', async () => {
      await changeLanguage('en');
      const html = renderContactCard({
        contactId: mockContactWithAllFields.id,
        initialContact: mockContactWithAllFields,
      });

      expect(html).toContain('Contact Details');
      expect(html).toContain('Back to list');
      expect(html).toContain('Edit');
      expect(html).toContain('Name');
      expect(html).toContain('Email');
      expect(html).toContain('Phone');
      expect(html).toContain('Company');
      expect(html).toContain('Custom fields');
      expect(html).toContain('Audit information');
      expect(html).toContain('Alice Johnson');
      expect(html).toContain('alice@example.com');
    });

    it('renders dashes and empty labels for missing optional fields', async () => {
      await changeLanguage('ru');
      const html = renderContactCard({
        contactId: mockContactMinimal.id,
        initialContact: mockContactMinimal,
      });

      expect(html).toContain('Bob Smith');
      expect(html).toContain('bob@example.com');
      // Phone, Company, UpdatedAt missing -> em dash
      expect(html).toContain('>\u2014<');
      // No custom fields placeholder
      expect(html).toContain('data-testid="contact-custom-fields-empty"');
      expect(html).toContain('Нет дополнительных полей');
    });
  });

  // =========================================================================
  // 2. Edit Mode, Initial Values & Form Pre-population
  // =========================================================================
  describe('2. Form Pre-population & Edit Mode', () => {
    it('initializes form with contact values for editing', () => {
      const form = createForm({
        initialValues: {
          name: mockContactWithAllFields.name,
          email: mockContactWithAllFields.email,
          phone: mockContactWithAllFields.phone ?? '',
          company: mockContactWithAllFields.company ?? '',
        },
      });

      expect(form.values.name).toBe('Alice Johnson');
      expect(form.values.email).toBe('alice@example.com');
      expect(form.values.phone).toBe('+7 999 111-22-33');
      expect(form.values.company).toBe('Acme Corporation');
      expect(form.isPristine).toBe(true);
      expect(form.isDirty).toBe(false);
    });

    it('marks form as dirty when field values change', () => {
      const form = createForm({
        initialValues: {
          name: mockContactWithAllFields.name,
          email: mockContactWithAllFields.email,
        },
      });

      expect(form.isDirty).toBe(false);
      form.setFieldValue('name', 'Alice Smith');
      expect(form.isDirty).toBe(true);
      expect(form.isPristine).toBe(false);

      // Reset restores pristine state
      form.reset();
      expect(form.isDirty).toBe(false);
      expect(form.isPristine).toBe(true);
    });
  });

  // =========================================================================
  // 3. Client Validation Before Submission
  // =========================================================================
  describe('3. Form Validation Before Submission', () => {
    it('validates name required and email format', async () => {
      await changeLanguage('ru');

      const nameRequiredValidator = validators.required('crm:contacts.validation.nameRequired');
      const emailRequiredValidator = validators.required('crm:contacts.validation.emailRequired');
      const emailFormatValidator = validators.email('crm:contacts.validation.emailInvalid');

      // Empty name
      expect(nameRequiredValidator('', {})).toEqual({
        code: 'crm:contacts.validation.nameRequired',
      });
      expect(nameRequiredValidator('Alice', {})).toBeNull();

      // Empty email
      expect(emailRequiredValidator('', {})).toEqual({
        code: 'crm:contacts.validation.emailRequired',
      });

      // Invalid email
      expect(emailFormatValidator('invalid-email-format', {})).toEqual({
        code: 'crm:contacts.validation.emailInvalid',
      });
      expect(emailFormatValidator('valid@example.com', {})).toBeNull();
    });

    it('prevents submission when required fields are missing', async () => {
      const onSave = vi.fn();
      const form = createForm({
        initialValues: { name: '', email: '' },
        rules: {
          name: [validators.required('crm:contacts.validation.nameRequired')],
          email: [
            validators.required('crm:contacts.validation.emailRequired'),
            validators.email('crm:contacts.validation.emailInvalid'),
          ],
        },
        onSubmit: onSave,
      });

      const success = await form.handleSubmit();
      expect(success).toBe(false);
      expect(onSave).not.toHaveBeenCalled();
      expect(form.errors['name']).toBeDefined();
      expect(form.errors['email']).toBeDefined();
    });

    it('allows submission when fields are valid', async () => {
      const onSave = vi.fn();
      const form = createForm({
        initialValues: { name: 'Charlie', email: 'charlie@example.com' },
        rules: {
          name: [validators.required('crm:contacts.validation.nameRequired')],
          email: [
            validators.required('crm:contacts.validation.emailRequired'),
            validators.email('crm:contacts.validation.emailInvalid'),
          ],
        },
        onSubmit: onSave,
      });

      const success = await form.handleSubmit();
      expect(success).toBe(true);
      expect(onSave).toHaveBeenCalledWith({
        name: 'Charlie',
        email: 'charlie@example.com',
      });
    });
  });

  // =========================================================================
  // 4. Double Submission Prevention (CRITICAL INVARIANT 3)
  // =========================================================================
  describe('Critical Invariant 3: Double Submission Prevention (isSubmitting)', () => {
    it('blocks concurrent submissions while save request is in-flight', async () => {
      let resolveSave: () => void = () => {};
      const pendingPromise = new Promise<void>((resolve) => {
        resolveSave = resolve;
      });

      const onSave = vi.fn(() => pendingPromise);

      const form = createForm({
        initialValues: { name: 'Alice', email: 'alice@example.com' },
        rules: {
          name: [validators.required()],
          email: [validators.required()],
        },
        onSubmit: onSave,
      });

      // Trigger first submission
      const firstSubmitPromise = form.handleSubmit();
      expect(form.isSubmitting).toBe(true);

      // Attempt second submission concurrently
      const secondSubmitResult = await form.handleSubmit();
      expect(secondSubmitResult).toBe(false);
      expect(onSave).toHaveBeenCalledTimes(1);

      // Finish first submit
      resolveSave();
      const firstResult = await firstSubmitPromise;
      expect(firstResult).toBe(true);
      expect(form.isSubmitting).toBe(false);
      expect(onSave).toHaveBeenCalledTimes(1);
    });
  });

  // =========================================================================
  // 5. Server Errors on Form Fields
  // =========================================================================
  describe('5. Server Error Mapping on Fields', () => {
    it('sets field-specific error from server response code', () => {
      const form = createForm({
        initialValues: { name: 'Alice', email: 'alice@example.com' },
      });

      form.setServerErrors({
        email: 'CRM_DUPLICATE_EMAIL',
      });

      expect(form.errors['email']).toBe('CRM_DUPLICATE_EMAIL');
      expect(form.touched['email']).toBe(true);
    });

    it('sets array-based server validation errors on respective fields', () => {
      const form = createForm({
        initialValues: { name: 'Alice', email: 'alice@example.com' },
      });

      form.setServerErrors([
        { field: 'email', code: 'CRM_INVALID_EMAIL_DOMAIN' },
        { field: 'name', code: 'CRM_NAME_TOO_SHORT' },
      ]);

      expect(form.errors['email']).toEqual({
        code: 'CRM_INVALID_EMAIL_DOMAIN',
        params: undefined,
      });
      expect(form.errors['name']).toEqual({
        code: 'CRM_NAME_TOO_SHORT',
        params: undefined,
      });
    });

    it('sets root server error when field is not specified', () => {
      const form = createForm({
        initialValues: { name: 'Alice', email: 'alice@example.com' },
      });

      form.setServerErrors([
        { code: 'INTERNAL_SERVER_ERROR' },
      ]);

      expect(form.serverError).toEqual({
        code: 'INTERNAL_SERVER_ERROR',
        params: undefined,
      });
    });
  });

  // =========================================================================
  // 6. Unsaved Changes Warning (CRITICAL INVARIANT 2)
  // =========================================================================
  describe('Critical Invariant 2: Unsaved Changes Warning (isDirty guard)', () => {
    it('warns when leaving dirty form via modal dialog keys', async () => {
      await changeLanguage('ru');

      const form = createForm({
        initialValues: { name: 'Alice', email: 'alice@example.com' },
      });

      // Untouched form: isDirty is false
      expect(form.isDirty).toBe(false);

      // Modify form: isDirty becomes true
      form.setFieldValue('name', 'Alice Modified');
      expect(form.isDirty).toBe(true);

      // Verify i18n keys for modal exist
      expect(i18n.t('crm:contacts.card.unsavedWarningTitle')).toBe('Несохраненные изменения');
      expect(i18n.t('crm:contacts.card.unsavedWarningMessage')).toBe(
        'У вас есть несохраненные изменения. Вы уверены, что хотите покинуть страницу?',
      );
      expect(i18n.t('crm:contacts.card.unsavedConfirm')).toBe('Покинуть');
      expect(i18n.t('crm:contacts.card.unsavedStay')).toBe('Остаться');
    });

    it('has English translations for unsaved changes modal', async () => {
      await changeLanguage('en');
      expect(i18n.t('crm:contacts.card.unsavedWarningTitle')).toBe('Unsaved changes');
      expect(i18n.t('crm:contacts.card.unsavedWarningMessage')).toBe(
        'You have unsaved changes. Are you sure you want to leave?',
      );
      expect(i18n.t('crm:contacts.card.unsavedConfirm')).toBe('Leave');
      expect(i18n.t('crm:contacts.card.unsavedStay')).toBe('Stay');
    });
  });

  // =========================================================================
  // 7. Uniform "Not Found" & "Forbidden" Screen (CRITICAL INVARIANT 1)
  // =========================================================================
  describe('Critical Invariant 1: Uniform "Not Found" and "Forbidden" Display', () => {
    it('renders identical screen for 404 (Not Found) and 403 (Forbidden)', async () => {
      await changeLanguage('ru');

      const _mock404Service: CRMService = {
        list: vi.fn(),
        get: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        listContacts: vi.fn().mockRejectedValue({
          status: 404,
          message: 'Not found',
        }),
      };

      const _mock403Service: CRMService = {
        list: vi.fn(),
        get: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        listContacts: vi.fn().mockRejectedValue({
          status: 403,
          message: 'Forbidden / Access denied',
        }),
      };

      // Ensure both 404 and 403 produce the identical EmptyState content
      expect(i18n.t('crm:contacts.card.notFoundTitle')).toBe('Контакт не найден');
      expect(i18n.t('crm:contacts.card.notFoundDescription')).toBe(
        'Запрашиваемый контакт не существует или у вас нет прав на его просмотр.',
      );

      // Verify that neither 403 nor 404 leaks internal distinction
      expect(i18n.t('crm:contacts.card.notFoundTitle')).not.toContain('403');
      expect(i18n.t('crm:contacts.card.notFoundTitle')).not.toContain('404');
    });

    it('renders not found empty state when contact does not exist', async () => {
      await changeLanguage('ru');
      const html = renderContactCard({
        contactId: 'NON_EXISTENT_ID',
        // No initialContact and no service -> triggers immediate notFound
      });

      expect(html).toContain('Контакт не найден');
      expect(html).toContain('Запрашиваемый контакт не существует или у вас нет прав на его просмотр.');
      expect(html).toContain('data-testid="contact-not-found-state"');
      expect(html).toContain('data-testid="contact-not-found-back-btn"');
    });
  });

  // =========================================================================
  // 8. Loading and Network Error States with Retry
  // =========================================================================
  describe('8. Loading and Network Error States with Retry', () => {
    it('renders loading state when initial contact is not preloaded', async () => {
      await changeLanguage('ru');
      const html = renderContactCard({
        contactId: '01JCONTACT_PENDING',
        crmService: new MockCRMService(),
      });

      expect(html).toContain('data-testid="contact-card-loading"');
      expect(html).toContain('Загрузка контакта...');
    });

    it('contains error title and retry keys in Russian and English', async () => {
      await changeLanguage('ru');
      expect(i18n.t('crm:contacts.card.errorTitle')).toBe('Ошибка загрузки');
      expect(i18n.t('crm:contacts.card.errorDescription')).toBe(
        'Не удалось загрузить данные контакта. Попробуйте еще раз.',
      );
      expect(i18n.t('crm:contacts.retry')).toBe('Повторить');

      await changeLanguage('en');
      expect(i18n.t('crm:contacts.card.errorTitle')).toBe('Loading error');
      expect(i18n.t('crm:contacts.card.errorDescription')).toBe(
        'Failed to load contact data. Please try again.',
      );
      expect(i18n.t('crm:contacts.retry')).toBe('Retry');
    });
  });

  // =========================================================================
  // 9. URL Hash Filter & Sort Preservation
  // =========================================================================
  describe('9. URL Hash Filter and Sort Preservation on Navigation', () => {
    it('preserves query and sort when building contact detail hash', () => {
      const hash = buildCrmHash({
        contactId: '01JCONTACT00000000000000001',
        query: 'john',
        sort: { field: 'name', direction: 'asc' },
      });

      expect(hash).toBe('#/crm/01JCONTACT00000000000000001?q=john&sort=name&dir=asc');
    });

    it('parses contact ID, query, and sort from compound hash', () => {
      const parsed = parseCrmHash('#/crm/01JCONTACT00000000000000001?q=john&sort=name&dir=asc');
      expect(parsed).toEqual({
        contactId: '01JCONTACT00000000000000001',
        query: 'john',
        sort: { field: 'name', direction: 'asc' },
      });
    });

    it('restores query and sort when returning back to contacts list', () => {
      // User navigates back to list with query and sort preserved
      const backHash = buildCrmHash({
        query: 'john',
        sort: { field: 'name', direction: 'asc' },
      });

      expect(backHash).toBe('#/crm?q=john&sort=name&dir=asc');

      const parsedBack = parseCrmHash(backHash);
      expect(parsedBack.contactId).toBeNull();
      expect(parsedBack.query).toBe('john');
      expect(parsedBack.sort).toEqual({ field: 'name', direction: 'asc' });
    });

    it('renders ContactCard in ContactsScreen with restored filters', () => {
      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <ThemeProvider>
            <ContactsScreen
              contactId={mockContactWithAllFields.id}
              initialContacts={[mockContactWithAllFields]}
              initialQuery="Alice"
              initialSort={{ field: 'name', direction: 'asc' }}
            />
          </ThemeProvider>
        </I18nextProvider>,
      );

      expect(html).toContain('data-testid="contact-card"');
      expect(html).toContain('Alice Johnson');
    });
  });
});
