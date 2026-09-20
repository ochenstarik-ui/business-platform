import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';

import { ThemeProvider } from '@krona/config';
import { I18nextProvider, changeLanguage, i18n } from '@krona/config/i18n';
import { NotificationProvider } from '@krona/ui';

import { RolesScreen } from '../src/roles/RolesScreen.js';
import { RolesApiClient, type RoleDto } from '../src/roles/roles-api-client.js';
import { PERMISSION_SECTIONS } from '../src/roles/permission-sections.js';
import { rolesRu } from '../src/roles/i18n.js';
import { Sidebar } from '../src/components/Sidebar.js';
import { NAV_ITEMS, parseRouteFromHash } from '../src/types/navigation.js';

const BASE_URL = 'http://api.test';

const ALL_BOXES: readonly string[] = PERMISSION_SECTIONS.flatMap((section) => [
  ...(section.view === undefined ? [] : [section.view]),
  ...(section.edit === undefined ? [] : [section.edit]),
]);

const OWNER_ID = '01JROLE00000000000000000001';
const ADMIN_ID = '01JROLE00000000000000000002';
const MANAGER_ID = '01JROLE00000000000000000003';
const CREATED_ID = '01JROLE00000000000000000009';

const mockRoles: readonly RoleDto[] = [
  {
    id: OWNER_ID,
    name: 'owner',
    permissions: [...ALL_BOXES],
    members_count: 1,
    invites_count: 0,
    created_at: '2026-01-15T10:00:00.000Z',
  },
  {
    id: ADMIN_ID,
    name: 'admin',
    permissions: ['contacts:read', 'members:read', 'members:write'],
    members_count: 2,
    invites_count: 1,
    created_at: '2026-02-20T14:30:00.000Z',
  },
  {
    id: MANAGER_ID,
    name: 'Менеджер',
    permissions: ['contacts:read'],
    members_count: 0,
    invites_count: 0,
    created_at: '2026-03-05T09:15:00.000Z',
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

function refusal(status: number, details: Record<string, unknown>): Response {
  return jsonResponse(status, {
    errors: [{ code: status === 409 ? 'CONFLICT' : 'VALIDATION_ERROR', message: 'refused', details }],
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

function defaultHandlers(roles: readonly unknown[] = mockRoles): Record<string, Handler> {
  return {
    'GET /roles': () => listResponse(roles),
  };
}

function createClient(fetchFn: typeof fetch): RolesApiClient {
  return new RolesApiClient({
    baseUrl: BASE_URL,
    fetch: fetchFn,
    demo: false,
    getAccessToken: () => 'test-token',
  });
}

function renderScreen(client: RolesApiClient) {
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <NotificationProvider>
          <RolesScreen rolesService={client} />
        </NotificationProvider>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

function findCall(calls: readonly RecordedCall[], method: string, path: string): RecordedCall[] {
  return calls.filter((c) => c.method === method && c.path === path);
}

function box(testId: string): HTMLInputElement {
  return screen.getByTestId(testId) as HTMLInputElement;
}

async function openEditor(roleId: string): Promise<void> {
  const editBtn = await vi.waitFor(() => screen.getByTestId(`edit-role-btn-${roleId}`));
  fireEvent.click(editBtn);
  await vi.waitFor(() => {
    expect(screen.getByTestId('role-editor')).toBeDefined();
  });
}

describe('ADM-ROLES Roles screen', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('1. lists the roles with member counts; the owner role has no delete button', async () => {
    const { fetchFn, calls } = createStubFetch(defaultHandlers());
    renderScreen(createClient(fetchFn));

    await vi.waitFor(() => {
      expect(screen.getByText('Менеджер')).toBeDefined();
    });

    expect(screen.getByTestId(`role-name-${OWNER_ID}`).textContent).toContain('owner');
    expect(screen.getByTestId(`role-name-${OWNER_ID}`).textContent).toContain(rolesRu.list.ownerBadge);
    expect(screen.getByTestId(`role-members-${ADMIN_ID}`).textContent).toBe('2');
    expect(screen.getByTestId(`role-members-${MANAGER_ID}`).textContent).toBe('0');
    expect(screen.queryByTestId(`remove-role-btn-${OWNER_ID}`)).toBeNull();
    expect(screen.getByTestId(`remove-role-btn-${ADMIN_ID}`)).toBeDefined();
    expect(screen.getByTestId(`remove-role-btn-${MANAGER_ID}`)).toBeDefined();
    expect(findCall(calls, 'GET', '/roles')).toHaveLength(1);
    expect(screen.getByTestId('roles-title').textContent).toBe(rolesRu.title);
  });

  it('2. creating sends POST /roles with the trimmed name and an empty set, then opens the editor', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /roles': (call) => {
        const body = call.body as { name: string; permissions: string[] };
        return jsonResponse(201, {
          data: {
            id: CREATED_ID,
            name: body.name,
            permissions: body.permissions,
            members_count: 0,
            invites_count: 0,
            created_at: '2026-09-19T10:00:00.000Z',
          },
          meta: { request_id: 'req-2' },
        });
      },
    });
    renderScreen(createClient(fetchFn));

    await vi.waitFor(() => {
      expect(screen.getByText('Менеджер')).toBeDefined();
    });

    fireEvent.change(screen.getByTestId('create-role-name-input'), {
      target: { value: '  Кассир ' },
    });
    fireEvent.submit(screen.getByTestId('create-role-form'));

    await vi.waitFor(() => {
      expect(findCall(calls, 'POST', '/roles')).toHaveLength(1);
    });
    expect(findCall(calls, 'POST', '/roles')[0]!.body).toEqual({ name: 'Кассир', permissions: [] });

    await vi.waitFor(() => {
      expect(screen.getByTestId(`role-name-${CREATED_ID}`).textContent).toContain('Кассир');
    });
    expect(screen.getByTestId('role-editor')).toBeDefined();
    expect((screen.getByTestId('role-name-input') as HTMLInputElement).value).toBe('Кассир');
    expect((screen.getByTestId('create-role-name-input') as HTMLInputElement).value).toBe('');
    for (const section of PERMISSION_SECTIONS) {
      if (section.view !== undefined) expect(box(`role-view-${section.id}`).checked).toBe(false);
      if (section.edit !== undefined) expect(box(`role-edit-${section.id}`).checked).toBe(false);
    }
  });

  it('3. the editor shows one row per section with view and edit boxes laid out from the role permissions', async () => {
    const { fetchFn } = createStubFetch(defaultHandlers());
    renderScreen(createClient(fetchFn));
    await openEditor(ADMIN_ID);

    for (const section of PERMISSION_SECTIONS) {
      expect(screen.getByTestId(`role-section-${section.id}`).textContent).toContain(
        rolesRu.sections[section.id],
      );
    }
    expect(box('role-view-contacts').checked).toBe(true);
    expect(box('role-edit-contacts').checked).toBe(false);
    expect(box('role-view-members').checked).toBe(true);
    expect(box('role-edit-members').checked).toBe(true);
    expect(box('role-view-orders').checked).toBe(false);
    expect(box('role-edit-orders').checked).toBe(false);
    expect(screen.queryByTestId('role-view-sessions')).toBeNull();
    expect(screen.getByTestId('role-edit-sessions')).toBeDefined();
    expect(screen.getByTestId('role-view-context')).toBeDefined();
    expect(screen.queryByTestId('role-edit-context')).toBeNull();
    expect(screen.queryByText(/members:write/)).toBeNull();
  });

  it('4. ticking "edit" ticks "view" too and saving sends both rights of the section', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      [`PATCH /roles/${MANAGER_ID}`]: (call) => {
        const body = call.body as { permissions?: string[]; name?: string };
        const manager = mockRoles[2]!;
        return jsonResponse(200, {
          data: { ...manager, ...body },
          meta: { request_id: 'req-3' },
        });
      },
    });
    renderScreen(createClient(fetchFn));
    await openEditor(MANAGER_ID);

    expect(box('role-view-orders').checked).toBe(false);
    fireEvent.click(box('role-edit-orders'));
    expect(box('role-edit-orders').checked).toBe(true);
    expect(box('role-view-orders').checked).toBe(true);

    fireEvent.click(box('role-edit-sessions'));
    expect(box('role-edit-sessions').checked).toBe(true);

    fireEvent.click(screen.getByTestId('role-save-btn'));

    await vi.waitFor(() => {
      expect(findCall(calls, 'PATCH', `/roles/${MANAGER_ID}`)).toHaveLength(1);
    });
    const body = findCall(calls, 'PATCH', `/roles/${MANAGER_ID}`)[0]!.body as { permissions: string[]; name?: string };
    expect(body.name).toBeUndefined();
    expect(body.permissions).toEqual(['contacts:read', 'orders:read', 'orders:write', 'session:revoke']);

    await vi.waitFor(() => {
      expect(screen.queryByTestId('role-editor')).toBeNull();
    });
  });

  it('5. clearing "view" clears "edit" as well, so the saved set holds neither right', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      [`PATCH /roles/${ADMIN_ID}`]: (call) => {
        const body = call.body as { permissions?: string[] };
        return jsonResponse(200, { data: { ...mockRoles[1]!, ...body }, meta: { request_id: 'req-4' } });
      },
    });
    renderScreen(createClient(fetchFn));
    await openEditor(ADMIN_ID);

    expect(box('role-edit-members').checked).toBe(true);
    fireEvent.click(box('role-view-members'));
    expect(box('role-view-members').checked).toBe(false);
    expect(box('role-edit-members').checked).toBe(false);

    fireEvent.click(screen.getByTestId('role-save-btn'));
    await vi.waitFor(() => {
      expect(findCall(calls, 'PATCH', `/roles/${ADMIN_ID}`)).toHaveLength(1);
    });
    const body = findCall(calls, 'PATCH', `/roles/${ADMIN_ID}`)[0]!.body as { permissions: string[] };
    expect(body.permissions).toEqual(['contacts:read']);
  });

  it('6. renaming sends PATCH /roles/:id with the new name only and updates the list', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      [`PATCH /roles/${MANAGER_ID}`]: (call) => {
        const body = call.body as { name?: string };
        return jsonResponse(200, { data: { ...mockRoles[2]!, ...body }, meta: { request_id: 'req-5' } });
      },
    });
    renderScreen(createClient(fetchFn));
    await openEditor(MANAGER_ID);

    fireEvent.change(screen.getByTestId('role-name-input'), { target: { value: 'Старший менеджер' } });
    fireEvent.click(screen.getByTestId('role-save-btn'));

    await vi.waitFor(() => {
      expect(findCall(calls, 'PATCH', `/roles/${MANAGER_ID}`)).toHaveLength(1);
    });
    expect(findCall(calls, 'PATCH', `/roles/${MANAGER_ID}`)[0]!.body).toEqual({ name: 'Старший менеджер' });
    await vi.waitFor(() => {
      expect(screen.getByTestId(`role-name-${MANAGER_ID}`).textContent).toContain('Старший менеджер');
    });
  });

  it('7. a refusal from the api is shown by its reason, naming the offending permission', async () => {
    const { fetchFn } = createStubFetch({
      ...defaultHandlers(),
      [`PATCH /roles/${MANAGER_ID}`]: () =>
        refusal(422, { field: 'permissions', reason: 'unknown_permission', permission: 'rockets:launch' }),
    });
    renderScreen(createClient(fetchFn));
    await openEditor(MANAGER_ID);

    fireEvent.click(box('role-edit-contacts'));
    fireEvent.click(screen.getByTestId('role-save-btn'));

    const expected = rolesRu.errors.unknown_permission.replace('{{permission}}', 'rockets:launch');
    await vi.waitFor(() => {
      expect(screen.getByTestId('role-editor-error').textContent).toBe(expected);
    });
    expect(screen.getByTestId('role-editor')).toBeDefined();
  });

  it('8. a repeated name is refused with the name in the message, not a generic failure', async () => {
    const { fetchFn } = createStubFetch({
      ...defaultHandlers(),
      'POST /roles': () => refusal(409, { entity: 'role', field: 'name', reason: 'name_taken', name: 'admin' }),
    });
    renderScreen(createClient(fetchFn));
    await vi.waitFor(() => {
      expect(screen.getByText('Менеджер')).toBeDefined();
    });

    fireEvent.change(screen.getByTestId('create-role-name-input'), { target: { value: 'admin' } });
    fireEvent.submit(screen.getByTestId('create-role-form'));

    const expected = rolesRu.errors.name_taken.replace('{{name}}', 'admin');
    await vi.waitFor(() => {
      expect(screen.getByTestId('create-role-error').textContent).toBe(expected);
    });
  });

  it('9. deleting sends DELETE /roles/:id and removes the row; an occupied role shows the counts the api returned', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      [`DELETE /roles/${MANAGER_ID}`]: () => jsonResponse(200, { data: mockRoles[2], meta: { request_id: 'req-6' } }),
      [`DELETE /roles/${ADMIN_ID}`]: () =>
        refusal(422, { field: 'role', reason: 'in_use', members_count: 2, invites_count: 1 }),
    });
    renderScreen(createClient(fetchFn));

    const removeManager = await vi.waitFor(() => screen.getByTestId(`remove-role-btn-${MANAGER_ID}`));
    fireEvent.click(removeManager);
    const confirmBtn = document.querySelector<HTMLButtonElement>('.krona-confirm-dialog .krona-btn--danger');
    expect(confirmBtn).not.toBeNull();
    fireEvent.click(confirmBtn!);

    await vi.waitFor(() => {
      expect(findCall(calls, 'DELETE', `/roles/${MANAGER_ID}`)).toHaveLength(1);
    });
    await vi.waitFor(() => {
      expect(screen.queryByTestId(`role-name-${MANAGER_ID}`)).toBeNull();
    });

    fireEvent.click(screen.getByTestId(`remove-role-btn-${ADMIN_ID}`));
    const confirmAdmin = document.querySelector<HTMLButtonElement>('.krona-confirm-dialog .krona-btn--danger');
    fireEvent.click(confirmAdmin!);

    const expected = rolesRu.errors.in_use
      .replace('{{members_count}}', '2')
      .replace('{{invites_count}}', '1');
    await vi.waitFor(() => {
      expect(screen.getByTestId('remove-role-error').textContent).toBe(expected);
    });
    expect(screen.getByTestId(`role-name-${ADMIN_ID}`)).toBeDefined();
  });

  it('10. the owner role opens read-only: every box ticked and disabled, name locked, nothing to save', async () => {
    const { fetchFn, calls } = createStubFetch(defaultHandlers());
    renderScreen(createClient(fetchFn));
    await openEditor(OWNER_ID);

    expect(screen.getByTestId('role-owner-note').textContent).toBe(rolesRu.editor.ownerNote);
    expect((screen.getByTestId('role-name-input') as HTMLInputElement).disabled).toBe(true);
    let boxes = 0;
    for (const section of PERMISSION_SECTIONS) {
      for (const kind of ['view', 'edit'] as const) {
        if (section[kind] === undefined) continue;
        const input = box(`role-${kind}-${section.id}`);
        expect(input.checked, `${section.id} ${kind}`).toBe(true);
        expect(input.disabled, `${section.id} ${kind}`).toBe(true);
        boxes += 1;
      }
    }
    expect(boxes).toBe(ALL_BOXES.length);
    expect((screen.getByTestId('role-save-btn') as HTMLButtonElement).disabled).toBe(true);
    expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(0);
  });

  it('11. a 503 answer shows the unavailability message, not an empty list', async () => {
    const { fetchFn } = createStubFetch({
      'GET /roles': () => jsonResponse(503, { status: 'roles_unavailable' }),
    });
    renderScreen(createClient(fetchFn));

    await vi.waitFor(() => {
      expect(screen.getByTestId('roles-error-banner')).toBeDefined();
    });
    expect(screen.getByTestId('roles-error-banner').textContent).toContain(rolesRu.unavailable);
    expect(screen.queryByText(rolesRu.list.empty)).toBeNull();
    expect(screen.queryByTestId('roles-loading-badge')).toBeNull();
  });

  it('12. registers the roles route right after team, resolves #/roles and shows the menu item', () => {
    const ids = NAV_ITEMS.map((item) => item.id);
    expect(ids.indexOf('roles')).toBe(ids.indexOf('team') + 1);
    expect(NAV_ITEMS.find((item) => item.id === 'roles')).toEqual({
      id: 'roles',
      labelKey: 'navigation:roles',
      path: '#/roles',
    });
    expect(parseRouteFromHash('#/roles')).toBe('roles');
    expect(parseRouteFromHash('#/roles/anything')).toBe('roles');

    const html = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <Sidebar activeRoute="roles" onNavigate={() => {}} />
      </I18nextProvider>,
    );
    expect(html).toContain('href="#/roles"');
    expect(html).toContain('Должности');
    const testIds = Array.from(html.matchAll(/data-testid="nav-item-([^"]+)"/g)).map((m) => m[1]);
    expect(testIds.indexOf('roles')).toBe(testIds.indexOf('team') + 1);
  });

  it('13. renders visible notice on screen when roles response contains skipped records (Mutation guard)', async () => {
    const { fetchFn } = createStubFetch({
      'GET /roles': () =>
        jsonResponse(200, {
          data: mockRoles,
          meta: {
            request_id: 'req-1',
            next_cursor: null,
            has_more: false,
            skipped_count: 2,
            skipped_reasons: [{ reason: 'corrupted', field: 'name' }],
          },
        }),
    });
    renderScreen(createClient(fetchFn));

    const notice = await screen.findByTestId('roles-skipped-notice');
    expect(notice).toBeDefined();
    expect(screen.getByTestId('skipped-records-notice').textContent).toMatch(/2|две/i);
  });
});

