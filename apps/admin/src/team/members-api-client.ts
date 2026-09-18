import type { Page, Cursor } from '@krona/contracts';
import { isDemoMode } from '../demo/index.js';
import { ApiError } from '../crm/contacts-api-client.js';

export const MEMBER_ROLES = ['owner', 'admin', 'member'] as const;

export type MemberRole = (typeof MEMBER_ROLES)[number];

export function isMemberRole(value: string): value is MemberRole {
  return (MEMBER_ROLES as readonly string[]).includes(value);
}

export const INVITE_STATES = ['pending', 'accepted', 'revoked', 'expired'] as const;

export type InviteState = (typeof INVITE_STATES)[number];

export interface MemberDto {
  id: string;
  email: string;
  role: MemberRole;
  joined_at: string;
  created_at?: string | undefined;
}

export interface InviteDto {
  id: string;
  email: string;
  role: MemberRole;
  state: InviteState;
  expires_at: string;
  created_at: string;
  accepted_at: string | null;
  revoked_at?: string | null | undefined;
}

export interface ListMembersParams {
  limit?: number | undefined;
  cursor?: Cursor | string | null | undefined;
  sort?: string | undefined;
  direction?: ('asc' | 'desc') | undefined;
  query?: string | undefined;
}

export interface ListInvitesParams {
  limit?: number | undefined;
  cursor?: Cursor | string | null | undefined;
}

interface ListEnvelope<T> {
  data: T[];
  meta?: {
    request_id?: string;
    next_cursor?: string | null;
    has_more?: boolean;
  };
}

function readString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === 'string' ? value : '';
}

function readNullableString(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  return typeof value === 'string' ? value : null;
}

function toRole(value: string): MemberRole {
  return isMemberRole(value) ? value : 'member';
}

function toInviteState(value: string): InviteState {
  return (INVITE_STATES as readonly string[]).includes(value) ? (value as InviteState) : 'pending';
}

// Only the named fields are copied: an invite token that the server may include
// never reaches the screen.
function toMemberDto(raw: unknown): MemberDto {
  const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const createdAt = readNullableString(record, 'created_at');
  return {
    id: readString(record, 'id'),
    email: readString(record, 'email'),
    role: toRole(readString(record, 'role')),
    joined_at: readString(record, 'joined_at') || (createdAt ?? ''),
    created_at: createdAt ?? undefined,
  };
}

function toInviteDto(raw: unknown): InviteDto {
  const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    id: readString(record, 'id'),
    email: readString(record, 'email'),
    role: toRole(readString(record, 'role')),
    state: toInviteState(readString(record, 'state')),
    expires_at: readString(record, 'expires_at'),
    created_at: readString(record, 'created_at'),
    accepted_at: readNullableString(record, 'accepted_at'),
    revoked_at: readNullableString(record, 'revoked_at'),
  };
}

async function parseErrorResponse(response: Response): Promise<ApiError> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // Non-JSON response body fallback
  }

  const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
  const errors = Array.isArray(record?.['errors']) ? (record?.['errors'] as unknown[]) : [];
  const firstError =
    errors[0] && typeof errors[0] === 'object' ? (errors[0] as Record<string, unknown>) : null;

  const code =
    (typeof record?.['status'] === 'string' ? record['status'] : undefined) ??
    (typeof firstError?.['code'] === 'string' ? firstError['code'] : undefined) ??
    (typeof record?.['code'] === 'string' ? record['code'] : undefined) ??
    `HTTP_${response.status}`;

  const message =
    (typeof firstError?.['message'] === 'string' ? firstError['message'] : undefined) ??
    (typeof record?.['message'] === 'string' ? record['message'] : undefined) ??
    code;

  return new ApiError(code, message, response.status, body);
}

function pageFromEnvelope<TRaw, TDto>(
  json: ListEnvelope<TRaw>,
  convert: (raw: TRaw) => TDto,
): Page<TDto> {
  const items = Array.isArray(json.data) ? json.data.map(convert) : [];
  const rawNextCursor = json.meta?.next_cursor;
  return {
    items,
    nextCursor: rawNextCursor ? (rawNextCursor as Cursor) : null,
    hasMore: Boolean(json.meta?.has_more),
  };
}

function sliceDemoPage<T extends { id: string }>(
  items: readonly T[],
  cursor: Cursor | string | null | undefined,
  limit: number,
): Page<T> {
  const startIndex = cursor ? Math.max(0, items.findIndex((item) => item.id === cursor) + 1) : 0;
  const paged = items.slice(startIndex, startIndex + limit).map((item) => ({ ...item }));
  const hasMore = startIndex + limit < items.length;
  const lastItem = paged[paged.length - 1];
  return {
    items: paged,
    nextCursor: hasMore && lastItem ? (lastItem.id as unknown as Cursor) : null,
    hasMore,
  };
}

export interface MembersApiClientOptions {
  baseUrl?: string | undefined;
  getAccessToken?: (() => string | null | undefined | Promise<string | null | undefined>) | undefined;
  fetch?: typeof fetch | undefined;
  demo?: boolean | undefined;
}

const DEFAULT_DEMO_MEMBERS: MemberDto[] = [
  {
    id: '01JMEMB0000000000000000001',
    email: 'owner@example.com',
    role: 'owner',
    joined_at: '2026-01-10T09:00:00.000Z',
    created_at: '2026-01-10T09:00:00.000Z',
  },
  {
    id: '01JMEMB0000000000000000002',
    email: 'admin@example.com',
    role: 'admin',
    joined_at: '2026-02-03T12:30:00.000Z',
    created_at: '2026-02-03T12:30:00.000Z',
  },
  {
    id: '01JMEMB0000000000000000003',
    email: 'member@example.com',
    role: 'member',
    joined_at: '2026-03-15T15:45:00.000Z',
    created_at: '2026-03-15T15:45:00.000Z',
  },
];

const DEFAULT_DEMO_INVITES: InviteDto[] = [
  {
    id: '01JINVT0000000000000000001',
    email: 'newcomer@example.com',
    role: 'member',
    state: 'pending',
    expires_at: '2026-10-01T00:00:00.000Z',
    created_at: '2026-09-01T10:00:00.000Z',
    accepted_at: null,
    revoked_at: null,
  },
];

export class MembersApiClient {
  private readonly baseUrl: string;
  private readonly getAccessToken?: (() => string | null | undefined | Promise<string | null | undefined>) | undefined;
  private readonly fetchFn: typeof fetch;
  private readonly demo?: boolean | undefined;
  private inMemoryMembers: MemberDto[];
  private inMemoryInvites: InviteDto[];

  constructor(options: MembersApiClientOptions = {}) {
    this.baseUrl = options.baseUrl ?? '';
    this.getAccessToken = options.getAccessToken;
    this.fetchFn =
      options.fetch ??
      (typeof window !== 'undefined' && typeof window.fetch === 'function'
        ? window.fetch.bind(window)
        : typeof globalThis.fetch === 'function'
          ? globalThis.fetch.bind(globalThis)
          : () => Promise.reject(new Error('fetch unavailable')));
    this.demo = options.demo;
    this.inMemoryMembers = DEFAULT_DEMO_MEMBERS.map((m) => ({ ...m }));
    this.inMemoryInvites = DEFAULT_DEMO_INVITES.map((i) => ({ ...i }));
  }

  private isDemo(): boolean {
    return this.demo !== undefined ? this.demo : isDemoMode();
  }

  private async getHeaders(): Promise<Record<string, string>> {
    const headers: Record<string, string> = {};
    if (this.getAccessToken) {
      const token = await this.getAccessToken();
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
    }
    return headers;
  }

  private async getJson<T>(path: string, queryParams: URLSearchParams): Promise<T> {
    const qs = queryParams.toString();
    const url = `${this.baseUrl}${path}${qs ? `?${qs}` : ''}`;
    const headers = await this.getHeaders();

    const response = await this.fetchFn(url, { method: 'GET', headers });
    if (!response.ok) {
      throw await parseErrorResponse(response);
    }
    return (await response.json()) as T;
  }

  private async postJson<T>(path: string, payload: Record<string, unknown>): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const headers = await this.getHeaders();
    headers['Content-Type'] = 'application/json';

    const response = await this.fetchFn(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (response.status !== 201 && !response.ok) {
      throw await parseErrorResponse(response);
    }
    if (response.status === 204) {
      return null as T;
    }
    try {
      return (await response.json()) as T;
    } catch {
      return null as T;
    }
  }

  async listMembers(params: ListMembersParams = {}): Promise<Page<MemberDto>> {
    if (this.isDemo()) {
      let items = [...this.inMemoryMembers];
      if (params.query) {
        const q = params.query.toLowerCase();
        items = items.filter((m) => m.email.toLowerCase().includes(q));
      }
      return sliceDemoPage(items, params.cursor, params.limit ?? 25);
    }

    const queryParams = new URLSearchParams();
    if (params.limit !== undefined) {
      queryParams.set('limit', String(params.limit));
    }
    if (params.cursor !== undefined && params.cursor !== null) {
      queryParams.set('cursor', String(params.cursor));
    }
    if (params.sort !== undefined) {
      queryParams.set('sort', params.sort);
    }
    if (params.direction !== undefined) {
      queryParams.set('direction', params.direction);
    }
    if (params.query !== undefined && params.query.trim()) {
      queryParams.set('query', params.query.trim());
    }

    const json = await this.getJson<ListEnvelope<unknown>>('/members', queryParams);
    return pageFromEnvelope(json, toMemberDto);
  }

  async changeMemberRole(id: string, role: MemberRole): Promise<MemberDto> {
    if (this.isDemo()) {
      const index = this.inMemoryMembers.findIndex((m) => m.id === id);
      if (index === -1) {
        throw new ApiError('not_found', 'Member not found', 404);
      }
      const updated: MemberDto = { ...this.inMemoryMembers[index]!, role };
      this.inMemoryMembers[index] = updated;
      return { ...updated };
    }

    const json = await this.postJson<{ data?: unknown } | null>('/members/role', { id, role });
    return json?.data ? toMemberDto(json.data) : toMemberDto({ id, role });
  }

  async removeMember(id: string): Promise<void> {
    if (this.isDemo()) {
      this.inMemoryMembers = this.inMemoryMembers.filter((m) => m.id !== id);
      return;
    }

    await this.postJson<unknown>('/members/remove', { id });
  }

  async listInvites(params: ListInvitesParams = {}): Promise<Page<InviteDto>> {
    if (this.isDemo()) {
      return sliceDemoPage(this.inMemoryInvites, params.cursor, params.limit ?? 25);
    }

    const queryParams = new URLSearchParams();
    if (params.limit !== undefined) {
      queryParams.set('limit', String(params.limit));
    }
    if (params.cursor !== undefined && params.cursor !== null) {
      queryParams.set('cursor', String(params.cursor));
    }

    const json = await this.getJson<ListEnvelope<unknown>>('/invites', queryParams);
    return pageFromEnvelope(json, toInviteDto);
  }

  async createInvite(email: string, role: MemberRole): Promise<InviteDto> {
    if (this.isDemo()) {
      const now = new Date();
      const created: InviteDto = {
        id: `01JINVT${now.getTime()}`,
        email,
        role,
        state: 'pending',
        expires_at: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString(),
        created_at: now.toISOString(),
        accepted_at: null,
        revoked_at: null,
      };
      this.inMemoryInvites.unshift(created);
      return { ...created };
    }

    const json = await this.postJson<{ data?: unknown } | null>('/invites', { email, role });
    return toInviteDto(json?.data ?? { email, role });
  }

  async revokeInvite(id: string): Promise<InviteDto> {
    if (this.isDemo()) {
      const index = this.inMemoryInvites.findIndex((i) => i.id === id);
      if (index === -1) {
        throw new ApiError('not_found', 'Invite not found', 404);
      }
      const revoked: InviteDto = {
        ...this.inMemoryInvites[index]!,
        state: 'revoked',
        revoked_at: new Date().toISOString(),
      };
      this.inMemoryInvites[index] = revoked;
      return { ...revoked };
    }

    const json = await this.postJson<{ data?: unknown } | null>('/invites/revoke', { id });
    return toInviteDto(json?.data ?? { id, state: 'revoked' });
  }
}
