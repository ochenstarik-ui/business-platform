import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { render, screen, cleanup } from '@testing-library/react';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ThemeProvider } from '@krona/config';
import {
  I18nextProvider,
  changeLanguage,
  i18n,
} from '@krona/config/i18n';
import { NotificationProvider } from '@krona/ui';

import {
  CompaniesScreen,
  parseCompaniesHash,
  buildCompaniesHash,
} from '../src/crm/CompaniesScreen.js';
import {
  CompaniesApiClient,
  CompanyHasContactsError,
  type CompanyDto,
} from '../src/crm/companies-api-client.js';

const mockCompanies: readonly CompanyDto[] = [
  {
    id: '01JCOMPANY00000000000000001',
    name: 'Tech Innovations Ltd',
    tax_number: '7701234567',
    custom_fields: { industry: 'IT' },
    created_at: '2026-01-10T10:00:00.000Z',
    updated_at: '2026-01-10T10:00:00.000Z',
  },
  {
    id: '01JCOMPANY00000000000000002',
    name: 'Global Logistics Co',
    tax_number: '7809876543',
    created_at: '2026-02-15T14:30:00.000Z',
    updated_at: '2026-02-15T14:30:00.000Z',
  },
  {
    id: '01JCOMPANY00000000000000003',
    name: 'Empty Enterprise',
    tax_number: null,
    created_at: '2026-03-01T08:00:00.000Z',
    updated_at: '2026-03-01T08:00:00.000Z',
  },
];

function renderCompaniesScreen(props: React.ComponentProps<typeof CompaniesScreen> = {}) {
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <NotificationProvider>
          <CompaniesScreen {...props} />
        </NotificationProvider>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

describe('KRONA-DEV-49 Companies Screen (W-49)', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
    if (typeof window !== 'undefined') {
      window.location.hash = '';
    }
  });

  afterEach(async () => {
    cleanup();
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
  // CRITICAL INVARIANT 2: Zero localStorage/sessionStorage usage for CRM
  // =========================================================================
  describe('Critical Invariant 2: Zero localStorage / sessionStorage access for companies and filters', () => {
    it('ensures CompaniesScreen, CompanyCard, and companies-api-client never access storage', () => {
      const files = [
        '../src/crm/CompaniesScreen.tsx',
        '../src/crm/CompanyCard.tsx',
        '../src/crm/companies-api-client.ts',
      ];

      for (const rel of files) {
        const full = fileURLToPath(new URL(rel, import.meta.url));
        const content = readFileSync(full, 'utf8');
        expect(content).not.toContain('localStorage');
        expect(content).not.toContain('sessionStorage');
      }
    });
  });

  // =========================================================================
  // 1. Hash Parsing and URL Hash Synchronization
  // =========================================================================
  describe('1. Hash parsing and synchronization', () => {
    it('parses empty hash into default state', () => {
      const parsed = parseCompaniesHash('');
      expect(parsed.companyId).toBeNull();
      expect(parsed.query).toBe('');
      expect(parsed.sort).toBeNull();
    });

    it('parses #/crm/companies with query and sort', () => {
      const parsed = parseCompaniesHash('#/crm/companies?q=Tech&sort=name&dir=asc');
      expect(parsed.companyId).toBeNull();
      expect(parsed.query).toBe('Tech');
      expect(parsed.sort).toEqual({ field: 'name', direction: 'asc' });
    });

    it('parses #/crm/companies/:id with company id', () => {
      const parsed = parseCompaniesHash('#/crm/companies/01JCOMPANY0001');
      expect(parsed.companyId).toBe('01JCOMPANY0001');
    });

    it('builds hash correctly from options', () => {
      const hash1 = buildCompaniesHash({ query: 'Global', sort: { field: 'created_at', direction: 'desc' } });
      expect(hash1).toBe('#/crm/companies?q=Global&sort=created_at&dir=desc');

      const hash2 = buildCompaniesHash({ companyId: '01JCOMPANY0002' });
      expect(hash2).toBe('#/crm/companies/01JCOMPANY0002');
    });
  });

  // =========================================================================
  // 2. Rendering CompaniesScreen (Russian & English)
  // =========================================================================
  describe('2. Table and Screen Rendering', () => {
    it('renders companies table with columns and tabs in Russian', async () => {
      await changeLanguage('ru');
      const html = renderCompaniesScreen({
        initialCompanies: mockCompanies,
      });

      expect(html).toContain('data-testid="companies-screen-container"');
      expect(html).toContain('data-testid="companies-title"');
      expect(html).toContain('Компании');
      expect(html).toContain('Контакты');
      expect(html).toContain('data-testid="create-company-btn"');
      expect(html).toContain('Создать компанию');
      expect(html).toContain('data-testid="companies-search-input"');

      // Columns
      expect(html).toContain('Название');
      expect(html).toContain('ИНН');
      expect(html).toContain('Дата создания');
      expect(html).toContain('Действия');

      // Rows
      expect(html).toContain('Tech Innovations Ltd');
      expect(html).toContain('7701234567');
      expect(html).toContain('Global Logistics Co');
      expect(html).toContain('7809876543');
      expect(html).toContain('Empty Enterprise');
      expect(html).toContain('—'); // For null tax_number
    });

    it('renders companies table with columns and tabs in English', async () => {
      await changeLanguage('en');
      const html = renderCompaniesScreen({
        initialCompanies: mockCompanies,
      });

      expect(html).toContain('Companies');
      expect(html).toContain('Contacts');
      expect(html).toContain('Create company');
      expect(html).toContain('Name');
      expect(html).toContain('Tax number');
      expect(html).toContain('Created at');
      expect(html).toContain('Actions');
    });

    it('keeps an unreadable company date visible without crashing', async () => {
      await changeLanguage('ru');
      const invalidDate = 'not-a-company-date';
      const html = renderCompaniesScreen({
        initialCompanies: [{ ...mockCompanies[0]!, created_at: invalidDate }],
      });

      expect(html).toContain(invalidDate);
    });

    it('renders empty state when companies list is empty', async () => {
      await changeLanguage('ru');
      const html = renderCompaniesScreen({
        initialCompanies: [],
      });

      expect(html).toContain('data-testid="companies-empty-state"');
      expect(html).toContain('Нет компаний');
      expect(html).toContain('Компании не найдены');
      expect(html).toContain('data-testid="empty-create-company-btn"');
    });

    it('renders error state and retry button on initial error', async () => {
      await changeLanguage('ru');
      const html = renderCompaniesScreen({
        initialCompanies: [],
        initialError: 'Сервер временно недоступен',
      });

      expect(html).toContain('Ошибка загрузки');
      expect(html).toContain('Сервер временно недоступен');
      expect(html).toContain('Повторить');
    });

    it('renders loading state when initialLoading is true', async () => {
      await changeLanguage('ru');
      const html = renderCompaniesScreen({
        initialLoading: true,
      });

      expect(html).toContain('data-testid="companies-loading-state"');
      expect(html).toContain('Загрузка компаний...');
    });

    it('renders load more button when initialHasMore is true', async () => {
      await changeLanguage('ru');
      const html = renderCompaniesScreen({
        initialCompanies: mockCompanies,
        initialHasMore: true,
        initialCursor: '01JCOMPANY00000000000000003',
      });

      expect(html).toContain('data-testid="companies-load-more-btn"');
      expect(html).toContain('Загрузить еще');
    });
  });

  // =========================================================================
  // 3. API Client Integration & Mock Fallback
  // =========================================================================
  describe('3. CompaniesApiClient functionality', () => {
    it('supports listing companies with pagination, filtering and sorting in mock fallback', async () => {
      const client = new CompaniesApiClient();
      const page = await client.listCompanies({ limit: 2 });

      expect(page.items.length).toBe(2);
      expect(page.hasMore).toBe(true);
      expect(page.nextCursor).toBeDefined();

      const nextPage = await client.listCompanies({ limit: 2, cursor: page.nextCursor });
      expect(nextPage.items.length).toBeGreaterThanOrEqual(1);
    });

    it('filters companies by query in mock fallback', async () => {
      const client = new CompaniesApiClient();
      const page = await client.listCompanies({ query: 'Ромашка' });

      expect(page.items.length).toBe(1);
      expect(page.items[0]!.name).toBe('ООО Ромашка');
    });

    it('creates and retrieves a new company', async () => {
      const client = new CompaniesApiClient();
      const created = await client.createCompany({
        name: 'Новая Компания',
        tax_number: '1234567890',
      });

      expect(created.id).toBeDefined();
      expect(created.name).toBe('Новая Компания');
      expect(created.tax_number).toBe('1234567890');

      const fetched = await client.getCompany(created.id);
      expect(fetched?.name).toBe('Новая Компания');
    });

    it('updates company name and tax number', async () => {
      const client = new CompaniesApiClient();
      const created = await client.createCompany({ name: 'Old Name' });
      const updated = await client.updateCompany(created.id, { name: 'Updated Name', tax_number: '999999' });

      expect(updated.name).toBe('Updated Name');
      expect(updated.tax_number).toBe('999999');
    });

    it('deletes company without contacts and throws CompanyHasContactsError when contacts are linked', async () => {
      const client = new CompaniesApiClient();

      // Company 1 has linked contacts in mock
      await expect(client.deleteCompany('01JCOMPANY00000000000000001')).rejects.toThrow(CompanyHasContactsError);

      // Create a standalone company with no contacts
      const standalone = await client.createCompany({ name: 'Standalone Co' });
      await expect(client.deleteCompany(standalone.id)).resolves.toBeUndefined();
      const check = await client.getCompany(standalone.id);
      expect(check).toBeNull();
    });
  });

  // =========================================================================
  // 4. Skipped Records Notice on Screen (Mutation 2 guard)
  // =========================================================================
  describe('4. Skipped records notice on screen', () => {
    it('renders visible notice on CompaniesScreen when list contains skipped records', async () => {
      await changeLanguage('ru');
      const stubService = {
        listCompanies: vi.fn().mockResolvedValue({
          items: mockCompanies,
          nextCursor: null,
          hasMore: false,
          skippedCount: 2,
          skippedReasons: [{ reason: 'invalid_format', field: 'tax_number' }],
        }),
      } as unknown as CompaniesApiClient;

      render(
        <I18nextProvider i18n={i18n}>
          <ThemeProvider>
            <NotificationProvider>
              <CompaniesScreen companiesService={stubService} />
            </NotificationProvider>
          </ThemeProvider>
        </I18nextProvider>,
      );

      const notice = await screen.findByTestId('companies-skipped-notice');
      expect(notice).toBeDefined();
      const textEl = screen.getByTestId('skipped-records-notice');
      expect(textEl.textContent).toMatch(/2|две/i);
      expect(textEl.textContent).toContain('3');
      expect(textEl.textContent).toContain('5');
    });
  });
});
