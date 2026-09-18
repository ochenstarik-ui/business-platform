import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

import { ThemeProvider } from '@krona/config';
import { I18nextProvider, changeLanguage, i18n } from '@krona/config/i18n';
import { NotificationProvider } from '@krona/ui';

import { DirectoriesScreen } from '../src/directories/DirectoriesScreen.js';
import {
  DirectoriesApiClient,
  isValidSlug,
  type DirectoryDto,
} from '../src/directories/directories-api-client.js';
import { directoriesRu } from '../src/directories/i18n.js';
import type { FieldDefinitionDto } from '../src/fields/fields-api-client.js';
import { NAV_ITEMS, parseRouteFromHash } from '../src/types/navigation.js';

const BASE_URL = 'http://api.test';

const CONTACT_ID = '01JENTITYTYPE000000000CONTACT';
const BOOKING_ID = '01JENTITYTYPE000000000BOOKING';
const SUPPLIER_ID = '01JENTITYTYPE00000000SUPPLIER';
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
): Record<string, Handler> {
  return {
    'GET /entity-types': () => listResponse(entityTypes),
    'GET /field-definitions': (call) =>
      listResponse(fields.filter((f) => f.entity_type_id === call.query['entity_type_id'])),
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

function renderScreen(client: DirectoriesApiClient) {
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <NotificationProvider>
          <DirectoriesScreen directoriesService={client} />
        </NotificationProvider>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

function findCall(calls: readonly RecordedCall[], method: string, path: string): RecordedCall[] {
  return calls.filter((c) => c.method === method && c.path === path);
}

function input(testId: string): HTMLInputElement {
  return screen.getByTestId(testId) as HTMLInputElement;
}

async function waitForTable(): Promise<void> {
  await vi.waitFor(() => {
    expect(screen.getByTestId('directories-table')).toBeDefined();
  });
}

function fillForm(name: string, slug: string): void {
  fireEvent.change(screen.getByTestId('add-directory-name-input'), { target: { value: name } });
  fireEvent.change(screen.getByTestId('add-directory-slug-input'), { target: { value: slug } });
}

describe('ADM-5 Directories screen', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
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

  it('3. creating a directory sends POST /entity-types with exactly { slug, name }', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /entity-types': createHandler(),
    });
    renderScreen(createClient(fetchFn));

    await waitForTable();

    const submit = screen.getByTestId('add-directory-submit-btn') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByTestId('add-directory-name-input'), {
      target: { value: 'Единицы измерения' },
    });
    expect(submit.disabled).toBe(true);
    fireEvent.change(screen.getByTestId('add-directory-slug-input'), { target: { value: 'units' } });
    expect(submit.disabled).toBe(false);

    fireEvent.submit(screen.getByTestId('add-directory-form'));

    await vi.waitFor(() => {
      expect(findCall(calls, 'POST', '/entity-types')).toHaveLength(1);
    });

    const createCall = findCall(calls, 'POST', '/entity-types')[0]!;
    expect(createCall.body).toEqual({ slug: 'units', name: 'Единицы измерения' });
    expect(Object.keys(createCall.body as object)).toEqual(['slug', 'name']);
    expect(createCall.search).toBe('');
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);

    await vi.waitFor(() => {
      expect(screen.getByTestId(`directory-row-${CREATED_ID}`)).toBeDefined();
    });
    expect(screen.getByTestId(`directory-name-${CREATED_ID}`).textContent).toBe('Единицы измерения');
    expect(screen.getByTestId(`directory-slug-${CREATED_ID}`).textContent).toBe('units');
    expect(screen.getByTestId(`directory-fields-count-${CREATED_ID}`).textContent).toBe('0');
    expect(screen.getByTestId(`directory-created-${CREATED_ID}`).textContent).toBe(
      '2026-09-18T10:00:00.000Z',
    );
    expect(screen.getByTestId('directories-table').querySelectorAll('tbody tr')).toHaveLength(3);

    expect(input('add-directory-name-input').value).toBe('');
    expect(input('add-directory-slug-input').value).toBe('');
    expect(screen.queryByTestId('add-directory-error')).toBeNull();
    expect(findCall(calls, 'GET', '/entity-types')).toHaveLength(1);
  });

  it('4. an invalid identifier is shown to the user and no request is sent', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /entity-types': createHandler(),
    });
    renderScreen(createClient(fetchFn));

    await waitForTable();

    const badSlugs = ['Units', 'unit s', '1units', 'units-of-measure', `a${'b'.repeat(63)}`];
    for (const slug of badSlugs) {
      fillForm('Единицы измерения', slug);
      expect((screen.getByTestId('add-directory-submit-btn') as HTMLButtonElement).disabled).toBe(false);
      fireEvent.submit(screen.getByTestId('add-directory-form'));
      expect(screen.getByTestId('add-directory-error').textContent).toBe(directoriesRu.add.invalidSlug);
      expect(input('add-directory-slug-input').value).toBe(slug);
    }

    expect(findCall(calls, 'POST', '/entity-types')).toHaveLength(0);
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    expect(screen.getByTestId('directories-table').querySelectorAll('tbody tr')).toHaveLength(2);

    expect(isValidSlug('units')).toBe(true);
    expect(isValidSlug('unit_2')).toBe(true);
    expect(isValidSlug(`a${'b'.repeat(62)}`)).toBe(true);
    expect(isValidSlug('Units')).toBe(false);
    expect(isValidSlug('unit s')).toBe(false);
    expect(isValidSlug('1units')).toBe(false);
    expect(isValidSlug('_units')).toBe(false);
    expect(isValidSlug('')).toBe(false);
    expect(isValidSlug(`a${'b'.repeat(63)}`)).toBe(false);
    expect(isValidSlug('единицы')).toBe(false);
  });

  it('5. a 409 answer says the identifier is already taken', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /entity-types': () => jsonResponse(409, { error: { reason: 'slug_taken' } }),
    });
    renderScreen(createClient(fetchFn));

    await waitForTable();

    fillForm('Бронирование', 'booking');
    fireEvent.submit(screen.getByTestId('add-directory-form'));

    await vi.waitFor(() => {
      expect(screen.getByTestId('add-directory-error')).toBeDefined();
    });

    expect(screen.getByTestId('add-directory-error').textContent).toBe(directoriesRu.add.slugTaken);
    expect(findCall(calls, 'POST', '/entity-types')).toHaveLength(1);
    expect(findCall(calls, 'POST', '/entity-types')[0]!.body).toEqual({
      slug: 'booking',
      name: 'Бронирование',
    });
    expect(screen.getByTestId('directories-table').querySelectorAll('tbody tr')).toHaveLength(2);
    expect(input('add-directory-slug-input').value).toBe('booking');
    expect(input('add-directory-name-input').value).toBe('Бронирование');
  });

  it('6. a 503 from the list shows the unavailability text, not an empty list', async () => {
    const { fetchFn, calls } = createStubFetch({
      'GET /entity-types': () => jsonResponse(503, { status: 'entity_types_unavailable' }),
    });
    renderScreen(createClient(fetchFn));

    await vi.waitFor(() => {
      expect(screen.getByTestId('directories-error-banner')).toBeDefined();
    });

    expect(screen.getByTestId('directories-error-banner').textContent).toContain(
      directoriesRu.directoriesUnavailable,
    );
    expect(screen.getByTestId('directories-error-banner').textContent).toContain(
      directoriesRu.errorTitle,
    );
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

    fillForm('Единицы измерения', 'units');
    fireEvent.submit(screen.getByTestId('add-directory-form'));

    await vi.waitFor(() => {
      expect(screen.getByTestId('add-directory-error')).toBeDefined();
    });

    expect(screen.getByTestId('add-directory-error').textContent).toBe(
      directoriesRu.directoriesUnavailable,
    );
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

  it('8. every directory links to #/fields and #/records', async () => {
    const { fetchFn } = createStubFetch(defaultHandlers());
    renderScreen(createClient(fetchFn));

    await waitForTable();

    for (const id of [BOOKING_ID, SUPPLIER_ID]) {
      const fieldsLink = screen.getByTestId(`directory-fields-link-${id}`);
      const recordsLink = screen.getByTestId(`directory-records-link-${id}`);
      expect(fieldsLink.tagName).toBe('A');
      expect(recordsLink.tagName).toBe('A');
      expect(fieldsLink.getAttribute('href')).toBe('#/fields');
      expect(recordsLink.getAttribute('href')).toBe('#/records');
      expect(fieldsLink.textContent).toBe(directoriesRu.list.fieldsLink);
      expect(recordsLink.textContent).toBe(directoriesRu.list.recordsLink);
    }
    expect(screen.getAllByText(directoriesRu.list.fieldsLink)).toHaveLength(2);
    expect(screen.getAllByText(directoriesRu.list.recordsLink)).toHaveLength(2);
    expect(parseRouteFromHash('#/fields')).toBe('fields');
    expect(parseRouteFromHash('#/records')).toBe('records');
  });

  it('9. registers the directories route before fields and resolves #/directories', () => {
    const ids = NAV_ITEMS.map((item) => item.id);
    expect(ids.indexOf('directories')).toBe(ids.indexOf('fields') - 1);
    expect(ids.indexOf('directories')).toBe(ids.indexOf('modules') + 2);
    expect(ids.indexOf('directories')).toBe(ids.indexOf('module-settings') + 1);
    expect(ids.filter((id) => id === 'directories')).toHaveLength(1);
    expect(NAV_ITEMS.find((item) => item.id === 'directories')).toEqual({
      id: 'directories',
      labelKey: 'navigation:directories',
      path: '#/directories',
    });
    expect(parseRouteFromHash('#/directories')).toBe('directories');
    expect(parseRouteFromHash('#/directories/')).toBe('directories');
    expect(parseRouteFromHash(`#/directories/${BOOKING_ID}`)).toBe('directories');
    expect(parseRouteFromHash('#/fields')).toBe('fields');
    expect(i18n.t('navigation:directories', { lng: 'ru' })).toBe('Справочники');
    expect(i18n.t('navigation:directories', { lng: 'en' })).toBe('Directories');
  });
});
