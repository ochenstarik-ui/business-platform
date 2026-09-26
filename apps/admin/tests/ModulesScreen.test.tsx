import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, cleanup, within } from '@testing-library/react';

import { ThemeProvider } from '@krona/config';
import { I18nextProvider, changeLanguage, i18n } from '@krona/config/i18n';
import { NotificationProvider } from '@krona/ui';

import { ModulesScreen } from '../src/modules/ModulesScreen.js';
import { ModulesApiClient, type ModuleDto } from '../src/modules/modules-api-client.js';
import { modulesRu } from '../src/modules/i18n.js';
import { errorsRu } from '../src/errors/i18n.js';
import { NAV_ITEMS, parseRouteFromHash } from '../src/types/navigation.js';
import {
  ModulesScreen as ExportedModulesScreen,
  ModulesApiClient as ExportedModulesApiClient,
} from '../src/index.js';

const BASE_URL = 'http://api.test';

const mockModules: readonly ModuleDto[] = [
  {
    module_id: 'ru.krona.staff',
    service_url: 'http://staff-service.internal:8080',
    api_prefix: '/api/v1/staff',
    state: 'enabled',
    created_at: '2026-01-15T10:00:00.000Z',
    updated_at: '2026-01-15T10:00:00.000Z',
  },
  {
    module_id: 'ru.krona.loyalty',
    service_url: 'http://loyalty-service.internal:8080',
    api_prefix: '/api/v1/loyalty',
    state: 'disabled',
    created_at: '2026-02-20T14:30:00.000Z',
    updated_at: '2026-02-20T14:30:00.000Z',
  },
  {
    module_id: 'ru.krona.delivery',
    service_url: 'http://delivery-service.internal:8080',
    api_prefix: '/api/v1/delivery',
    state: 'installed',
    created_at: '2026-03-05T09:15:00.000Z',
    updated_at: '2026-03-05T09:15:00.000Z',
  },
];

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

function defaultHandlers(modules: readonly unknown[] = mockModules): Record<string, Handler> {
  return {
    'GET /modules': () => listResponse(modules),
  };
}

function stateHandler(): Handler {
  return (call) => {
    const body = call.body as { module_id: string; state: string };
    const module = mockModules.find((m) => m.module_id === body.module_id)!;
    return jsonResponse(200, {
      data: { ...module, state: body.state, updated_at: '2026-09-18T12:00:00.000Z' },
      meta: { request_id: 'req-2' },
    });
  };
}

function installHandler(): Handler {
  return (call) => {
    const body = call.body as { module_id: string; service_url: string; api_prefix: string };
    return jsonResponse(201, {
      data: {
        module_id: body.module_id,
        service_url: body.service_url,
        api_prefix: body.api_prefix,
        state: 'installed',
        created_at: '2026-09-18T10:00:00.000Z',
        updated_at: '2026-09-18T10:00:00.000Z',
      },
      meta: { request_id: 'req-3' },
    });
  };
}

function createClient(fetchFn: typeof fetch): ModulesApiClient {
  return new ModulesApiClient({
    baseUrl: BASE_URL,
    fetch: fetchFn,
    demo: false,
    getAccessToken: () => 'test-token',
  });
}

function renderScreen(client: ModulesApiClient) {
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <NotificationProvider>
          <ModulesScreen modulesService={client} />
        </NotificationProvider>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

function findCall(calls: readonly RecordedCall[], method: string, path: string): RecordedCall[] {
  return calls.filter((c) => c.method === method && c.path === path);
}

function stateSwitch(moduleId: string): HTMLButtonElement {
  return within(screen.getByTestId(`module-state-switch-${moduleId}`)).getByRole(
    'switch',
  ) as HTMLButtonElement;
}

const bookingManifest = {
  id: 'ru.krona.booking',
  name: 'Бронирование',
  version: '1.0.0',
  apiPrefix: '/api/v1/booking',
  dependencies: [],
  permissions: ['booking.read', 'booking.write'],
  entities: ['Booking'],
};

function fillInstallForm(serviceUrl: string, manifestText: string): void {
  fireEvent.change(screen.getByTestId('install-service-url-input'), {
    target: { value: serviceUrl },
  });
  fireEvent.change(screen.getByTestId('install-manifest-input'), {
    target: { value: manifestText },
  });
}

describe('ADM-2 Modules screen', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('1. shows the list: three modules with ids, service urls and states', async () => {
    const { fetchFn, calls } = createStubFetch(defaultHandlers());
    renderScreen(createClient(fetchFn));

    await vi.waitFor(() => {
      expect(screen.getByTestId('module-id-ru.krona.delivery').textContent).toBe('ru.krona.delivery');
    });

    expect(screen.getByTestId('module-id-ru.krona.staff').textContent).toBe('ru.krona.staff');
    expect(screen.getByTestId('module-id-ru.krona.loyalty').textContent).toBe('ru.krona.loyalty');

    expect(screen.getByTestId('module-service-url-ru.krona.staff').textContent).toBe(
      'http://staff-service.internal:8080',
    );
    expect(screen.getByTestId('module-service-url-ru.krona.loyalty').textContent).toBe(
      'http://loyalty-service.internal:8080',
    );
    expect(screen.getByTestId('module-service-url-ru.krona.delivery').textContent).toBe(
      'http://delivery-service.internal:8080',
    );

    expect(screen.getByTestId('module-api-prefix-ru.krona.staff').textContent).toBe('/api/v1/staff');

    expect(screen.getByTestId('module-state-ru.krona.staff').textContent).toBe(
      modulesRu.states.enabled,
    );
    expect(screen.getByTestId('module-state-ru.krona.loyalty').textContent).toBe(
      modulesRu.states.disabled,
    );
    expect(screen.getByTestId('module-state-ru.krona.delivery').textContent).toBe(
      modulesRu.states.installed,
    );

    expect(stateSwitch('ru.krona.staff').getAttribute('aria-checked')).toBe('true');
    expect(stateSwitch('ru.krona.loyalty').getAttribute('aria-checked')).toBe('false');
    expect(stateSwitch('ru.krona.delivery').getAttribute('aria-checked')).toBe('false');

    expect(findCall(calls, 'GET', '/modules')).toHaveLength(1);
    expect(screen.queryByTestId('modules-loading-badge')).toBeNull();
  });

  it('2. install sends POST /modules with { module_id, service_url, api_prefix, manifest } taken from the pasted manifest', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /modules': installHandler(),
    });
    renderScreen(createClient(fetchFn));

    await vi.waitFor(() => {
      expect(screen.getByTestId('module-id-ru.krona.staff')).toBeDefined();
    });

    const submit = screen.getByTestId('install-submit-btn') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);

    fillInstallForm('http://booking-service.internal:8080', JSON.stringify(bookingManifest, null, 2));
    expect(submit.disabled).toBe(false);
    fireEvent.submit(screen.getByTestId('install-form'));

    await vi.waitFor(() => {
      expect(findCall(calls, 'POST', '/modules')).toHaveLength(1);
    });

    const installCall = findCall(calls, 'POST', '/modules')[0]!;
    expect(installCall.body).toEqual({
      module_id: 'ru.krona.booking',
      service_url: 'http://booking-service.internal:8080',
      api_prefix: '/api/v1/booking',
      manifest: bookingManifest,
    });
    const sentBody = installCall.body as { module_id: string; api_prefix: string; manifest: { id: string; apiPrefix: string } };
    expect(sentBody.module_id).toBe(sentBody.manifest.id);
    expect(sentBody.api_prefix).toBe(sentBody.manifest.apiPrefix);
    expect(typeof sentBody.manifest).toBe('object');

    await vi.waitFor(() => {
      expect(screen.getByTestId('module-id-ru.krona.booking').textContent).toBe('ru.krona.booking');
    });
    expect(screen.getByTestId('module-service-url-ru.krona.booking').textContent).toBe(
      'http://booking-service.internal:8080',
    );
    expect(screen.getByTestId('module-api-prefix-ru.krona.booking').textContent).toBe('/api/v1/booking');
    expect(screen.getByTestId('module-state-ru.krona.booking').textContent).toBe(
      modulesRu.states.installed,
    );
    expect((screen.getByTestId('install-service-url-input') as HTMLInputElement).value).toBe('');
    expect((screen.getByTestId('install-manifest-input') as HTMLTextAreaElement).value).toBe('');
    expect(screen.queryByTestId('install-conflicts')).toBeNull();
    expect(screen.queryByTestId('install-error')).toBeNull();
  });

  it('2a. a manifest without apiPrefix sends api_prefix as an empty string', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /modules': installHandler(),
    });
    renderScreen(createClient(fetchFn));

    await vi.waitFor(() => {
      expect(screen.getByTestId('module-id-ru.krona.staff')).toBeDefined();
    });

    const manifest = {
      id: 'ru.krona.notes',
      name: 'Заметки',
      dependencies: [],
      permissions: [],
      entities: ['Note'],
    };
    fillInstallForm('http://notes-service.internal:8080', JSON.stringify(manifest));
    fireEvent.submit(screen.getByTestId('install-form'));

    await vi.waitFor(() => {
      expect(findCall(calls, 'POST', '/modules')).toHaveLength(1);
    });

    const installCall = findCall(calls, 'POST', '/modules')[0]!;
    expect(installCall.body).toEqual({
      module_id: 'ru.krona.notes',
      service_url: 'http://notes-service.internal:8080',
      api_prefix: '',
      manifest,
    });

    await vi.waitFor(() => {
      expect(screen.getByTestId('module-id-ru.krona.notes').textContent).toBe('ru.krona.notes');
    });
    expect(screen.getByTestId('module-api-prefix-ru.krona.notes').textContent).toBe('');
  });

  it('2b. a manifest that is not valid JSON sends nothing and shows the message', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /modules': installHandler(),
    });
    renderScreen(createClient(fetchFn));

    await vi.waitFor(() => {
      expect(screen.getByTestId('module-id-ru.krona.staff')).toBeDefined();
    });

    fillInstallForm('http://broken-service.internal:8080', '{ "id": "ru.krona.broken", ');
    expect((screen.getByTestId('install-submit-btn') as HTMLButtonElement).disabled).toBe(false);
    fireEvent.submit(screen.getByTestId('install-form'));

    await vi.waitFor(() => {
      expect(screen.getByTestId('install-error')).toBeDefined();
    });

    expect(screen.getByTestId('install-error').textContent).toBe(modulesRu.install.manifestInvalid);
    expect(findCall(calls, 'POST', '/modules')).toHaveLength(0);
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    expect(findCall(calls, 'GET', '/modules')).toHaveLength(1);
    expect((screen.getByTestId('install-manifest-input') as HTMLTextAreaElement).value).toBe(
      '{ "id": "ru.krona.broken", ',
    );
    expect(screen.queryByTestId('module-id-ru.krona.broken')).toBeNull();

    // A JSON array is not a manifest either: still no request.
    fireEvent.change(screen.getByTestId('install-manifest-input'), { target: { value: '["ru.krona.broken"]' } });
    fireEvent.submit(screen.getByTestId('install-form'));
    await vi.waitFor(() => {
      expect(screen.getByTestId('install-error').textContent).toBe(modulesRu.install.manifestInvalid);
    });
    expect(findCall(calls, 'POST', '/modules')).toHaveLength(0);
  });

  it('3. enabling sends POST /modules/state with body { module_id, state: "enabled" }', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /modules/state': stateHandler(),
    });
    renderScreen(createClient(fetchFn));

    await vi.waitFor(() => {
      expect(screen.getByTestId('module-state-ru.krona.loyalty')).toBeDefined();
    });
    expect(stateSwitch('ru.krona.loyalty').getAttribute('aria-checked')).toBe('false');

    fireEvent.click(stateSwitch('ru.krona.loyalty'));

    await vi.waitFor(() => {
      expect(findCall(calls, 'POST', '/modules/state')).toHaveLength(1);
    });

    const stateCall = findCall(calls, 'POST', '/modules/state')[0]!;
    expect(stateCall.body).toEqual({ module_id: 'ru.krona.loyalty', state: 'enabled' });

    await vi.waitFor(() => {
      expect(screen.getByTestId('module-state-ru.krona.loyalty').textContent).toBe(
        modulesRu.states.enabled,
      );
    });
    expect(stateSwitch('ru.krona.loyalty').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('module-state-ru.krona.staff').textContent).toBe(
      modulesRu.states.enabled,
    );
  });

  it('4. disabling sends POST /modules/state with body { module_id, state: "disabled" }', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /modules/state': stateHandler(),
    });
    renderScreen(createClient(fetchFn));

    await vi.waitFor(() => {
      expect(screen.getByTestId('module-state-ru.krona.staff')).toBeDefined();
    });
    expect(stateSwitch('ru.krona.staff').getAttribute('aria-checked')).toBe('true');

    fireEvent.click(stateSwitch('ru.krona.staff'));

    await vi.waitFor(() => {
      expect(findCall(calls, 'POST', '/modules/state')).toHaveLength(1);
    });

    const stateCall = findCall(calls, 'POST', '/modules/state')[0]!;
    expect(stateCall.body).toEqual({ module_id: 'ru.krona.staff', state: 'disabled' });

    await vi.waitFor(() => {
      expect(screen.getByTestId('module-state-ru.krona.staff').textContent).toBe(
        modulesRu.states.disabled,
      );
    });
    expect(stateSwitch('ru.krona.staff').getAttribute('aria-checked')).toBe('false');
    expect(screen.getByTestId('module-state-ru.krona.loyalty').textContent).toBe(
      modulesRu.states.disabled,
    );
  });

  it('5. removal sends POST /modules/remove with body { module_id } and the row disappears', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /modules/remove': () =>
        jsonResponse(200, { data: { module_id: 'ru.krona.loyalty' }, meta: { request_id: 'req-4' } }),
    });
    renderScreen(createClient(fetchFn));

    const removeBtn = await vi.waitFor(() => screen.getByTestId('remove-module-btn-ru.krona.loyalty'));
    fireEvent.click(removeBtn);

    expect(findCall(calls, 'POST', '/modules/remove')).toHaveLength(0);

    const confirmBtn = document.querySelector<HTMLButtonElement>(
      '.krona-confirm-dialog .krona-btn--danger',
    );
    expect(confirmBtn).not.toBeNull();
    fireEvent.click(confirmBtn!);

    await vi.waitFor(() => {
      expect(findCall(calls, 'POST', '/modules/remove')).toHaveLength(1);
    });

    const removeCall = findCall(calls, 'POST', '/modules/remove')[0]!;
    expect(removeCall.body).toEqual({ module_id: 'ru.krona.loyalty' });

    await vi.waitFor(() => {
      expect(screen.queryByTestId('module-id-ru.krona.loyalty')).toBeNull();
    });
    expect(screen.getByTestId('module-id-ru.krona.staff')).toBeDefined();
    expect(screen.getByTestId('module-id-ru.krona.delivery')).toBeDefined();
    expect(findCall(calls, 'GET', '/modules')).toHaveLength(1);
  });

  it('6. a 409 answer shows "installation is impossible" with the conflict kinds and counts', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /modules': () =>
        jsonResponse(409, {
          error: {
            reason: 'install_conflicts',
            conflicts: [
              { kind: 'entity', count: 3 },
              { kind: 'route', count: 1 },
            ],
          },
        }),
    });
    renderScreen(createClient(fetchFn));

    await vi.waitFor(() => {
      expect(screen.getByTestId('module-id-ru.krona.staff')).toBeDefined();
    });

    fillInstallForm(
      'http://staff-service.internal:8080',
      JSON.stringify({ ...bookingManifest, id: 'ru.krona.staff', apiPrefix: '/api/v1/staff' }),
    );
    fireEvent.submit(screen.getByTestId('install-form'));

    await vi.waitFor(() => {
      expect(screen.getByTestId('install-conflicts')).toBeDefined();
    });

    expect(findCall(calls, 'POST', '/modules')).toHaveLength(1);
    const conflicts = screen.getByTestId('install-conflicts');
    expect(conflicts.textContent).toContain(modulesRu.install.conflictsTitle);
    expect(screen.getByTestId('install-conflict-entity').textContent).toBe('entity: 3');
    expect(screen.getByTestId('install-conflict-route').textContent).toBe('route: 1');
    expect(conflicts.querySelectorAll('li')).toHaveLength(2);
    expect(screen.queryByTestId('install-error')).toBeNull();
    expect((screen.getByTestId('install-service-url-input') as HTMLInputElement).value).toBe(
      'http://staff-service.internal:8080',
    );
    const sentBody = findCall(calls, 'POST', '/modules')[0]!.body as { module_id: string; api_prefix: string };
    expect(sentBody.module_id).toBe('ru.krona.staff');
    expect(sentBody.api_prefix).toBe('/api/v1/staff');
  });

  it('7. an unavailable answer shows the unavailability message, not an empty list', async () => {
    const { fetchFn } = createStubFetch({
      'GET /modules': () => jsonResponse(500, { status: 'catalog_unavailable' }),
    });
    renderScreen(createClient(fetchFn));

    await vi.waitFor(() => {
      expect(screen.getByTestId('modules-error-banner')).toBeDefined();
    });

    expect(screen.getByTestId('modules-error-banner').textContent).toContain(modulesRu.unavailable);
    expect(screen.queryByText(modulesRu.list.empty)).toBeNull();
    expect(document.querySelectorAll('.krona-empty-state')).toHaveLength(0);
    expect(screen.queryByTestId('modules-loading-badge')).toBeNull();
  });

  it('7a. an ordinary server failure keeps the ordinary error message', async () => {
    const { fetchFn } = createStubFetch({
      'GET /modules': () => jsonResponse(500, { status: 'internal_error' }),
    });
    renderScreen(createClient(fetchFn));

    await vi.waitFor(() => {
      expect(screen.getByTestId('modules-error-banner')).toBeDefined();
    });

    expect(screen.getByTestId('modules-error-banner').textContent).toContain(errorsRu.reasons.HTTP_500);
    expect(screen.getByTestId('modules-error-banner').textContent).not.toContain(modulesRu.unavailable);
  });

  it('8. an empty list shows a visible "nothing yet", not a blank screen', async () => {
    const { fetchFn } = createStubFetch(defaultHandlers([]));
    renderScreen(createClient(fetchFn));

    await vi.waitFor(() => {
      expect(screen.getByText(modulesRu.list.empty)).toBeDefined();
    });

    expect(screen.getByText(modulesRu.list.emptyDescription)).toBeDefined();
    expect(screen.queryByTestId('modules-error-banner')).toBeNull();
    expect(screen.queryByTestId('modules-loading-badge')).toBeNull();
    expect(screen.getByTestId('modules-title').textContent).toBe(modulesRu.title);
    expect(screen.getByTestId('install-form')).toBeDefined();
    expect(screen.getByTestId('install-service-url-input')).toBeDefined();
    expect(screen.getByTestId('install-manifest-input').tagName).toBe('TEXTAREA');
  });

  // ADM-8: modules are installed by the platform owner, so the tenant cabinet offers no
  // menu item and no route for them. The screen stays exported for the owner's console.
  it('9. is not a menu item of the tenant cabinet: no route, no label, screen still exported', () => {
    const ids = NAV_ITEMS.map((item) => String(item.id));
    expect(ids).not.toContain('modules');
    expect(NAV_ITEMS.map((item) => item.path)).not.toContain('#/modules');
    expect(NAV_ITEMS.map((item) => item.labelKey)).not.toContain('navigation:modules');
    expect(ids.indexOf('directories')).toBe(ids.indexOf('settings') + 1);
    expect(parseRouteFromHash('#/modules')).toBe('dashboard');
    expect(parseRouteFromHash('#/modules/')).toBe('dashboard');
    expect(parseRouteFromHash('#/modules/ru.krona.staff')).toBe('dashboard');
    expect(parseRouteFromHash('#/directories')).toBe('directories');
    // A missing key comes back as the bare key: no label was left behind for the item.
    expect(i18n.t('navigation:modules', { lng: 'ru' })).toBe('modules');
    expect(i18n.t('navigation:modules', { lng: 'en' })).toBe('modules');
    expect(i18n.exists('navigation:modules', { lng: 'ru' })).toBe(false);
    expect(i18n.exists('navigation:modules', { lng: 'en' })).toBe(false);
    expect(typeof ExportedModulesScreen).toBe('function');
    expect(ExportedModulesScreen).toBe(ModulesScreen);
    expect(ExportedModulesApiClient).toBe(ModulesApiClient);
  });
});
