import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

import {
  KNOWN_API_ERROR_REASONS,
  getHumanError,
  describeHumanError,
  hasReasonTranslation,
  formatSkippedNotice,
  ErrorBanner,
  SkippedRecordsNotice,
  errorsRu,
  errorsEn,
} from '../src/errors/index.js';
import { I18nextProvider, changeLanguage, i18n } from '@krona/config/i18n';
import { ThemeProvider } from '@krona/config';
import { NotificationProvider } from '@krona/ui';
import { CompaniesScreen } from '../src/crm/CompaniesScreen.js';
import type { CompaniesApiClient } from '../src/crm/companies-api-client.js';

function renderWithI18n(ui: React.ReactElement) {
  const res = render(<I18nextProvider i18n={i18n}>{ui}</I18nextProvider>);
  return {
    ...res,
    rerender: (nextUi: React.ReactElement) =>
      res.rerender(<I18nextProvider i18n={i18n}>{nextUi}</I18nextProvider>),
  };
}

describe('Automated audit of reachable API error reasons (Criterion 1)', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  it('covers all required API error categories from the specification', () => {
    // Requirements: отказ в праве, не найдено, занято, повтор имени, недопустимое значение, слишком большой запрос, нет связи.
    const categories: Record<string, readonly string[]> = {
      permissionDenied: ['forbidden', 'unauthorized', 'access_denied', 'permission_denied'],
      notFound: ['not_found'],
      inUse: ['in_use', 'conflict'],
      nameConflict: ['name_taken', 'slug_taken', 'already_exists'],
      validation: ['validation_error', 'invalid_value', 'required', 'invalid_format'],
      tooLarge: ['payload_too_large', 'too_large', 'request_too_large'],
      network: ['unavailable', 'network_error', 'connection_failed', 'service_unavailable'],
    };

    for (const [category, reasons] of Object.entries(categories)) {
      const found = reasons.some((r) => (KNOWN_API_ERROR_REASONS as readonly string[]).includes(r));
      expect(found, `Category "${category}" must have at least one known reason in KNOWN_API_ERROR_REASONS`).toBe(true);
    }
  });

  it('automatically iterates over KNOWN_API_ERROR_REASONS and verifies each has human text', () => {
    expect(KNOWN_API_ERROR_REASONS.length).toBeGreaterThanOrEqual(10);

    for (const reason of KNOWN_API_ERROR_REASONS) {
      // 1. Must be recognized as translated
      expect(hasReasonTranslation(reason), `Reason "${reason}" should be reported as having a translation`).toBe(true);

      const details = getHumanError({ reason });

      // 2. Message must be non-empty string
      expect(typeof details.message).toBe('string');
      expect(details.message.trim().length, `Reason "${reason}" message should not be blank`).toBeGreaterThan(5);

      // 3. Message must NOT be raw machine code (case-insensitive)
      expect(
        details.message.trim().toLowerCase(),
        `Reason "${reason}" produced raw code instead of human text`
      ).not.toBe(reason.toLowerCase());

      // 4. Message must NOT look like raw identifiers (SCREAMING_SNAKE or snake_case without human words)
      expect(details.message).not.toMatch(/^[A-Z0-9_]+$/);
      expect(details.message).not.toMatch(/^[a-z0-9_]+$/);

      // 5. Message must NOT be a lazy "что-то пошло не так"
      expect(
        details.message.toLowerCase(),
        `Reason "${reason}" should explain the cause, not use generic "что-то пошло не так"`
      ).not.toContain('что-то пошло не так');

      // 5b. Message must NOT be fallback message for known reasons
      expect(
        details.message,
        `Reason "${reason}" should not use fallback message`
      ).not.toBe(errorsRu.fallbackAction);
      expect(
        details.message,
        `Reason "${reason}" should not use fallback load message`
      ).not.toBe(errorsRu.fallbackLoad);

      // 6. Must contain human letters (Cyrillic)
      expect(details.message, `Reason "${reason}" should be in Russian`).toMatch(/[а-яА-ЯёЁ]/);

      // 7. fullMessage must be composed and non-empty
      expect(typeof details.fullMessage).toBe('string');
      expect(details.fullMessage.length).toBeGreaterThan(5);

      // 8. describeHumanError also returns human text
      const desc = describeHumanError({ reason });
      expect(desc.trim().toLowerCase()).not.toBe(reason.toLowerCase());
      expect(desc).toMatch(/[а-яА-ЯёЁ]/);
    }
  });

  it('automatically iterates over KNOWN_API_ERROR_REASONS and verifies each has human text in English too', async () => {
    await changeLanguage('en');
    for (const reason of KNOWN_API_ERROR_REASONS) {
      expect(hasReasonTranslation(reason)).toBe(true);
      const details = getHumanError({ reason });
      expect(typeof details.message).toBe('string');
      expect(details.message.trim().length, `Reason "${reason}" in English should not be blank`).toBeGreaterThan(5);
      expect(details.message.trim().toLowerCase()).not.toBe(reason.toLowerCase());
      expect(details.message).not.toMatch(/^[A-Z0-9_]+$/);
      expect(details.message, `Reason "${reason}" in English should not use fallback message`).not.toBe(errorsEn.fallbackAction);
      expect(typeof details.fullMessage).toBe('string');
      expect(details.fullMessage.length).toBeGreaterThan(5);
    }
  });

  it('drops run when a translation is removed from a reason (Mutation 2 guard)', () => {
    const dummyReason = 'simulated_missing_translation_code';
    expect(hasReasonTranslation(dummyReason)).toBe(false);

    for (const reason of ['forbidden', 'not_found', 'conflict', 'validation_error', 'network_error', 'owner_protected']) {
      expect(hasReasonTranslation(reason)).toBe(true);
      const res = getHumanError({ reason });
      expect(res.message).toBeTruthy();
      expect(res.message).not.toBe(reason);
      expect(res.message).not.toBe(errorsRu.fallbackAction);
      expect(res.message).not.toBe(errorsRu.fallbackLoad);
    }
  });
});

describe('Unknown reason handling: never show raw machine words alone (Mutation 1 guard)', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  const unknownReasons = [
    'UNKNOWN_SYSTEM_CRASH_CODE',
    'INTERNAL_RPC_FAULT_99',
    'RANDOM_MACHINE_CODE_XYZ',
    'corrupted_payload_structure',
  ];

  it('returns human phrase with what failed and what to do, not raw code as message', () => {
    for (const unk of unknownReasons) {
      expect(hasReasonTranslation(unk)).toBe(false);

      const details = getHumanError({ reason: unk });

      // Raw code must NOT be the message
      expect(details.message).not.toBe(unk);
      expect(details.message).not.toBe(unk.toLowerCase());
      expect(details.message).not.toMatch(/^[A-Z0-9_]+$/);

      // Must be a human phrase explaining what happened
      expect(details.message.length).toBeGreaterThan(10);
      expect(details.message).toMatch(/[а-яА-ЯёЁ]/);

      // Must provide actionable suggestion or clear advice (what to do)
      const hasActionableGuidance =
        Boolean(details.suggestion && details.suggestion.length > 5) ||
        details.fullMessage.length > details.message.length ||
        details.fullMessage.toLowerCase().includes('попробуйте') ||
        details.fullMessage.toLowerCase().includes('обратитесь') ||
        details.fullMessage.toLowerCase().includes('повтор');
      expect(hasActionableGuidance).toBe(true);

      // Raw code may be kept in details.reason or details.code for support, but not as the primary phrase
      expect(details.code === unk || details.reason === unk).toBe(true);
    }
  });

  it('ErrorBanner renders a human phrase and never only the raw code for unknown errors', () => {
    for (const unk of unknownReasons) {
      renderWithI18n(
        <ErrorBanner error={{ reason: unk }} testId={`error-banner-${unk}`} />
      );

      const banner = screen.getByTestId(`error-banner-${unk}`);
      expect(banner).toBeDefined();

      // Main message must contain human words
      expect(banner.textContent).toMatch(/[а-яА-ЯёЁ]/);

      // Banner text must NOT simply be the unknown code
      expect(banner.textContent?.trim()).not.toBe(unk);

      // The raw code must not be the primary header/text
      const mainText = banner.querySelector('.krona-error-banner__message, p, span')?.textContent;
      if (mainText) {
        expect(mainText.trim()).not.toBe(unk);
      }

      cleanup();
    }
  });

  it('does not silence errors with empty message or bare "что-то пошло не так"', () => {
    const details = getHumanError(new Error('something_went_wrong'));
    expect(details.message.toLowerCase()).not.toBe('что-то пошло не так');
    expect(details.message.trim().length).toBeGreaterThan(10);
  });
});

describe('Skipped records notice: showing skipped count visibly (Mutation 3 guard)', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  it('formatSkippedNotice formats human notice with shown, total, and skipped counts', () => {
    // "показано 2 из 3, одна запись повреждена"
    const notice1 = formatSkippedNotice({ shown: 2, total: 3, skippedCount: 1 });
    expect(notice1).toBeTruthy();
    // Must contain shown count 2
    expect(notice1).toContain('2');
    // Must contain total count 3
    expect(notice1).toContain('3');
    // Must contain skipped count 1 (digit 1 or word)
    expect(notice1).toMatch(/1|одн/i);

    // Multi-item skipped count
    const notice5 = formatSkippedNotice({ shown: 10, total: 15, skippedCount: 5 });
    expect(notice5).toContain('10');
    expect(notice5).toContain('15');
    expect(notice5).toMatch(/5|пят/i);

    // If skippedReasons provided, includes human reason
    const noticeWithReasons = formatSkippedNotice({
      shown: 2,
      total: 3,
      skippedCount: 1,
      skippedReasons: [{ reason: 'invalid_format', field: 'id' }],
    });
    expect(noticeWithReasons).toMatch(/1|одн/i);
    expect(noticeWithReasons).not.toBe('invalid_format');
  });

  it('formatSkippedNotice returns empty string when skippedCount is 0', () => {
    const notice = formatSkippedNotice({ shown: 3, total: 3, skippedCount: 0 });
    expect(notice).toBe('');
  });

  it('SkippedRecordsNotice component renders visible count of skipped records', () => {
    const { rerender } = renderWithI18n(
      <SkippedRecordsNotice
        testId="skipped-notice"
        shown={2}
        total={3}
        skippedCount={1}
      />
    );

    const noticeEl = screen.getByTestId('skipped-notice');
    expect(noticeEl).toBeDefined();
    expect(noticeEl.textContent).toMatch(/1|одн/i);
    expect(noticeEl.textContent).toContain('2');

    rerender(
      <SkippedRecordsNotice
        testId="skipped-notice"
        shown={20}
        total={25}
        skippedCount={5}
      />
    );
    expect(noticeEl.textContent).toMatch(/5|пят/i);

    cleanup();
  });

  it('SkippedRecordsNotice does not render when skippedCount is 0', () => {
    const { container } = renderWithI18n(
      <SkippedRecordsNotice
        testId="skipped-notice-empty"
        shown={5}
        total={5}
        skippedCount={0}
      />
    );

    expect(screen.queryByTestId('skipped-notice-empty')).toBeNull();
    expect(container.textContent?.trim() ?? '').toBe('');
    cleanup();
  });

  it('renders visible notice on screen when list has skipped records (Mutation guard: disabling skipped notice on screen drops run)', async () => {
    const stubService = {
      listCompanies: vi.fn().mockResolvedValue({
        items: [
          {
            id: '01JCOMPANY00000000000000001',
            name: 'Test Co',
            tax_number: '1234567890',
            created_at: '2026-01-01T00:00:00.000Z',
            updated_at: '2026-01-01T00:00:00.000Z',
          },
        ],
        nextCursor: null,
        hasMore: false,
        skippedCount: 1,
        skippedReasons: [{ reason: 'invalid_format', field: 'tax_number' }],
      }),
    };

    render(
      <I18nextProvider i18n={i18n}>
        <ThemeProvider>
          <NotificationProvider>
            <CompaniesScreen companiesService={stubService as unknown as CompaniesApiClient} />
          </NotificationProvider>
        </ThemeProvider>
      </I18nextProvider>
    );

    const noticeEl = await screen.findByTestId('skipped-records-notice');
    expect(noticeEl).toBeDefined();
    expect(noticeEl.textContent).toMatch(/1|одн/i);
    cleanup();
  });
});

describe('Safety invariants: no full server dumps, single translation source', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  it('never dumps full server payload or internal debug fields to user', () => {
    const leakyServerPayload = {
      status: 500,
      reason: 'validation_error',
      sql: 'SELECT * FROM secrets WHERE id = 1',
      stackTrace: 'Error at /app/server/db.ts:123',
      internalTokens: ['secret_token_12345'],
      nestedDump: { a: 1, b: 2, c: 'private_debug_info' },
    };

    const details = getHumanError(leakyServerPayload);

    expect(details.message).not.toContain('SELECT * FROM secrets');
    expect(details.message).not.toContain('secret_token_12345');
    expect(details.message).not.toContain('private_debug_info');
    expect(details.message).not.toContain('{"');

    renderWithI18n(<ErrorBanner error={leakyServerPayload} testId="safe-banner" />);
    const bannerText = screen.getByTestId('safe-banner').textContent ?? '';

    expect(bannerText).not.toContain('SELECT * FROM secrets');
    expect(bannerText).not.toContain('secret_token_12345');
    expect(bannerText).not.toContain('private_debug_info');
    cleanup();
  });

  it('supports action context for clear, actionable failure explanations', () => {
    const details = getHumanError({ reason: 'forbidden' }, 'загрузка списка');
    expect(details.message).toMatch(/[а-яА-ЯёЁ]/);
    expect(details.fullMessage).toMatch(/загрузк|списк|прав|доступ/i);
  });

  it('handles various error input shapes gracefully without throwing', () => {
    const inputs = [
      null,
      undefined,
      '',
      'simple string error',
      new Error('plain error message'),
      { code: 'forbidden' },
      { error: { reason: 'not_found' } },
      { status: 404, message: 'Not found' },
      12345,
      { arbitrary: 'object' },
    ];

    for (const input of inputs) {
      expect(() => getHumanError(input)).not.toThrow();
      const res = getHumanError(input);
      expect(typeof res.message).toBe('string');
      expect(res.message.length).toBeGreaterThan(0);
      expect(res.message).toMatch(/[а-яА-ЯёЁ]/);
    }
  });

  it('ErrorBanner supports retry button callback and custom title', () => {
    const onRetry = vi.fn();
    renderWithI18n(
      <ErrorBanner
        testId="retry-banner"
        title="Пользовательский заголовок"
        error={{ reason: 'network_error' }}
        onRetry={onRetry}
        retryLabel="Повторить запрос"
      />
    );

    const banner = screen.getByTestId('retry-banner');
    expect(banner.textContent).toContain('Пользовательский заголовок');

    const retryBtn = screen.getByRole('button', { name: /повторить/i });
    expect(retryBtn).toBeDefined();

    fireEvent.click(retryBtn);
    expect(onRetry).toHaveBeenCalledTimes(1);

    cleanup();
  });
});
