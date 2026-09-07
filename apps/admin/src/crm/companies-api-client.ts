import type { Page, Cursor } from '@krona/contracts';
import type { FieldHistoryEntry, Ulid, UtcInstant } from '@krona/core';
import type { TimelineEntry } from '@krona/ui';
import { ApiError, type ContactDto } from './contacts-api-client.js';
import { isDemoMode } from '../demo/index.js';

export { ApiError };

export const ALLOWED_COMPANY_SORT_FIELDS = [
  'id',
  'name',
  'tax_number',
  'created_at',
  'updated_at',
] as const;

export type AllowedCompanySortField = (typeof ALLOWED_COMPANY_SORT_FIELDS)[number];

export function isAllowedCompanySortField(field: string): field is AllowedCompanySortField {
  return (ALLOWED_COMPANY_SORT_FIELDS as readonly string[]).includes(field);
}

export interface CompanyDto {
  id: string;
  name: string;
  tax_number: string | null;
  custom_fields?: Record<string, unknown> | undefined;
  created_at: string;
  updated_at?: string | undefined;
}

export interface RawApiCompany {
  id: string;
  name: string;
  tax_number?: string | null | undefined;
  custom_fields?: Record<string, unknown> | undefined;
  created_at: string;
  updated_at?: string | undefined;
}

export interface CompanyWrite {
  name: string;
  tax_number?: string | null | undefined;
  custom_fields?: Record<string, unknown> | undefined;
}

export interface ListCompaniesParams {
  limit?: number | undefined;
  sort?: string | undefined;
  direction?: ('asc' | 'desc') | undefined;
  dir?: ('asc' | 'desc') | undefined;
  query?: string | undefined;
  q?: string | undefined;
  cursor?: Cursor | string | null | undefined;
  filter_field?: string | undefined;
  filter_op?: string | undefined;
  filter_value?: string | undefined;
}

export class CompanyHasContactsError extends ApiError {
  constructor(message = 'Company has linked contacts and cannot be deleted', details?: unknown) {
    super('contacts_linked', message, 409, details ?? { entity: 'company', reason: 'contacts_linked' });
    this.name = 'CompanyHasContactsError';
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

async function parseErrorResponse(response: Response): Promise<ApiError> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // Non-JSON fallback
  }

  const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
  const errors = Array.isArray(record?.['errors']) ? (record?.['errors'] as unknown[]) : [];
  const firstError =
    errors[0] && typeof errors[0] === 'object' ? (errors[0] as Record<string, unknown>) : null;
  const details =
    firstError?.['details'] && typeof firstError['details'] === 'object'
      ? (firstError['details'] as Record<string, unknown>)
      : null;

  const reason = typeof details?.['reason'] === 'string' ? details['reason'] : undefined;
  const machineCode =
    reason ??
    (typeof firstError?.['code'] === 'string' ? firstError['code'] : undefined) ??
    (typeof record?.['code'] === 'string' ? record['code'] : undefined) ??
    (typeof record?.['status'] === 'string' ? record['status'] : undefined) ??
    (response.status === 409 ? 'conflict' : response.status === 422 ? 'validation_error' : `HTTP_${response.status}`);

  const message =
    (typeof firstError?.['message'] === 'string' ? firstError['message'] : undefined) ??
    (typeof record?.['message'] === 'string' ? record['message'] : undefined) ??
    machineCode;

  if (response.status === 409 && (reason === 'contacts_linked' || machineCode === 'contacts_linked')) {
    return new CompanyHasContactsError(message, details ?? body);
  }

  return new ApiError(machineCode, message, response.status, body);
}

function toCompanyDto(raw: RawApiCompany): CompanyDto {
  return {
    id: raw.id,
    name: raw.name,
    tax_number: raw.tax_number ?? null,
    custom_fields: raw.custom_fields ?? {},
    created_at: raw.created_at,
    updated_at: raw.updated_at ?? raw.created_at,
  };
}

export const mockCompanyHistory: TimelineEntry[] = [
  {
    field: 'name',
    actorId: '01JACTOR00000000000000001' as Ulid,
    occurredAt: new Date('2026-02-20T11:00:00.000Z') as UtcInstant,
    eventId: '01JEVENTCOMP00000000000001' as Ulid,
    from: { kind: 'value', value: 'Old Company Name' },
    to: { kind: 'value', value: 'New Company Name' },
    collapsedCount: 1,
    actorName: 'Admin User',
  },
  {
    field: 'tax_number',
    actorId: '01JACTOR00000000000000001' as Ulid,
    occurredAt: new Date('2026-01-15T09:30:00.000Z') as UtcInstant,
    eventId: '01JEVENTCOMP00000000000002' as Ulid,
    from: { kind: 'absent' },
    to: { kind: 'value', value: '7701234567' },
    collapsedCount: 1,
  },
];

export interface CompaniesApiClientOptions {
  baseUrl?: string | undefined;
  getAccessToken?: (() => string | null | undefined | Promise<string | null | undefined>) | undefined;
  fetch?: typeof fetch | undefined;
  mockHistory?: Record<string, TimelineEntry[]> | TimelineEntry[] | undefined;
  demo?: boolean | undefined;
}

export class CompaniesApiClient {
  private readonly baseUrl: string;
  private readonly getAccessToken?: (() => string | null | undefined | Promise<string | null | undefined>) | undefined;
  private readonly fetchFn: typeof fetch;
  public mockHistory?: Record<string, TimelineEntry[]> | TimelineEntry[] | undefined;
  private readonly demo?: boolean | undefined;

  // In-memory mock storage fallback
  private mockCompanies: CompanyDto[] = [
    {
      id: '01JCOMPANY00000000000000001',
      name: 'ООО Ромашка',
      tax_number: '7701234567',
      custom_fields: { tier: 'Enterprise', segment: 'B2B' },
      created_at: '2026-01-10T10:00:00.000Z',
      updated_at: '2026-01-10T10:00:00.000Z',
    },
    {
      id: '01JCOMPANY00000000000000002',
      name: 'АО Северсталь-Трейд',
      tax_number: '7809876543',
      custom_fields: { industry: 'Metallurgy' },
      created_at: '2026-02-15T14:30:00.000Z',
      updated_at: '2026-02-15T14:30:00.000Z',
    },
    {
      id: '01JCOMPANY00000000000000003',
      name: 'ИП Иванов И.И.',
      tax_number: '771234567890',
      custom_fields: {},
      created_at: '2026-03-01T08:00:00.000Z',
      updated_at: '2026-03-01T08:00:00.000Z',
    },
  ];

  private mockContacts: ContactDto[] = [
    {
      id: '01JCONTACT00000000000000001',
      name: 'Иван Иванов',
      first_name: 'Иван',
      last_name: 'Иванов',
      email: 'ivanov@romashka.ru',
      phone: '+7 999 111-22-33',
      company_id: '01JCOMPANY00000000000000001',
      created_at: '2026-01-15T10:00:00.000Z',
      updated_at: '2026-01-15T10:00:00.000Z',
    },
    {
      id: '01JCONTACT00000000000000002',
      name: 'Петр Петров',
      first_name: 'Петр',
      last_name: 'Петров',
      email: 'petrov@romashka.ru',
      phone: '+7 999 222-33-44',
      company_id: '01JCOMPANY00000000000000001',
      created_at: '2026-01-20T11:00:00.000Z',
      updated_at: '2026-01-20T11:00:00.000Z',
    },
    {
      id: '01JCONTACT00000000000000003',
      name: 'Светлана Сидорова',
      first_name: 'Светлана',
      last_name: 'Сидорова',
      email: 'sidorova@severstal.ru',
      phone: '+7 999 333-44-55',
      company_id: '01JCOMPANY00000000000000002',
      created_at: '2026-02-18T16:00:00.000Z',
      updated_at: '2026-02-18T16:00:00.000Z',
    },
    {
      id: '01JCONTACT00000000000000004',
      name: 'Алексей Смирнов',
      first_name: 'Алексей',
      last_name: 'Смирнов',
      email: 'smirnov@freelance.ru',
      phone: '+7 999 444-55-66',
      company_id: null,
      created_at: '2026-03-05T09:00:00.000Z',
      updated_at: '2026-03-05T09:00:00.000Z',
    },
  ];

  constructor(options: CompaniesApiClientOptions = {}) {
    this.baseUrl = options.baseUrl ?? '';
    this.mockHistory = options.mockHistory;
    this.demo = options.demo;
    this.fetchFn =
      options.fetch ??
      (typeof window !== 'undefined' && typeof window.fetch === 'function'
        ? window.fetch.bind(window)
        : typeof globalThis.fetch === 'function'
          ? globalThis.fetch.bind(globalThis)
          : () => Promise.reject(new Error('fetch unavailable')));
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

  async listCompanies(params: ListCompaniesParams = {}): Promise<Page<CompanyDto>> {
    if (this.isDemo()) {
      return this.mockListCompanies(params);
    }

    const queryParams = new URLSearchParams();

    const limit = params.limit ?? 25;
    queryParams.set('limit', String(limit));

    const sortField = params.sort ?? 'id';
    queryParams.set('sort', sortField);

    const direction = params.direction ?? params.dir ?? 'asc';
    queryParams.set('direction', direction);

    const query = (params.query ?? params.q)?.trim();
    if (query) {
      queryParams.set('query', query);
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
    const url = `${this.baseUrl}/companies${qs ? `?${qs}` : ''}`;

    try {
      const headers = await this.getHeaders();
      const response = await this.fetchFn(url, { method: 'GET', headers });

      if (response.ok) {
        const json = (await response.json()) as {
          data: RawApiCompany[];
          meta?: {
            request_id?: string;
            next_cursor?: string | null;
            has_more?: boolean;
          };
        };

        const items = Array.isArray(json.data) ? json.data.map(toCompanyDto) : [];
        const rawNextCursor = json.meta?.next_cursor;
        const nextCursor = (rawNextCursor ? (rawNextCursor as Cursor) : null);

        return {
          items,
          nextCursor,
          hasMore: Boolean(json.meta?.has_more),
        };
      }

      if (response.status === 404 || response.status === 503 || !this.baseUrl) {
        return this.mockListCompanies(params);
      }

      throw await parseErrorResponse(response);
    } catch (err) {
      if (err instanceof ApiError) throw err;
      return this.mockListCompanies(params);
    }
  }

  async getCompany(id: string): Promise<CompanyDto | null> {
    if (this.isDemo()) {
      const mock = this.mockCompanies.find((c) => c.id === id);
      return mock ? { ...mock } : null;
    }

    const url = `${this.baseUrl}/companies/${encodeURIComponent(id)}`;

    try {
      const headers = await this.getHeaders();
      const response = await this.fetchFn(url, { method: 'GET', headers });

      if (response.status === 404) {
        const mock = this.mockCompanies.find((c) => c.id === id);
        return mock ?? null;
      }

      if (response.ok) {
        const json = (await response.json()) as { data: RawApiCompany };
        return toCompanyDto(json.data);
      }

      if (!this.baseUrl || response.status === 503) {
        return this.mockCompanies.find((c) => c.id === id) ?? null;
      }

      throw await parseErrorResponse(response);
    } catch (err) {
      if (err instanceof ApiError) throw err;
      return this.mockCompanies.find((c) => c.id === id) ?? null;
    }
  }

  async createCompany(data: CompanyWrite): Promise<CompanyDto> {
    if (this.isDemo()) {
      return this.mockCreateCompany(data);
    }

    const url = `${this.baseUrl}/companies`;

    try {
      const headers = await this.getHeaders();
      headers['Content-Type'] = 'application/json';

      const response = await this.fetchFn(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(data),
      });

      if (response.status === 201 || response.ok) {
        const json = (await response.json()) as { data: RawApiCompany };
        return toCompanyDto(json.data);
      }

      if (!this.baseUrl || response.status === 404 || response.status === 503) {
        return this.mockCreateCompany(data);
      }

      throw await parseErrorResponse(response);
    } catch (err) {
      if (err instanceof ApiError) throw err;
      return this.mockCreateCompany(data);
    }
  }

  async updateCompany(id: string, data: CompanyWrite): Promise<CompanyDto> {
    if (this.isDemo()) {
      return this.mockUpdateCompany(id, data);
    }

    const url = `${this.baseUrl}/companies/${encodeURIComponent(id)}`;

    try {
      const headers = await this.getHeaders();
      headers['Content-Type'] = 'application/json';

      const response = await this.fetchFn(url, {
        method: 'PATCH',
        headers,
        body: JSON.stringify(data),
      });

      if (response.ok) {
        const json = (await response.json()) as { data: RawApiCompany };
        return toCompanyDto(json.data);
      }

      if (!this.baseUrl || response.status === 404 || response.status === 503) {
        return this.mockUpdateCompany(id, data);
      }

      throw await parseErrorResponse(response);
    } catch (err) {
      if (err instanceof ApiError) throw err;
      return this.mockUpdateCompany(id, data);
    }
  }

  async deleteCompany(id: string): Promise<void> {
    if (this.isDemo()) {
      this.mockDeleteCompany(id);
      return;
    }

    const url = `${this.baseUrl}/companies/${encodeURIComponent(id)}`;

    try {
      const headers = await this.getHeaders();
      const response = await this.fetchFn(url, {
        method: 'DELETE',
        headers,
      });

      if (response.status === 204) {
        this.mockCompanies = this.mockCompanies.filter((c) => c.id !== id);
        return;
      }

      if (response.status === 409) {
        const err = await parseErrorResponse(response);
        throw err;
      }

      if (!this.baseUrl || response.status === 404 || response.status === 503) {
        this.mockDeleteCompany(id);
        return;
      }

      throw await parseErrorResponse(response);
    } catch (err) {
      if (err instanceof ApiError) throw err;
      this.mockDeleteCompany(id);
    }
  }

  async listCompanyContacts(
    companyId: string,
    params: ListCompaniesParams = {},
  ): Promise<Page<ContactDto>> {
    if (this.isDemo()) {
      return this.mockListCompanyContacts(companyId, params);
    }

    const queryParams = new URLSearchParams();
    if (params.limit) queryParams.set('limit', String(params.limit));
    if (params.cursor) queryParams.set('cursor', String(params.cursor));

    const qs = queryParams.toString();
    const url = `${this.baseUrl}/companies/${encodeURIComponent(companyId)}/contacts${qs ? `?${qs}` : ''}`;

    try {
      const headers = await this.getHeaders();
      const response = await this.fetchFn(url, { method: 'GET', headers });

      if (response.ok) {
        const json = (await response.json()) as {
          data: ContactDto[];
          meta?: {
            request_id?: string;
            next_cursor?: string | null;
            has_more?: boolean;
          };
        };

        const rawCursor = json.meta?.next_cursor;
        return {
          items: Array.isArray(json.data) ? json.data : [],
          nextCursor: rawCursor ? (rawCursor as Cursor) : null,
          hasMore: Boolean(json.meta?.has_more),
        };
      }

      return this.mockListCompanyContacts(companyId, params);
    } catch {
      return this.mockListCompanyContacts(companyId, params);
    }
  }

  async linkContact(companyId: string, contactId: string): Promise<ContactDto> {
    if (this.isDemo()) {
      return this.mockLinkContact(companyId, contactId);
    }

    const url = `${this.baseUrl}/contacts/${encodeURIComponent(contactId)}`;

    try {
      const headers = await this.getHeaders();
      headers['Content-Type'] = 'application/json';

      const response = await this.fetchFn(url, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ company_id: companyId }),
      });

      if (response.ok) {
        const json = (await response.json()) as { data: ContactDto };
        return json.data;
      }

      return this.mockLinkContact(companyId, contactId);
    } catch {
      return this.mockLinkContact(companyId, contactId);
    }
  }

  async unlinkContact(contactId: string): Promise<ContactDto> {
    if (this.isDemo()) {
      return this.mockUnlinkContact(contactId);
    }

    const url = `${this.baseUrl}/contacts/${encodeURIComponent(contactId)}`;

    try {
      const headers = await this.getHeaders();
      headers['Content-Type'] = 'application/json';

      const response = await this.fetchFn(url, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ company_id: null }),
      });

      if (response.ok) {
        const json = (await response.json()) as { data: ContactDto };
        return json.data;
      }

      return this.mockUnlinkContact(contactId);
    } catch {
      return this.mockUnlinkContact(contactId);
    }
  }

  // =========================================================================
  // Mock implementations for resilient local development / testing fallback
  // =========================================================================

  private mockListCompanies(params: ListCompaniesParams): Page<CompanyDto> {
    let filtered = [...this.mockCompanies];
    const query = (params.query ?? params.q)?.trim().toLowerCase();

    if (query) {
      filtered = filtered.filter(
        (c) =>
          c.name.toLowerCase().includes(query) ||
          (c.tax_number && c.tax_number.toLowerCase().includes(query)),
      );
    }

    const sortField = (params.sort ?? 'created_at') as keyof CompanyDto;
    const isDesc = (params.direction ?? params.dir) === 'desc';

    filtered.sort((a, b) => {
      const valA = String(a[sortField] ?? '');
      const valB = String(b[sortField] ?? '');
      const comp = valA.localeCompare(valB, undefined, { numeric: true });
      return isDesc ? -comp : comp;
    });

    const limit = params.limit ?? 25;
    const startIndex = params.cursor ? Math.max(0, filtered.findIndex((c) => c.id === params.cursor) + 1) : 0;
    const paged = filtered.slice(startIndex, startIndex + limit);
    const hasMore = startIndex + limit < filtered.length;
    const lastItem = paged[paged.length - 1];
    const nextCursor = hasMore && lastItem ? (lastItem.id as unknown as Cursor) : null;

    return {
      items: paged,
      nextCursor,
      hasMore,
    };
  }

  private mockCreateCompany(data: CompanyWrite): CompanyDto {
    const id = `01JCOMPANY${String(Date.now()).slice(-17).padStart(17, '0')}`;
    const now = new Date().toISOString();
    const created: CompanyDto = {
      id,
      name: data.name,
      tax_number: data.tax_number ?? null,
      custom_fields: data.custom_fields ?? {},
      created_at: now,
      updated_at: now,
    };
    this.mockCompanies.unshift(created);
    return created;
  }

  private mockUpdateCompany(id: string, data: CompanyWrite): CompanyDto {
    const idx = this.mockCompanies.findIndex((c) => c.id === id);
    if (idx === -1) {
      throw new ApiError('not_found', 'Company not found', 404);
    }
    const existing = this.mockCompanies[idx]!;
    const updated: CompanyDto = {
      ...existing,
      name: data.name,
      tax_number: data.tax_number !== undefined ? data.tax_number : existing.tax_number,
      custom_fields: data.custom_fields !== undefined ? data.custom_fields : existing.custom_fields,
      updated_at: new Date().toISOString(),
    };
    this.mockCompanies[idx] = updated;
    return updated;
  }

  private mockDeleteCompany(id: string): void {
    const hasContacts = this.mockContacts.some((c) => c.company_id === id);
    if (hasContacts) {
      throw new CompanyHasContactsError();
    }
    const idx = this.mockCompanies.findIndex((c) => c.id === id);
    if (idx !== -1) {
      this.mockCompanies.splice(idx, 1);
    }
  }

  private mockListCompanyContacts(
    companyId: string,
    params: ListCompaniesParams = {},
  ): Page<ContactDto> {
    const matched = this.mockContacts.filter((c) => c.company_id === companyId);
    const limit = params.limit ?? 10;
    const startIndex = params.cursor ? Math.max(0, matched.findIndex((c) => c.id === params.cursor) + 1) : 0;
    const paged = matched.slice(startIndex, startIndex + limit);
    const hasMore = startIndex + limit < matched.length;
    const lastItem = paged[paged.length - 1];
    const nextCursor = hasMore && lastItem ? (lastItem.id as unknown as Cursor) : null;

    return {
      items: paged,
      nextCursor,
      hasMore,
    };
  }

  private mockLinkContact(companyId: string, contactId: string): ContactDto {
    const contact = this.mockContacts.find((c) => c.id === contactId);
    if (!contact) {
      const created: ContactDto = {
        id: contactId,
        name: 'Contact',
        email: `${contactId}@example.com`,
        company_id: companyId,
        created_at: new Date().toISOString(),
      };
      this.mockContacts.push(created);
      return created;
    }
    contact.company_id = companyId;
    return { ...contact };
  }

  private mockUnlinkContact(contactId: string): ContactDto {
    const contact = this.mockContacts.find((c) => c.id === contactId);
    if (!contact) {
      throw new ApiError('not_found', 'Contact not found', 404);
    }
    contact.company_id = null;
    return { ...contact };
  }

  private mockGetCompanyHistory(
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
      allEntries = mockCompanyHistory;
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

  async getCompanyHistory(
    id: string,
    params: { cursor?: string | Cursor | null; limit?: number } = {},
  ): Promise<Page<TimelineEntry>> {
    if (this.isDemo()) {
      return this.mockGetCompanyHistory(id, params);
    }

    const queryParams = new URLSearchParams();
    if (params.limit !== undefined) {
      queryParams.set('limit', String(params.limit));
    }
    if (params.cursor !== undefined && params.cursor !== null) {
      queryParams.set('cursor', String(params.cursor));
    }

    const qs = queryParams.toString();
    const url = `${this.baseUrl}/companies/${encodeURIComponent(id)}/history${qs ? `?${qs}` : ''}`;

    try {
      const headers = await this.getHeaders();
      const response = await this.fetchFn(url, { method: 'GET', headers });

      if (response.status === 404 || response.status === 503 || !this.baseUrl) {
        return this.mockGetCompanyHistory(id, params);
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
        return this.mockGetCompanyHistory(id, params);
      }
      throw err;
    }
  }
}
