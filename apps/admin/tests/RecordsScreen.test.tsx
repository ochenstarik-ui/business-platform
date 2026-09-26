import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

import { ThemeProvider } from '@krona/config';
import { I18nextProvider, changeLanguage, i18n } from '@krona/config/i18n';
import { NotificationProvider } from '@krona/ui';

import { RecordsScreen } from '../src/records/RecordsScreen.js';
import {
  RecordsApiClient,
  type EntityRecordDto,
  type EntityTypeDto,
  type FieldDefinitionDto,
} from '../src/records/records-api-client.js';
import { recordsRu } from '../src/records/i18n.js';
import { errorsRu } from '../src/errors/i18n.js';
import { NAV_ITEMS, parseDirectoryHash, parseRouteFromHash } from '../src/types/navigation.js';

const BASE_URL = 'http://api.test';

const CONTACT_ID = '01JENTITYTYPE000000000CONTACT';
const COMPANY_ID = '01JENTITYTYPE000000000COMPANY';
const BOOKING_ID = '01JENTITYTYPE000000000BOOKING';

const mockEntityTypes: readonly EntityTypeDto[] = [
  {
    id: CONTACT_ID,
    slug: 'contact',
    name: 'Контакт',
    is_system: true,
    created_at: '2026-01-15T10:00:00.000Z',
    updated_at: '2026-01-15T10:00:00.000Z',
  },
  {
    id: COMPANY_ID,
    slug: 'company',
    name: 'Компания',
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
];

function fieldDef(
  id: string,
  entityTypeId: string,
  key: string,
  fieldType: string,
  isRequired: boolean,
  label: string,
): FieldDefinitionDto {
  return {
    id,
    entity_type_id: entityTypeId,
    key,
    field_type: fieldType,
    is_required: isRequired,
    label,
    validation_rules: null,
    created_at: '2026-01-15T10:05:00.000Z',
  };
}

const mockFields: readonly FieldDefinitionDto[] = [
  fieldDef('01JFIELD00000000000000000PHONE', CONTACT_ID, 'phone', 'text', true, 'Телефон'),
  fieldDef('01JFIELD00000000000000000BIRTH', CONTACT_ID, 'birth_date', 'date', false, 'Дата рождения'),
  fieldDef('01JFIELD000000000000000000VIP0', CONTACT_ID, 'vip', 'boolean', false, 'VIP'),
  fieldDef('01JFIELD0000000000000000GUESTS', BOOKING_ID, 'guests', 'integer', true, 'Гостей'),
  fieldDef('01JFIELD000000000000000DEPOSIT', BOOKING_ID, 'deposit', 'money', false, 'Задаток'),
  fieldDef('01JFIELD00000000000000000NOTES', BOOKING_ID, 'notes', 'text', false, 'Заметки'),
];

const CONTACT_RECORD_A = '01JRECORD00000000000000000000A';
const CONTACT_RECORD_B = '01JRECORD00000000000000000000B';
const BOOKING_RECORD_C = '01JRECORD00000000000000000000C';

const mockRecords: readonly EntityRecordDto[] = [
  {
    id: CONTACT_RECORD_A,
    entity_type_id: CONTACT_ID,
    fields: { phone: '+7 900 111-22-33', birth_date: '1990-04-12', vip: true },
    owner_id: '01JOWNER000000000000000000001',
    created_at: '2026-03-01T08:00:00.000Z',
    updated_at: '2026-03-01T08:00:00.000Z',
  },
  {
    id: CONTACT_RECORD_B,
    entity_type_id: CONTACT_ID,
    fields: { phone: '+7 900 444-55-66' },
    owner_id: '01JOWNER000000000000000000001',
    created_at: '2026-03-02T09:00:00.000Z',
    updated_at: '2026-03-02T09:00:00.000Z',
  },
  {
    id: BOOKING_RECORD_C,
    entity_type_id: BOOKING_ID,
    fields: { guests: 4, deposit: '1500.10' },
    owner_id: '01JOWNER000000000000000000001',
    created_at: '2026-03-03T10:30:00.000Z',
    updated_at: '2026-03-03T10:30:00.000Z',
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

function recordsPageResponse(items: readonly unknown[]): Response {
  return jsonResponse(200, {
    data: items,
    meta: { request_id: 'req-1', next_cursor: null, has_more: false },
  });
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
      recordsPageResponse(records.filter((r) => r.entity_type_id === call.query['entity_type_id'])),
  };
}

const CREATED_ID = '01JRECORD0000000000000CREATED';

function createHandler(): Handler {
  return (call) => {
    const body = call.body as { entity_type_id: string; fields: Record<string, unknown> };
    return jsonResponse(201, {
      data: {
        id: CREATED_ID,
        entity_type_id: body.entity_type_id,
        fields: body.fields,
        owner_id: '01JOWNER000000000000000000001',
        created_at: '2026-09-18T10:00:00.000Z',
        updated_at: '2026-09-18T10:00:00.000Z',
      },
      meta: { request_id: 'req-2' },
    });
  };
}

function createClient(fetchFn: typeof fetch): RecordsApiClient {
  return new RecordsApiClient({
    baseUrl: BASE_URL,
    fetch: fetchFn,
    demo: false,
    getAccessToken: () => 'test-token',
  });
}

function renderScreen(client: RecordsApiClient) {
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <NotificationProvider>
          <RecordsScreen recordsService={client} />
        </NotificationProvider>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

function findCall(calls: readonly RecordedCall[], method: string, path: string): RecordedCall[] {
  return calls.filter((c) => c.method === method && c.path === path);
}

async function selectEntityType(id: string): Promise<void> {
  const select = await vi.waitFor(() => {
    const el = screen.getByTestId('records-type-select') as HTMLSelectElement;
    if (el.disabled) throw new Error('entity types still loading');
    return el;
  });
  fireEvent.change(select, { target: { value: id } });
}

function input(testId: string): HTMLInputElement {
  return screen.getByTestId(testId) as HTMLInputElement;
}

function headerTexts(): string[] {
  return Array.from(screen.getByTestId('records-table').querySelectorAll('thead th')).map(
    (th) => th.textContent ?? '',
  );
}

describe('ADM-4 Records screen', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('1. choosing a type loads its fields and its records with entity_type_id of that type', async () => {
    const { fetchFn, calls } = createStubFetch(defaultHandlers());
    renderScreen(createClient(fetchFn));

    await vi.waitFor(() => {
      expect((screen.getByTestId('records-type-select') as HTMLSelectElement).disabled).toBe(false);
    });
    expect(screen.queryByTestId('entity-types-loading-badge')).toBeNull();
    expect(screen.getByTestId('records-choose-hint').textContent).toBe(recordsRu.records.chooseType);
    expect(findCall(calls, 'GET', '/entity-types')).toHaveLength(1);
    expect(findCall(calls, 'GET', '/field-definitions')).toHaveLength(0);
    expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(0);

    const select = screen.getByTestId('records-type-select') as HTMLSelectElement;
    expect(Array.from(select.options).filter((o) => o.value !== '').map((o) => o.value)).toEqual([
      CONTACT_ID,
      COMPANY_ID,
      BOOKING_ID,
    ]);
    expect(Array.from(select.options).filter((o) => o.value !== '').map((o) => o.textContent)).toEqual([
      'Контакт',
      'Компания',
      'Бронирование',
    ]);

    await selectEntityType(CONTACT_ID);
    await vi.waitFor(() => {
      expect(screen.getByTestId(`record-row-${CONTACT_RECORD_A}`)).toBeDefined();
    });

    const fieldCalls = findCall(calls, 'GET', '/field-definitions');
    expect(fieldCalls).toHaveLength(1);
    expect(fieldCalls[0]!.search).toBe(`?entity_type_id=${CONTACT_ID}`);
    expect(fieldCalls[0]!.query).toEqual({ entity_type_id: CONTACT_ID });
    expect(fieldCalls[0]!.body).toBeNull();

    const recordCalls = findCall(calls, 'GET', '/entity-records');
    expect(recordCalls).toHaveLength(1);
    expect(recordCalls[0]!.search).toBe(`?entity_type_id=${CONTACT_ID}`);
    expect(recordCalls[0]!.query).toEqual({ entity_type_id: CONTACT_ID });
    expect(recordCalls[0]!.body).toBeNull();
    expect(calls).toHaveLength(3);

    expect(screen.getByTestId('records-table').querySelectorAll('tbody tr')).toHaveLength(2);
    expect(screen.getByTestId(`record-cell-${CONTACT_RECORD_A}-phone`).textContent).toBe('+7 900 111-22-33');
    expect(screen.getByTestId(`record-cell-${CONTACT_RECORD_A}-birth_date`).textContent).toBe('1990-04-12');
    expect(screen.getByTestId(`record-cell-${CONTACT_RECORD_A}-vip`).textContent).toBe(recordsRu.records.yes);
    expect(screen.getByTestId(`record-cell-${CONTACT_RECORD_B}-phone`).textContent).toBe('+7 900 444-55-66');
    expect(screen.getByTestId(`record-cell-${CONTACT_RECORD_B}-birth_date`).textContent).toBe(
      recordsRu.records.blank,
    );
    expect(screen.getByTestId(`record-created-${CONTACT_RECORD_A}`).textContent).toBe('2026-03-01T08:00:00.000Z');
    expect(screen.queryByTestId(`record-row-${BOOKING_RECORD_C}`)).toBeNull();
    expect(select.value).toBe(CONTACT_ID);

    await selectEntityType(BOOKING_ID);
    await vi.waitFor(() => {
      expect(screen.getByTestId(`record-row-${BOOKING_RECORD_C}`)).toBeDefined();
    });
    expect(findCall(calls, 'GET', '/field-definitions')[1]!.search).toBe(`?entity_type_id=${BOOKING_ID}`);
    expect(findCall(calls, 'GET', '/entity-records')[1]!.search).toBe(`?entity_type_id=${BOOKING_ID}`);
    expect(calls).toHaveLength(5);
    expect(screen.queryByTestId(`record-row-${CONTACT_RECORD_A}`)).toBeNull();
    expect(screen.getByTestId(`record-cell-${BOOKING_RECORD_C}-guests`).textContent).toBe('4');
    expect(screen.getByTestId(`record-cell-${BOOKING_RECORD_C}-deposit`).textContent).toBe('1500.10');
  });

  it('2. table columns follow the fields of the type: same keys, same order, then the created column', async () => {
    const { fetchFn } = createStubFetch(defaultHandlers());
    renderScreen(createClient(fetchFn));

    await selectEntityType(CONTACT_ID);
    await vi.waitFor(() => {
      expect(screen.getByTestId('records-table')).toBeDefined();
    });

    expect(headerTexts()).toEqual([
      'phone',
      'birth_date',
      'vip',
      recordsRu.records.columns.createdAt,
      recordsRu.records.columns.actions,
    ]);
    expect(screen.getByTestId('records-column-phone').getAttribute('title')).toBe('Телефон');
    expect(screen.getByTestId('records-column-birth_date').getAttribute('title')).toBe('Дата рождения');
    expect(screen.getByTestId(`record-row-${CONTACT_RECORD_A}`).querySelectorAll('td')).toHaveLength(5);

    await selectEntityType(BOOKING_ID);
    await vi.waitFor(() => {
      expect(screen.getByTestId(`record-row-${BOOKING_RECORD_C}`)).toBeDefined();
    });
    expect(headerTexts()).toEqual([
      'guests',
      'deposit',
      'notes',
      recordsRu.records.columns.createdAt,
      recordsRu.records.columns.actions,
    ]);
    expect(screen.queryByTestId('records-column-phone')).toBeNull();
    expect(screen.getByTestId(`record-row-${BOOKING_RECORD_C}`).querySelectorAll('td')).toHaveLength(5);
  });

  it('2a. the add form is built from the same fields with the input kind per value kind', async () => {
    const { fetchFn } = createStubFetch(defaultHandlers());
    renderScreen(createClient(fetchFn));

    await selectEntityType(CONTACT_ID);
    await vi.waitFor(() => {
      expect(screen.getByTestId('add-record-form')).toBeDefined();
    });

    expect(input('add-record-field-phone').type).toBe('text');
    expect(input('add-record-field-phone').getAttribute('aria-required')).toBe('true');
    expect(input('add-record-field-birth_date').type).toBe('date');
    expect(input('add-record-field-birth_date').getAttribute('aria-required')).toBeNull();
    expect(input('add-record-field-vip').type).toBe('checkbox');
    expect(input('add-record-field-vip').checked).toBe(false);
    expect(screen.getByTestId('add-record-form').querySelector('label[for="add-record-field-phone"]')?.textContent).toBe(
      `phone (${recordsRu.add.required})`,
    );
    expect(screen.getByTestId('add-record-form').querySelector('label[for="add-record-field-birth_date"]')?.textContent).toBe(
      'birth_date',
    );

    await selectEntityType(BOOKING_ID);
    await vi.waitFor(() => {
      expect(screen.getByTestId('add-record-field-guests')).toBeDefined();
    });
    expect(input('add-record-field-guests').type).toBe('number');
    expect(input('add-record-field-guests').getAttribute('step')).toBe('1');
    expect(input('add-record-field-deposit').type).toBe('number');
    expect(input('add-record-field-deposit').getAttribute('step')).toBe('any');
    expect(input('add-record-field-notes').type).toBe('text');
    expect(screen.queryByTestId('add-record-field-phone')).toBeNull();
  });

  it('3. adding sends POST /entity-records with { entity_type_id, fields } built from the input', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /entity-records': createHandler(),
    });
    renderScreen(createClient(fetchFn));

    await selectEntityType(CONTACT_ID);
    await vi.waitFor(() => {
      expect(screen.getByTestId('add-record-form')).toBeDefined();
    });

    fireEvent.change(input('add-record-field-phone'), { target: { value: '+7 900 777-88-99' } });
    fireEvent.change(input('add-record-field-birth_date'), { target: { value: '1985-12-31' } });
    fireEvent.click(input('add-record-field-vip'));
    expect(input('add-record-field-vip').checked).toBe(true);
    fireEvent.submit(screen.getByTestId('add-record-form'));

    await vi.waitFor(() => {
      expect(findCall(calls, 'POST', '/entity-records')).toHaveLength(1);
    });

    const createCall = findCall(calls, 'POST', '/entity-records')[0]!;
    expect(createCall.body).toEqual({
      entity_type_id: CONTACT_ID,
      fields: { phone: '+7 900 777-88-99', birth_date: '1985-12-31', vip: true },
    });
    expect(Object.keys(createCall.body as object)).toEqual(['entity_type_id', 'fields']);
    expect(Object.keys((createCall.body as { fields: object }).fields)).toEqual(['phone', 'birth_date', 'vip']);
    expect(createCall.search).toBe('');
    expect(JSON.stringify(createCall.body)).not.toContain('entityTypeId');
    expect(JSON.stringify(createCall.body)).not.toContain('customFields');

    await vi.waitFor(() => {
      expect(screen.getByTestId(`record-row-${CREATED_ID}`)).toBeDefined();
    });
    expect(screen.getByTestId(`record-cell-${CREATED_ID}-phone`).textContent).toBe('+7 900 777-88-99');
    expect(screen.getByTestId(`record-cell-${CREATED_ID}-birth_date`).textContent).toBe('1985-12-31');
    expect(screen.getByTestId(`record-cell-${CREATED_ID}-vip`).textContent).toBe(recordsRu.records.yes);
    expect(screen.getByTestId('records-table').querySelectorAll('tbody tr')).toHaveLength(3);

    expect(input('add-record-field-phone').value).toBe('');
    expect(input('add-record-field-birth_date').value).toBe('');
    expect(input('add-record-field-vip').checked).toBe(false);
    expect(screen.queryByTestId('add-record-error')).toBeNull();
    expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(1);
  });

  it('3a. an optional field left blank is omitted from fields, an integer goes as a number', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /entity-records': createHandler(),
    });
    renderScreen(createClient(fetchFn));

    await selectEntityType(BOOKING_ID);
    await vi.waitFor(() => {
      expect(screen.getByTestId('add-record-field-guests')).toBeDefined();
    });

    fireEvent.change(input('add-record-field-guests'), { target: { value: '6' } });
    fireEvent.submit(screen.getByTestId('add-record-form'));

    await vi.waitFor(() => {
      expect(findCall(calls, 'POST', '/entity-records')).toHaveLength(1);
    });
    expect(findCall(calls, 'POST', '/entity-records')[0]!.body).toEqual({
      entity_type_id: BOOKING_ID,
      fields: { guests: 6 },
    });
    expect(typeof (findCall(calls, 'POST', '/entity-records')[0]!.body as { fields: { guests: unknown } }).fields.guests).toBe(
      'number',
    );
  });

  it('4. a blank required field sends nothing and shows a message', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /entity-records': createHandler(),
    });
    renderScreen(createClient(fetchFn));

    await selectEntityType(CONTACT_ID);
    await vi.waitFor(() => {
      expect(screen.getByTestId('add-record-form')).toBeDefined();
    });
    expect(screen.queryByTestId('add-record-error')).toBeNull();

    fireEvent.change(input('add-record-field-birth_date'), { target: { value: '2000-01-01' } });
    fireEvent.submit(screen.getByTestId('add-record-form'));

    await vi.waitFor(() => {
      expect(screen.getByTestId('add-record-error')).toBeDefined();
    });
    expect(screen.getByTestId('add-record-error').textContent).toBe(
      recordsRu.add.requiredMissing.replace('{{key}}', 'phone'),
    );
    expect(screen.getByTestId('add-record-error').getAttribute('role')).toBe('alert');
    expect(findCall(calls, 'POST', '/entity-records')).toHaveLength(0);
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    expect(screen.getByTestId('records-table').querySelectorAll('tbody tr')).toHaveLength(2);
    expect(input('add-record-field-birth_date').value).toBe('2000-01-01');

    fireEvent.change(input('add-record-field-phone'), { target: { value: '   ' } });
    fireEvent.submit(screen.getByTestId('add-record-form'));
    await vi.waitFor(() => {
      expect(screen.getByTestId('add-record-error')).toBeDefined();
    });
    expect(findCall(calls, 'POST', '/entity-records')).toHaveLength(0);

    fireEvent.change(input('add-record-field-phone'), { target: { value: '+7 900 000-00-00' } });
    fireEvent.submit(screen.getByTestId('add-record-form'));
    await vi.waitFor(() => {
      expect(findCall(calls, 'POST', '/entity-records')).toHaveLength(1);
    });
    expect(findCall(calls, 'POST', '/entity-records')[0]!.body).toEqual({
      entity_type_id: CONTACT_ID,
      fields: { phone: '+7 900 000-00-00', birth_date: '2000-01-01', vip: false },
    });
    await vi.waitFor(() => {
      expect(screen.queryByTestId('add-record-error')).toBeNull();
    });
  });

  it('5. deleting asks for confirmation, sends DELETE /entity-records?entity_type_id=&id= and drops the row', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'DELETE /entity-records': () => new Response(null, { status: 204 }),
    });
    renderScreen(createClient(fetchFn));

    await selectEntityType(CONTACT_ID);
    await vi.waitFor(() => {
      expect(screen.getByTestId(`record-row-${CONTACT_RECORD_B}`)).toBeDefined();
    });
    expect(screen.queryByTestId(`record-delete-confirm-${CONTACT_RECORD_B}`)).toBeNull();

    fireEvent.click(screen.getByTestId(`record-delete-btn-${CONTACT_RECORD_B}`));
    expect(screen.getByTestId(`record-delete-confirm-${CONTACT_RECORD_B}`).textContent).toContain(
      recordsRu.records.confirmDelete,
    );
    expect(screen.queryByTestId(`record-delete-confirm-${CONTACT_RECORD_A}`)).toBeNull();
    expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(0);

    fireEvent.click(screen.getByTestId(`record-delete-no-${CONTACT_RECORD_B}`));
    expect(screen.queryByTestId(`record-delete-confirm-${CONTACT_RECORD_B}`)).toBeNull();
    expect(screen.getByTestId(`record-row-${CONTACT_RECORD_B}`)).toBeDefined();
    expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(0);

    fireEvent.click(screen.getByTestId(`record-delete-btn-${CONTACT_RECORD_B}`));
    fireEvent.click(screen.getByTestId(`record-delete-yes-${CONTACT_RECORD_B}`));

    await vi.waitFor(() => {
      expect(findCall(calls, 'DELETE', '/entity-records')).toHaveLength(1);
    });
    const deleteCall = findCall(calls, 'DELETE', '/entity-records')[0]!;
    expect(deleteCall.search).toBe(`?entity_type_id=${CONTACT_ID}&id=${CONTACT_RECORD_B}`);
    expect(deleteCall.query).toEqual({ entity_type_id: CONTACT_ID, id: CONTACT_RECORD_B });
    expect(deleteCall.body).toBeNull();
    expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(1);

    await vi.waitFor(() => {
      expect(screen.queryByTestId(`record-row-${CONTACT_RECORD_B}`)).toBeNull();
    });
    expect(screen.getByTestId(`record-row-${CONTACT_RECORD_A}`)).toBeDefined();
    expect(screen.getByTestId('records-table').querySelectorAll('tbody tr')).toHaveLength(1);
    expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(1);
  });

  it('6. a money value goes out exactly as typed, without rounding', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /entity-records': createHandler(),
    });
    renderScreen(createClient(fetchFn));

    await selectEntityType(BOOKING_ID);
    await vi.waitFor(() => {
      expect(screen.getByTestId('add-record-field-deposit')).toBeDefined();
    });

    fireEvent.change(input('add-record-field-guests'), { target: { value: '2' } });
    fireEvent.change(input('add-record-field-deposit'), { target: { value: '1234.56789' } });
    expect(input('add-record-field-deposit').value).toBe('1234.56789');
    fireEvent.submit(screen.getByTestId('add-record-form'));

    await vi.waitFor(() => {
      expect(findCall(calls, 'POST', '/entity-records')).toHaveLength(1);
    });
    const body = findCall(calls, 'POST', '/entity-records')[0]!.body as {
      entity_type_id: string;
      fields: Record<string, unknown>;
    };
    expect(body).toEqual({
      entity_type_id: BOOKING_ID,
      fields: { guests: 2, deposit: '1234.56789' },
    });
    expect(body.fields['deposit']).toBe('1234.56789');
    expect(typeof body.fields['deposit']).toBe('string');

    await vi.waitFor(() => {
      expect(screen.getByTestId(`record-row-${CREATED_ID}`)).toBeDefined();
    });
    expect(screen.getByTestId(`record-cell-${CREATED_ID}-deposit`).textContent).toBe('1234.56789');
    expect(screen.getByTestId(`record-cell-${BOOKING_RECORD_C}-deposit`).textContent).toBe('1500.10');
  });

  it('7. an unavailable response from records shows the unavailability text, not an empty table', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'GET /entity-records': () => jsonResponse(500, { status: 'entity_records_unavailable' }),
    });
    renderScreen(createClient(fetchFn));

    await selectEntityType(CONTACT_ID);

    await vi.waitFor(() => {
      expect(screen.getByTestId('records-error-banner')).toBeDefined();
    });

    expect(screen.getByTestId('records-error-banner').textContent).toContain(errorsRu.reasons.unavailable);
    expect(screen.getByTestId('records-error-banner').textContent).toContain(recordsRu.errorTitle);
    expect(screen.getByTestId('error-code').textContent).toContain('entity_records_unavailable');
    fireEvent.click(screen.getByRole('button', { name: recordsRu.retry }));
    await vi.waitFor(() => {
      expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(2);
    });
    expect(screen.queryByTestId('records-empty')).toBeNull();
    expect(screen.queryByTestId('records-table')).toBeNull();
    expect(screen.queryByTestId('add-record-form')).toBeNull();
    expect(screen.queryByText(recordsRu.records.empty)).toBeNull();
    expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(2);
  });

  it('7a. an ordinary records failure keeps the ordinary error message', async () => {
    const { fetchFn } = createStubFetch({
      ...defaultHandlers(),
      'GET /entity-records': () => jsonResponse(500, { status: 'internal_error' }),
    });
    renderScreen(createClient(fetchFn));

    await selectEntityType(CONTACT_ID);
    await vi.waitFor(() => {
      expect(screen.getByTestId('records-error-banner')).toBeDefined();
    });

    expect(screen.getByTestId('records-error-banner').textContent).toContain(errorsRu.reasons.HTTP_500);
    expect(screen.getByTestId('records-error-banner').textContent).not.toContain(
      errorsRu.reasons.unavailable,
    );
  });

  it('7a. a 503 from the entity types list shows the unavailability text', async () => {
    const { fetchFn } = createStubFetch({
      'GET /entity-types': () => jsonResponse(503, { status: 'entity_types_unavailable' }),
    });
    renderScreen(createClient(fetchFn));

    await vi.waitFor(() => {
      expect(screen.getByTestId('entity-types-error-banner')).toBeDefined();
    });
    expect(screen.getByTestId('entity-types-error-banner').textContent).toContain(
      errorsRu.reasons.entity_types_unavailable,
    );
    expect(screen.queryByTestId('records-type-select')).toBeNull();
    expect(screen.queryByTestId('entity-types-empty')).toBeNull();
  });

  it('8. an empty records list shows a visible hint and still offers the add form', async () => {
    const { fetchFn } = createStubFetch(defaultHandlers(mockEntityTypes, mockFields, []));
    renderScreen(createClient(fetchFn));

    await selectEntityType(CONTACT_ID);

    await vi.waitFor(() => {
      expect(screen.getByTestId('records-empty')).toBeDefined();
    });

    expect(screen.getByTestId('records-empty').textContent).toContain(recordsRu.records.empty);
    expect(screen.getByTestId('records-empty').textContent).toContain(recordsRu.records.emptyDescription);
    expect(screen.queryByTestId('records-table')).toBeNull();
    expect(screen.queryByTestId('records-error-banner')).toBeNull();
    expect(screen.queryByTestId('records-loading')).toBeNull();
    expect(screen.getByTestId('add-record-form')).toBeDefined();
    expect(screen.getByTestId('add-record-field-phone')).toBeDefined();
  });

  it('8a. a type without fields shows a hint pointing at the Fields screen', async () => {
    const { fetchFn } = createStubFetch(defaultHandlers(mockEntityTypes, mockFields, []));
    renderScreen(createClient(fetchFn));

    await selectEntityType(COMPANY_ID);

    await vi.waitFor(() => {
      expect(screen.getByTestId('records-no-fields')).toBeDefined();
    });
    expect(screen.getByTestId('records-no-fields').textContent).toBe(recordsRu.records.noFields);
    expect(screen.queryByTestId('records-table')).toBeNull();
    expect(screen.queryByTestId('add-record-form')).toBeNull();
  });

  // ADM-8: records belong to a directory. The screen has no menu item and no route of its
  // own; the directory page hands it the chosen type, and then it offers no type choice.
  it('9. has no route of its own; given a type from outside it loads the fields and records of that type at once and shows no type choice', async () => {
    const ids = NAV_ITEMS.map((item) => String(item.id));
    expect(ids).not.toContain('records');
    expect(ids).not.toContain('fields');
    expect(NAV_ITEMS.map((item) => item.path)).not.toContain('#/records');
    expect(NAV_ITEMS.map((item) => item.labelKey)).not.toContain('navigation:records');
    expect(ids.indexOf('directories')).toBe(ids.length - 1);
    expect(parseRouteFromHash('#/records')).toBe('dashboard');
    expect(parseRouteFromHash('#/records/')).toBe('dashboard');
    expect(parseRouteFromHash(`#/records/${CONTACT_ID}`)).toBe('dashboard');
    expect(parseRouteFromHash('#/fields')).toBe('dashboard');
    expect(parseRouteFromHash('#/directories/contact/records')).toBe('directories');
    expect(parseDirectoryHash('#/directories/contact/records')).toEqual({
      slug: 'contact',
      section: 'records',
    });
    expect(i18n.exists('navigation:records', { lng: 'ru' })).toBe(false);
    expect(i18n.exists('navigation:records', { lng: 'en' })).toBe(false);

    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'GET /entity-records': serverSideRecordsHandler(mockRecords),
    });
    render(
      <I18nextProvider i18n={i18n}>
        <ThemeProvider>
          <NotificationProvider>
            <RecordsScreen recordsService={createClient(fetchFn)} entityType={mockEntityTypes[0]!} />
          </NotificationProvider>
        </ThemeProvider>
      </I18nextProvider>,
    );

    await vi.waitFor(() => {
      expect(screen.getByTestId(`record-row-${CONTACT_RECORD_A}`)).toBeDefined();
    });

    expect(findCall(calls, 'GET', '/entity-types')).toHaveLength(0);
    const fieldCalls = findCall(calls, 'GET', '/field-definitions');
    expect(fieldCalls).toHaveLength(1);
    expect(fieldCalls[0]!.search).toBe(`?entity_type_id=${CONTACT_ID}`);
    const recordCalls = findCall(calls, 'GET', '/entity-records');
    expect(recordCalls).toHaveLength(1);
    expect(recordCalls[0]!.search).toBe(`?entity_type_id=${CONTACT_ID}`);
    expect(recordCalls[0]!.query).toEqual({ entity_type_id: CONTACT_ID });
    expect(calls).toHaveLength(2);

    expect(screen.queryByTestId('records-type-select')).toBeNull();
    expect(screen.queryByTestId('entity-types-section')).toBeNull();
    expect(screen.queryByTestId('entity-types-loading-badge')).toBeNull();
    expect(screen.queryByTestId('records-title')).toBeNull();
    expect(screen.queryByTestId('records-choose-hint')).toBeNull();
    expect(screen.queryByText(recordsRu.entityTypes.label)).toBeNull();
    expect(screen.getByTestId('records-section').textContent).toContain(`${recordsRu.records.title}: Контакт`);
    expect(headerTexts()).toEqual([
      'phone',
      'birth_date',
      'vip',
      recordsRu.records.columns.createdAt,
      recordsRu.records.columns.actions,
    ]);
    expect(rowCount()).toBe(2);
    expect(screen.queryByTestId(`record-row-${BOOKING_RECORD_C}`)).toBeNull();
    expect(screen.getByTestId('add-record-form')).toBeDefined();
    expect(screen.getByTestId('add-record-field-phone')).toBeDefined();

    fireEvent.click(screen.getByTestId('records-sort-phone'));
    await vi.waitFor(() => {
      expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(2);
    });
    expect(findCall(calls, 'GET', '/entity-records')[1]!.query).toEqual({
      entity_type_id: CONTACT_ID,
      sort: 'phone',
      direction: 'asc',
    });
    expect(findCall(calls, 'GET', '/entity-types')).toHaveLength(0);
    expect(calls).toHaveLength(3);
  });
});

// A stand-in for the server side of ADM-6: the page comes back already filtered by the
// query, so the screen has nothing to arrange itself. Only `eq` and `contains` are emulated;
// the screen is never told which rows match, it shows what it is given.
function serverSideRecordsHandler(
  records: readonly EntityRecordDto[],
  paging: { next_cursor: string | null; has_more: boolean } = { next_cursor: null, has_more: false },
): Handler {
  return (call) => {
    let items = records.filter((r) => r.entity_type_id === call.query['entity_type_id']);
    const field = call.query['filter_field'];
    const op = call.query['filter_op'];
    const value = call.query['filter_value'];
    if (field !== undefined && op !== undefined && value !== undefined) {
      items = items.filter((r) => {
        const cell = String(r.fields[field] ?? '');
        return op === 'eq' ? cell === value : op === 'contains' ? cell.includes(value) : true;
      });
    }
    if (call.query['cursor'] !== undefined) {
      items = [];
    }
    return jsonResponse(200, {
      data: items,
      meta: {
        request_id: 'req-1',
        next_cursor: call.query['cursor'] === undefined ? paging.next_cursor : null,
        has_more: call.query['cursor'] === undefined ? paging.has_more : false,
      },
    });
  };
}

const SECOND_SPELLINGS = ['filterField', 'filterOp', 'filterValue', 'sortBy', 'sortDirection', 'orderBy'];

function select(testId: string): HTMLSelectElement {
  return screen.getByTestId(testId) as HTMLSelectElement;
}

function rowCount(): number {
  return screen.getByTestId('records-table').querySelectorAll('tbody tr').length;
}

async function openContactRecords(handlers: Record<string, Handler>) {
  const stub = createStubFetch(handlers);
  renderScreen(createClient(stub.fetchFn));
  await selectEntityType(CONTACT_ID);
  await vi.waitFor(() => {
    expect(screen.getByTestId('records-table')).toBeDefined();
  });
  return stub;
}

describe('ADM-6 Records filter and order', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('1. the filter travels whole in the address: filter_field, filter_op, filter_value', async () => {
    const { calls } = await openContactRecords({
      ...defaultHandlers(),
      'GET /entity-records': serverSideRecordsHandler(mockRecords),
    });
    expect(findCall(calls, 'GET', '/entity-records')[0]!.search).toBe(`?entity_type_id=${CONTACT_ID}`);
    expect(rowCount()).toBe(2);
    expect(screen.queryByTestId('records-filter-error')).toBeNull();

    fireEvent.change(select('records-filter-field'), { target: { value: 'phone' } });
    fireEvent.change(select('records-filter-op'), { target: { value: 'contains' } });
    fireEvent.change(input('records-filter-value'), { target: { value: '111' } });
    expect(select('records-filter-field').value).toBe('phone');
    expect(select('records-filter-op').value).toBe('contains');
    expect(input('records-filter-value').value).toBe('111');
    fireEvent.click(screen.getByTestId('records-filter-apply-btn'));

    await vi.waitFor(() => {
      expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(2);
    });
    const filtered = findCall(calls, 'GET', '/entity-records')[1]!;
    expect(filtered.search).toBe(
      `?entity_type_id=${CONTACT_ID}&filter_field=phone&filter_op=contains&filter_value=111`,
    );
    expect(filtered.query).toEqual({
      entity_type_id: CONTACT_ID,
      filter_field: 'phone',
      filter_op: 'contains',
      filter_value: '111',
    });
    expect(filtered.body).toBeNull();
    expect(findCall(calls, 'GET', '/field-definitions')).toHaveLength(1);

    await vi.waitFor(() => {
      expect(screen.queryByTestId(`record-row-${CONTACT_RECORD_B}`)).toBeNull();
    });
    expect(screen.getByTestId(`record-row-${CONTACT_RECORD_A}`)).toBeDefined();
    expect(rowCount()).toBe(1);
    expect(screen.queryByTestId('records-filter-error')).toBeNull();
    expect(select('records-filter-field').value).toBe('phone');
    expect(input('records-filter-value').value).toBe('111');
  });

  it('2. one or two of the three filter parts: no request goes out and a message is shown', async () => {
    const { calls } = await openContactRecords({
      ...defaultHandlers(),
      'GET /entity-records': serverSideRecordsHandler(mockRecords),
    });

    fireEvent.change(select('records-filter-field'), { target: { value: 'phone' } });
    fireEvent.change(input('records-filter-value'), { target: { value: '111' } });
    fireEvent.click(screen.getByTestId('records-filter-apply-btn'));

    await vi.waitFor(() => {
      expect(screen.getByTestId('records-filter-error')).toBeDefined();
    });
    expect(screen.getByTestId('records-filter-error').textContent).toBe(recordsRu.filter.incomplete);
    expect(screen.getByTestId('records-filter-error').getAttribute('role')).toBe('alert');
    expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(1);
    expect(calls).toHaveLength(3);
    expect(rowCount()).toBe(2);
    expect(screen.queryByTestId('records-error-banner')).toBeNull();

    fireEvent.change(input('records-filter-value'), { target: { value: '' } });
    fireEvent.click(screen.getByTestId('records-filter-apply-btn'));
    await vi.waitFor(() => {
      expect(screen.getByTestId('records-filter-error')).toBeDefined();
    });
    expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(1);

    fireEvent.change(select('records-filter-field'), { target: { value: '' } });
    fireEvent.change(select('records-filter-op'), { target: { value: 'eq' } });
    fireEvent.click(screen.getByTestId('records-filter-apply-btn'));
    await vi.waitFor(() => {
      expect(screen.getByTestId('records-filter-error')).toBeDefined();
    });
    expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(1);
    expect(calls).toHaveLength(3);

    fireEvent.change(select('records-filter-field'), { target: { value: 'phone' } });
    fireEvent.change(input('records-filter-value'), { target: { value: '+7 900 444-55-66' } });
    fireEvent.click(screen.getByTestId('records-filter-apply-btn'));
    await vi.waitFor(() => {
      expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(2);
    });
    expect(findCall(calls, 'GET', '/entity-records')[1]!.query).toEqual({
      entity_type_id: CONTACT_ID,
      filter_field: 'phone',
      filter_op: 'eq',
      filter_value: '+7 900 444-55-66',
    });
    await vi.waitFor(() => {
      expect(screen.queryByTestId('records-filter-error')).toBeNull();
    });
  });

  it('2a. the client itself refuses an incomplete filter with filter_incomplete and calls fetch never', async () => {
    const { fetchFn, calls } = createStubFetch(defaultHandlers());
    const client = createClient(fetchFn);

    await expect(
      client.listEntityRecords({ entity_type_id: CONTACT_ID, filter_field: 'phone' }),
    ).rejects.toMatchObject({ name: 'ApiError', code: 'filter_incomplete', status: 400 });
    await expect(
      client.listEntityRecords({ entity_type_id: CONTACT_ID, filter_op: 'eq', filter_value: '1' }),
    ).rejects.toMatchObject({ code: 'filter_incomplete' });
    expect(calls).toHaveLength(0);

    await client.listEntityRecords({
      entity_type_id: CONTACT_ID,
      filter_field: 'phone',
      filter_op: 'eq',
      filter_value: '1',
      sort: 'phone',
      direction: 'desc',
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.search).toBe(
      `?entity_type_id=${CONTACT_ID}&sort=phone&direction=desc&filter_field=phone&filter_op=eq&filter_value=1`,
    );
  });

  it('3. a column header click sends sort=<key>&direction=asc, the second click direction=desc', async () => {
    const { calls } = await openContactRecords({
      ...defaultHandlers(),
      'GET /entity-records': serverSideRecordsHandler(mockRecords),
    });
    expect(screen.getByTestId('records-column-phone').getAttribute('aria-sort')).toBeNull();
    expect(screen.getByTestId('records-column-phone').textContent).toBe('phone');

    fireEvent.click(screen.getByTestId('records-sort-phone'));
    await vi.waitFor(() => {
      expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(2);
    });
    expect(findCall(calls, 'GET', '/entity-records')[1]!.search).toBe(
      `?entity_type_id=${CONTACT_ID}&sort=phone&direction=asc`,
    );
    expect(findCall(calls, 'GET', '/entity-records')[1]!.query).toEqual({
      entity_type_id: CONTACT_ID,
      sort: 'phone',
      direction: 'asc',
    });
    await vi.waitFor(() => {
      expect(screen.getByTestId('records-column-phone').getAttribute('aria-sort')).toBe('ascending');
    });
    expect(screen.getByTestId('records-column-phone').getAttribute('data-sort')).toBe('asc');
    expect(screen.getByTestId('records-sort-mark-phone').textContent).toBe('▲');
    expect(screen.getByTestId('records-column-phone').getAttribute('title')).toBe('Телефон');
    expect(screen.getByTestId('records-column-birth_date').getAttribute('aria-sort')).toBeNull();

    fireEvent.click(screen.getByTestId('records-sort-phone'));
    await vi.waitFor(() => {
      expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(3);
    });
    expect(findCall(calls, 'GET', '/entity-records')[2]!.search).toBe(
      `?entity_type_id=${CONTACT_ID}&sort=phone&direction=desc`,
    );
    await vi.waitFor(() => {
      expect(screen.getByTestId('records-column-phone').getAttribute('aria-sort')).toBe('descending');
    });
    expect(screen.getByTestId('records-sort-mark-phone').textContent).toBe('▼');

    fireEvent.click(screen.getByTestId('records-sort-birth_date'));
    await vi.waitFor(() => {
      expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(4);
    });
    expect(findCall(calls, 'GET', '/entity-records')[3]!.search).toBe(
      `?entity_type_id=${CONTACT_ID}&sort=birth_date&direction=asc`,
    );
    await vi.waitFor(() => {
      expect(screen.getByTestId('records-column-birth_date').getAttribute('aria-sort')).toBe('ascending');
    });
    expect(screen.getByTestId('records-column-phone').getAttribute('aria-sort')).toBeNull();
    expect(screen.queryByTestId('records-sort-mark-phone')).toBeNull();
    expect(findCall(calls, 'GET', '/field-definitions')).toHaveLength(1);
    expect(rowCount()).toBe(2);
  });

  it('4. the operation choice offers exactly the seven operations of the contract', async () => {
    await openContactRecords({
      ...defaultHandlers(),
      'GET /entity-records': serverSideRecordsHandler(mockRecords),
    });

    const options = Array.from(select('records-filter-op').options).filter((o) => o.value !== '');
    expect(options).toHaveLength(7);
    expect(options.map((o) => o.value)).toEqual(['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'contains']);
    expect(options.map((o) => o.textContent)).toEqual([
      `eq — ${recordsRu.filter.ops.eq}`,
      `ne — ${recordsRu.filter.ops.ne}`,
      `gt — ${recordsRu.filter.ops.gt}`,
      `gte — ${recordsRu.filter.ops.gte}`,
      `lt — ${recordsRu.filter.ops.lt}`,
      `lte — ${recordsRu.filter.ops.lte}`,
      `contains — ${recordsRu.filter.ops.contains}`,
    ]);
    expect(select('records-filter-op').value).toBe('');

    const fields = Array.from(select('records-filter-field').options).filter((o) => o.value !== '');
    expect(fields.map((o) => o.value)).toEqual(['phone', 'birth_date', 'vip']);
    expect(screen.getByTestId('records-filter-apply-btn').textContent).toBe(recordsRu.filter.apply);
    expect(screen.getByTestId('records-filter-reset-btn').textContent).toBe(recordsRu.filter.reset);
  });

  it('5. Reset drops the filter arguments from the address and keeps the order', async () => {
    const { calls } = await openContactRecords({
      ...defaultHandlers(),
      'GET /entity-records': serverSideRecordsHandler(mockRecords),
    });

    fireEvent.click(screen.getByTestId('records-sort-phone'));
    await vi.waitFor(() => {
      expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(2);
    });

    fireEvent.change(select('records-filter-field'), { target: { value: 'phone' } });
    fireEvent.change(select('records-filter-op'), { target: { value: 'eq' } });
    fireEvent.change(input('records-filter-value'), { target: { value: '+7 900 111-22-33' } });
    fireEvent.click(screen.getByTestId('records-filter-apply-btn'));
    await vi.waitFor(() => {
      expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(3);
    });
    expect(findCall(calls, 'GET', '/entity-records')[2]!.query).toEqual({
      entity_type_id: CONTACT_ID,
      sort: 'phone',
      direction: 'asc',
      filter_field: 'phone',
      filter_op: 'eq',
      filter_value: '+7 900 111-22-33',
    });
    await vi.waitFor(() => {
      expect(rowCount()).toBe(1);
    });

    fireEvent.click(screen.getByTestId('records-filter-reset-btn'));
    await vi.waitFor(() => {
      expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(4);
    });
    const afterReset = findCall(calls, 'GET', '/entity-records')[3]!;
    expect(afterReset.search).toBe(`?entity_type_id=${CONTACT_ID}&sort=phone&direction=asc`);
    expect(afterReset.query).toEqual({ entity_type_id: CONTACT_ID, sort: 'phone', direction: 'asc' });
    expect(Object.keys(afterReset.query)).not.toContain('filter_field');
    expect(Object.keys(afterReset.query)).not.toContain('filter_op');
    expect(Object.keys(afterReset.query)).not.toContain('filter_value');
    expect(select('records-filter-field').value).toBe('');
    expect(select('records-filter-op').value).toBe('');
    expect(input('records-filter-value').value).toBe('');
    await vi.waitFor(() => {
      expect(rowCount()).toBe(2);
    });

    fireEvent.click(screen.getByTestId('records-filter-reset-btn'));
    expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(4);
  });

  it('6. changing the filter re-reads the list from the start: no cursor, rows replaced not appended', async () => {
    const { calls } = await openContactRecords({
      ...defaultHandlers(),
      'GET /entity-records': serverSideRecordsHandler(mockRecords, { next_cursor: 'c-1', has_more: true }),
    });
    expect(screen.getByTestId('records-load-more-btn')).toBeDefined();

    fireEvent.click(screen.getByTestId('records-load-more-btn'));
    await vi.waitFor(() => {
      expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(2);
    });
    expect(findCall(calls, 'GET', '/entity-records')[1]!.query).toEqual({
      entity_type_id: CONTACT_ID,
      cursor: 'c-1',
    });
    await vi.waitFor(() => {
      expect(screen.queryByTestId('records-load-more-btn')).toBeNull();
    });
    expect(rowCount()).toBe(2);

    fireEvent.change(select('records-filter-field'), { target: { value: 'phone' } });
    fireEvent.change(select('records-filter-op'), { target: { value: 'contains' } });
    fireEvent.change(input('records-filter-value'), { target: { value: '444' } });
    fireEvent.click(screen.getByTestId('records-filter-apply-btn'));
    await vi.waitFor(() => {
      expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(3);
    });
    const filtered = findCall(calls, 'GET', '/entity-records')[2]!;
    expect(filtered.query).toEqual({
      entity_type_id: CONTACT_ID,
      filter_field: 'phone',
      filter_op: 'contains',
      filter_value: '444',
    });
    expect(Object.keys(filtered.query)).not.toContain('cursor');
    expect(filtered.search).not.toContain('cursor');

    await vi.waitFor(() => {
      expect(screen.queryByTestId(`record-row-${CONTACT_RECORD_A}`)).toBeNull();
    });
    expect(screen.getByTestId(`record-row-${CONTACT_RECORD_B}`)).toBeDefined();
    expect(rowCount()).toBe(1);

    fireEvent.click(screen.getByTestId('records-load-more-btn'));
    await vi.waitFor(() => {
      expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(4);
    });
    expect(findCall(calls, 'GET', '/entity-records')[3]!.query).toEqual({
      entity_type_id: CONTACT_ID,
      cursor: 'c-1',
      filter_field: 'phone',
      filter_op: 'contains',
      filter_value: '444',
    });

    fireEvent.click(screen.getByTestId('records-sort-phone'));
    await vi.waitFor(() => {
      expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(5);
    });
    expect(Object.keys(findCall(calls, 'GET', '/entity-records')[4]!.query)).not.toContain('cursor');
    expect(findCall(calls, 'GET', '/entity-records')[4]!.search).toBe(
      `?entity_type_id=${CONTACT_ID}&sort=phone&direction=asc&filter_field=phone&filter_op=contains&filter_value=444`,
    );
  });

  it('7. the second spelling of the names (filterField, sortBy) never appears in the address', async () => {
    const { calls } = await openContactRecords({
      ...defaultHandlers(),
      'GET /entity-records': serverSideRecordsHandler(mockRecords, { next_cursor: 'c-1', has_more: true }),
    });

    fireEvent.click(screen.getByTestId('records-sort-birth_date'));
    await vi.waitFor(() => {
      expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(2);
    });
    fireEvent.change(select('records-filter-field'), { target: { value: 'vip' } });
    fireEvent.change(select('records-filter-op'), { target: { value: 'ne' } });
    fireEvent.change(input('records-filter-value'), { target: { value: 'false' } });
    fireEvent.click(screen.getByTestId('records-filter-apply-btn'));
    await vi.waitFor(() => {
      expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(3);
    });
    await vi.waitFor(() => {
      expect(screen.getByTestId('records-load-more-btn')).toBeDefined();
    });
    fireEvent.click(screen.getByTestId('records-load-more-btn'));
    await vi.waitFor(() => {
      expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(4);
    });

    const recordCalls = findCall(calls, 'GET', '/entity-records');
    expect(recordCalls).toHaveLength(4);
    const searches = recordCalls.map((c) => c.search).join('&');
    for (const name of SECOND_SPELLINGS) {
      expect(searches).not.toContain(name);
    }
    expect(searches).toContain('sort=birth_date&direction=asc');
    expect(searches).toContain('filter_field=vip&filter_op=ne&filter_value=false');
    expect(searches).toContain('cursor=c-1');
    expect(recordCalls.flatMap((c) => Object.keys(c.query)).filter((k) => /[A-Z]/.test(k))).toEqual([]);
    expect(new Set(recordCalls.flatMap((c) => Object.keys(c.query)))).toEqual(
      new Set(['entity_type_id', 'sort', 'direction', 'filter_field', 'filter_op', 'filter_value', 'cursor']),
    );
  });
});
