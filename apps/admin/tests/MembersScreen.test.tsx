import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

import { ThemeProvider } from '@krona/config';
import { I18nextProvider, changeLanguage, i18n } from '@krona/config/i18n';
import { NotificationProvider } from '@krona/ui';

import { MembersScreen } from '../src/team/MembersScreen.js';
import { MembersApiClient, type InviteDto, type MemberDto } from '../src/team/members-api-client.js';
import { teamRu } from '../src/team/i18n.js';
import { errorsRu } from '../src/errors/i18n.js';
import { NAV_ITEMS, parseRouteFromHash } from '../src/types/navigation.js';

const BASE_URL = 'http://api.test';

const mockMembers: readonly MemberDto[] = [
  {
    id: '01JMEMBER0000000000000001',
    email: 'alice@example.com',
    role: 'owner',
    joined_at: '2026-01-15T10:00:00.000Z',
  },
  {
    id: '01JMEMBER0000000000000002',
    email: 'bob@example.com',
    role: 'admin',
    joined_at: '2026-02-20T14:30:00.000Z',
  },
  {
    id: '01JMEMBER0000000000000003',
    email: 'charlie@example.com',
    role: 'member',
    joined_at: '2026-03-05T09:15:00.000Z',
  },
];

const mockInvites: readonly InviteDto[] = [
  {
    id: '01JINVITE0000000000000001',
    email: 'dana@example.com',
    role: 'member',
    state: 'pending',
    expires_at: '2026-10-01T00:00:00.000Z',
    created_at: '2026-09-01T10:00:00.000Z',
    accepted_at: null,
    revoked_at: null,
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

function defaultHandlers(
  members: readonly unknown[] = mockMembers,
  invites: readonly unknown[] = mockInvites,
): Record<string, Handler> {
  return {
    'GET /members': () => listResponse(members),
    'GET /invites': () => listResponse(invites),
  };
}

function createClient(fetchFn: typeof fetch): MembersApiClient {
  return new MembersApiClient({
    baseUrl: BASE_URL,
    fetch: fetchFn,
    demo: false,
    getAccessToken: () => 'test-token',
  });
}

function renderScreen(client: MembersApiClient) {
  return render(
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <NotificationProvider>
          <MembersScreen membersService={client} />
        </NotificationProvider>
      </ThemeProvider>
    </I18nextProvider>,
  );
}

function findCall(calls: readonly RecordedCall[], method: string, path: string): RecordedCall[] {
  return calls.filter((c) => c.method === method && c.path === path);
}

describe('ADM-1 Members and invites screen', () => {
  beforeEach(async () => {
    await changeLanguage('ru');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('1. shows the members list: three records with emails and roles', async () => {
    const { fetchFn, calls } = createStubFetch(defaultHandlers());
    renderScreen(createClient(fetchFn));

    await vi.waitFor(() => {
      expect(screen.getByText('charlie@example.com')).toBeDefined();
    });

    expect(screen.getByText('alice@example.com')).toBeDefined();
    expect(screen.getByText('bob@example.com')).toBeDefined();

    const aliceRole = screen.getByTestId('member-role-select-01JMEMBER0000000000000001') as HTMLSelectElement;
    const bobRole = screen.getByTestId('member-role-select-01JMEMBER0000000000000002') as HTMLSelectElement;
    const charlieRole = screen.getByTestId('member-role-select-01JMEMBER0000000000000003') as HTMLSelectElement;
    expect(aliceRole.value).toBe('owner');
    expect(bobRole.value).toBe('admin');
    expect(charlieRole.value).toBe('member');

    expect(findCall(calls, 'GET', '/members')).toHaveLength(1);
    expect(findCall(calls, 'GET', '/invites')).toHaveLength(1);
  });

  it('2. role change sends POST /members/role with body { id, role }', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /members/role': (call) => {
        const body = call.body as { id: string; role: string };
        const member = mockMembers.find((m) => m.id === body.id)!;
        return jsonResponse(200, { data: { ...member, role: body.role }, meta: { request_id: 'req-2' } });
      },
    });
    renderScreen(createClient(fetchFn));

    const select = (await vi.waitFor(() =>
      screen.getByTestId('member-role-select-01JMEMBER0000000000000003'),
    )) as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 'admin' } });

    await vi.waitFor(() => {
      expect(findCall(calls, 'POST', '/members/role')).toHaveLength(1);
    });

    const roleCall = findCall(calls, 'POST', '/members/role')[0]!;
    expect(roleCall.body).toEqual({ id: '01JMEMBER0000000000000003', role: 'admin' });
    expect(select.value).toBe('admin');
  });

  it('3. removal sends POST /members/remove with body { id }', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /members/remove': () => new Response(null, { status: 204 }),
    });
    renderScreen(createClient(fetchFn));

    const removeBtn = await vi.waitFor(() =>
      screen.getByTestId('remove-member-btn-01JMEMBER0000000000000002'),
    );
    fireEvent.click(removeBtn);

    const confirmBtn = document.querySelector<HTMLButtonElement>(
      '.krona-confirm-dialog .krona-btn--danger',
    );
    expect(confirmBtn).not.toBeNull();
    fireEvent.click(confirmBtn!);

    await vi.waitFor(() => {
      expect(findCall(calls, 'POST', '/members/remove')).toHaveLength(1);
    });

    const removeCall = findCall(calls, 'POST', '/members/remove')[0]!;
    expect(removeCall.body).toEqual({ id: '01JMEMBER0000000000000002' });

    await vi.waitFor(() => {
      expect(screen.queryByText('bob@example.com')).toBeNull();
    });
    expect(screen.getByText('alice@example.com')).toBeDefined();
    expect(screen.getByText('charlie@example.com')).toBeDefined();
  });

  it('4. invite sends POST /invites with body { email, role }', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /invites': (call) => {
        const body = call.body as { email: string; role: string };
        return jsonResponse(201, {
          data: {
            id: '01JINVITE0000000000000002',
            email: body.email,
            role: body.role,
            state: 'pending',
            expires_at: '2026-10-15T00:00:00.000Z',
            created_at: '2026-09-18T10:00:00.000Z',
            accepted_at: null,
          },
          meta: { request_id: 'req-3' },
        });
      },
    });
    renderScreen(createClient(fetchFn));

    await vi.waitFor(() => {
      expect(screen.getByText('dana@example.com')).toBeDefined();
    });

    fireEvent.change(screen.getByTestId('invite-email-input'), {
      target: { value: 'erin@example.com' },
    });
    fireEvent.change(screen.getByTestId('invite-role-select'), {
      target: { value: 'admin' },
    });
    fireEvent.submit(screen.getByTestId('invite-form'));

    await vi.waitFor(() => {
      expect(findCall(calls, 'POST', '/invites')).toHaveLength(1);
    });

    const inviteCall = findCall(calls, 'POST', '/invites')[0]!;
    expect(inviteCall.body).toEqual({ email: 'erin@example.com', role: 'admin' });

    await vi.waitFor(() => {
      expect(screen.getByText('erin@example.com')).toBeDefined();
    });
    expect((screen.getByTestId('invite-email-input') as HTMLInputElement).value).toBe('');
  });

  it('5. revoke sends POST /invites/revoke with body { id }', async () => {
    const { fetchFn, calls } = createStubFetch({
      ...defaultHandlers(),
      'POST /invites/revoke': (call) => {
        const body = call.body as { id: string };
        const invite = mockInvites.find((i) => i.id === body.id)!;
        return jsonResponse(200, {
          data: { ...invite, state: 'revoked', revoked_at: '2026-09-18T11:00:00.000Z' },
          meta: { request_id: 'req-4' },
        });
      },
    });
    renderScreen(createClient(fetchFn));

    const revokeBtn = await vi.waitFor(() =>
      screen.getByTestId('revoke-invite-btn-01JINVITE0000000000000001'),
    );
    expect(screen.getByTestId('invite-state-01JINVITE0000000000000001').textContent).toBe(
      teamRu.invites.state.pending,
    );
    fireEvent.click(revokeBtn);

    await vi.waitFor(() => {
      expect(findCall(calls, 'POST', '/invites/revoke')).toHaveLength(1);
    });

    const revokeCall = findCall(calls, 'POST', '/invites/revoke')[0]!;
    expect(revokeCall.body).toEqual({ id: '01JINVITE0000000000000001' });

    await vi.waitFor(() => {
      expect(screen.getByTestId('invite-state-01JINVITE0000000000000001').textContent).toBe(
        teamRu.invites.state.revoked,
      );
    });
    expect(screen.queryByTestId('revoke-invite-btn-01JINVITE0000000000000001')).toBeNull();
  });

  it('6. an unavailable answer shows the unavailability message, not an empty list', async () => {
    const { fetchFn } = createStubFetch({
      'GET /members': () => jsonResponse(500, { status: 'members_unavailable' }),
      'GET /invites': () => jsonResponse(500, { status: 'invites_unavailable' }),
    });
    renderScreen(createClient(fetchFn));

    await vi.waitFor(() => {
      expect(screen.getByTestId('members-error-banner')).toBeDefined();
      expect(screen.getByTestId('invites-error-banner')).toBeDefined();
    });

    expect(screen.getByTestId('members-error-banner').textContent).toContain(teamRu.unavailable);
    expect(screen.getByTestId('invites-error-banner').textContent).toContain(teamRu.unavailable);
    expect(screen.queryByText(teamRu.members.empty)).toBeNull();
    expect(document.querySelectorAll('.krona-empty-state')).toHaveLength(0);
    expect(screen.queryByTestId('members-loading-badge')).toBeNull();
  });

  it('6a. an ordinary server failure keeps the ordinary error message', async () => {
    const { fetchFn } = createStubFetch({
      'GET /members': () => jsonResponse(500, { status: 'internal_error' }),
      'GET /invites': () => jsonResponse(500, { status: 'internal_error' }),
    });
    renderScreen(createClient(fetchFn));

    await vi.waitFor(() => {
      expect(screen.getByTestId('members-error-banner')).toBeDefined();
      expect(screen.getByTestId('invites-error-banner')).toBeDefined();
    });

    expect(screen.getByTestId('members-error-banner').textContent).toContain(errorsRu.reasons.HTTP_500);
    expect(screen.getByTestId('invites-error-banner').textContent).toContain(errorsRu.reasons.HTTP_500);
    expect(screen.getByTestId('members-error-banner').textContent).not.toContain(teamRu.unavailable);
  });

  it('7. an empty list shows a visible "nobody yet", not a blank screen', async () => {
    const { fetchFn } = createStubFetch(defaultHandlers([], []));
    renderScreen(createClient(fetchFn));

    await vi.waitFor(() => {
      expect(screen.getAllByText(teamRu.members.empty)).toHaveLength(2);
    });

    expect(screen.getByText(teamRu.members.emptyDescription)).toBeDefined();
    expect(screen.getByText(teamRu.invites.emptyDescription)).toBeDefined();
    expect(screen.queryByTestId('members-error-banner')).toBeNull();
    expect(screen.queryByTestId('invites-error-banner')).toBeNull();
    expect(screen.getByTestId('members-title').textContent).toBe(teamRu.title);
  });

  it('8. an invite key returned by the server is never shown on the screen', async () => {
    const secret = 'SECRET-INVITE-KEY-9f8e7d6c';
    const { fetchFn } = createStubFetch(
      defaultHandlers(mockMembers, [{ ...mockInvites[0], token: secret, key: secret }]),
    );
    const client = createClient(fetchFn);
    const { container } = renderScreen(client);

    await vi.waitFor(() => {
      expect(screen.getByText('dana@example.com')).toBeDefined();
    });

    expect(container.innerHTML).not.toContain(secret);
    expect(document.body.innerHTML).not.toContain(secret);

    const page = await client.listInvites();
    expect(page.items).toHaveLength(1);
    expect(Object.keys(page.items[0]!)).not.toContain('token');
    expect(Object.keys(page.items[0]!)).not.toContain('key');
  });

  it('registers the team route after orders and resolves #/team', () => {
    const ids = NAV_ITEMS.map((item) => item.id);
    expect(ids.indexOf('team')).toBe(ids.indexOf('orders') + 1);
    expect(NAV_ITEMS.find((item) => item.id === 'team')).toEqual({
      id: 'team',
      labelKey: 'navigation:team',
      path: '#/team',
    });
    expect(parseRouteFromHash('#/team')).toBe('team');
  });
});
