import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

import { ThemeProvider } from '@krona/config';
import { I18nextProvider, changeLanguage, i18n } from '@krona/config/i18n';
import { NotificationProvider } from '@krona/ui';

import { DirectoriesScreen } from '../src/directories/DirectoriesScreen.js';
import { DirectoriesApiClient, type DirectoryDto } from '../src/directories/directories-api-client.js';
import { directoriesRu } from '../src/directories/i18n.js';
import { FieldsApiClient, type FieldDefinitionDto } from '../src/fields/fields-api-client.js';
import { fieldsRu } from '../src/fields/i18n.js';
import { RecordsApiClient, type EntityRecordDto } from '../src/records/records-api-client.js';
import { recordsRu } from '../src/records/i18n.js';
import { errorsRu } from '../src/errors/i18n.js';
import {
  NAV_ITEMS,
  buildDirectoryHash,
  parseDirectoryHash,
  parseRouteFromHash,
} from '../src/types/navigation.js';

const BASE_URL = 'http://api.test';

const CONTACT_ID = '01JENTITYTYPE000000000CONTACT';
const BOOKING_ID = '01JENTITYTYPE000000000BOOKING';
const SUPPLIER_ID = '01JENTITYTYPE00000000SUPPLIER';
const TOVARY_ID = '01JENTITYTYPE0000000000TOVARY';
const CREATED_ID = '01JENTITYTYPE000000000CREATED';

const mockEntityTypes: readonly DirectoryDto[] = [
  {
    id: CONTACT_ID,
    slug: 'contact',
    name: 'Контакт',
    is_system: true,
    created_at: '2026-01-15T10:00:00.000Z',
    updated_at: '2026-01-15T10:00:00.000Z',
  },
  {
    id: BOOKING_ID,
    slug: 'booking',
    name: 'Бронирование',
    is_system: false,
    created_at: '2026-03-05T09:15:00.000Z',
    updated_at: '2026-03-05T09:15:00.000Z',
  },
  {
    id: SUPPLIER_ID,
    slug: 'supplier',
    name: 'Поставщики',
    is_system: false,
    created_at: '2026-04-01T08:00:00.000Z',
    updated_at: '2026-04-01T08:00:00.000Z',
  },
];

const mockFields: readonly FieldDefinitionDto[] = [
  {
    id: '01JFIELD00000000000000000PHONE',
    entity_type_id: CONTACT_ID,
    key: 'phone',
    field_type: 'text',
    is_required: true,
    label: 'Телефон',
    validation_rules: null,
    created_at: '2026-01-15T10:05:00.000Z',
  },
  {
    id: '01JFIELD0000000000000000GUESTS',
    entity_type_id: BOOKING_ID,
    key: 'guests',
    field_type: 'integer',
    is_required: true,
    label: 'Гостей',
    validation_rules: null,
    created_at: '2026-03-05T09:20:00.000Z',
  },
  {
    id: '01JFIELD000000000000000DEPOSIT',
    entity_type_id: BOOKING_ID,
    key: 'deposit',
    field_type: 'money',
    is_required: false,
    label: 'Задаток',
    validation_rules: null,
    created_at: '2026-03-05T09:21:00.000Z',
  },
  {
    id: '01JFIELD0000000000000000000INN',
    entity_type_id: SUPPLIER_ID,
    key: 'inn',
    field_type: 'text',
    is_required: true,
    label: 'ИНН',
    validation_rules: null,
    created_at: '2026-04-01T08:05:00.000Z',
  },
];

const BOOKING_RECORD_ID = '01JRECORD00000000000000000000C';
const SUPPLIER_RECORD_ID = '01JRECORD00000000000000000000S';

const mockRecords: readonly EntityRecordDto[] = [
  {
    id: BOOKING_RECORD_ID,
    entity_type_id: BOOKING_ID,
    fields: { guests: 4, deposit: '1500.10' },
    owner_id: '01JOWNER000000000000000000001',
    created_at: '2026-03-03T10:30:00.000Z',
    updated_at: '2026-03-03T10:30:00.000Z',
  },
  {
    id: SUPPLIER_RECORD_ID,
    entity_type_id: SUPPLIER_ID,
    fields: { inn: '7700000001' },
    owner_id: '01JOWNER000000000000000000001',
    created_at: '2026-04-02T08:00:00.000Z',
    updated_at: '2026-04-02T08:00:00.000Z',
  },
];

interface RecordedCall {
  method: string;
  path: string;
  search: string;
  query: Record<string, string>;
  body: unknown;
}

type Handler = (call: RecordedCall) => Response;

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function listResponse(items: readonly unknown[]): Response {
  return jsonResponse(200, { data: items, meta: { request_id: 'req-1' } });
}

function createStubFetch(handlers: Record<string, Handler>) {
  const calls: RecordedCall[] = [];
  const fetchFn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : null;
    const call: RecordedCall = {
      method,
      path: url.pathname,
      search: url.search,
      query: Object.fromEntries(url.searchParams.entries()),
      body,
    };
    calls.push(call);
    const handler = handlers[`${method} ${url.pathname}`];
    if (!handler) {
      return jsonResponse(404, { status: 'not_found' });
    }
    return handler(call);
  });
  return { fetchFn: fetchFn as unknown as typeof fetch, calls };
}

function defaultHandlers(
  entityTypes: readonly unknown[] = mockEntityTypes,
  fields: readonly FieldDefinitionDto[] = mockFields,
  records: readonly EntityRecordDto[] = mockRecords,
): Record<string, Handler> {
  return {
    'GET /entity-types': () => listResponse(entityTypes),
    'GET /field-definitions': (call) =>
      listResponse(fields.filter((f) => f.entity_type_id === call.query['entity_type_id'])),
    'GET /entity-records': (call) =>
      jsonResponse(200, {
        data: records.filter((r) => r.entity_type_id === call.query['entity_type_id']),
        meta: { request_id: 'req-1', next_cursor: null, has_more: false },
      }),
  };
}

function createHandler(): Handler {
  return (call) => {
    const body = call.body as { slug: string; name: string };
    return jsonResponse(201, {
      data: {
        id: CREATED_ID,
        slug: body.slug,
        name: body.name,
        is_system: false,
        created_at: '2026-09-18T10:00:00.000Z',
        updated_at: '2026-09-18T10:00:00.000Z',
      },
      meta: { request_id: 'req-2' },
    });
  };
}

function createClient(fetchFn: typeof fetch): DirectoriesApiClient {
  return new DirectoriesApiClient({
    baseUrl: BASE_URL,
    fetch: fetchFn,
    demo: false,
    getAccessToken: () => 'test-token',
  });
}

const CLIENT_OPTIONS = { baseUrl: BASE_URL, demo: false, getAccessToken: () => 'test-token' };

// The directory page reuses the fields and records screens; all three clients share one
// stub fetch so every request lands in the same recorded list.
function renderScreen(client: DirectoriesApiClient, fetchFn?: typeof fetch) {
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <NotificationProvider>
          <DirectoriesScreen
            directoriesService={client}
            fieldsService={fetchFn ? new FieldsApiClient({ ...CLIENT_OPTIONS, fetch: fetchFn }) : undefined}
            recordsService={fetchFn ? new RecordsApiClient({ ...CLIENT_OPTIONS, fetch: fetchFn }) : undefined}
          />
        </NotificationProvider>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

function findCall(calls: readonly RecordedCall[], method: string, path: string): RecordedCall[] {
  return calls.filter((c) => c.method === method && c.path === path);
}

function setHash(hash: string): void {
  window.history.replaceState(null, '', `${window.location.pathname}${hash}`);
}

async function waitForPage(slug: string): Promise<void> {
  await vi.waitFor(() => {
    expect(screen.getByTestId('directory-page').getAttribute('data-directory-slug')).toBe(slug);
  });
}

function activeSection(): string | null {
  const tabs = ['fields', 'records'].filter(
    (section) => screen.getByTestId(`directory-section-${section}`).getAttribute('aria-current') === 'page',
  );
  return tabs.length === 1 ? tabs[0]! : null;
}

function input(testId: string): HTMLInputElement {
  return screen.getByTestId(testId) as HTMLInputElement;
}

async function waitForTable(): Promise<void> {
  await vi.waitFor(() => {
    expect(screen.getByTestId('directories-table')).toBeDefined();
  });
}

// The name is the only thing the form takes; the identifier is derived from it.
function fillName(name: string): void {
  fireEvent.change(screen.getByTestId('add-directory-name-input'), { target: { value: name } });
}

function submitButton(): HTMLButtonElement {
  return screen.getByTestId('add-directory-submit-btn') as HTMLButtonElement;
}

function slugPreview(): HTMLElement {
  return screen.getByTestId('add-directory-slug-preview');
}

function derivedSlug(): string | null {
  return screen.queryByTestId('add-directory-slug')?.textContent ?? null;
}

function addError(): string | null {
  return screen.queryByTestId('add-directory-error')?.textContent ?? null;
}

describe('ADM-5 Directories screen', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
    setHash('');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    setHash('');
  });

  it('1. shows only the non-system entity types; the system one is hidden', async () => {
    const { fetchFn, calls } = createStubFetch(defaultHandlers());
    renderScreen(createClient(fetchFn));

    await waitForTable();

    expect(screen.getByTestId('directories-table').querySelectorAll('tbody tr')).toHaveLength(2);
    expect(screen.getByTestId(`directory-row-${BOOKING_ID}`)).toBeDefined();
    expect(screen.getByTestId(`directory-row-${SUPPLIER_ID}`)).toBeDefined();
    expect(screen.queryByTestId(`directory-row-${CONTACT_ID}`)).toBeNull();
    expect(screen.queryByText('Контакт')).toBeNull();
    expect(screen.queryByText('contact')).toBeNull();

    expect(screen.getByTestId(`directory-name-${BOOKING_ID}`).textContent).toBe('Бронирование');
    expect(screen.getByTestId(`directory-slug-${BOOKING_ID}`).textContent).toBe('booking');
    expect(screen.getByTestId(`directory-created-${BOOKING_ID}`).textContent).toBe(
      '2026-03-05T09:15:00.000Z',
    );
    expect(screen.getByTestId(`directory-name-${SUPPLIER_ID}`).textContent).toBe('Поставщики');
    expect(screen.getByTestId(`directory-slug-${SUPPLIER_ID}`).textContent).toBe('supplier');
    expect(screen.getByTestId(`directory-created-${SUPPLIER_ID}`).textContent).toBe(
      '2026-04-01T08:00:00.000Z',
    );

    const listCalls = findCall(calls, 'GET', '/entity-types');
    expect(listCalls).toHaveLength(1);
    expect(listCalls[0]!.search).toBe('');
    expect(listCalls[0]!.body).toBeNull();
    expect(screen.getByTestId('directories-title').textContent).toBe(directoriesRu.title);
    expect(screen.queryByTestId('directories-loading-badge')).toBeNull();
    expect(screen.queryByTestId('directories-empty')).toBeNull();
    expect(screen.queryByTestId('directories-error-banner')).toBeNull();
  });

  it('2. shows the number of fields of every directory, fetched per directory', async () => {
    const { fetchFn, calls } = createStubFetch(defaultHandlers());
    renderScreen(createClient(fetchFn));

    await waitForTable();

    expect(screen.getByTestId(`directory-fields-count-${BOOKING_ID}`).textContent).toBe('2');
    expect(screen.getByTestId(`directory-fields-count-${SUPPLIER_ID}`).textContent).toBe('1');

    const fieldCalls = findCall(calls, 'GET', '/field-definitions');
    expect(fieldCalls).toHaveLength(2);
    expect(fieldCalls.map((c) => c.query)).toEqual([
      { entity_type_id: BOOKING_ID },
      { entity_type_id: SUPPLIER_ID },
    ]);
    expect(fieldCalls.every((c) => c.body === null)).toBe(true);
    expect(fieldCalls.some((c) => c.query['entity_type_id'] === CONTACT_ID)).toBe(false);
  });

  it('2a. a directory without fields shows zero, not a blank cell', async () => {
    const { fetchFn } = createStubFetch(defaultHandlers(mockEntityTypes, []));
    renderScreen(createClient(fetchFn));

    await waitForTable();

    expect(screen.getByTestId(`directory-fields-count-${BOOKING_ID}`).textContent).toBe('0');
    expect(screen.getByTestId(`directory-fields-count-${SUPPLIER_ID}`).textContent).toBe('0');
  });

  // ADM-9: the owner types the name only. The identifier is derived from it by
  // slugifyIdentifier from @krona/core, shown read-only, and sent as it was shown.
  it('3. creating a directory sends POST /entity-types with exactly { slug, name }, the slug derived from the name', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /entity-types': createHandler(),
    });
    renderScreen(createClient(fetchFn));

    await waitForTable();

    expect(submitButton().disabled).toBe(true);
    expect(screen.queryByTestId('add-directory-slug-input')).toBeNull();
    expect(derivedSlug()).toBeNull();
    expect(slugPreview().textContent).toBe(directoriesRu.add.slugHint);

    fillName(' Товары ');
    expect(submitButton().disabled).toBe(false);
    expect(derivedSlug()).toBe('tovary');
    expect(screen.getByTestId('add-directory-slug').tagName).toBe('CODE');
    expect(slugPreview().textContent).toBe(`${directoriesRu.add.slugPreview}tovary`);
    expect(slugPreview().querySelectorAll('input')).toHaveLength(0);

    fireEvent.submit(screen.getByTestId('add-directory-form'));

    await vi.waitFor(() => {
      expect(findCall(calls, 'POST', '/entity-types')).toHaveLength(1);
    });

    const createCall = findCall(calls, 'POST', '/entity-types')[0]!;
    expect(createCall.body).toEqual({ slug: 'tovary', name: 'Товары' });
    expect(Object.keys(createCall.body as object)).toEqual(['slug', 'name']);
    expect(createCall.search).toBe('');
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);

    await vi.waitFor(() => {
      expect(screen.getByTestId(`directory-row-${CREATED_ID}`)).toBeDefined();
    });
    expect(screen.getByTestId(`directory-name-${CREATED_ID}`).textContent).toBe('Товары');
    expect(screen.getByTestId(`directory-slug-${CREATED_ID}`).textContent).toBe('tovary');
    expect(screen.getByTestId(`directory-fields-count-${CREATED_ID}`).textContent).toBe('0');
    expect(screen.getByTestId(`directory-created-${CREATED_ID}`).textContent).toBe(
      '2026-09-18T10:00:00.000Z',
    );
    expect(screen.getByTestId('directories-table').querySelectorAll('tbody tr')).toHaveLength(3);

    expect(input('add-directory-name-input').value).toBe('');
    expect(derivedSlug()).toBeNull();
    expect(slugPreview().textContent).toBe(directoriesRu.add.slugHint);
    expect(submitButton().disabled).toBe(true);
    expect(addError()).toBeNull();
    expect(findCall(calls, 'GET', '/entity-types')).toHaveLength(1);
  });

  it('3a. the form has no identifier input: the name is the only thing to type', async () => {
    const { fetchFn } = createStubFetch(defaultHandlers());
    renderScreen(createClient(fetchFn));

    await waitForTable();

    const form = screen.getByTestId('add-directory-form');
    expect(screen.queryByTestId('add-directory-slug-input')).toBeNull();
    expect(form.querySelectorAll('input')).toHaveLength(1);
    expect(form.querySelector('input')!.getAttribute('data-testid')).toBe('add-directory-name-input');
    expect(form.querySelectorAll('input[type="hidden"]')).toHaveLength(0);
    expect(form.querySelectorAll('textarea, select')).toHaveLength(0);
    expect(form.querySelectorAll('label')).toHaveLength(1);
    expect(form.querySelector('label')!.textContent).toBe(directoriesRu.add.nameLabel);
    expect(form.textContent).not.toContain('units');
    expect(slugPreview().getAttribute('aria-live')).toBe('polite');
    expect(slugPreview().textContent).toBe(directoriesRu.add.slugHint);
  });

  it('4. a taken identifier gets a numeric tail: a second "Товары" is sent as tovary_2', async () => {
    const tovary: DirectoryDto = {
      id: TOVARY_ID,
      slug: 'tovary',
      name: 'Товары',
      is_system: false,
      created_at: '2026-05-01T08:00:00.000Z',
      updated_at: '2026-05-01T08:00:00.000Z',
    };
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers([...mockEntityTypes, tovary], mockFields),
      'POST /entity-types': createHandler(),
    });
    renderScreen(createClient(fetchFn));

    await waitForTable();
    expect(screen.getByTestId(`directory-slug-${TOVARY_ID}`).textContent).toBe('tovary');

    fillName('Товары!');
    expect(derivedSlug()).toBe('tovary_2');
    fillName('Товары');
    expect(derivedSlug()).toBe('tovary_2');
    expect(slugPreview().textContent).toBe(`${directoriesRu.add.slugPreview}tovary_2`);
    expect(submitButton().disabled).toBe(false);

    fireEvent.submit(screen.getByTestId('add-directory-form'));

    await vi.waitFor(() => {
      expect(findCall(calls, 'POST', '/entity-types')).toHaveLength(1);
    });
    const createCall = findCall(calls, 'POST', '/entity-types')[0]!;
    expect(createCall.body).toEqual({ slug: 'tovary_2', name: 'Товары' });
    expect(Object.keys(createCall.body as object)).toEqual(['slug', 'name']);

    await vi.waitFor(() => {
      expect(screen.getByTestId(`directory-row-${CREATED_ID}`)).toBeDefined();
    });
    expect(screen.getByTestId(`directory-slug-${CREATED_ID}`).textContent).toBe('tovary_2');
    expect(screen.getByTestId('directories-table').querySelectorAll('tbody tr')).toHaveLength(4);
    expect(addError()).toBeNull();

    // The one just created counts as taken too.
    fillName('Товары');
    expect(derivedSlug()).toBe('tovary_3');
    fillName('Бронирование');
    expect(derivedSlug()).toBe('bronirovanie');
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
  });

  it('4a. an empty name: no request is sent and the message is visible', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /entity-types': createHandler(),
    });
    renderScreen(createClient(fetchFn));

    await waitForTable();

    expect(submitButton().disabled).toBe(true);
    expect(addError()).toBeNull();
    fireEvent.submit(screen.getByTestId('add-directory-form'));
    expect(addError()).toBe(directoriesRu.add.emptyName);
    expect(screen.getByTestId('add-directory-error').getAttribute('role')).toBe('alert');

    fillName('   ');
    expect(submitButton().disabled).toBe(true);
    expect(derivedSlug()).toBeNull();
    expect(slugPreview().textContent).toBe(directoriesRu.add.slugHint);
    fireEvent.submit(screen.getByTestId('add-directory-form'));
    expect(addError()).toBe(directoriesRu.add.emptyName);

    expect(findCall(calls, 'POST', '/entity-types')).toHaveLength(0);
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    expect(screen.getByTestId('directories-table').querySelectorAll('tbody tr')).toHaveLength(2);
  });

  it('4b. a name of punctuation only: no request is sent and the message is visible', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /entity-types': createHandler(),
    });
    renderScreen(createClient(fetchFn));

    await waitForTable();

    const badNames = ['...', '—', '!!!', '« »', '?!', '_'];
    for (const name of badNames) {
      fillName(name);
      expect(submitButton().disabled).toBe(true);
      expect(derivedSlug()).toBeNull();
      expect(slugPreview().textContent).toBe(directoriesRu.add.unslugifiable);
      fireEvent.submit(screen.getByTestId('add-directory-form'));
      expect(addError()).toBe(directoriesRu.add.unslugifiable);
      expect(input('add-directory-name-input').value).toBe(name);
    }

    expect(findCall(calls, 'POST', '/entity-types')).toHaveLength(0);
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    expect(screen.getByTestId('directories-table').querySelectorAll('tbody tr')).toHaveLength(2);

    // One digit is enough for an identifier; it gets a letter in front.
    fillName('1С');
    expect(derivedSlug()).toBe('x1s');
    expect(submitButton().disabled).toBe(false);
  });

  it('5. a 409 answer says the identifier is already taken', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /entity-types': () => jsonResponse(409, { error: { reason: 'slug_taken' } }),
    });
    renderScreen(createClient(fetchFn));

    await waitForTable();

    fillName('Бронирование');
    expect(derivedSlug()).toBe('bronirovanie');
    fireEvent.submit(screen.getByTestId('add-directory-form'));

    await vi.waitFor(() => {
      expect(screen.getByTestId('add-directory-error')).toBeDefined();
    });

    expect(addError()).toBe(directoriesRu.add.reasons.slug_taken);
    expect(findCall(calls, 'POST', '/entity-types')).toHaveLength(1);
    expect(findCall(calls, 'POST', '/entity-types')[0]!.body).toEqual({
      slug: 'bronirovanie',
      name: 'Бронирование',
    });
    expect(screen.getByTestId('directories-table').querySelectorAll('tbody tr')).toHaveLength(2);
    expect(input('add-directory-name-input').value).toBe('Бронирование');
    expect(derivedSlug()).toBe('bronirovanie');
  });

  it('5a. any other refusal shows the reason the API returned, not a faceless line', async () => {
    // An unknown reason with a message: the message is shown after the generic line.
    const first = createStubFetch({
      ...defaultHandlers(),
      'POST /entity-types': () =>
        jsonResponse(400, { error: { reason: 'name_too_long', message: 'Название длиннее 200 знаков' } }),
    });
    renderScreen(createClient(first.fetchFn));
    await waitForTable();
    fillName('Товары');
    fireEvent.submit(screen.getByTestId('add-directory-form'));
    await vi.waitFor(() => {
      expect(screen.getByTestId('add-directory-error')).toBeDefined();
    });
    expect(addError()).toBe(`${directoriesRu.add.error}: Название длиннее 200 знаков`);
    expect(addError()).not.toBe(directoriesRu.add.error);
    expect(findCall(first.calls, 'POST', '/entity-types')).toHaveLength(1);

    // A known reason is put in the user's words.
    cleanup();
    const second = createStubFetch({
      ...defaultHandlers(),
      'POST /entity-types': () => jsonResponse(400, { error: { reason: 'invalid_name' } }),
    });
    renderScreen(createClient(second.fetchFn));
    await waitForTable();
    fillName('Товары');
    fireEvent.submit(screen.getByTestId('add-directory-form'));
    await vi.waitFor(() => {
      expect(screen.getByTestId('add-directory-error')).toBeDefined();
    });
    expect(addError()).toBe(directoriesRu.add.reasons.invalid_name);

    // The `errors` shape of the shared handler: the field and the reason are shown.
    cleanup();
    const third = createStubFetch({
      ...defaultHandlers(),
      'POST /entity-types': () =>
        jsonResponse(422, {
          errors: [
            {
              code: 'VALIDATION_ERROR',
              message: 'VALIDATION_ERROR',
              details: { field: 'name', reason: 'too_long' },
            },
          ],
        }),
    });
    renderScreen(createClient(third.fetchFn));
    await waitForTable();
    fillName('Товары');
    fireEvent.submit(screen.getByTestId('add-directory-form'));
    await vi.waitFor(() => {
      expect(screen.getByTestId('add-directory-error')).toBeDefined();
    });
    expect(addError()).toBe(`${directoriesRu.add.error}: name: too_long`);

    // A bare status: the status itself is the reason.
    cleanup();
    const fourth = createStubFetch({
      ...defaultHandlers(),
      'POST /entity-types': () => jsonResponse(500, { status: 'internal_error' }),
    });
    renderScreen(createClient(fourth.fetchFn));
    await waitForTable();
    fillName('Товары');
    fireEvent.submit(screen.getByTestId('add-directory-form'));
    await vi.waitFor(() => {
      expect(screen.getByTestId('add-directory-error')).toBeDefined();
    });
    expect(addError()).toBe(`${directoriesRu.add.error}: internal_error`);
    expect(screen.getByTestId('directories-table').querySelectorAll('tbody tr')).toHaveLength(2);
  });

  it('6. an unavailable response from the list shows the unavailability text, not an empty list', async () => {
    const { fetchFn, calls } = createStubFetch({
      'GET /entity-types': () => jsonResponse(500, { status: 'entity_types_unavailable' }),
    });
    renderScreen(createClient(fetchFn));

    await vi.waitFor(() => {
      expect(screen.getByTestId('directories-error-banner')).toBeDefined();
    });

    expect(screen.getByTestId('directories-error-banner').textContent).toContain(
      errorsRu.reasons.entity_types_unavailable,
    );
    expect(screen.getByTestId('directories-error-banner').textContent).toContain(
      directoriesRu.errorTitle,
    );
    expect(screen.getByTestId('error-code').textContent).toContain('entity_types_unavailable');
    fireEvent.click(screen.getByRole('button', { name: directoriesRu.retry }));
    await vi.waitFor(() => {
      expect(findCall(calls, 'GET', '/entity-types')).toHaveLength(2);
    });
    expect(screen.queryByTestId('directories-empty')).toBeNull();
    expect(screen.queryByTestId('directories-table')).toBeNull();
    expect(screen.queryByText(directoriesRu.list.empty)).toBeNull();
    expect(screen.queryByTestId('directories-loading-badge')).toBeNull();
    expect(findCall(calls, 'GET', '/field-definitions')).toHaveLength(0);
  });

  it('6a. a 503 on creation shows the unavailability text under the form', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /entity-types': () => jsonResponse(503, { status: 'entity_types_unavailable' }),
    });
    renderScreen(createClient(fetchFn));

    await waitForTable();

    fillName('Единицы измерения');
    expect(derivedSlug()).toBe('edinitsy_izmereniya');
    fireEvent.submit(screen.getByTestId('add-directory-form'));

    await vi.waitFor(() => {
      expect(screen.getByTestId('add-directory-error')).toBeDefined();
    });

    expect(addError()).toBe(directoriesRu.directoriesUnavailable);
    expect(findCall(calls, 'POST', '/entity-types')).toHaveLength(1);
    expect(screen.getByTestId('directories-table').querySelectorAll('tbody tr')).toHaveLength(2);
  });

  it('7. an empty list shows a visible hint and the form stays available', async () => {
    const { fetchFn, calls } = createStubFetch(defaultHandlers([], []));
    renderScreen(createClient(fetchFn));

    await vi.waitFor(() => {
      expect(screen.getByTestId('directories-empty')).toBeDefined();
    });

    expect(screen.getByTestId('directories-empty').textContent).toContain(directoriesRu.list.empty);
    expect(screen.getByTestId('directories-empty').textContent).toContain(
      directoriesRu.list.emptyDescription,
    );
    expect(screen.queryByTestId('directories-table')).toBeNull();
    expect(screen.queryByTestId('directories-error-banner')).toBeNull();
    expect(screen.queryByTestId('directories-loading')).toBeNull();
    expect(screen.getByTestId('add-directory-form')).toBeDefined();
    expect(findCall(calls, 'GET', '/field-definitions')).toHaveLength(0);
  });

  it('7a. a list made of system types only is shown as empty', async () => {
    const { fetchFn } = createStubFetch(defaultHandlers([mockEntityTypes[0]!], mockFields));
    renderScreen(createClient(fetchFn));

    await vi.waitFor(() => {
      expect(screen.getByTestId('directories-empty')).toBeDefined();
    });

    expect(screen.queryByTestId('directories-table')).toBeNull();
    expect(screen.queryByTestId(`directory-row-${CONTACT_ID}`)).toBeNull();
  });

  // ADM-8: fields and records are sections of the directory's own page, so every link of
  // the list points inside #/directories/<slug>; nothing points at #/fields or #/records.
  it('8. every directory links to its own page: #/directories/<slug> and #/directories/<slug>/records', async () => {
    const { fetchFn } = createStubFetch(defaultHandlers());
    const { container } = renderScreen(createClient(fetchFn), fetchFn);

    await waitForTable();

    for (const [id, slug] of [[BOOKING_ID, 'booking'], [SUPPLIER_ID, 'supplier']] as const) {
      const openLink = screen.getByTestId(`directory-open-${id}`);
      const fieldsLink = screen.getByTestId(`directory-fields-link-${id}`);
      const recordsLink = screen.getByTestId(`directory-records-link-${id}`);
      expect(openLink.tagName).toBe('A');
      expect(fieldsLink.tagName).toBe('A');
      expect(recordsLink.tagName).toBe('A');
      expect(openLink.getAttribute('href')).toBe(`#/directories/${slug}`);
      expect(fieldsLink.getAttribute('href')).toBe(`#/directories/${slug}`);
      expect(recordsLink.getAttribute('href')).toBe(`#/directories/${slug}/records`);
      expect(fieldsLink.textContent).toBe(directoriesRu.list.fieldsLink);
      expect(recordsLink.textContent).toBe(directoriesRu.list.recordsLink);
      expect(parseRouteFromHash(fieldsLink.getAttribute('href')!)).toBe('directories');
      expect(parseRouteFromHash(recordsLink.getAttribute('href')!)).toBe('directories');
      expect(parseDirectoryHash(fieldsLink.getAttribute('href')!)).toEqual({ slug, section: 'fields' });
      expect(parseDirectoryHash(recordsLink.getAttribute('href')!)).toEqual({ slug, section: 'records' });
    }
    expect(screen.getAllByText(directoriesRu.list.fieldsLink)).toHaveLength(2);
    expect(screen.getAllByText(directoriesRu.list.recordsLink)).toHaveLength(2);
    expect(screen.getByTestId(`directory-name-${BOOKING_ID}`).textContent).toBe('Бронирование');
    expect(container.querySelectorAll('a[href="#/fields"]')).toHaveLength(0);
    expect(container.querySelectorAll('a[href="#/records"]')).toHaveLength(0);
    expect(Array.from(container.querySelectorAll('a[href]')).map((a) => a.getAttribute('href'))).toEqual([
      '#/directories/booking',
      '#/directories/booking',
      '#/directories/booking/records',
      '#/directories/supplier',
      '#/directories/supplier',
      '#/directories/supplier/records',
    ]);
  });

  it('9. is the last menu item, right after settings; fields and records have no item of their own', () => {
    const ids = NAV_ITEMS.map((item) => String(item.id));
    expect(ids.indexOf('directories')).toBe(ids.indexOf('settings') + 1);
    expect(ids.indexOf('directories')).toBe(ids.length - 1);
    expect(ids.filter((id) => id === 'directories')).toHaveLength(1);
    expect(ids).not.toContain('fields');
    expect(ids).not.toContain('records');
    expect(ids).not.toContain('modules');
    expect(ids).not.toContain('module-settings');
    expect(NAV_ITEMS.find((item) => item.id === 'directories')).toEqual({
      id: 'directories',
      labelKey: 'navigation:directories',
      path: '#/directories',
    });
    expect(parseRouteFromHash('#/directories')).toBe('directories');
    expect(parseRouteFromHash('#/directories/')).toBe('directories');
    expect(parseRouteFromHash('#/directories/booking')).toBe('directories');
    expect(parseRouteFromHash('#/directories/booking/records')).toBe('directories');
    expect(parseRouteFromHash('#/fields')).toBe('dashboard');
    expect(parseRouteFromHash('#/records')).toBe('dashboard');
    expect(i18n.t('navigation:directories', { lng: 'ru' })).toBe('Справочники');
    expect(i18n.t('navigation:directories', { lng: 'en' })).toBe('Directories');
    expect(i18n.exists('navigation:fields', { lng: 'ru' })).toBe(false);
    expect(i18n.exists('navigation:records', { lng: 'ru' })).toBe(false);
    expect(i18n.exists('navigation:modules', { lng: 'ru' })).toBe(false);
    expect(i18n.exists('navigation:moduleSettings', { lng: 'ru' })).toBe(false);
  });
});

describe('ADM-8 Directory page: fields and records inside the directory', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
    setHash('');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    setHash('');
  });

  it('1. #/directories opens the list itself, without any directory page', async () => {
    setHash('#/directories');
    const { fetchFn, calls } = createStubFetch(defaultHandlers());
    renderScreen(createClient(fetchFn), fetchFn);

    await waitForTable();

    expect(screen.getByTestId('directories-title').textContent).toBe(directoriesRu.title);
    expect(screen.getByTestId('directories-table').querySelectorAll('tbody tr')).toHaveLength(2);
    expect(screen.getByTestId('add-directory-form')).toBeDefined();
    expect(screen.queryByTestId('directory-page')).toBeNull();
    expect(screen.queryByTestId('directory-back-btn')).toBeNull();
    expect(screen.queryByTestId('fields-screen-container')).toBeNull();
    expect(screen.queryByTestId('records-screen-container')).toBeNull();
    expect(screen.queryByTestId('directory-not-found')).toBeNull();
    expect(findCall(calls, 'GET', '/entity-types')).toHaveLength(1);
    expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(0);
    expect(calls).toHaveLength(3);
    expect(window.location.hash).toBe('#/directories');
  });

  it('2. clicking a directory opens its page and the address becomes #/directories/<slug>', async () => {
    const { fetchFn, calls } = createStubFetch(defaultHandlers());
    renderScreen(createClient(fetchFn), fetchFn);

    await waitForTable();
    expect(window.location.hash).toBe('');

    fireEvent.click(screen.getByTestId(`directory-row-${BOOKING_ID}`));

    expect(window.location.hash).toBe('#/directories/booking');
    expect(window.location.hash).toBe(buildDirectoryHash('booking'));
    await waitForPage('booking');

    expect(screen.getByTestId('directory-page-title').textContent).toBe('Бронирование');
    expect(screen.getByTestId('directory-page-slug').textContent).toBe('booking');
    expect(screen.getByTestId('directory-back-btn').textContent).toBe(directoriesRu.page.back);
    expect(screen.getByTestId('directory-section-fields').textContent).toBe(directoriesRu.page.sections.fields);
    expect(screen.getByTestId('directory-section-records').textContent).toBe(directoriesRu.page.sections.records);
    expect(screen.getByTestId('directory-section-fields').getAttribute('href')).toBe('#/directories/booking');
    expect(screen.getByTestId('directory-section-records').getAttribute('href')).toBe(
      '#/directories/booking/records',
    );
    expect(activeSection()).toBe('fields');
    expect(screen.queryByTestId('directories-table')).toBeNull();
    expect(screen.queryByTestId('directories-title')).toBeNull();
    expect(screen.queryByTestId('add-directory-form')).toBeNull();
    expect(screen.queryByTestId('records-screen-container')).toBeNull();
    expect(screen.getByTestId('fields-screen-container')).toBeDefined();
    expect(findCall(calls, 'GET', '/entity-types')).toHaveLength(1);
  });

  it('3. the Fields section loads the fields of that very type and offers no type list', async () => {
    const { fetchFn, calls } = createStubFetch(defaultHandlers());
    renderScreen(createClient(fetchFn), fetchFn);

    await waitForTable();
    const before = calls.length;
    expect(before).toBe(3);

    fireEvent.click(screen.getByTestId(`directory-row-${BOOKING_ID}`));
    await waitForPage('booking');
    await vi.waitFor(() => {
      expect(screen.getByTestId('fields-table')).toBeDefined();
    });

    const after = calls.slice(before);
    expect(after).toHaveLength(1);
    expect(after[0]!.method).toBe('GET');
    expect(after[0]!.path).toBe('/field-definitions');
    expect(after[0]!.search).toBe(`?entity_type_id=${BOOKING_ID}`);
    expect(after[0]!.query).toEqual({ entity_type_id: BOOKING_ID });
    expect(after[0]!.body).toBeNull();
    expect(findCall(calls, 'GET', '/entity-types')).toHaveLength(1);
    expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(0);

    expect(screen.getByTestId('fields-table').querySelectorAll('tbody tr')).toHaveLength(2);
    expect(screen.getByTestId('field-row-01JFIELD0000000000000000GUESTS')).toBeDefined();
    expect(screen.getByTestId('field-row-01JFIELD000000000000000DEPOSIT')).toBeDefined();
    expect(screen.queryByTestId('field-row-01JFIELD0000000000000000000INN')).toBeNull();
    expect(screen.queryByTestId('field-row-01JFIELD00000000000000000PHONE')).toBeNull();
    expect(screen.queryByTestId('entity-types-section')).toBeNull();
    expect(screen.queryByTestId('entity-types-list')).toBeNull();
    expect(screen.queryByTestId('fields-title')).toBeNull();
    expect(screen.queryByTestId('fields-choose-hint')).toBeNull();
    expect(screen.getByTestId('fields-section').textContent).toContain(`${fieldsRu.fields.title}: Бронирование`);
    expect(screen.getByTestId('add-field-form')).toBeDefined();

    // Another directory, opened by its name link: its own fields, one request, nothing else.
    fireEvent.click(screen.getByTestId('directory-back-btn'));
    await waitForTable();
    const beforeSupplier = calls.length;
    fireEvent.click(screen.getByTestId(`directory-open-${SUPPLIER_ID}`));
    expect(window.location.hash).toBe('#/directories/supplier');
    await waitForPage('supplier');
    await vi.waitFor(() => {
      expect(screen.getByTestId('field-row-01JFIELD0000000000000000000INN')).toBeDefined();
    });
    const afterSupplier = calls.slice(beforeSupplier);
    expect(afterSupplier).toHaveLength(1);
    expect(afterSupplier[0]!.path).toBe('/field-definitions');
    expect(afterSupplier[0]!.query).toEqual({ entity_type_id: SUPPLIER_ID });
    expect(screen.getByTestId('fields-table').querySelectorAll('tbody tr')).toHaveLength(1);
    expect(screen.queryByTestId('field-row-01JFIELD0000000000000000GUESTS')).toBeNull();
    expect(screen.getByTestId('directory-page-title').textContent).toBe('Поставщики');
  });

  it('4. the Records section loads the records of that very type and offers no type choice', async () => {
    const { fetchFn, calls } = createStubFetch(defaultHandlers());
    renderScreen(createClient(fetchFn), fetchFn);

    await waitForTable();
    const before = calls.length;

    fireEvent.click(screen.getByTestId(`directory-records-link-${BOOKING_ID}`));

    expect(window.location.hash).toBe('#/directories/booking/records');
    await waitForPage('booking');
    await vi.waitFor(() => {
      expect(screen.getByTestId('records-table')).toBeDefined();
    });

    expect(activeSection()).toBe('records');
    const after = calls.slice(before);
    expect(after).toHaveLength(2);
    expect(after.map((c) => [c.method, c.path])).toEqual([
      ['GET', '/field-definitions'],
      ['GET', '/entity-records'],
    ]);
    expect(after[0]!.search).toBe(`?entity_type_id=${BOOKING_ID}`);
    expect(after[1]!.search).toBe(`?entity_type_id=${BOOKING_ID}`);
    expect(after[1]!.query).toEqual({ entity_type_id: BOOKING_ID });
    expect(after[1]!.body).toBeNull();
    expect(findCall(calls, 'GET', '/entity-types')).toHaveLength(1);
    expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(1);

    expect(screen.getByTestId(`record-row-${BOOKING_RECORD_ID}`)).toBeDefined();
    expect(screen.queryByTestId(`record-row-${SUPPLIER_RECORD_ID}`)).toBeNull();
    expect(screen.getByTestId('records-table').querySelectorAll('tbody tr')).toHaveLength(1);
    expect(screen.getByTestId(`record-cell-${BOOKING_RECORD_ID}-guests`).textContent).toBe('4');
    expect(screen.getByTestId(`record-cell-${BOOKING_RECORD_ID}-deposit`).textContent).toBe('1500.10');
    expect(screen.queryByTestId('records-type-select')).toBeNull();
    expect(screen.queryByTestId('entity-types-section')).toBeNull();
    expect(screen.queryByTestId('records-title')).toBeNull();
    expect(screen.queryByTestId('records-choose-hint')).toBeNull();
    expect(screen.queryByTestId('fields-screen-container')).toBeNull();
    expect(screen.getByTestId('records-section').textContent).toContain(`${recordsRu.records.title}: Бронирование`);
    expect(screen.getByTestId('add-record-form')).toBeDefined();
    expect(screen.getByTestId('add-record-field-guests')).toBeDefined();

    // The section tabs switch between the two sections of the same directory.
    fireEvent.click(screen.getByTestId('directory-section-fields'));
    expect(window.location.hash).toBe('#/directories/booking');
    await vi.waitFor(() => {
      expect(screen.getByTestId('fields-table')).toBeDefined();
    });
    expect(activeSection()).toBe('fields');
    expect(screen.queryByTestId('records-screen-container')).toBeNull();
    expect(screen.getByTestId('directory-page-title').textContent).toBe('Бронирование');

    fireEvent.click(screen.getByTestId('directory-section-records'));
    expect(window.location.hash).toBe('#/directories/booking/records');
    await vi.waitFor(() => {
      expect(screen.getByTestId('records-table')).toBeDefined();
    });
    expect(activeSection()).toBe('records');
    expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(2);
    expect(findCall(calls, 'GET', '/entity-records')[1]!.query).toEqual({ entity_type_id: BOOKING_ID });
    expect(findCall(calls, 'GET', '/entity-types')).toHaveLength(1);
  });

  it('5. the back button returns to the list and the address becomes #/directories', async () => {
    const { fetchFn, calls } = createStubFetch(defaultHandlers());
    renderScreen(createClient(fetchFn), fetchFn);

    await waitForTable();
    fireEvent.click(screen.getByTestId(`directory-row-${SUPPLIER_ID}`));
    await waitForPage('supplier');
    await vi.waitFor(() => {
      expect(screen.getByTestId('fields-table')).toBeDefined();
    });
    expect(screen.queryByTestId('directories-table')).toBeNull();
    const before = calls.length;

    fireEvent.click(screen.getByTestId('directory-back-btn'));

    expect(window.location.hash).toBe('#/directories');
    await waitForTable();
    expect(screen.queryByTestId('directory-page')).toBeNull();
    expect(screen.queryByTestId('directory-back-btn')).toBeNull();
    expect(screen.queryByTestId('fields-screen-container')).toBeNull();
    expect(screen.getByTestId('directories-title').textContent).toBe(directoriesRu.title);
    expect(screen.getByTestId('directories-table').querySelectorAll('tbody tr')).toHaveLength(2);
    expect(screen.getByTestId(`directory-fields-count-${BOOKING_ID}`).textContent).toBe('2');
    expect(screen.getByTestId(`directory-fields-count-${SUPPLIER_ID}`).textContent).toBe('1');
    expect(screen.getByTestId('add-directory-form')).toBeDefined();
    expect(calls).toHaveLength(before);
    expect(findCall(calls, 'GET', '/entity-types')).toHaveLength(1);
  });

  it('6. a direct visit to #/directories/<slug>/records opens the records straight away', async () => {
    setHash('#/directories/booking/records');
    const { fetchFn, calls } = createStubFetch(defaultHandlers());
    renderScreen(createClient(fetchFn), fetchFn);

    await waitForPage('booking');
    await vi.waitFor(() => {
      expect(screen.getByTestId(`record-row-${BOOKING_RECORD_ID}`)).toBeDefined();
    });

    expect(activeSection()).toBe('records');
    expect(screen.getByTestId('directory-page-title').textContent).toBe('Бронирование');
    expect(screen.queryByTestId('directories-table')).toBeNull();
    expect(screen.queryByTestId('directories-title')).toBeNull();
    expect(screen.queryByTestId('fields-screen-container')).toBeNull();
    expect(screen.queryByTestId('records-type-select')).toBeNull();
    expect(screen.getByTestId('records-table').querySelectorAll('tbody tr')).toHaveLength(1);
    expect(screen.queryByTestId(`record-row-${SUPPLIER_RECORD_ID}`)).toBeNull();

    const recordCalls = findCall(calls, 'GET', '/entity-records');
    expect(recordCalls).toHaveLength(1);
    expect(recordCalls[0]!.search).toBe(`?entity_type_id=${BOOKING_ID}`);
    expect(findCall(calls, 'GET', '/entity-types')).toHaveLength(1);
    const fieldQueries = findCall(calls, 'GET', '/field-definitions').map((c) => c.query['entity_type_id']);
    expect(fieldQueries).not.toContain(CONTACT_ID);
    expect(fieldQueries.filter((id) => id === BOOKING_ID)).toHaveLength(2);
    expect(fieldQueries.filter((id) => id === SUPPLIER_ID)).toHaveLength(1);
    expect(window.location.hash).toBe('#/directories/booking/records');

    // A direct visit to the page itself opens the fields first.
    cleanup();
    setHash('#/directories/supplier');
    const second = createStubFetch(defaultHandlers());
    renderScreen(createClient(second.fetchFn), second.fetchFn);
    await waitForPage('supplier');
    await vi.waitFor(() => {
      expect(screen.getByTestId('field-row-01JFIELD0000000000000000000INN')).toBeDefined();
    });
    expect(activeSection()).toBe('fields');
    expect(screen.queryByTestId('records-screen-container')).toBeNull();
    expect(findCall(second.calls, 'GET', '/entity-records')).toHaveLength(0);
    expect(findCall(second.calls, 'GET', '/entity-types')).toHaveLength(1);
  });

  it('7. an unknown or system identifier shows "no such directory" with the back button', async () => {
    setHash('#/directories/no_such_thing');
    const { fetchFn, calls } = createStubFetch(defaultHandlers());
    renderScreen(createClient(fetchFn), fetchFn);

    await vi.waitFor(() => {
      expect(screen.getByTestId('directory-not-found')).toBeDefined();
    });
    expect(screen.getByTestId('directory-not-found').textContent).toContain(directoriesRu.page.notFound);
    expect(screen.getByTestId('directory-not-found').textContent).toContain(
      directoriesRu.page.notFoundDescription,
    );
    expect(screen.queryByTestId('directory-page')).toBeNull();
    expect(screen.queryByTestId('directories-table')).toBeNull();
    expect(screen.queryByTestId('fields-screen-container')).toBeNull();
    expect(screen.queryByTestId('records-screen-container')).toBeNull();
    expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(0);
    expect(findCall(calls, 'GET', '/field-definitions').map((c) => c.query['entity_type_id'])).toEqual([
      BOOKING_ID,
      SUPPLIER_ID,
    ]);

    fireEvent.click(screen.getByTestId('directory-back-btn'));
    expect(window.location.hash).toBe('#/directories');
    await waitForTable();
    expect(screen.queryByTestId('directory-not-found')).toBeNull();

    // The system type is not a directory, so its slug opens nothing either.
    cleanup();
    setHash('#/directories/contact');
    const second = createStubFetch(defaultHandlers());
    renderScreen(createClient(second.fetchFn), second.fetchFn);
    await vi.waitFor(() => {
      expect(screen.getByTestId('directory-not-found')).toBeDefined();
    });
    expect(screen.queryByText('Контакт')).toBeNull();
    expect(second.calls.map((c) => c.query['entity_type_id'])).not.toContain(CONTACT_ID);
  });

  it('8. an address change from outside (browser back) is followed', async () => {
    const { fetchFn, calls } = createStubFetch(defaultHandlers());
    renderScreen(createClient(fetchFn), fetchFn);

    await waitForTable();
    fireEvent.click(screen.getByTestId(`directory-row-${BOOKING_ID}`));
    await waitForPage('booking');
    await vi.waitFor(() => {
      expect(screen.getByTestId('fields-table')).toBeDefined();
    });

    window.location.hash = '#/directories/supplier/records';
    await waitForPage('supplier');
    await vi.waitFor(() => {
      expect(screen.getByTestId(`record-row-${SUPPLIER_RECORD_ID}`)).toBeDefined();
    });
    expect(activeSection()).toBe('records');
    expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(1);
    expect(findCall(calls, 'GET', '/entity-records')[0]!.query).toEqual({ entity_type_id: SUPPLIER_ID });

    window.location.hash = '#/directories';
    await waitForTable();
    expect(screen.queryByTestId('directory-page')).toBeNull();
    expect(findCall(calls, 'GET', '/entity-types')).toHaveLength(1);
  });
});
