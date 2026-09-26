import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';

import { ThemeProvider } from '@krona/config';
import { I18nextProvider, changeLanguage, i18n } from '@krona/config/i18n';
import { NotificationProvider } from '@krona/ui';

import { ModuleSettingsScreen } from '../src/module-settings/ModuleSettingsScreen.js';
import {
  ModuleSettingsApiClient,
  SCHEMA_INVALID,
  fieldsFromSchema,
  type SettingFieldDto,
} from '../src/module-settings/module-settings-api-client.js';
import { ApiError } from '../src/crm/contacts-api-client.js';
import { moduleSettingsRu } from '../src/module-settings/i18n.js';
import { errorsRu } from '../src/errors/i18n.js';
import { ModulesApiClient, type ModuleDto } from '../src/modules/modules-api-client.js';
import { NAV_ITEMS, parseRouteFromHash } from '../src/types/navigation.js';
import {
  ModuleSettingsScreen as ExportedModuleSettingsScreen,
  ModuleSettingsApiClient as ExportedModuleSettingsApiClient,
} from '../src/index.js';

const BASE_URL = 'http://api.test';

const STAFF_ID = 'ru.krona.staff';
const LOYALTY_ID = 'ru.krona.loyalty';

const mockModules: readonly ModuleDto[] = [
  {
    module_id: STAFF_ID,
    service_url: 'http://staff-service.internal:8080',
    api_prefix: '/api/v1/staff',
    state: 'enabled',
    created_at: '2026-01-15T10:00:00.000Z',
    updated_at: '2026-01-15T10:00:00.000Z',
  },
  {
    module_id: LOYALTY_ID,
    service_url: 'http://loyalty-service.internal:8080',
    api_prefix: '/api/v1/loyalty',
    state: 'disabled',
    created_at: '2026-02-20T14:30:00.000Z',
    updated_at: '2026-02-20T14:30:00.000Z',
  },
];

// The description as the API answers it: the normalized `{ groups: [{ fields }] }` shape.
const staffSchema = {
  groups: [
    {
      key: 'hardware',
      label: 'Оборудование',
      fields: [
        { key: 'terminal_url', type: 'text', label: 'Адрес терминала', required: true },
      ] satisfies SettingFieldDto[],
    },
    {
      key: 'operation',
      label: 'Работа',
      fields: [
        { key: 'retention_days', type: 'integer', label: 'Срок хранения, дней', required: false, default: 90 },
        { key: 'night_mode', type: 'boolean', label: 'Ночной режим', required: false, default: false },
        { key: 'shifts', type: 'json', label: 'Смены', required: false },
      ] satisfies SettingFieldDto[],
    },
  ],
};

const staffValues = {
  terminal_url: 'http://terminal.internal:9000',
  retention_days: 90,
  night_mode: false,
};

interface RecordedCall {
  method: string;
  path: string;
  body: unknown;
}

type Handler = (call: RecordedCall) => Response;

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function dataResponse(data: unknown): Response {
  return jsonResponse(200, { data, meta: { request_id: 'req-1' } });
}

function listResponse(items: readonly unknown[]): Response {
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
    const call: RecordedCall = { method, path: url.pathname, body };
    calls.push(call);
    const handler = handlers[`${method} ${url.pathname}`];
    if (!handler) {
      return jsonResponse(404, { status: 'not_found' });
    }
    return handler(call);
  });
  return { fetchFn: fetchFn as unknown as typeof fetch, calls };
}

function defaultHandlers(): Record<string, Handler> {
  return {
    'GET /modules': () => listResponse(mockModules),
    [`GET /module-settings/${STAFF_ID}/schema`]: () => dataResponse(staffSchema),
    [`GET /module-settings/${STAFF_ID}/values`]: () => dataResponse(staffValues),
  };
}

function createClients(fetchFn: typeof fetch) {
  const options = {
    baseUrl: BASE_URL,
    fetch: fetchFn,
    demo: false,
    getAccessToken: () => 'test-token',
  };
  return {
    modulesClient: new ModulesApiClient(options),
    settingsClient: new ModuleSettingsApiClient(options),
  };
}

function renderScreen(fetchFn: typeof fetch) {
  const { modulesClient, settingsClient } = createClients(fetchFn);
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <NotificationProvider>
          <ModuleSettingsScreen modulesService={modulesClient} settingsService={settingsClient} />
        </NotificationProvider>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

function findCall(calls: readonly RecordedCall[], method: string, path: string): RecordedCall[] {
  return calls.filter((c) => c.method === method && c.path === path);
}

async function selectModule(id: string): Promise<void> {
  const button = await vi.waitFor(() => screen.getByTestId(`module-item-${id}`));
  fireEvent.click(button);
}

async function openStaffSettings(): Promise<void> {
  await selectModule(STAFF_ID);
  await vi.waitFor(() => {
    expect(screen.getByTestId('settings-form')).toBeDefined();
  });
}

function input(testId: string): HTMLInputElement {
  return screen.getByTestId(testId) as HTMLInputElement;
}

function nightModeSwitch(): HTMLButtonElement {
  return within(screen.getByTestId('setting-field-night_mode')).getByRole('switch') as HTMLButtonElement;
}

describe('ADM-7 Module settings screen', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('1. choosing a module loads its description and values: two GETs with the module id in the path', async () => {
    const { fetchFn, calls } = createStubFetch(defaultHandlers());
    renderScreen(fetchFn);

    await vi.waitFor(() => {
      expect(screen.getByTestId(`module-item-${LOYALTY_ID}`)).toBeDefined();
    });
    expect(screen.getByTestId('modules-list').querySelectorAll('li')).toHaveLength(2);
    expect(screen.getByTestId(`module-item-name-${STAFF_ID}`).textContent).toBe(STAFF_ID);
    expect(screen.getByTestId(`module-item-state-${STAFF_ID}`).textContent).toBe(
      moduleSettingsRu.modules.states.enabled,
    );
    expect(screen.getByTestId('settings-choose-hint').textContent).toBe(
      moduleSettingsRu.settings.chooseModule,
    );
    expect(findCall(calls, 'GET', '/modules')).toHaveLength(1);
    expect(calls.filter((c) => c.path.startsWith('/module-settings/'))).toHaveLength(0);

    await openStaffSettings();

    const schemaCalls = findCall(calls, 'GET', `/module-settings/${STAFF_ID}/schema`);
    const valuesCalls = findCall(calls, 'GET', `/module-settings/${STAFF_ID}/values`);
    expect(schemaCalls).toHaveLength(1);
    expect(valuesCalls).toHaveLength(1);
    expect(schemaCalls[0]!.body).toBeNull();
    expect(valuesCalls[0]!.body).toBeNull();
    expect(calls.filter((c) => c.path.startsWith('/module-settings/'))).toHaveLength(2);
    expect(calls.filter((c) => c.method !== 'GET')).toHaveLength(0);
    expect(findCall(calls, 'GET', '/modules')).toHaveLength(1);
    expect(screen.getByTestId(`module-item-${STAFF_ID}`).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId(`module-item-${LOYALTY_ID}`).getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByTestId('settings-choose-hint')).toBeNull();
  });

  it('2. inputs are built from the description: a switch for yes/no, a number for an integer, a string for text', async () => {
    const { fetchFn } = createStubFetch(defaultHandlers());
    renderScreen(fetchFn);

    await openStaffSettings();

    expect(input('setting-field-terminal_url').tagName).toBe('INPUT');
    expect(input('setting-field-terminal_url').type).toBe('text');
    expect(input('setting-field-terminal_url').value).toBe('http://terminal.internal:9000');
    expect(input('setting-field-terminal_url').required).toBe(true);

    expect(input('setting-field-retention_days').tagName).toBe('INPUT');
    expect(input('setting-field-retention_days').type).toBe('number');
    expect(input('setting-field-retention_days').getAttribute('step')).toBe('1');
    expect(input('setting-field-retention_days').value).toBe('90');
    expect(input('setting-field-retention_days').required).toBe(false);

    expect(nightModeSwitch().getAttribute('role')).toBe('switch');
    expect(nightModeSwitch().getAttribute('aria-checked')).toBe('false');
    expect(screen.getByTestId('setting-field-night_mode').querySelectorAll('input')).toHaveLength(0);

    expect(screen.getByTestId('setting-field-shifts').tagName).toBe('TEXTAREA');
    expect((screen.getByTestId('setting-field-shifts') as HTMLTextAreaElement).value).toBe('');

    expect(screen.getByTestId('settings-form').querySelectorAll('input, textarea, [role="switch"]')).toHaveLength(4);
    expect(screen.getByText(`Адрес терминала (${moduleSettingsRu.settings.required})`)).toBeDefined();
    expect(screen.getByText('Срок хранения, дней')).toBeDefined();
    expect(screen.getByText('Ночной режим')).toBeDefined();
    expect(screen.getByText('Смены')).toBeDefined();
    expect(screen.getByTestId('setting-default-night_mode').textContent).toBe(
      moduleSettingsRu.settings.defaultHint.replace('{{value}}', moduleSettingsRu.settings.no),
    );
    expect(screen.getByTestId('settings-save-btn').textContent).toBe(moduleSettingsRu.settings.save);
    expect(screen.getByTestId('settings-reset-btn').textContent).toBe(moduleSettingsRu.settings.reset);
  });

  it('3. saving sends POST /module-settings/<id>/values with { values } built from the inputs', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      [`POST /module-settings/${STAFF_ID}/values`]: (call) =>
        dataResponse((call.body as { values: Record<string, unknown> }).values),
    });
    renderScreen(fetchFn);

    await openStaffSettings();

    fireEvent.change(input('setting-field-terminal_url'), {
      target: { value: 'http://terminal.internal:9100' },
    });
    fireEvent.change(input('setting-field-retention_days'), { target: { value: '45' } });
    fireEvent.click(nightModeSwitch());
    expect(nightModeSwitch().getAttribute('aria-checked')).toBe('true');
    fireEvent.change(screen.getByTestId('setting-field-shifts'), {
      target: { value: '{"morning": [8, 14], "evening": [14, 22]}' },
    });
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);

    fireEvent.submit(screen.getByTestId('settings-form'));

    await vi.waitFor(() => {
      expect(findCall(calls, 'POST', `/module-settings/${STAFF_ID}/values`)).toHaveLength(1);
    });

    const saveCall = findCall(calls, 'POST', `/module-settings/${STAFF_ID}/values`)[0]!;
    expect(saveCall.body).toEqual({
      values: {
        terminal_url: 'http://terminal.internal:9100',
        retention_days: 45,
        night_mode: true,
        shifts: { morning: [8, 14], evening: [14, 22] },
      },
    });
    expect(Object.keys(saveCall.body as object)).toEqual(['values']);
    expect(Object.keys((saveCall.body as { values: object }).values)).toEqual([
      'terminal_url',
      'retention_days',
      'night_mode',
      'shifts',
    ]);
    expect(typeof (saveCall.body as { values: { retention_days: unknown } }).values.retention_days).toBe('number');
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);

    await vi.waitFor(() => {
      expect((screen.getByTestId('settings-save-btn') as HTMLButtonElement).disabled).toBe(false);
    });
    expect(input('setting-field-terminal_url').value).toBe('http://terminal.internal:9100');
    expect(input('setting-field-retention_days').value).toBe('45');
    expect(nightModeSwitch().getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByTestId('settings-form-error')).toBeNull();
    expect(findCall(calls, 'GET', `/module-settings/${STAFF_ID}/values`)).toHaveLength(1);
  });

  it('3a. a field left empty is not in the body at all', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      [`GET /module-settings/${STAFF_ID}/values`]: () =>
        dataResponse({ terminal_url: 'http://terminal.internal:9000' }),
      [`POST /module-settings/${STAFF_ID}/values`]: (call) =>
        dataResponse((call.body as { values: Record<string, unknown> }).values),
    });
    renderScreen(fetchFn);

    await openStaffSettings();

    expect(input('setting-field-retention_days').value).toBe('');
    expect(nightModeSwitch().getAttribute('aria-checked')).toBe('false');

    fireEvent.submit(screen.getByTestId('settings-form'));

    await vi.waitFor(() => {
      expect(findCall(calls, 'POST', `/module-settings/${STAFF_ID}/values`)).toHaveLength(1);
    });

    const saveCall = findCall(calls, 'POST', `/module-settings/${STAFF_ID}/values`)[0]!;
    expect(saveCall.body).toEqual({ values: { terminal_url: 'http://terminal.internal:9000' } });
    expect(Object.keys((saveCall.body as { values: object }).values)).toEqual(['terminal_url']);
  });

  it('4. an empty required field: no request and a visible message', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      [`POST /module-settings/${STAFF_ID}/values`]: (call) =>
        dataResponse((call.body as { values: Record<string, unknown> }).values),
    });
    renderScreen(fetchFn);

    await openStaffSettings();

    fireEvent.change(input('setting-field-terminal_url'), { target: { value: '   ' } });
    fireEvent.submit(screen.getByTestId('settings-form'));

    await vi.waitFor(() => {
      expect(screen.getByTestId('settings-form-error')).toBeDefined();
    });

    expect(screen.getByTestId('settings-form-error').textContent).toBe(
      moduleSettingsRu.settings.requiredMissing.replace('{{key}}', 'terminal_url'),
    );
    expect(findCall(calls, 'POST', `/module-settings/${STAFF_ID}/values`)).toHaveLength(0);
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    expect(input('setting-field-terminal_url').value).toBe('   ');
    expect((screen.getByTestId('settings-save-btn') as HTMLButtonElement).disabled).toBe(false);

    // A non-integer in the integer field is refused before any request as well.
    fireEvent.change(input('setting-field-terminal_url'), { target: { value: 'http://t' } });
    fireEvent.change(input('setting-field-retention_days'), { target: { value: '1.5' } });
    fireEvent.submit(screen.getByTestId('settings-form'));
    await vi.waitFor(() => {
      expect(screen.getByTestId('settings-form-error').textContent).toBe(
        moduleSettingsRu.settings.invalidInteger.replace('{{key}}', 'retention_days'),
      );
    });
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('5. restoring defaults sends POST /module-settings/<id>/reset only after confirmation', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      [`POST /module-settings/${STAFF_ID}/reset`]: () =>
        dataResponse({ retention_days: 90, night_mode: false }),
    });
    renderScreen(fetchFn);

    await openStaffSettings();

    fireEvent.click(screen.getByTestId('settings-reset-btn'));

    expect(findCall(calls, 'POST', `/module-settings/${STAFF_ID}/reset`)).toHaveLength(0);
    const dialog = document.querySelector<HTMLElement>('.krona-confirm-dialog');
    expect(dialog).not.toBeNull();
    expect(dialog!.textContent).toContain(moduleSettingsRu.settings.resetTitle);
    expect(dialog!.textContent).toContain(moduleSettingsRu.settings.resetMessage);
    expect(dialog!.textContent).toContain(STAFF_ID);

    // Cancelling closes the dialog and sends nothing.
    fireEvent.click(dialog!.querySelector<HTMLButtonElement>('.krona-btn--secondary')!);
    expect(document.querySelector('.krona-confirm-dialog')).toBeNull();
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);

    fireEvent.click(screen.getByTestId('settings-reset-btn'));
    const confirmBtn = document.querySelector<HTMLButtonElement>('.krona-confirm-dialog .krona-btn--danger');
    expect(confirmBtn).not.toBeNull();
    fireEvent.click(confirmBtn!);

    await vi.waitFor(() => {
      expect(findCall(calls, 'POST', `/module-settings/${STAFF_ID}/reset`)).toHaveLength(1);
    });

    const resetCall = findCall(calls, 'POST', `/module-settings/${STAFF_ID}/reset`)[0]!;
    expect(resetCall.body).toBeNull();
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1);

    await vi.waitFor(() => {
      expect(document.querySelector('.krona-confirm-dialog')).toBeNull();
    });
    expect(input('setting-field-terminal_url').value).toBe('');
    expect(input('setting-field-retention_days').value).toBe('90');
    expect(nightModeSwitch().getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByTestId('settings-form-error')).toBeNull();
  });

  it('6. a module without settings (404) shows a hint, not an empty pane', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      [`GET /module-settings/${LOYALTY_ID}/schema`]: () => jsonResponse(404, { status: 'not_found' }),
      [`GET /module-settings/${LOYALTY_ID}/values`]: () => jsonResponse(404, { status: 'not_found' }),
    });
    renderScreen(fetchFn);

    await selectModule(LOYALTY_ID);

    await vi.waitFor(() => {
      expect(screen.getByTestId('settings-none')).toBeDefined();
    });

    expect(screen.getByTestId('settings-none').textContent).toContain(moduleSettingsRu.settings.noSettings);
    expect(screen.getByTestId('settings-none').textContent).toContain(
      moduleSettingsRu.settings.noSettingsDescription,
    );
    expect(screen.queryByTestId('settings-form')).toBeNull();
    expect(screen.queryByTestId('settings-error-banner')).toBeNull();
    expect(screen.queryByTestId('settings-loading')).toBeNull();
    expect(screen.queryByTestId('settings-choose-hint')).toBeNull();
    expect(findCall(calls, 'GET', `/module-settings/${LOYALTY_ID}/schema`)).toHaveLength(1);
    expect(screen.getByTestId(`module-item-${LOYALTY_ID}`).getAttribute('aria-pressed')).toBe('true');

    // Switching to a module with settings replaces the hint with the form.
    await openStaffSettings();
    expect(screen.queryByTestId('settings-none')).toBeNull();
  });

  it('7. an unavailable answer shows the unavailability text', async () => {
    const { fetchFn, calls } = createStubFetch({
      'GET /modules': () => listResponse(mockModules),
      [`GET /module-settings/${STAFF_ID}/schema`]: () =>
        jsonResponse(500, { status: 'module_settings_unavailable' }),
      [`GET /module-settings/${STAFF_ID}/values`]: () =>
        jsonResponse(500, { status: 'module_settings_unavailable' }),
    });
    renderScreen(fetchFn);

    await selectModule(STAFF_ID);

    await vi.waitFor(() => {
      expect(screen.getByTestId('settings-error-banner')).toBeDefined();
    });

    expect(screen.getByTestId('settings-error-banner').textContent).toContain(
      errorsRu.reasons.unavailable,
    );
    expect(screen.getByTestId('settings-error-banner').textContent).toContain(moduleSettingsRu.errorTitle);
    expect(screen.getByTestId('error-code').textContent).toContain('module_settings_unavailable');
    fireEvent.click(screen.getByRole('button', { name: moduleSettingsRu.retry }));
    await vi.waitFor(() => {
      expect(findCall(calls, 'GET', `/module-settings/${STAFF_ID}/schema`)).toHaveLength(2);
    });
    expect(screen.queryByTestId('settings-form')).toBeNull();
    expect(screen.queryByTestId('settings-none')).toBeNull();
    expect(screen.queryByText(moduleSettingsRu.settings.noSettings)).toBeNull();
  });

  it('7b. a description of an unexpected shape is refused, not shown as an empty form', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      // A flat list is not the shape the API answers with.
      [`GET /module-settings/${STAFF_ID}/schema`]: () => dataResponse(staffSchema.groups[0]!.fields),
    });
    renderScreen(fetchFn);

    await selectModule(STAFF_ID);

    await vi.waitFor(() => {
      expect(screen.getByTestId('settings-error-banner')).toBeDefined();
    });

    expect(screen.getByTestId('settings-error-banner').textContent).toContain(errorsRu.reasons.HTTP_502);
    expect(screen.queryByTestId('settings-form')).toBeNull();
    expect(screen.queryByTestId('settings-none')).toBeNull();
    expect(screen.queryByTestId('settings-save-btn')).toBeNull();
    expect(findCall(calls, 'GET', `/module-settings/${STAFF_ID}/schema`)).toHaveLength(1);

    // The same refusal comes straight from the client for a groupless object and a bare group.
    const { settingsClient } = createClients(
      createStubFetch({
        [`GET /module-settings/${LOYALTY_ID}/schema`]: () => dataResponse({ fields: [] }),
      }).fetchFn,
    );
    await expect(settingsClient.getSchema(LOYALTY_ID)).rejects.toMatchObject({ code: SCHEMA_INVALID });
    expect(() => fieldsFromSchema({ groups: [{ key: 'g', label: 'G' }] })).toThrowError(ApiError);
    expect(() => fieldsFromSchema(null)).toThrowError(ApiError);
    expect(() => fieldsFromSchema('groups')).toThrowError(ApiError);
    expect(fieldsFromSchema({ groups: [] })).toEqual([]);
    expect(fieldsFromSchema(staffSchema).map((f) => f.key)).toEqual([
      'terminal_url',
      'retention_days',
      'night_mode',
      'shifts',
    ]);
  });

  it('7a. a 503 from the modules list shows the unavailability text, not an empty list', async () => {
    const { fetchFn } = createStubFetch({
      'GET /modules': () => jsonResponse(503, { status: 'modules_unavailable' }),
    });
    renderScreen(fetchFn);

    await vi.waitFor(() => {
      expect(screen.getByTestId('modules-error-banner')).toBeDefined();
    });

    expect(screen.getByTestId('modules-error-banner').textContent).toContain(
      moduleSettingsRu.modulesUnavailable,
    );
    expect(screen.queryByTestId('modules-empty')).toBeNull();
    expect(screen.queryByTestId('modules-list')).toBeNull();
    expect(screen.queryByTestId('modules-loading-badge')).toBeNull();
    expect(screen.getByTestId('settings-choose-hint')).toBeDefined();
  });

  // ADM-8: module settings belong to the platform owner, so the tenant cabinet offers no
  // menu item and no route for them. The screen stays exported for the owner's console.
  it('8. is not a menu item of the tenant cabinet: no route, no label, screen still exported', () => {
    const ids = NAV_ITEMS.map((item) => String(item.id));
    expect(ids).not.toContain('module-settings');
    expect(ids).not.toContain('modules');
    expect(NAV_ITEMS.map((item) => item.path)).not.toContain('#/module-settings');
    expect(NAV_ITEMS.map((item) => item.labelKey)).not.toContain('navigation:moduleSettings');
    expect(NAV_ITEMS.map((item) => item.labelKey)).not.toContain('navigation:module-settings');
    expect(ids.indexOf('directories')).toBe(ids.indexOf('settings') + 1);
    expect(parseRouteFromHash('#/module-settings')).toBe('dashboard');
    expect(parseRouteFromHash('#/module-settings/')).toBe('dashboard');
    expect(parseRouteFromHash(`#/module-settings/${STAFF_ID}`)).toBe('dashboard');
    expect(parseRouteFromHash('#/modules')).toBe('dashboard');
    expect(i18n.exists('navigation:moduleSettings', { lng: 'ru' })).toBe(false);
    expect(i18n.exists('navigation:moduleSettings', { lng: 'en' })).toBe(false);
    expect(i18n.exists('navigation:module-settings', { lng: 'ru' })).toBe(false);
    // A missing key comes back as the bare key: no label was left behind for the item.
    expect(i18n.t('navigation:moduleSettings', { lng: 'ru' })).toBe('moduleSettings');
    expect(i18n.t('navigation:module-settings', { lng: 'en' })).toBe('module-settings');
    expect(ExportedModuleSettingsScreen).toBe(ModuleSettingsScreen);
    expect(ExportedModuleSettingsApiClient).toBe(ModuleSettingsApiClient);
  });
});
