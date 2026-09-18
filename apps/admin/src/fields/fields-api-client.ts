import { isDemoMode } from '../demo/index.js';
import { ApiError } from '../crm/contacts-api-client.js';

// The seven value kinds the entity engine accepts. The screen offers exactly these.
export const FIELD_TYPES = ['text', 'integer', 'boolean', 'date', 'datetime', 'money', 'json'] as const;

export type FieldType = (typeof FIELD_TYPES)[number];

export function isFieldType(value: string): value is FieldType {
  return (FIELD_TYPES as readonly string[]).includes(value);
}

export interface EntityTypeDto {
  id: string;
  slug: string;
  name: string;
  is_system: boolean;
  created_at: string;
  updated_at: string;
}

export interface FieldDefinitionDto {
  id: string;
  entity_type_id: string;
  key: string;
  // Kept as the API sent it: an unknown kind is shown as-is, never replaced by a default.
  field_type: string;
  is_required: boolean;
  label: string;
  validation_rules: Record<string, unknown> | null;
  created_at: string;
}

export interface CreateFieldDefinitionInput {
  entity_type_id: string;
  key: string;
  field_type: FieldType;
  is_required: boolean;
  label: string;
}

export interface UpdateFieldDefinitionInput {
  label: string;
  is_required: boolean;
}

export interface ListEntityTypesParams {
  limit?: number | undefined;
  offset?: number | undefined;
  slug?: string | undefined;
  is_system?: boolean | undefined;
}

export interface ListFieldDefinitionsParams {
  entity_type_id: string;
  limit?: number | undefined;
  offset?: number | undefined;
}

export interface ListResult<T> {
  items: T[];
}

interface ListEnvelope {
  data: unknown;
  meta?: {
    request_id?: string;
  };
}

interface ItemEnvelope {
  data?: unknown;
  meta?: {
    request_id?: string;
  };
}

function readString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === 'string' ? value : '';
}

function readBoolean(record: Record<string, unknown>, key: string): boolean {
  return record[key] === true;
}

function toRecord(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

function toEntityTypeDto(raw: unknown): EntityTypeDto {
  const record = toRecord(raw);
  return {
    id: readString(record, 'id'),
    slug: readString(record, 'slug'),
    name: readString(record, 'name'),
    is_system: readBoolean(record, 'is_system'),
    created_at: readString(record, 'created_at'),
    updated_at: readString(record, 'updated_at'),
  };
}

function toFieldDefinitionDto(raw: unknown): FieldDefinitionDto {
  const record = toRecord(raw);
  const rules = record['validation_rules'];
  return {
    id: readString(record, 'id'),
    entity_type_id: readString(record, 'entity_type_id'),
    key: readString(record, 'key'),
    field_type: readString(record, 'field_type'),
    is_required: readBoolean(record, 'is_required'),
    label: readString(record, 'label'),
    validation_rules:
      rules && typeof rules === 'object' && !Array.isArray(rules)
        ? (rules as Record<string, unknown>)
        : null,
    created_at: readString(record, 'created_at'),
  };
}

function stringAt(record: Record<string, unknown> | null, key: string): string | undefined {
  const value = record?.[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

// The API answers a refusal in one of three shapes: `{ status }`, `{ error: { reason, message? } }`
// or `{ errors: [{ code, message, details: { field?, reason? } }] }`. Whatever the shape, the
// reason ends up in `code` and a readable line in `message`, so a screen can show why.
export async function parseErrorResponse(response: Response): Promise<ApiError> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // Non-JSON response body fallback
  }

  const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
  const error =
    record?.['error'] && typeof record['error'] === 'object'
      ? (record['error'] as Record<string, unknown>)
      : null;
  const errors = Array.isArray(record?.['errors']) ? (record['errors'] as unknown[]) : [];
  const first = errors.length > 0 ? toRecord(errors[0]) : null;
  const firstDetails = first ? toRecord(first['details']) : null;

  const code =
    stringAt(record, 'status') ??
    stringAt(error, 'reason') ??
    stringAt(record, 'code') ??
    stringAt(firstDetails, 'reason') ??
    stringAt(first, 'code') ??
    `HTTP_${response.status}`;

  // A message that merely repeats the code says nothing; the field and reason say more.
  const firstMessage = stringAt(first, 'message');
  const firstLine =
    firstMessage !== undefined && firstMessage !== stringAt(first, 'code')
      ? firstMessage
      : [stringAt(firstDetails, 'field'), stringAt(firstDetails, 'reason')]
          .filter((part): part is string => part !== undefined)
          .join(': ') || undefined;

  const message =
    stringAt(error, 'message') ?? stringAt(record, 'message') ?? firstLine ?? code;

  return new ApiError(code, message, response.status, body);
}

function itemsOf<T>(json: ListEnvelope, convert: (raw: unknown) => T): ListResult<T> {
  return { items: Array.isArray(json.data) ? json.data.map(convert) : [] };
}

export interface FieldsApiClientOptions {
  baseUrl?: string | undefined;
  getAccessToken?: (() => string | null | undefined | Promise<string | null | undefined>) | undefined;
  fetch?: typeof fetch | undefined;
  demo?: boolean | undefined;
}

const DEFAULT_DEMO_ENTITY_TYPES: EntityTypeDto[] = [
  {
    id: '01JDEMOENTITYTYPE00000CONTACT',
    slug: 'contact',
    name: 'Contact',
    is_system: true,
    created_at: '2026-01-10T09:00:00.000Z',
    updated_at: '2026-01-10T09:00:00.000Z',
  },
  {
    id: '01JDEMOENTITYTYPE00000COMPANY',
    slug: 'company',
    name: 'Company',
    is_system: true,
    created_at: '2026-01-10T09:00:00.000Z',
    updated_at: '2026-01-10T09:00:00.000Z',
  },
  {
    id: '01JDEMOENTITYTYPE00000BOOKING',
    slug: 'booking',
    name: 'Booking',
    is_system: false,
    created_at: '2026-02-03T12:30:00.000Z',
    updated_at: '2026-02-03T12:30:00.000Z',
  },
];

const DEFAULT_DEMO_FIELDS: FieldDefinitionDto[] = [
  {
    id: '01JDEMOFIELD000000000000PHONE',
    entity_type_id: '01JDEMOENTITYTYPE00000CONTACT',
    key: 'phone',
    field_type: 'text',
    is_required: true,
    label: 'Phone',
    validation_rules: null,
    created_at: '2026-01-10T09:05:00.000Z',
  },
  {
    id: '01JDEMOFIELD00000000000BIRTHD',
    entity_type_id: '01JDEMOENTITYTYPE00000CONTACT',
    key: 'birth_date',
    field_type: 'date',
    is_required: false,
    label: 'Birth date',
    validation_rules: null,
    created_at: '2026-01-10T09:06:00.000Z',
  },
  {
    id: '01JDEMOFIELD0000000000GUESTS0',
    entity_type_id: '01JDEMOENTITYTYPE00000BOOKING',
    key: 'guests',
    field_type: 'integer',
    is_required: true,
    label: 'Guests',
    validation_rules: null,
    created_at: '2026-02-03T12:35:00.000Z',
  },
];

let demoIdCounter = 0;

function nextDemoId(prefix: string): string {
  demoIdCounter += 1;
  return `${prefix}${String(demoIdCounter).padStart(6, '0')}`;
}

export class FieldsApiClient {
  private readonly baseUrl: string;
  private readonly getAccessToken?: (() => string | null | undefined | Promise<string | null | undefined>) | undefined;
  private readonly fetchFn: typeof fetch;
  private readonly demo?: boolean | undefined;
  private inMemoryEntityTypes: EntityTypeDto[];
  private inMemoryFields: FieldDefinitionDto[];

  constructor(options: FieldsApiClientOptions = {}) {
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
    this.inMemoryEntityTypes = DEFAULT_DEMO_ENTITY_TYPES.map((item) => ({ ...item }));
    this.inMemoryFields = DEFAULT_DEMO_FIELDS.map((item) => ({ ...item }));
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

  private async sendJson<T>(
    method: 'POST' | 'PATCH',
    path: string,
    queryParams: URLSearchParams,
    payload: Record<string, unknown>,
  ): Promise<T> {
    const qs = queryParams.toString();
    const url = `${this.baseUrl}${path}${qs ? `?${qs}` : ''}`;
    const headers = await this.getHeaders();
    headers['Content-Type'] = 'application/json';

    const response = await this.fetchFn(url, {
      method,
      headers,
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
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

  async listEntityTypes(params: ListEntityTypesParams = {}): Promise<ListResult<EntityTypeDto>> {
    if (this.isDemo()) {
      const filtered = this.inMemoryEntityTypes.filter(
        (item) =>
          (params.slug === undefined || item.slug === params.slug) &&
          (params.is_system === undefined || item.is_system === params.is_system),
      );
      const offset = params.offset ?? 0;
      const limit = params.limit ?? 25;
      return { items: filtered.slice(offset, offset + limit).map((item) => ({ ...item })) };
    }

    const queryParams = new URLSearchParams();
    if (params.limit !== undefined) {
      queryParams.set('limit', String(params.limit));
    }
    if (params.offset !== undefined) {
      queryParams.set('offset', String(params.offset));
    }
    if (params.slug !== undefined) {
      queryParams.set('slug', params.slug);
    }
    if (params.is_system !== undefined) {
      queryParams.set('is_system', params.is_system ? 'true' : 'false');
    }

    const json = await this.getJson<ListEnvelope>('/entity-types', queryParams);
    return itemsOf(json, toEntityTypeDto);
  }

  async getEntityType(id: string): Promise<EntityTypeDto> {
    if (this.isDemo()) {
      const found = this.inMemoryEntityTypes.find((item) => item.id === id);
      if (!found) {
        throw new ApiError('not_found', 'Entity type not found', 404);
      }
      return { ...found };
    }

    const json = await this.getJson<ItemEnvelope>(
      `/entity-types/${encodeURIComponent(id)}`,
      new URLSearchParams(),
    );
    return toEntityTypeDto(json.data);
  }

  async listFieldDefinitions(
    params: ListFieldDefinitionsParams,
  ): Promise<ListResult<FieldDefinitionDto>> {
    if (this.isDemo()) {
      const filtered = this.inMemoryFields.filter(
        (item) => item.entity_type_id === params.entity_type_id,
      );
      const offset = params.offset ?? 0;
      const limit = params.limit ?? 100;
      return { items: filtered.slice(offset, offset + limit).map((item) => ({ ...item })) };
    }

    const queryParams = new URLSearchParams();
    queryParams.set('entity_type_id', params.entity_type_id);
    if (params.limit !== undefined) {
      queryParams.set('limit', String(params.limit));
    }
    if (params.offset !== undefined) {
      queryParams.set('offset', String(params.offset));
    }

    const json = await this.getJson<ListEnvelope>('/field-definitions', queryParams);
    return itemsOf(json, toFieldDefinitionDto);
  }

  async createFieldDefinition(input: CreateFieldDefinitionInput): Promise<FieldDefinitionDto> {
    if (this.isDemo()) {
      const created: FieldDefinitionDto = {
        id: nextDemoId('01JDEMOFIELD00000000000NEW'),
        entity_type_id: input.entity_type_id,
        key: input.key,
        field_type: input.field_type,
        is_required: input.is_required,
        label: input.label,
        validation_rules: null,
        created_at: new Date().toISOString(),
      };
      this.inMemoryFields = [...this.inMemoryFields, created];
      return { ...created };
    }

    const json = await this.sendJson<ItemEnvelope | null>(
      'POST',
      '/field-definitions',
      new URLSearchParams(),
      {
        entity_type_id: input.entity_type_id,
        key: input.key,
        field_type: input.field_type,
        is_required: input.is_required,
        label: input.label,
      },
    );
    return toFieldDefinitionDto(json?.data ?? { ...input });
  }

  async updateFieldDefinition(
    id: string,
    entity_type_id: string,
    input: UpdateFieldDefinitionInput,
  ): Promise<FieldDefinitionDto> {
    if (this.isDemo()) {
      const index = this.inMemoryFields.findIndex(
        (item) => item.id === id && item.entity_type_id === entity_type_id,
      );
      if (index === -1) {
        throw new ApiError('not_found', 'Field definition not found', 404);
      }
      const updated: FieldDefinitionDto = {
        ...this.inMemoryFields[index]!,
        label: input.label,
        is_required: input.is_required,
      };
      this.inMemoryFields[index] = updated;
      return { ...updated };
    }

    const queryParams = new URLSearchParams();
    queryParams.set('entity_type_id', entity_type_id);
    const json = await this.sendJson<ItemEnvelope | null>(
      'PATCH',
      `/field-definitions/${encodeURIComponent(id)}`,
      queryParams,
      {
        label: input.label,
        is_required: input.is_required,
      },
    );
    return toFieldDefinitionDto(json?.data ?? { id, entity_type_id, ...input });
  }
}
