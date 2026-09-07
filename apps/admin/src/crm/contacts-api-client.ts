import type { Page, Cursor } from '@krona/contracts';
import type { FieldHistoryEntry, Ulid, UtcInstant } from '@krona/core';
import type { TimelineEntry } from '@krona/ui';
import { isDemoMode } from '../demo/index.js';

export const ALLOWED_CONTACT_SORT_FIELDS = [
  'id',
  'company_id',
  'first_name',
  'last_name',
  'email',
  'phone',
  'created_at',
  'updated_at',
] as const;

export type AllowedContactSortField = (typeof ALLOWED_CONTACT_SORT_FIELDS)[number];

export function isAllowedSortField(field: string): field is AllowedContactSortField {
  return (ALLOWED_CONTACT_SORT_FIELDS as readonly string[]).includes(field);
}

export interface ContactDto {
  id: string;
  name: string;
  first_name?: string | undefined;
  last_name?: string | undefined;
  email: string;
  phone?: string | null | undefined;
  company_id?: string | null | undefined;
  custom_fields?: Record<string, unknown> | undefined;
  created_at: string;
  updated_at?: string | undefined;
}

export interface RawApiContact {
  id: string;
  company_id?: string | null | undefined;
  first_name?: string | undefined;
  last_name?: string | undefined;
  name?: string | undefined;
  email?: string | null | undefined;
  phone?: string | null | undefined;
  custom_fields?: Record<string, unknown> | undefined;
  created_at: string;
  updated_at?: string | undefined;
}

export interface ListContactsParams {
  limit?: number | undefined;
  sort?: string | undefined;
  direction?: ('asc' | 'desc') | undefined;
  query?: string | undefined;
  cursor?: Cursor | string | null | undefined;
  filter_field?: string | undefined;
  filter_op?: string | undefined;
  filter_value?: string | undefined;
}

export interface ContactWriteInput {
  first_name?: string | undefined;
  last_name?: string | undefined;
  name?: string | undefined;
  email?: string | null | undefined;
  phone?: string | null | undefined;
  company_id?: string | null | undefined;
  custom_fields?: Record<string, unknown> | undefined;
}

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details?: unknown | undefined;

  constructor(code: string, message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
  }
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
  const details =
    firstError?.['details'] && typeof firstError['details'] === 'object'
      ? (firstError['details'] as Record<string, unknown>)
      : null;

  const machineCode =
    (typeof details?.['reason'] === 'string' ? details['reason'] : undefined) ??
    (typeof firstError?.['code'] === 'string' ? firstError['code'] : undefined) ??
    (typeof record?.['code'] === 'string' ? record['code'] : undefined) ??
    (typeof record?.['status'] === 'string' ? record['status'] : undefined) ??
    (response.status === 422 ? 'field_not_allowed' : `HTTP_${response.status}`);

  const message =
    (typeof firstError?.['message'] === 'string' ? firstError['message'] : undefined) ??
    (typeof record?.['message'] === 'string' ? record['message'] : undefined) ??
    machineCode;

  return new ApiError(machineCode, message, response.status, body);
}

function toContactDto(raw: RawApiContact): ContactDto {
  const firstName = raw.first_name ?? '';
  const lastName = raw.last_name ?? '';
  const fullName = [firstName, lastName].filter(Boolean).join(' ').trim();
  const name = fullName || raw.name || raw.email || raw.id;

  return {
    id: raw.id,
    name,
    first_name: raw.first_name ?? (raw.name ? raw.name.split(' ')[0] ?? '' : ''),
    last_name: raw.last_name ?? (raw.name ? raw.name.split(' ').slice(1).join(' ') : ''),
    email: raw.email ?? '',
    phone: raw.phone ?? null,
    company_id: raw.company_id ?? null,
    custom_fields: raw.custom_fields ?? {},
    created_at: raw.created_at,
    updated_at: raw.updated_at ?? raw.created_at,
  };
}

function toApiPayload(input: ContactWriteInput): Record<string, unknown> {
  let firstName = input.first_name;
  let lastName = input.last_name;

  if ((!firstName || !lastName) && input.name) {
    const parts = input.name.trim().split(/\s+/);
    firstName = firstName || parts[0] || '';
    lastName = lastName || parts.slice(1).join(' ') || parts[0] || '';
  }

  const payload: Record<string, unknown> = {
    first_name: firstName ?? '',
    last_name: lastName ?? '',
  };

  if (input.email !== undefined) payload['email'] = input.email;
  if (input.phone !== undefined) payload['phone'] = input.phone;
  if (input.company_id !== undefined) payload['company_id'] = input.company_id;
  if (input.custom_fields !== undefined) payload['custom_fields'] = input.custom_fields;

  return payload;
}

export const mockContactHistory: TimelineEntry[] = [
  {
    field: 'email',
    actorId: '01JACTOR00000000000000001' as Ulid,
    occurredAt: new Date('2026-03-01T12:00:00.000Z') as UtcInstant,
    eventId: '01JEVENT00000000000000001' as Ulid,
    from: { kind: 'value', value: 'old.email@example.com' },
    to: { kind: 'value', value: 'alice@example.com' },
    collapsedCount: 1,
    actorName: 'Admin User',
  },
  {
    field: 'phone',
    actorId: '01JACTOR00000000000000001' as Ulid,
    occurredAt: new Date('2026-02-15T10:00:00.000Z') as UtcInstant,
    eventId: '01JEVENT00000000000000002' as Ulid,
    from: { kind: 'absent' },
    to: { kind: 'value', value: '+7 999 111-22-33' },
    collapsedCount: 1,
  },
];

export interface ContactsApiClientOptions {
  baseUrl?: string | undefined;
  getAccessToken?: (() => string | null | undefined | Promise<string | null | undefined>) | undefined;
  fetch?: typeof fetch | undefined;
  mockHistory?: Record<string, TimelineEntry[]> | TimelineEntry[] | undefined;
  demo?: boolean | undefined;
}

const DEFAULT_DEMO_CONTACTS: ContactDto[] = [
  {
    id: 'C1',
    name: 'John Doe',
    first_name: 'John',
    last_name: 'Doe',
    email: 'john@example.com',
    phone: '+7 999 111-22-33',
    company_id: '01JCOMP0000000000000000001',
    custom_fields: {},
    created_at: '2023-01-01T00:00:00.000Z',
    updated_at: '2023-01-01T00:00:00.000Z',
  },
  {
    id: '01JCONT0000000000000000001',
    name: 'Иван Иванов',
    first_name: 'Иван',
    last_name: 'Иванов',
    email: 'ivanov@example.com',
    phone: '+7 999 111-22-33',
    company_id: '01JCOMP0000000000000000001',
    custom_fields: {},
    created_at: '2026-01-20T10:00:00.000Z',
    updated_at: '2026-01-20T10:00:00.000Z',
  },
  {
    id: '01JCONT0000000000000000002',
    name: 'Анна Смирнова',
    first_name: 'Анна',
    last_name: 'Смирнова',
    email: 'smirnova@example.com',
    phone: '+7 999 222-33-44',
    company_id: '01JCOMP0000000000000000002',
    custom_fields: {},
    created_at: '2026-02-05T14:30:00.000Z',
    updated_at: '2026-02-05T14:30:00.000Z',
  },
];

export class ContactsApiClient {
  private readonly baseUrl: string;
  private readonly getAccessToken?: (() => string | null | undefined | Promise<string | null | undefined>) | undefined;
  private readonly fetchFn: typeof fetch;
  public mockHistory?: Record<string, TimelineEntry[]> | TimelineEntry[] | undefined;
  private readonly demo?: boolean | undefined;
  private inMemoryContacts: ContactDto[];

  constructor(options: ContactsApiClientOptions = {}) {
    this.baseUrl = options.baseUrl ?? '';
    this.getAccessToken = options.getAccessToken;
    this.fetchFn =
      options.fetch ??
      (typeof window !== 'undefined' && typeof window.fetch === 'function'
        ? window.fetch.bind(window)
        : typeof globalThis.fetch === 'function'
          ? globalThis.fetch.bind(globalThis)
          : () => Promise.reject(new Error('fetch unavailable')));
    this.mockHistory = options.mockHistory;
    this.demo = options.demo;
    this.inMemoryContacts = DEFAULT_DEMO_CONTACTS.map((c) => ({ ...c }));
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

  async listContacts(params: ListContactsParams = {}): Promise<Page<ContactDto>> {
    if (this.isDemo()) {
      let items = [...this.inMemoryContacts];
      if (params.query) {
        const q = params.query.toLowerCase();
        items = items.filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            c.email.toLowerCase().includes(q) ||
            (c.phone && c.phone.includes(q)),
        );
      }
      if (params.sort) {
        const sortField = params.sort as keyof ContactDto;
        const isDesc = params.direction === 'desc';
        items.sort((a, b) => {
          const valA = String(a[sortField] ?? '');
          const valB = String(b[sortField] ?? '');
          const cmp = valA.localeCompare(valB, undefined, { numeric: true });
          return isDesc ? -cmp : cmp;
        });
      }
      const limit = params.limit ?? 25;
      const startIndex = params.cursor
        ? Math.max(0, items.findIndex((c) => c.id === params.cursor) + 1)
        : 0;
      const paged = items.slice(startIndex, startIndex + limit);
      const hasMore = startIndex + limit < items.length;
      const lastItem = paged[paged.length - 1];
      const nextCursor = hasMore && lastItem ? (lastItem.id as unknown as Cursor) : null;

      return {
        items: paged,
        nextCursor,
        hasMore,
      };
    }

    const queryParams = new URLSearchParams();

    if (params.limit !== undefined) {
      queryParams.set('limit', String(params.limit));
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
    if (params.cursor !== undefined && params.cursor !== null) {
      queryParams.set('cursor', String(params.cursor));
    }
    if (params.filter_field !== undefined) {
      queryParams.set('filter_field', params.filter_field);
    }
    if (params.filter_op !== undefined) {
      queryParams.set('filter_op', params.filter_op);
    }
    if (params.filter_value !== undefined) {
      queryParams.set('filter_value', params.filter_value);
    }

    const qs = queryParams.toString();
    const url = `${this.baseUrl}/contacts${qs ? `?${qs}` : ''}`;
    const headers = await this.getHeaders();

    const response = await this.fetchFn(url, {
      method: 'GET',
      headers,
    });

    if (!response.ok) {
      throw await parseErrorResponse(response);
    }

    const json = (await response.json()) as {
      data: RawApiContact[];
      meta?: {
        request_id?: string;
        next_cursor?: string | null;
        has_more?: boolean;
      };
    };

    const items = Array.isArray(json.data) ? json.data.map(toContactDto) : [];
    const rawNextCursor = json.meta?.next_cursor;
    const nextCursor = (rawNextCursor ? (rawNextCursor as Cursor) : null);

    return {
      items,
      nextCursor,
      hasMore: Boolean(json.meta?.has_more),
    };
  }

  async getContact(id: string): Promise<ContactDto | null> {
    if (this.isDemo()) {
      const found = this.inMemoryContacts.find((c) => c.id === id);
      return found ? { ...found } : null;
    }

    const url = `${this.baseUrl}/contacts/${encodeURIComponent(id)}`;
    const headers = await this.getHeaders();

    const response = await this.fetchFn(url, {
      method: 'GET',
      headers,
    });

    if (response.status === 404) {
      return null;
    }

    if (!response.ok) {
      throw await parseErrorResponse(response);
    }

    const json = (await response.json()) as { data: RawApiContact };
    return toContactDto(json.data);
  }

  async createContact(data: ContactWriteInput): Promise<ContactDto> {
    if (this.isDemo()) {
      const newContact = toContactDto({
        id: `01JCONT${Date.now()}`,
        ...data,
        created_at: new Date().toISOString(),
      });
      this.inMemoryContacts.unshift(newContact);
      return newContact;
    }

    const url = `${this.baseUrl}/contacts`;
    const headers = await this.getHeaders();
    headers['Content-Type'] = 'application/json';

    const response = await this.fetchFn(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(toApiPayload(data)),
    });

    if (response.status !== 201 && !response.ok) {
      throw await parseErrorResponse(response);
    }

    const json = (await response.json()) as { data: RawApiContact };
    return toContactDto(json.data);
  }

  async updateContact(id: string, data: ContactWriteInput): Promise<ContactDto> {
    if (this.isDemo()) {
      const index = this.inMemoryContacts.findIndex((c) => c.id === id);
      if (index === -1) {
        throw new ApiError('not_found', 'Contact not found', 404);
      }
      const existing = this.inMemoryContacts[index]!;
      const updated = toContactDto({
        ...existing,
        ...data,
        name: data.name ?? existing.name,
        email: data.email !== undefined ? (data.email ?? '') : existing.email,
        updated_at: new Date().toISOString(),
      });
      this.inMemoryContacts[index] = updated;
      return updated;
    }

    const url = `${this.baseUrl}/contacts/${encodeURIComponent(id)}`;
    const headers = await this.getHeaders();
    headers['Content-Type'] = 'application/json';

    const response = await this.fetchFn(url, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(toApiPayload(data)),
    });

    if (!response.ok) {
      throw await parseErrorResponse(response);
    }

    const json = (await response.json()) as { data: RawApiContact };
    return toContactDto(json.data);
  }

  async deleteContact(id: string): Promise<void> {
    if (this.isDemo()) {
      this.inMemoryContacts = this.inMemoryContacts.filter((c) => c.id !== id);
      return Promise.resolve();
    }

    const url = `${this.baseUrl}/contacts/${encodeURIComponent(id)}`;
    const headers = await this.getHeaders();

    const response = await this.fetchFn(url, {
      method: 'DELETE',
      headers,
    });

    if (response.status === 204) {
      return;
    }

    throw await parseErrorResponse(response);
  }

  private mockGetContactHistory(
    id: string,
    params: { cursor?: string | Cursor | null; limit?: number } = {},
  ): Page<TimelineEntry> {
    let allEntries: TimelineEntry[] = [];
    if (this.mockHistory) {
      if (Array.isArray(this.mockHistory)) {
        allEntries = this.mockHistory;
      } else if (typeof this.mockHistory === 'object' && this.mockHistory[id]) {
        allEntries = this.mockHistory[id] ?? [];
      }
    } else {
      allEntries = mockContactHistory;
    }

    const limit = params.limit ?? 20;
    let startIndex = 0;
    if (params.cursor) {
      const cursorStr = String(params.cursor);
      const cursorIndex = allEntries.findIndex(
        (e) =>
          e.eventId === cursorStr ||
          String(
            e.occurredAt instanceof Date
              ? e.occurredAt.getTime()
              : new Date(e.occurredAt as unknown as string).getTime(),
          ) === cursorStr,
      );
      if (cursorIndex >= 0) {
        startIndex = cursorIndex + 1;
      } else {
        const parsed = parseInt(cursorStr, 10);
        if (!isNaN(parsed) && parsed >= 0) {
          startIndex = parsed;
        }
      }
    }

    const slice = allEntries.slice(startIndex, startIndex + limit);
    const hasMore = startIndex + limit < allEntries.length;
    const nextCursor = hasMore
      ? ((slice[slice.length - 1]?.eventId ?? String(startIndex + limit)) as Cursor)
      : null;

    return {
      items: slice.map((item) => ({
        ...item,
        occurredAt:
          item.occurredAt instanceof Date
            ? item.occurredAt
            : (new Date(item.occurredAt as unknown as string) as UtcInstant),
      })),
      nextCursor,
      hasMore,
    };
  }

  async getContactHistory(
    id: string,
    params: { cursor?: string | Cursor | null; limit?: number } = {},
  ): Promise<Page<TimelineEntry>> {
    if (this.isDemo()) {
      return this.mockGetContactHistory(id, params);
    }

    const queryParams = new URLSearchParams();
    if (params.limit !== undefined) {
      queryParams.set('limit', String(params.limit));
    }
    if (params.cursor !== undefined && params.cursor !== null) {
      queryParams.set('cursor', String(params.cursor));
    }

    const qs = queryParams.toString();
    const url = `${this.baseUrl}/contacts/${encodeURIComponent(id)}/history${qs ? `?${qs}` : ''}`;

    try {
      const headers = await this.getHeaders();
      const response = await this.fetchFn(url, {
        method: 'GET',
        headers,
      });

      if (response.status === 404 || response.status === 503 || !this.baseUrl) {
        return this.mockGetContactHistory(id, params);
      }

      if (!response.ok) {
        throw await parseErrorResponse(response);
      }

      const json = (await response.json()) as {
        data: (FieldHistoryEntry & { actorName?: string; fieldLabel?: string })[];
        meta?: {
          request_id?: string;
          next_cursor?: string | null;
          has_more?: boolean;
        };
      };

      const rawItems = Array.isArray(json.data) ? json.data : [];
      const items: TimelineEntry[] = rawItems.map((entry) => ({
        ...entry,
        occurredAt:
          entry.occurredAt instanceof Date
            ? (entry.occurredAt as UtcInstant)
            : (new Date(entry.occurredAt as unknown as string) as UtcInstant),
      }));

      const rawNextCursor = json.meta?.next_cursor;
      const nextCursor = rawNextCursor ? (rawNextCursor as Cursor) : null;

      return {
        items,
        nextCursor,
        hasMore: Boolean(json.meta?.has_more),
      };
    } catch (err) {
      if (err instanceof ApiError) throw err;
      if (!this.baseUrl) {
        return this.mockGetContactHistory(id, params);
      }
      throw err;
    }
  }
}

