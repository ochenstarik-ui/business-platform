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
import { NAV_ITEMS, parseRouteFromHash } from '../src/types/navigation.js';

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

  it('7. a 503 from the records list shows the unavailability text, not an empty table', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'GET /entity-records': () => jsonResponse(503, { status: 'entity_records_unavailable' }),
    });
    renderScreen(createClient(fetchFn));

    await selectEntityType(CONTACT_ID);

    await vi.waitFor(() => {
      expect(screen.getByTestId('records-error-banner')).toBeDefined();
    });

    expect(screen.getByTestId('records-error-banner').textContent).toContain(recordsRu.recordsUnavailable);
    expect(screen.getByTestId('records-error-banner').textContent).toContain(recordsRu.errorTitle);
    expect(screen.queryByTestId('records-empty')).toBeNull();
    expect(screen.queryByTestId('records-table')).toBeNull();
    expect(screen.queryByTestId('add-record-form')).toBeNull();
    expect(screen.queryByText(recordsRu.records.empty)).toBeNull();
    expect(findCall(calls, 'GET', '/entity-records')).toHaveLength(1);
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
      recordsRu.entityTypesUnavailable,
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

  it('9. registers the records route after fields and resolves #/records', () => {
    const ids = NAV_ITEMS.map((item) => item.id);
    expect(ids.indexOf('records')).toBe(ids.indexOf('fields') + 1);
    expect(ids.indexOf('records')).toBe(ids.length - 1);
    expect(NAV_ITEMS.find((item) => item.id === 'records')).toEqual({
      id: 'records',
      labelKey: 'navigation:records',
      path: '#/records',
    });
    expect(parseRouteFromHash('#/records')).toBe('records');
    expect(parseRouteFromHash('#/records/')).toBe('records');
    expect(parseRouteFromHash(`#/records/${CONTACT_ID}`)).toBe('records');
    expect(parseRouteFromHash('#/fields')).toBe('fields');
    expect(i18n.t('navigation:records', { lng: 'ru' })).toBe('Записи');
    expect(i18n.t('navigation:records', { lng: 'en' })).toBe('Records');
  });
});
