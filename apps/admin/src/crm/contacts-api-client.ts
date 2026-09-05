import type { Page, Cursor } from '@krona/contracts';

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

export interface ContactsApiClientOptions {
  baseUrl?: string | undefined;
  getAccessToken?: (() => string | null | undefined | Promise<string | null | undefined>) | undefined;
  fetch?: typeof fetch | undefined;
}

export class ContactsApiClient {
  private readonly baseUrl: string;
  private readonly getAccessToken?: (() => string | null | undefined | Promise<string | null | undefined>) | undefined;
  private readonly fetchFn: typeof fetch;

  constructor(options: ContactsApiClientOptions = {}) {
    this.baseUrl = options.baseUrl ?? '';
    this.getAccessToken = options.getAccessToken;
    this.fetchFn = options.fetch ?? (typeof window !== 'undefined' ? window.fetch.bind(window) : globalThis.fetch);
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
}
