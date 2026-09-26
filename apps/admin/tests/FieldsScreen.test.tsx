import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

import { ThemeProvider } from '@krona/config';
import { I18nextProvider, changeLanguage, i18n } from '@krona/config/i18n';
import { NotificationProvider } from '@krona/ui';

import { FieldsScreen } from '../src/fields/FieldsScreen.js';
import {
  FieldsApiClient,
  FIELD_TYPES,
  type EntityTypeDto,
  type FieldDefinitionDto,
} from '../src/fields/fields-api-client.js';
import { fieldsRu } from '../src/fields/i18n.js';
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

const PHONE_ID = '01JFIELD00000000000000000PHONE';
const BIRTH_ID = '01JFIELD00000000000000000BIRTH';
const GUESTS_ID = '01JFIELD0000000000000000GUESTS';

const mockFields: readonly FieldDefinitionDto[] = [
  {
    id: PHONE_ID,
    entity_type_id: CONTACT_ID,
    key: 'phone',
    field_type: 'text',
    is_required: true,
    label: 'Телефон',
    validation_rules: null,
    created_at: '2026-01-15T10:05:00.000Z',
  },
  {
    id: BIRTH_ID,
    entity_type_id: CONTACT_ID,
    key: 'birth_date',
    field_type: 'date',
    is_required: false,
    label: 'Дата рождения',
    validation_rules: null,
    created_at: '2026-01-15T10:06:00.000Z',
  },
  {
    id: GUESTS_ID,
    entity_type_id: BOOKING_ID,
    key: 'guests',
    field_type: 'integer',
    is_required: true,
    label: 'Гостей',
    validation_rules: { min: 1 },
    created_at: '2026-03-05T09:20:00.000Z',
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

function fieldsHandler(fields: readonly FieldDefinitionDto[] = mockFields): Handler {
  return (call) => listResponse(fields.filter((f) => f.entity_type_id === call.query['entity_type_id']));
}

function defaultHandlers(
  entityTypes: readonly unknown[] = mockEntityTypes,
  fields: readonly FieldDefinitionDto[] = mockFields,
): Record<string, Handler> {
  return {
    'GET /entity-types': () => listResponse(entityTypes),
    'GET /field-definitions': fieldsHandler(fields),
  };
}

function createHandler(): Handler {
  return (call) => {
    const body = call.body as {
      entity_type_id: string;
      key: string;
      field_type: string;
      is_required: boolean;
      label: string;
    };
    return jsonResponse(201, {
      data: {
        id: '01JFIELD000000000000000CREATED',
        entity_type_id: body.entity_type_id,
        key: body.key,
        field_type: body.field_type,
        is_required: body.is_required,
        label: body.label,
        validation_rules: null,
        created_at: '2026-09-18T10:00:00.000Z',
      },
      meta: { request_id: 'req-2' },
    });
  };
}

function patchHandler(): Handler {
  return (call) => {
    const body = call.body as { label: string; is_required: boolean };
    const field = mockFields.find((f) => call.path.endsWith(`/${f.id}`))!;
    return jsonResponse(200, {
      data: { ...field, label: body.label, is_required: body.is_required },
      meta: { request_id: 'req-3' },
    });
  };
}

function createClient(fetchFn: typeof fetch): FieldsApiClient {
  return new FieldsApiClient({
    baseUrl: BASE_URL,
    fetch: fetchFn,
    demo: false,
    getAccessToken: () => 'test-token',
  });
}

function renderScreen(client: FieldsApiClient) {
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <NotificationProvider>
          <FieldsScreen fieldsService={client} />
        </NotificationProvider>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

function findCall(calls: readonly RecordedCall[], method: string, path: string): RecordedCall[] {
  return calls.filter((c) => c.method === method && c.path === path);
}

async function selectEntityType(id: string): Promise<void> {
  const button = await vi.waitFor(() => screen.getByTestId(`entity-type-${id}`));
  fireEvent.click(button);
}

function input(testId: string): HTMLInputElement {
  return screen.getByTestId(testId) as HTMLInputElement;
}

// The label is the only text the form takes; the key is derived from it.
function fillLabel(label: string): void {
  fireEvent.change(screen.getByTestId('add-field-label-input'), { target: { value: label } });
}

function chooseKind(kind: string): void {
  fireEvent.change(screen.getByTestId('add-field-type-select'), { target: { value: kind } });
}

function submitButton(): HTMLButtonElement {
  return screen.getByTestId('add-field-submit-btn') as HTMLButtonElement;
}

function keyPreview(): HTMLElement {
  return screen.getByTestId('add-field-key-preview');
}

function derivedKey(): string | null {
  return screen.queryByTestId('add-field-key')?.textContent ?? null;
}

function addError(): string | null {
  return screen.queryByTestId('add-field-error')?.textContent ?? null;
}

describe('ADM-3 Fields screen', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('1. shows the entity types with name, slug and the system mark', async () => {
    const { fetchFn, calls } = createStubFetch(defaultHandlers());
    renderScreen(createClient(fetchFn));

    await vi.waitFor(() => {
      expect(screen.getByTestId(`entity-type-${BOOKING_ID}`)).toBeDefined();
    });

    expect(screen.getByTestId(`entity-type-name-${CONTACT_ID}`).textContent).toBe('Контакт');
    expect(screen.getByTestId(`entity-type-name-${COMPANY_ID}`).textContent).toBe('Компания');
    expect(screen.getByTestId(`entity-type-name-${BOOKING_ID}`).textContent).toBe('Бронирование');
    expect(screen.getByTestId(`entity-type-slug-${CONTACT_ID}`).textContent).toBe('contact');
    expect(screen.getByTestId(`entity-type-slug-${COMPANY_ID}`).textContent).toBe('company');
    expect(screen.getByTestId(`entity-type-slug-${BOOKING_ID}`).textContent).toBe('booking');

    expect(screen.getByTestId(`entity-type-system-${CONTACT_ID}`).textContent).toBe(
      fieldsRu.entityTypes.system,
    );
    expect(screen.getByTestId(`entity-type-system-${COMPANY_ID}`).textContent).toBe(
      fieldsRu.entityTypes.system,
    );
    expect(screen.queryByTestId(`entity-type-system-${BOOKING_ID}`)).toBeNull();
    expect(screen.getAllByText(fieldsRu.entityTypes.system)).toHaveLength(2);

    expect(screen.getByTestId('entity-types-list').querySelectorAll('li')).toHaveLength(3);
    expect(screen.getByTestId('fields-choose-hint').textContent).toBe(fieldsRu.fields.chooseType);
    expect(findCall(calls, 'GET', '/entity-types')).toHaveLength(1);
    expect(findCall(calls, 'GET', '/field-definitions')).toHaveLength(0);
    expect(screen.queryByTestId('entity-types-loading-badge')).toBeNull();
    expect(screen.getByTestId('fields-title').textContent).toBe(fieldsRu.title);
  });

  it('2. choosing a type loads its fields with GET /field-definitions?entity_type_id=<id>', async () => {
    const { fetchFn, calls } = createStubFetch(defaultHandlers());
    renderScreen(createClient(fetchFn));

    await selectEntityType(CONTACT_ID);

    await vi.waitFor(() => {
      expect(screen.getByTestId(`field-row-${PHONE_ID}`)).toBeDefined();
    });

    const listCalls = findCall(calls, 'GET', '/field-definitions');
    expect(listCalls).toHaveLength(1);
    expect(listCalls[0]!.search).toBe(`?entity_type_id=${CONTACT_ID}`);
    expect(listCalls[0]!.query).toEqual({ entity_type_id: CONTACT_ID });
    expect(listCalls[0]!.body).toBeNull();

    expect(screen.getByTestId('fields-table').querySelectorAll('tbody tr')).toHaveLength(2);
    expect(input(`field-key-${PHONE_ID}`).value).toBe('phone');
    expect(input(`field-type-${PHONE_ID}`).value).toBe(fieldsRu.fieldTypes.text);
    expect(input(`field-required-${PHONE_ID}`).checked).toBe(true);
    expect(input(`field-label-${PHONE_ID}`).value).toBe('Телефон');
    expect(input(`field-key-${BIRTH_ID}`).value).toBe('birth_date');
    expect(input(`field-type-${BIRTH_ID}`).value).toBe(fieldsRu.fieldTypes.date);
    expect(input(`field-required-${BIRTH_ID}`).checked).toBe(false);
    expect(input(`field-label-${BIRTH_ID}`).value).toBe('Дата рождения');
    expect(screen.queryByTestId(`field-row-${GUESTS_ID}`)).toBeNull();
    expect(screen.getByTestId(`entity-type-${CONTACT_ID}`).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId(`entity-type-${BOOKING_ID}`).getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(screen.getByTestId(`entity-type-${BOOKING_ID}`));
    await vi.waitFor(() => {
      expect(screen.getByTestId(`field-row-${GUESTS_ID}`)).toBeDefined();
    });
    const secondCalls = findCall(calls, 'GET', '/field-definitions');
    expect(secondCalls).toHaveLength(2);
    expect(secondCalls[1]!.search).toBe(`?entity_type_id=${BOOKING_ID}`);
    expect(screen.queryByTestId(`field-row-${PHONE_ID}`)).toBeNull();
    expect(input(`field-type-${GUESTS_ID}`).value).toBe(fieldsRu.fieldTypes.integer);
  });

  // ADM-9: the owner types the label only. The key is derived from it by slugifyIdentifier
  // from @krona/core, shown read-only, and sent as it was shown.
  it('3. adding a field sends POST /field-definitions with { entity_type_id, key, field_type, is_required, label }, the key derived from the label', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /field-definitions': createHandler(),
    });
    renderScreen(createClient(fetchFn));

    await selectEntityType(BOOKING_ID);
    await vi.waitFor(() => {
      expect(screen.getByTestId(`field-row-${GUESTS_ID}`)).toBeDefined();
    });

    expect(submitButton().disabled).toBe(true);
    expect(screen.queryByTestId('add-field-key-input')).toBeNull();
    expect(derivedKey()).toBeNull();
    expect(keyPreview().textContent).toBe(fieldsRu.add.keyHint);

    fillLabel(' Номер стола ');
    expect(submitButton().disabled).toBe(true);
    expect(derivedKey()).toBe('nomer_stola');
    expect(screen.getByTestId('add-field-key').tagName).toBe('CODE');
    expect(keyPreview().textContent).toBe(`${fieldsRu.add.keyPreview}nomer_stola`);
    chooseKind('integer');
    expect(submitButton().disabled).toBe(false);
    fireEvent.click(screen.getByTestId('add-field-required-checkbox'));
    fireEvent.submit(screen.getByTestId('add-field-form'));

    await vi.waitFor(() => {
      expect(findCall(calls, 'POST', '/field-definitions')).toHaveLength(1);
    });

    const createCall = findCall(calls, 'POST', '/field-definitions')[0]!;
    expect(createCall.body).toEqual({
      entity_type_id: BOOKING_ID,
      key: 'nomer_stola',
      field_type: 'integer',
      is_required: true,
      label: 'Номер стола',
    });
    expect(Object.keys(createCall.body as object)).toEqual([
      'entity_type_id',
      'key',
      'field_type',
      'is_required',
      'label',
    ]);
    expect(createCall.search).toBe('');
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);

    await vi.waitFor(() => {
      expect(screen.getByTestId('field-row-01JFIELD000000000000000CREATED')).toBeDefined();
    });
    expect(input('field-key-01JFIELD000000000000000CREATED').value).toBe('nomer_stola');
    expect(input('field-type-01JFIELD000000000000000CREATED').value).toBe(fieldsRu.fieldTypes.integer);
    expect(input('field-required-01JFIELD000000000000000CREATED').checked).toBe(true);
    expect(input('field-label-01JFIELD000000000000000CREATED').value).toBe('Номер стола');
    expect(screen.getByTestId('fields-table').querySelectorAll('tbody tr')).toHaveLength(2);

    expect(input('add-field-label-input').value).toBe('');
    expect(derivedKey()).toBeNull();
    expect(keyPreview().textContent).toBe(fieldsRu.add.keyHint);
    expect((screen.getByTestId('add-field-type-select') as HTMLSelectElement).value).toBe('');
    expect(input('add-field-required-checkbox').checked).toBe(false);
    expect(submitButton().disabled).toBe(true);
    expect(addError()).toBeNull();
    expect(findCall(calls, 'GET', '/field-definitions')).toHaveLength(1);
  });

  it('3a. a system type accepts new fields too', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /field-definitions': createHandler(),
    });
    renderScreen(createClient(fetchFn));

    await selectEntityType(CONTACT_ID);
    await vi.waitFor(() => {
      expect(screen.getByTestId(`field-row-${PHONE_ID}`)).toBeDefined();
    });
    expect(screen.getByTestId(`entity-type-system-${CONTACT_ID}`)).toBeDefined();

    fillLabel('VIP');
    expect(derivedKey()).toBe('vip');
    chooseKind('boolean');
    fireEvent.submit(screen.getByTestId('add-field-form'));

    await vi.waitFor(() => {
      expect(findCall(calls, 'POST', '/field-definitions')).toHaveLength(1);
    });
    expect(findCall(calls, 'POST', '/field-definitions')[0]!.body).toEqual({
      entity_type_id: CONTACT_ID,
      key: 'vip',
      field_type: 'boolean',
      is_required: false,
      label: 'VIP',
    });
    await vi.waitFor(() => {
      expect(screen.getByTestId('fields-table').querySelectorAll('tbody tr')).toHaveLength(3);
    });
  });

  it('3b. the label "Цена" gives the key the core derives (tsena) and a taken key gets a numeric tail', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /field-definitions': createHandler(),
    });
    renderScreen(createClient(fetchFn));

    await selectEntityType(BOOKING_ID);
    await vi.waitFor(() => {
      expect(screen.getByTestId(`field-row-${GUESTS_ID}`)).toBeDefined();
    });

    // The key of a stored field of this type is taken; a label that maps onto it gets _2.
    expect(input(`field-key-${GUESTS_ID}`).value).toBe('guests');
    fillLabel('Guests');
    expect(derivedKey()).toBe('guests_2');
    fillLabel('Гостей');
    expect(derivedKey()).toBe('gostey');

    // A key of another type does not count: the contact's phone is free here.
    fillLabel('Phone');
    expect(derivedKey()).toBe('phone');

    fillLabel('Цена');
    expect(derivedKey()).toBe('tsena');
    chooseKind('money');
    fireEvent.click(screen.getByTestId('add-field-required-checkbox'));
    fireEvent.submit(screen.getByTestId('add-field-form'));

    await vi.waitFor(() => {
      expect(findCall(calls, 'POST', '/field-definitions')).toHaveLength(1);
    });
    const createCall = findCall(calls, 'POST', '/field-definitions')[0]!;
    expect(createCall.body).toEqual({
      entity_type_id: BOOKING_ID,
      key: 'tsena',
      field_type: 'money',
      is_required: true,
      label: 'Цена',
    });
    expect(Object.keys(createCall.body as object)).toEqual([
      'entity_type_id',
      'key',
      'field_type',
      'is_required',
      'label',
    ]);

    await vi.waitFor(() => {
      expect(input('field-key-01JFIELD000000000000000CREATED').value).toBe('tsena');
    });
    // The one just added is taken from now on.
    fillLabel('Цена');
    expect(derivedKey()).toBe('tsena_2');
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);
  });

  it('3c. the form has no key input; the label is its first field', async () => {
    const { fetchFn } = createStubFetch(defaultHandlers());
    renderScreen(createClient(fetchFn));

    await selectEntityType(BOOKING_ID);
    const form = await vi.waitFor(() => screen.getByTestId('add-field-form'));

    expect(screen.queryByTestId('add-field-key-input')).toBeNull();
    const controls = Array.from(form.querySelectorAll('input, select, textarea')).map((el) =>
      el.getAttribute('data-testid'),
    );
    expect(controls).toEqual([
      'add-field-label-input',
      'add-field-type-select',
      'add-field-required-checkbox',
    ]);
    expect(form.querySelectorAll('input[type="hidden"]')).toHaveLength(0);
    expect(form.querySelector('label')!.textContent).toBe(fieldsRu.add.labelLabel);
    expect(form.textContent).not.toContain('phone');
    expect(keyPreview().getAttribute('aria-live')).toBe('polite');
    expect(keyPreview().textContent).toBe(fieldsRu.add.keyHint);
    expect(keyPreview().querySelectorAll('input')).toHaveLength(0);
  });

  it('3d. an empty label or one of punctuation only: no request is sent and the message is visible', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /field-definitions': createHandler(),
    });
    renderScreen(createClient(fetchFn));

    await selectEntityType(BOOKING_ID);
    await vi.waitFor(() => {
      expect(screen.getByTestId(`field-row-${GUESTS_ID}`)).toBeDefined();
    });
    chooseKind('text');

    expect(submitButton().disabled).toBe(true);
    expect(addError()).toBeNull();
    fireEvent.submit(screen.getByTestId('add-field-form'));
    expect(addError()).toBe(fieldsRu.add.emptyLabel);
    expect(screen.getByTestId('add-field-error').getAttribute('role')).toBe('alert');

    fillLabel('   ');
    expect(submitButton().disabled).toBe(true);
    expect(derivedKey()).toBeNull();
    expect(keyPreview().textContent).toBe(fieldsRu.add.keyHint);
    fireEvent.submit(screen.getByTestId('add-field-form'));
    expect(addError()).toBe(fieldsRu.add.emptyLabel);

    const badLabels = ['...', '—', '!!!', '« »', '?!', '_'];
    for (const label of badLabels) {
      fillLabel(label);
      expect(submitButton().disabled).toBe(true);
      expect(derivedKey()).toBeNull();
      expect(keyPreview().textContent).toBe(fieldsRu.add.unslugifiable);
      fireEvent.submit(screen.getByTestId('add-field-form'));
      expect(addError()).toBe(fieldsRu.add.unslugifiable);
      expect(input('add-field-label-input').value).toBe(label);
    }

    expect(findCall(calls, 'POST', '/field-definitions')).toHaveLength(0);
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    expect(screen.getByTestId('fields-table').querySelectorAll('tbody tr')).toHaveLength(1);

    // One digit is enough for a key; it gets a letter in front.
    fillLabel('1С');
    expect(derivedKey()).toBe('x1s');
    expect(submitButton().disabled).toBe(false);
  });

  it('3e. a refusal shows the reason the API returned, not a faceless line', async () => {
    // The `errors` shape of the shared handler: the field and the reason are shown.
    const first = createStubFetch({
      ...defaultHandlers(),
      'POST /field-definitions': () =>
        jsonResponse(422, {
          errors: [
            {
              code: 'VALIDATION_ERROR',
              message: 'VALIDATION_ERROR',
              details: { field: 'key', reason: 'duplicate' },
            },
          ],
        }),
    });
    renderScreen(createClient(first.fetchFn));
    await selectEntityType(BOOKING_ID);
    await vi.waitFor(() => {
      expect(screen.getByTestId(`field-row-${GUESTS_ID}`)).toBeDefined();
    });
    fillLabel('Цена');
    chooseKind('money');
    fireEvent.submit(screen.getByTestId('add-field-form'));
    await vi.waitFor(() => {
      expect(screen.getByTestId('add-field-error')).toBeDefined();
    });
    expect(addError()).toBe(`${fieldsRu.add.error}: key: duplicate`);
    expect(addError()).not.toBe(fieldsRu.add.error);
    expect(findCall(first.calls, 'POST', '/field-definitions')).toHaveLength(1);
    expect(input('add-field-label-input').value).toBe('Цена');
    expect(derivedKey()).toBe('tsena');

    // A message from the API is shown as it came.
    cleanup();
    const second = createStubFetch({
      ...defaultHandlers(),
      'POST /field-definitions': () =>
        jsonResponse(400, { error: { reason: 'label_too_long', message: 'Подпись длиннее 200 знаков' } }),
    });
    renderScreen(createClient(second.fetchFn));
    await selectEntityType(BOOKING_ID);
    await vi.waitFor(() => {
      expect(screen.getByTestId(`field-row-${GUESTS_ID}`)).toBeDefined();
    });
    fillLabel('Цена');
    chooseKind('money');
    fireEvent.submit(screen.getByTestId('add-field-form'));
    await vi.waitFor(() => {
      expect(screen.getByTestId('add-field-error')).toBeDefined();
    });
    expect(addError()).toBe(`${fieldsRu.add.error}: Подпись длиннее 200 знаков`);

    // Known reasons are put in the user's words.
    cleanup();
    const third = createStubFetch({
      ...defaultHandlers(),
      'POST /field-definitions': () => jsonResponse(400, { status: 'invalid_body' }),
    });
    renderScreen(createClient(third.fetchFn));
    await selectEntityType(BOOKING_ID);
    await vi.waitFor(() => {
      expect(screen.getByTestId(`field-row-${GUESTS_ID}`)).toBeDefined();
    });
    fillLabel('Цена');
    chooseKind('money');
    fireEvent.submit(screen.getByTestId('add-field-form'));
    await vi.waitFor(() => {
      expect(screen.getByTestId('add-field-error')).toBeDefined();
    });
    expect(addError()).toBe(fieldsRu.add.reasons.invalid_body);

    cleanup();
    const fourth = createStubFetch({
      ...defaultHandlers(),
      'POST /field-definitions': () => jsonResponse(404, { status: 'not_found' }),
    });
    renderScreen(createClient(fourth.fetchFn));
    await selectEntityType(BOOKING_ID);
    await vi.waitFor(() => {
      expect(screen.getByTestId(`field-row-${GUESTS_ID}`)).toBeDefined();
    });
    fillLabel('Цена');
    chooseKind('money');
    fireEvent.submit(screen.getByTestId('add-field-form'));
    await vi.waitFor(() => {
      expect(screen.getByTestId('add-field-error')).toBeDefined();
    });
    expect(addError()).toBe(fieldsRu.add.reasons.not_found);
    expect(screen.getByTestId('fields-table').querySelectorAll('tbody tr')).toHaveLength(1);
  });

  it('4. the value kind select offers exactly the seven kinds and nothing is chosen by default', async () => {
    const { fetchFn } = createStubFetch(defaultHandlers());
    renderScreen(createClient(fetchFn));

    await selectEntityType(BOOKING_ID);
    const select = await vi.waitFor(
      () => screen.getByTestId('add-field-type-select') as HTMLSelectElement,
    );

    const options = Array.from(select.options);
    const kinds = options.filter((o) => o.value !== '');
    expect(kinds.map((o) => o.value)).toEqual([
      'text',
      'integer',
      'boolean',
      'date',
      'datetime',
      'money',
      'json',
    ]);
    expect(kinds).toHaveLength(7);
    expect([...FIELD_TYPES]).toEqual(kinds.map((o) => o.value));
    expect(kinds.map((o) => o.textContent)).toEqual([
      fieldsRu.fieldTypes.text,
      fieldsRu.fieldTypes.integer,
      fieldsRu.fieldTypes.boolean,
      fieldsRu.fieldTypes.date,
      fieldsRu.fieldTypes.datetime,
      fieldsRu.fieldTypes.money,
      fieldsRu.fieldTypes.json,
    ]);
    expect(kinds.every((o) => !o.disabled)).toBe(true);

    const placeholders = options.filter((o) => o.value === '');
    expect(placeholders).toHaveLength(1);
    expect(placeholders[0]!.disabled).toBe(true);
    expect(placeholders[0]!.textContent).toBe(fieldsRu.add.fieldTypePlaceholder);
    expect(select.value).toBe('');
    expect(options).toHaveLength(8);
  });

  it('5. changing the label sends PATCH /field-definitions/<id> with { label, is_required }', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      [`PATCH /field-definitions/${BIRTH_ID}`]: patchHandler(),
    });
    renderScreen(createClient(fetchFn));

    await selectEntityType(CONTACT_ID);
    await vi.waitFor(() => {
      expect(screen.getByTestId(`field-row-${BIRTH_ID}`)).toBeDefined();
    });

    const saveBtn = screen.getByTestId(`field-save-btn-${BIRTH_ID}`) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);

    fireEvent.change(screen.getByTestId(`field-label-${BIRTH_ID}`), {
      target: { value: 'День рождения' },
    });
    expect(saveBtn.disabled).toBe(false);
    fireEvent.click(screen.getByTestId(`field-required-${BIRTH_ID}`));
    expect(input(`field-required-${BIRTH_ID}`).checked).toBe(true);
    expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(0);

    fireEvent.click(saveBtn);

    await vi.waitFor(() => {
      expect(findCall(calls, 'PATCH', `/field-definitions/${BIRTH_ID}`)).toHaveLength(1);
    });

    const patchCall = findCall(calls, 'PATCH', `/field-definitions/${BIRTH_ID}`)[0]!;
    expect(patchCall.body).toEqual({ label: 'День рождения', is_required: true });
    expect(Object.keys(patchCall.body as object)).toEqual(['label', 'is_required']);
    expect(patchCall.query).toEqual({ entity_type_id: CONTACT_ID });
    expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(1);

    await vi.waitFor(() => {
      expect((screen.getByTestId(`field-save-btn-${BIRTH_ID}`) as HTMLButtonElement).disabled).toBe(true);
    });
    expect(input(`field-label-${BIRTH_ID}`).value).toBe('День рождения');
    expect(input(`field-required-${BIRTH_ID}`).checked).toBe(true);
    expect(input(`field-label-${PHONE_ID}`).value).toBe('Телефон');
    expect(findCall(calls, 'GET', '/field-definitions')).toHaveLength(1);
  });

  it('6. the key and the value kind of a stored field cannot be edited', async () => {
    const { fetchFn } = createStubFetch(defaultHandlers());
    renderScreen(createClient(fetchFn));

    await selectEntityType(CONTACT_ID);
    await vi.waitFor(() => {
      expect(screen.getByTestId(`field-row-${PHONE_ID}`)).toBeDefined();
    });

    expect(input(`field-key-${PHONE_ID}`).disabled).toBe(true);
    expect(input(`field-type-${PHONE_ID}`).disabled).toBe(true);
    expect(input(`field-key-${BIRTH_ID}`).disabled).toBe(true);
    expect(input(`field-type-${BIRTH_ID}`).disabled).toBe(true);
    expect(input(`field-key-${PHONE_ID}`).getAttribute('title')).toBe(fieldsRu.fields.keyLocked);
    expect(input(`field-type-${PHONE_ID}`).getAttribute('title')).toBe(fieldsRu.fields.keyLocked);

    expect(input(`field-label-${PHONE_ID}`).disabled).toBe(false);
    expect(input(`field-required-${PHONE_ID}`).disabled).toBe(false);

    fireEvent.change(input(`field-key-${PHONE_ID}`), { target: { value: 'phone2' } });
    expect(input(`field-key-${PHONE_ID}`).value).toBe('phone');
    expect((screen.getByTestId(`field-save-btn-${PHONE_ID}`) as HTMLButtonElement).disabled).toBe(true);

    expect(screen.queryByTestId('add-field-key-input')).toBeNull();
    expect(input('add-field-label-input').disabled).toBe(false);
    expect((screen.getByTestId('add-field-type-select') as HTMLSelectElement).disabled).toBe(false);
  });

  it('7. a 503 from the entity types list shows the unavailability text, not an empty list', async () => {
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
    expect(screen.getByTestId('entity-types-error-banner').textContent).toContain(fieldsRu.errorTitle);
    expect(screen.queryByTestId('entity-types-empty')).toBeNull();
    expect(screen.queryByTestId('entity-types-list')).toBeNull();
    expect(screen.queryByText(fieldsRu.entityTypes.empty)).toBeNull();
    expect(screen.queryByTestId('entity-types-loading-badge')).toBeNull();
  });

  it('7a. a 503 from the fields list shows the unavailability text, not an empty list', async () => {
    const { fetchFn, calls } = createStubFetch({
      'GET /entity-types': () => listResponse(mockEntityTypes),
      'GET /field-definitions': () =>
        jsonResponse(503, { status: 'field_definitions_unavailable' }),
    });
    renderScreen(createClient(fetchFn));

    await selectEntityType(CONTACT_ID);

    await vi.waitFor(() => {
      expect(screen.getByTestId('fields-error-banner')).toBeDefined();
    });

    expect(screen.getByTestId('fields-error-banner').textContent).toContain(errorsRu.reasons.unavailable);
    expect(screen.getByTestId('error-code').textContent).toContain('field_definitions_unavailable');
    fireEvent.click(screen.getByRole('button', { name: fieldsRu.retry }));
    await vi.waitFor(() => {
      expect(findCall(calls, 'GET', '/field-definitions')).toHaveLength(2);
    });
    expect(screen.queryByTestId('fields-empty')).toBeNull();
    expect(screen.queryByTestId('fields-table')).toBeNull();
    expect(screen.queryByTestId('add-field-form')).toBeNull();
    expect(screen.queryByText(fieldsRu.fields.empty)).toBeNull();
    expect(findCall(calls, 'GET', '/field-definitions')).toHaveLength(2);
    expect(screen.getByTestId(`entity-type-${CONTACT_ID}`)).toBeDefined();
  });

  it('8. an empty fields list shows a visible hint, not a blank pane', async () => {
    const { fetchFn } = createStubFetch(defaultHandlers(mockEntityTypes, []));
    renderScreen(createClient(fetchFn));

    await selectEntityType(COMPANY_ID);

    await vi.waitFor(() => {
      expect(screen.getByTestId('fields-empty')).toBeDefined();
    });

    expect(screen.getByTestId('fields-empty').textContent).toContain(fieldsRu.fields.empty);
    expect(screen.getByTestId('fields-empty').textContent).toContain(fieldsRu.fields.emptyDescription);
    expect(screen.queryByTestId('fields-table')).toBeNull();
    expect(screen.queryByTestId('fields-error-banner')).toBeNull();
    expect(screen.queryByTestId('fields-loading')).toBeNull();
    expect(screen.getByTestId('add-field-form')).toBeDefined();
  });

  it('8a. an empty entity types list shows a visible hint', async () => {
    const { fetchFn } = createStubFetch(defaultHandlers([], []));
    renderScreen(createClient(fetchFn));

    await vi.waitFor(() => {
      expect(screen.getByTestId('entity-types-empty')).toBeDefined();
    });

    expect(screen.getByTestId('entity-types-empty').textContent).toContain(fieldsRu.entityTypes.empty);
    expect(screen.getByTestId('entity-types-empty').textContent).toContain(
      fieldsRu.entityTypes.emptyDescription,
    );
    expect(screen.queryByTestId('entity-types-list')).toBeNull();
    expect(screen.queryByTestId('entity-types-error-banner')).toBeNull();
    expect(screen.getByTestId('fields-choose-hint')).toBeDefined();
  });

  // ADM-8: fields belong to a directory. The screen has no menu item and no route of its
  // own; the directory page hands it the chosen type, and then it offers no type list.
  it('9. has no route of its own; given a type from outside it loads the fields of that type at once and shows no type list', async () => {
    const ids = NAV_ITEMS.map((item) => String(item.id));
    expect(ids).not.toContain('fields');
    expect(NAV_ITEMS.map((item) => item.path)).not.toContain('#/fields');
    expect(NAV_ITEMS.map((item) => item.labelKey)).not.toContain('navigation:fields');
    expect(ids.indexOf('directories')).toBe(ids.length - 1);
    expect(parseRouteFromHash('#/fields')).toBe('dashboard');
    expect(parseRouteFromHash('#/fields/')).toBe('dashboard');
    expect(parseRouteFromHash(`#/fields/${CONTACT_ID}`)).toBe('dashboard');
    expect(parseRouteFromHash('#/directories/contact')).toBe('directories');
    expect(parseDirectoryHash('#/directories/contact')).toEqual({ slug: 'contact', section: 'fields' });
    expect(i18n.exists('navigation:fields', { lng: 'ru' })).toBe(false);

    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /field-definitions': createHandler(),
    });
    render(
      <I18nextProvider i18n={i18n}>
        <ThemeProvider>
          <NotificationProvider>
            <FieldsScreen fieldsService={createClient(fetchFn)} entityType={mockEntityTypes[0]!} />
          </NotificationProvider>
        </ThemeProvider>
      </I18nextProvider>,
    );

    await vi.waitFor(() => {
      expect(screen.getByTestId(`field-row-${PHONE_ID}`)).toBeDefined();
    });

    expect(findCall(calls, 'GET', '/entity-types')).toHaveLength(0);
    const listCalls = findCall(calls, 'GET', '/field-definitions');
    expect(listCalls).toHaveLength(1);
    expect(listCalls[0]!.search).toBe(`?entity_type_id=${CONTACT_ID}`);
    expect(listCalls[0]!.query).toEqual({ entity_type_id: CONTACT_ID });
    expect(calls).toHaveLength(1);

    expect(screen.queryByTestId('entity-types-section')).toBeNull();
    expect(screen.queryByTestId('entity-types-list')).toBeNull();
    expect(screen.queryByTestId('entity-types-loading-badge')).toBeNull();
    expect(screen.queryByTestId('fields-title')).toBeNull();
    expect(screen.queryByTestId('fields-choose-hint')).toBeNull();
    expect(screen.queryByText(fieldsRu.entityTypes.title)).toBeNull();
    expect(screen.queryByText('Бронирование')).toBeNull();
    expect(screen.getByTestId('fields-section').textContent).toContain(`${fieldsRu.fields.title}: Контакт`);
    expect(screen.getByTestId('fields-table').querySelectorAll('tbody tr')).toHaveLength(2);
    expect(input(`field-key-${PHONE_ID}`).value).toBe('phone');
    expect(input(`field-key-${BIRTH_ID}`).value).toBe('birth_date');
    expect(screen.queryByTestId(`field-row-${GUESTS_ID}`)).toBeNull();

    expect(screen.queryByTestId('add-field-key-input')).toBeNull();
    fillLabel('VIP');
    expect(derivedKey()).toBe('vip');
    chooseKind('boolean');
    fireEvent.submit(screen.getByTestId('add-field-form'));

    await vi.waitFor(() => {
      expect(findCall(calls, 'POST', '/field-definitions')).toHaveLength(1);
    });
    expect(findCall(calls, 'POST', '/field-definitions')[0]!.body).toEqual({
      entity_type_id: CONTACT_ID,
      key: 'vip',
      field_type: 'boolean',
      is_required: false,
      label: 'VIP',
    });
    await vi.waitFor(() => {
      expect(screen.getByTestId('fields-table').querySelectorAll('tbody tr')).toHaveLength(3);
    });
    expect(findCall(calls, 'GET', '/entity-types')).toHaveLength(0);
    expect(calls).toHaveLength(2);
  });
});
