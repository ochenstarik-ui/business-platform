import { isDemoMode } from '../demo/index.js';
import { ApiError } from '../crm/contacts-api-client.js';
import type { EntityTypeDto, FieldDefinitionDto } from '../fields/fields-api-client.js';

export type { EntityTypeDto, FieldDefinitionDto } from '../fields/fields-api-client.js';

// One stored record of an entity type. `fields` is the "field key -> value" map exactly as the
// API sent it: money values stay strings, nothing is parsed or rounded on the way through.
export interface EntityRecordDto {
  id: string;
  entity_type_id: string;
  fields: Record<string, unknown>;
  owner_id: string;
  created_at: string;
  updated_at: string;
}

export interface CreateEntityRecordInput {
  entity_type_id: string;
  fields: Record<string, unknown>;
}

export interface ListEntityTypesParams {
  limit?: number | undefined;
  offset?: number | undefined;
}

export interface ListFieldDefinitionsParams {
  entity_type_id: string;
}

// The seven filter operations the API accepts, in the order the screen offers them.
export const FILTER_OPS = ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'contains'] as const;
export type FilterOp = (typeof FILTER_OPS)[number];
export type SortDirection = 'asc' | 'desc';

export function isFilterOp(value: string): value is FilterOp {
  return (FILTER_OPS as readonly string[]).includes(value);
}

// Only the underscore spelling of the query names is sent. The API also accepts `filterField`,
// `sortBy` and the like; that second spelling is deliberately not used.
export interface ListEntityRecordsParams {
  entity_type_id: string;
  limit?: number | undefined;
  cursor?: string | undefined;
  sort?: string | undefined;
  direction?: SortDirection | undefined;
  filter_field?: string | undefined;
  filter_op?: FilterOp | undefined;
  filter_value?: string | undefined;
}

export const FILTER_INCOMPLETE = 'filter_incomplete';

// The three filter arguments travel together or not at all; the API answers 400 otherwise, so
// the request is refused here before anything is sent. Nothing is guessed for the missing part.
function filterIsIncomplete(params: ListEntityRecordsParams): boolean {
  const given = [params.filter_field, params.filter_op, params.filter_value].filter(
    (part) => part !== undefined,
  ).length;
  return given > 0 && given < 3;
}

export interface ListResult<T> {
  items: T[];
}

export interface RecordsPage {
  items: EntityRecordDto[];
  next_cursor: string | null;
  has_more: boolean;
}

interface ListEnvelope {
  data: unknown;
  meta?: {
    request_id?: string;
    next_cursor?: string | null;
    has_more?: boolean;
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

// Only the underscore spelling is read. The API also answers with `entityTypeId` / `customFields`
// today; that second spelling is deliberately not looked at.
function toEntityRecordDto(raw: unknown): EntityRecordDto {
  const record = toRecord(raw);
  return {
    id: readString(record, 'id'),
    entity_type_id: readString(record, 'entity_type_id'),
    fields: toRecord(record['fields']),
    owner_id: readString(record, 'owner_id'),
    created_at: readString(record, 'created_at'),
    updated_at: readString(record, 'updated_at'),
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
  const error =
    record?.['error'] && typeof record['error'] === 'object'
      ? (record['error'] as Record<string, unknown>)
      : null;

  const code =
    (typeof record?.['status'] === 'string' ? record['status'] : undefined) ??
    (typeof error?.['reason'] === 'string' ? error['reason'] : undefined) ??
    (typeof record?.['code'] === 'string' ? record['code'] : undefined) ??
    `HTTP_${response.status}`;

  const message =
    (typeof error?.['message'] === 'string' ? error['message'] : undefined) ??
    (typeof record?.['message'] === 'string' ? record['message'] : undefined) ??
    code;

  return new ApiError(code, message, response.status, body);
}

function itemsOf<T>(json: ListEnvelope, convert: (raw: unknown) => T): ListResult<T> {
  return { items: Array.isArray(json.data) ? json.data.map(convert) : [] };
}

export interface RecordsApiClientOptions {
  baseUrl?: string | undefined;
  getAccessToken?: (() => string | null | undefined | Promise<string | null | undefined>) | undefined;
  fetch?: typeof fetch | undefined;
  demo?: boolean | undefined;
}

const DEMO_CONTACT_TYPE_ID = '01JDEMOENTITYTYPE00000CONTACT';
const DEMO_BOOKING_TYPE_ID = '01JDEMOENTITYTYPE00000BOOKING';

const DEFAULT_DEMO_ENTITY_TYPES: EntityTypeDto[] = [
  {
    id: DEMO_CONTACT_TYPE_ID,
    slug: 'contact',
    name: 'Contact',
    is_system: true,
    created_at: '2026-01-10T09:00:00.000Z',
    updated_at: '2026-01-10T09:00:00.000Z',
  },
  {
    id: DEMO_BOOKING_TYPE_ID,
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
    entity_type_id: DEMO_CONTACT_TYPE_ID,
    key: 'phone',
    field_type: 'text',
    is_required: true,
    label: 'Phone',
    validation_rules: null,
    created_at: '2026-01-10T09:05:00.000Z',
  },
  {
    id: '01JDEMOFIELD00000000000BIRTHD',
    entity_type_id: DEMO_CONTACT_TYPE_ID,
    key: 'birth_date',
    field_type: 'date',
    is_required: false,
    label: 'Birth date',
    validation_rules: null,
    created_at: '2026-01-10T09:06:00.000Z',
  },
  {
    id: '01JDEMOFIELD0000000000GUESTS0',
    entity_type_id: DEMO_BOOKING_TYPE_ID,
    key: 'guests',
    field_type: 'integer',
    is_required: true,
    label: 'Guests',
    validation_rules: null,
    created_at: '2026-02-03T12:35:00.000Z',
  },
  {
    id: '01JDEMOFIELD0000000000DEPOSIT',
    entity_type_id: DEMO_BOOKING_TYPE_ID,
    key: 'deposit',
    field_type: 'money',
    is_required: false,
    label: 'Deposit',
    validation_rules: null,
    created_at: '2026-02-03T12:36:00.000Z',
  },
];

const DEFAULT_DEMO_RECORDS: EntityRecordDto[] = [
  {
    id: '01JDEMORECORD000000000000000A',
    entity_type_id: DEMO_CONTACT_TYPE_ID,
    fields: { phone: '+7 900 000-00-01', birth_date: '1990-04-12' },
    owner_id: '01JDEMO0000000000000000001',
    created_at: '2026-03-01T08:00:00.000Z',
    updated_at: '2026-03-01T08:00:00.000Z',
  },
  {
    id: '01JDEMORECORD000000000000000B',
    entity_type_id: DEMO_BOOKING_TYPE_ID,
    fields: { guests: 4, deposit: '1500.00' },
    owner_id: '01JDEMO0000000000000000001',
    created_at: '2026-03-02T10:30:00.000Z',
    updated_at: '2026-03-02T10:30:00.000Z',
  },
];

let demoIdCounter = 0;

function nextDemoId(prefix: string): string {
  demoIdCounter += 1;
  return `${prefix}${String(demoIdCounter).padStart(6, '0')}`;
}

export class RecordsApiClient {
  private readonly baseUrl: string;
  private readonly getAccessToken?: (() => string | null | undefined | Promise<string | null | undefined>) | undefined;
  private readonly fetchFn: typeof fetch;
  private readonly demo?: boolean | undefined;
  private inMemoryEntityTypes: EntityTypeDto[];
  private inMemoryFields: FieldDefinitionDto[];
  private inMemoryRecords: EntityRecordDto[];

  constructor(options: RecordsApiClientOptions = {}) {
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
    this.inMemoryRecords = DEFAULT_DEMO_RECORDS.map((item) => ({ ...item, fields: { ...item.fields } }));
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

  private buildUrl(path: string, queryParams: URLSearchParams): string {
    const qs = queryParams.toString();
    return `${this.baseUrl}${path}${qs ? `?${qs}` : ''}`;
  }

  private async getJson<T>(path: string, queryParams: URLSearchParams): Promise<T> {
    const headers = await this.getHeaders();
    const response = await this.fetchFn(this.buildUrl(path, queryParams), { method: 'GET', headers });
    if (!response.ok) {
      throw await parseErrorResponse(response);
    }
    return (await response.json()) as T;
  }

  private async sendJson<T>(
    path: string,
    queryParams: URLSearchParams,
    payload: Record<string, unknown>,
  ): Promise<T> {
    const headers = await this.getHeaders();
    headers['Content-Type'] = 'application/json';

    const response = await this.fetchFn(this.buildUrl(path, queryParams), {
      method: 'POST',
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

  private async sendDelete(path: string, queryParams: URLSearchParams): Promise<void> {
    const headers = await this.getHeaders();
    const response = await this.fetchFn(this.buildUrl(path, queryParams), { method: 'DELETE', headers });
    if (!response.ok) {
      throw await parseErrorResponse(response);
    }
  }

  async listEntityTypes(params: ListEntityTypesParams = {}): Promise<ListResult<EntityTypeDto>> {
    if (this.isDemo()) {
      const offset = params.offset ?? 0;
      const limit = params.limit ?? 25;
      return {
        items: this.inMemoryEntityTypes.slice(offset, offset + limit).map((item) => ({ ...item })),
      };
    }

    const queryParams = new URLSearchParams();
    if (params.limit !== undefined) {
      queryParams.set('limit', String(params.limit));
    }
    if (params.offset !== undefined) {
      queryParams.set('offset', String(params.offset));
    }

    const json = await this.getJson<ListEnvelope>('/entity-types', queryParams);
    return itemsOf(json, toEntityTypeDto);
  }

  async listFieldDefinitions(
    params: ListFieldDefinitionsParams,
  ): Promise<ListResult<FieldDefinitionDto>> {
    if (this.isDemo()) {
      return {
        items: this.inMemoryFields
          .filter((item) => item.entity_type_id === params.entity_type_id)
          .map((item) => ({ ...item })),
      };
    }

    const queryParams = new URLSearchParams();
    queryParams.set('entity_type_id', params.entity_type_id);

    const json = await this.getJson<ListEnvelope>('/field-definitions', queryParams);
    return itemsOf(json, toFieldDefinitionDto);
  }

  async listEntityRecords(params: ListEntityRecordsParams): Promise<RecordsPage> {
    if (filterIsIncomplete(params)) {
      throw new ApiError(
        FILTER_INCOMPLETE,
        'Filter needs its field, operation and value together',
        400,
      );
    }

    if (this.isDemo()) {
      const filtered = this.inMemoryRecords.filter(
        (item) => item.entity_type_id === params.entity_type_id,
      );
      const start = params.cursor ? Number(params.cursor) : 0;
      const limit = params.limit ?? 50;
      const from = Number.isInteger(start) && start >= 0 ? start : 0;
      const page = filtered.slice(from, from + limit);
      const hasMore = from + limit < filtered.length;
      return {
        items: page.map((item) => ({ ...item, fields: { ...item.fields } })),
        next_cursor: hasMore ? String(from + limit) : null,
        has_more: hasMore,
      };
    }

    const queryParams = new URLSearchParams();
    queryParams.set('entity_type_id', params.entity_type_id);
    if (params.limit !== undefined) {
      queryParams.set('limit', String(params.limit));
    }
    if (params.cursor !== undefined) {
      queryParams.set('cursor', params.cursor);
    }
    if (params.sort !== undefined) {
      queryParams.set('sort', params.sort);
    }
    if (params.direction !== undefined) {
      queryParams.set('direction', params.direction);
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

    const json = await this.getJson<ListEnvelope>('/entity-records', queryParams);
    const meta = json.meta ?? {};
    return {
      items: itemsOf(json, toEntityRecordDto).items,
      next_cursor: typeof meta.next_cursor === 'string' ? meta.next_cursor : null,
      has_more: meta.has_more === true,
    };
  }

  async createEntityRecord(input: CreateEntityRecordInput): Promise<EntityRecordDto> {
    if (this.isDemo()) {
      const now = new Date().toISOString();
      const created: EntityRecordDto = {
        id: nextDemoId('01JDEMORECORD0000000000NEW'),
        entity_type_id: input.entity_type_id,
        fields: { ...input.fields },
        owner_id: '01JDEMO0000000000000000001',
        created_at: now,
        updated_at: now,
      };
      this.inMemoryRecords = [...this.inMemoryRecords, created];
      return { ...created, fields: { ...created.fields } };
    }

    const json = await this.sendJson<ItemEnvelope | null>('/entity-records', new URLSearchParams(), {
      entity_type_id: input.entity_type_id,
      fields: input.fields,
    });
    return toEntityRecordDto(json?.data ?? { ...input });
  }

  async deleteEntityRecord(entity_type_id: string, id: string): Promise<void> {
    if (this.isDemo()) {
      const index = this.inMemoryRecords.findIndex(
        (item) => item.id === id && item.entity_type_id === entity_type_id,
      );
      if (index === -1) {
        throw new ApiError('not_found', 'Entity record not found', 404);
      }
      this.inMemoryRecords = this.inMemoryRecords.filter((_, i) => i !== index);
      return;
    }

    const queryParams = new URLSearchParams();
    queryParams.set('entity_type_id', entity_type_id);
    queryParams.set('id', id);
    await this.sendDelete('/entity-records', queryParams);
  }
}
