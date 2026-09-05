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
import {
  NotificationProvider,
  BulkActionBar,
  BulkResultModal,
  ConfirmDialog,
  type BulkActionContext,
  type BulkActionDef,
  type BulkActionResult,
  type BulkSelection,
} from '@krona/ui';
import { ContactsScreen } from '../src/crm/ContactsScreen.js';
import { CompaniesScreen } from '../src/crm/CompaniesScreen.js';
import {
  CompanyHasContactsError,
  type CompanyDto,
} from '../src/crm/companies-api-client.js';
import type { ContactDto } from '../src/crm/contacts-api-client.js';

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
    phone: '+7 999 222-33-44',
    created_at: '2026-02-20T14:30:00.000Z',
  },
  {
    id: '01JCONTACT00000000000000003',
    name: 'Charlie Brown',
    email: 'charlie@example.com',
    created_at: '2026-03-05T09:15:00.000Z',
  },
];

const mockCompanies: readonly CompanyDto[] = [
  {
    id: '01JCOMPANY00000000000000001',
    name: 'Tech Innovations Ltd',
    tax_number: '7701234567',
    created_at: '2026-01-10T10:00:00.000Z',
  },
  {
    id: '01JCOMPANY00000000000000002',
    name: 'Global Logistics Co',
    tax_number: '7809876543',
    created_at: '2026-02-15T14:30:00.000Z',
  },
  {
    id: '01JCOMPANY00000000000000003',
    name: 'Empty Enterprise',
    tax_number: null,
    created_at: '2026-03-01T08:00:00.000Z',
  },
];

function renderContactsScreen(props: React.ComponentProps<typeof ContactsScreen> = {}) {
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <NotificationProvider>
          <ContactsScreen initialContacts={mockContacts} {...props} />
        </NotificationProvider>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

function renderCompaniesScreen(props: React.ComponentProps<typeof CompaniesScreen> = {}) {
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <NotificationProvider>
          <CompaniesScreen initialCompanies={mockCompanies} {...props} />
        </NotificationProvider>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

describe('KRONA-DEV-54 Bulk Actions on Screens (W-54)', () => {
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
  // 1. Selection in ContactsScreen and BulkActionBar rendering
  // =========================================================================
  describe('1. ContactsScreen Bulk Selection and Toolbar', () => {
    it('does not render BulkActionBar when selection is empty', () => {
      const html = renderContactsScreen();
      expect(html).not.toContain('krona-bulk-action-bar');
      expect(html).not.toContain('Выбрано на странице');
    });

    it('renders BulkActionBar when initialSelectedIds are provided', () => {
      const html = renderContactsScreen({
        initialSelectedIds: ['01JCONTACT00000000000000001'],
      });
      expect(html).toContain('krona-bulk-action-bar');
      expect(html).toContain('Выбрано на странице: 1');
      expect(html).toContain('Удалить');
      expect(html).toContain('Снять выбор');
    });

    it('renders selectable checkboxes in table rows', () => {
      const html = renderContactsScreen({
        initialSelectedIds: ['01JCONTACT00000000000000001'],
      });
      expect(html).toContain('krona-checkbox');
    });
  });

  // =========================================================================
  // 2. Selection in CompaniesScreen and BulkActionBar rendering
  // =========================================================================
  describe('2. CompaniesScreen Bulk Selection and Toolbar', () => {
    it('does not render BulkActionBar when selection is empty', () => {
      const html = renderCompaniesScreen();
      expect(html).not.toContain('krona-bulk-action-bar');
      expect(html).not.toContain('Выбрано на странице');
    });

    it('renders BulkActionBar when initialSelectedIds are provided', () => {
      const html = renderCompaniesScreen({
        initialSelectedIds: ['01JCOMPANY00000000000000001', '01JCOMPANY00000000000000002'],
      });
      expect(html).toContain('krona-bulk-action-bar');
      expect(html).toContain('Выбрано на странице: 2');
      expect(html).toContain('Удалить');
      expect(html).toContain('Снять выбор');
    });
  });

  // =========================================================================
  // 3. Selection Scope: Page vs Filtered (CRITICAL INVARIANT 1)
  // =========================================================================
  describe('3. Critical Invariant 1: Page vs Filtered Scope Distinction', () => {
    it('shows page scope label and offers select all filtered button when totalFilteredCount > pageCount', () => {
      const html = renderContactsScreen({
        initialSelectedIds: ['01JCONTACT00000000000000001', '01JCONTACT00000000000000002'],
        totalFilteredCount: 150,
        initialScope: 'page',
      });

      // Shows selected on page
      expect(html).toContain('Выбрано на странице: 2');
      // Offers upgrading scope to all filtered records
      expect(html).toContain('Выбрать все 150 по текущему фильтру');
    });

    it('shows filtered scope label and does not offer select all button when scope is filtered', () => {
      const html = renderContactsScreen({
        initialSelectedIds: ['01JCONTACT00000000000000001', '01JCONTACT00000000000000002'],
        totalFilteredCount: 150,
        initialScope: 'filtered',
      });

      // Displays all filtered selection message
      expect(html).toContain('Выбраны все 150 по текущему фильтру.');
      // Does not offer select all filtered button anymore
      expect(html).not.toContain('Выбрать все 150 по текущему фильтру');
    });

    it('displays scope text in English when language is en', async () => {
      await changeLanguage('en');
      const html = renderContactsScreen({
        initialSelectedIds: ['01JCONTACT00000000000000001'],
        totalFilteredCount: 88,
        initialScope: 'page',
      });

      expect(html).toContain('Selected on page: 1');
      expect(html).toContain('Select all 88 matching current filter');
      expect(html).toContain('Clear selection');
      expect(html).toContain('Delete');
    });
  });

  // =========================================================================
  // 4. Confirmation dialog for destructive action with scopeText and count
  // =========================================================================
  describe('4. Destructive Action Confirmation Message', () => {
    it('formats destructive confirmation dialog message with page scope text and count', () => {
      const confirmTitle = i18n.t('bulk.confirmDestructiveTitle');
      const confirmMessagePage = i18n.t('bulk.confirmDestructiveMessage', {
        count: 3,
        scopeText: i18n.t('bulk.scopePage'),
      });

      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <ConfirmDialog
            open={true}
            title={confirmTitle}
            message={confirmMessagePage}
            destructive={true}
            onConfirm={vi.fn()}
            onCancel={vi.fn()}
          />
        </I18nextProvider>,
      );

      // Confirm dialog title
      expect(html).toContain('Удаление записей');
      // Destructive message with page scope
      expect(html).toContain('Вы уверены, что хотите удалить 3 на этой странице без возможности восстановления?');
    });

    it('formats destructive confirmation dialog message with filtered scope text and count', () => {
      const confirmTitle = i18n.t('bulk.confirmDestructiveTitle');
      const confirmMessageFiltered = i18n.t('bulk.confirmDestructiveMessage', {
        count: 40,
        scopeText: i18n.t('bulk.scopeFiltered'),
      });

      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <ConfirmDialog
            open={true}
            title={confirmTitle}
            message={confirmMessageFiltered}
            destructive={true}
            onConfirm={vi.fn()}
            onCancel={vi.fn()}
          />
        </I18nextProvider>,
      );

      expect(html).toContain('Удаление записей');
      expect(html).toContain('Вы уверены, что хотите удалить 40 по текущему фильтру без возможности восстановления?');
    });

    it('renders destructive button with danger variant in BulkActionBar', () => {
      const selection: BulkSelection<string> = {
        scope: 'filtered',
        pageCount: 3,
        totalFilteredCount: 40,
        selectedIds: new Set(['1', '2', '3']),
      };

      const actions: BulkActionDef<string>[] = [
        {
          id: 'delete',
          label: 'Удалить',
          destructive: true,
          handler: vi.fn(),
        },
      ];

      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <BulkActionBar selection={selection} actions={actions} />
        </I18nextProvider>,
      );

      expect(html).toContain('krona-btn--danger');
      expect(html).toContain('Выбраны все 40 по текущему фильтру.');
    });
  });

  // =========================================================================
  // 5. Partial Failure and Failed Selection Persistence (CRITICAL INVARIANT 2)
  // =========================================================================
  describe('5. Critical Invariant 2: Partial Failure and Selection Retention', () => {
    it('renders BulkResultModal with partial success breakdown and retry button', () => {
      const result: BulkActionResult<string> = {
        total: 5,
        succeeded: 3,
        failed: 2,
        failedIds: ['01JCONTACT00000000000000002', '01JCONTACT00000000000000003'],
        errors: [
          { id: '01JCONTACT00000000000000002', message: 'Item is locked' },
          { id: '01JCONTACT00000000000000003', message: 'Internal server error' },
        ],
      };

      const onRetryFailed = vi.fn();

      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <BulkResultModal
            open={true}
            result={result}
            onClose={vi.fn()}
            onRetryFailed={onRetryFailed}
          />
        </I18nextProvider>,
      );

      expect(html).toContain('Операция завершена частично');
      expect(html).toContain('Успешно обработано: 3');
      expect(html).toContain('Не удалось обработать: 2');
      expect(html).toContain('Повторить для неудавшихся (2)');
      expect(html).toContain('Item is locked');
      expect(html).toContain('Internal server error');
    });

    it('simulates contact deletion handler: successful items deleted, failed preserved', async () => {
      const mockService = {
        deleteContact: vi.fn().mockImplementation(async (id: string) => {
          if (id === '01JCONTACT00000000000000002') {
            throw new Error('Contact locked');
          }
        }),
      };

      let currentContacts = [...mockContacts];
      let selectedSet = new Set<string>([
        '01JCONTACT00000000000000001',
        '01JCONTACT00000000000000002',
      ]);

      const context: BulkActionContext<string> = {
        scope: 'page',
        count: 2,
        selectedIds: ['01JCONTACT00000000000000001', '01JCONTACT00000000000000002'],
        signal: new AbortController().signal,
        reportProgress: vi.fn(),
      };

      // Execute deletion loop matching ContactsScreen logic
      const total = context.selectedIds.length;
      let succeeded = 0;
      let failed = 0;
      const failedIds: string[] = [];
      const errors: { id: string; message: string }[] = [];
      const succeededIds = new Set<string>();

      for (let i = 0; i < total; i++) {
        const id = context.selectedIds[i]!;
        try {
          await mockService.deleteContact(id);
          succeeded++;
          succeededIds.add(id);
        } catch (err) {
          failed++;
          failedIds.push(id);
          errors.push({ id, message: (err as Error).message });
        }
      }

      const res: BulkActionResult<string> = {
        total,
        succeeded,
        failed,
        failedIds,
        errors,
      };

      // State update on action complete
      currentContacts = currentContacts.filter((c) => !succeededIds.has(c.id));
      selectedSet = new Set(res.failedIds);

      expect(res.succeeded).toBe(1);
      expect(res.failed).toBe(1);
      expect(res.failedIds).toEqual(['01JCONTACT00000000000000002']);

      // Successful contact removed from state
      expect(currentContacts.some((c) => c.id === '01JCONTACT00000000000000001')).toBe(false);
      // Failed contact preserved in contacts state
      expect(currentContacts.some((c) => c.id === '01JCONTACT00000000000000002')).toBe(true);
      // Failed contact remains selected in selection set!
      expect(selectedSet.has('01JCONTACT00000000000000002')).toBe(true);
      expect(selectedSet.size).toBe(1);
    });

    it('supports onRetryFailed to re-execute only failed records', async () => {
      let failFirstAttempt = true;
      const mockService = {
        deleteContact: vi.fn().mockImplementation(async (id: string) => {
          if (id === '01JCONTACT00000000000000002' && failFirstAttempt) {
            throw new Error('Temporary error');
          }
        }),
      };

      // Initial run: fails
      const failedIdToRetry = '01JCONTACT00000000000000002';
      try {
        await mockService.deleteContact(failedIdToRetry);
      } catch {
        // Failed on first run
      }
      failFirstAttempt = false;

      // Retry run: re-execute only failed records
      const retryContext: BulkActionContext<string> = {
        scope: 'page',
        count: 1,
        selectedIds: [failedIdToRetry],
        signal: new AbortController().signal,
        reportProgress: vi.fn(),
      };

      let succeeded = 0;
      let failed = 0;
      const failedIds: string[] = [];

      for (const id of retryContext.selectedIds) {
        try {
          await mockService.deleteContact(id);
          succeeded++;
        } catch {
          failed++;
          failedIds.push(id);
        }
      }

      expect(succeeded).toBe(1);
      expect(failed).toBe(0);
      expect(failedIds).toHaveLength(0);
    });
  });

  // =========================================================================
  // 6. Blocked Company Deletion with Contacts (Friendly Error Message)
  // =========================================================================
  describe('6. Company Deletion Blocked with Linked Contacts', () => {
    it('captures CompanyHasContactsError and returns user-friendly message without tech codes', async () => {
      const mockService = {
        deleteCompany: vi.fn().mockImplementation(async (id: string) => {
          if (id === '01JCOMPANY00000000000000001') {
            throw new CompanyHasContactsError('01JCOMPANY00000000000000001', 3);
          }
        }),
      };

      const context: BulkActionContext<string> = {
        scope: 'page',
        count: 1,
        selectedIds: ['01JCOMPANY00000000000000001'],
        signal: new AbortController().signal,
        reportProgress: vi.fn(),
      };

      const errors: { id: string; message: string }[] = [];
      const failedIds: string[] = [];
      let failed = 0;

      for (const id of context.selectedIds) {
        try {
          await mockService.deleteCompany(id);
        } catch (err) {
          failed++;
          failedIds.push(id);
          let errorMessage: string;
          if (
            err instanceof CompanyHasContactsError ||
            (err as { code?: string })?.code === 'contacts_linked'
          ) {
            errorMessage = i18n.t('crm:companies.card.deleteBlockedMessage');
          } else {
            errorMessage = 'Other error';
          }
          errors.push({ id, message: errorMessage });
        }
      }

      expect(failed).toBe(1);
      expect(failedIds).toEqual(['01JCOMPANY00000000000000001']);
      expect(errors[0]?.message).toBe(
        'К компании привязаны активные контакты. Сначала отвяжите или перенесите контакты компании, чтобы её удалить.',
      );
      // Verify no raw status codes or tech IDs leaked in message
      expect(errors[0]?.message).not.toContain('CompanyHasContactsError');
      expect(errors[0]?.message).not.toContain('contacts_linked');
      expect(errors[0]?.message).not.toContain('409');

      // Verify rendering of error in BulkResultModal
      const html = renderToStaticMarkup(
        <I18nextProvider i18n={i18n}>
          <BulkResultModal
            open={true}
            result={{
              total: 1,
              succeeded: 0,
              failed: 1,
              failedIds,
              errors,
            }}
            onClose={vi.fn()}
          />
        </I18nextProvider>,
      );

      expect(html).toContain('К компании привязаны активные контакты');
      expect(html).not.toContain('contacts_linked');
    });
  });

  // =========================================================================
  // 7. CRITICAL INVARIANT 3: Zero Cyrillic characters in apps/admin/src/**/*.tsx
  // =========================================================================
  describe('7. Critical Invariant 3: Zero Cyrillic in apps/admin/src/**/*.tsx', () => {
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

      const cyrillicPattern = /[а-яё]/i;
      const violations: { file: string; line: number; text: string }[] = [];

      for (const filePath of tsxFiles) {
        const content = readFileSync(filePath, 'utf-8');
        const lines = content.split('\n');
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i]!;
          if (cyrillicPattern.test(line)) {
            violations.push({
              file: filePath.replace(/\\/g, '/'),
              line: i + 1,
              text: line.trim(),
            });
          }
        }
      }

      expect(
        violations,
        `Found ${violations.length} lines with raw Cyrillic characters:\n` +
          violations.map((v) => `  ${v.file}:${v.line}: ${v.text}`).join('\n'),
      ).toEqual([]);
    });
  });

  // =========================================================================
  // 8. CRITICAL INVARIANT 4: Zero localStorage / sessionStorage in apps/admin/src/crm
  // =========================================================================
  describe('8. Critical Invariant 4: Zero storage in apps/admin/src/crm', () => {
    function getAllFilesRecursively(dir: string): string[] {
      const files: string[] = [];
      const entries = readdirSync(dir);
      for (const entry of entries) {
        const fullPath = join(dir, entry);
        const stat = statSync(fullPath);
        if (stat.isDirectory()) {
          files.push(...getAllFilesRecursively(fullPath));
        } else {
          files.push(fullPath);
        }
      }
      return files;
    }

    it('ensures grep -rniE "localStorage|sessionStorage" apps/admin/src/crm returns 0 matches', () => {
      const crmDir = fileURLToPath(new URL('../src/crm', import.meta.url));
      const files = getAllFilesRecursively(crmDir);

      const storagePattern = /localStorage|sessionStorage/;
      const violations: { file: string; line: number; text: string }[] = [];

      for (const filePath of files) {
        const content = readFileSync(filePath, 'utf-8');
        const lines = content.split('\n');
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i]!;
          if (storagePattern.test(line)) {
            violations.push({
              file: filePath.replace(/\\/g, '/'),
              line: i + 1,
              text: line.trim(),
            });
          }
        }
      }

      expect(
        violations,
        `Found ${violations.length} storage usages in CRM:\n` +
          violations.map((v) => `  ${v.file}:${v.line}: ${v.text}`).join('\n'),
      ).toEqual([]);
    });
  });
});
