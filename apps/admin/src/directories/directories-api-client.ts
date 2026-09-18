import { isDemoMode } from '../demo/index.js';
import { ApiError } from '../crm/contacts-api-client.js';
import {
  FieldsApiClient,
  type EntityTypeDto,
  type FieldsApiClientOptions,
  type ListResult,
} from '../fields/fields-api-client.js';

// A directory is an entity type that is not a system one: what the owner created is shown,
// what the platform created is hidden. The rows live in the shared records table.
export type DirectoryDto = EntityTypeDto;

// Lowercase latin letters, digits and underscore, starts with a letter, at most 63 chars.
// The screen checks this before sending and never rewrites what the user typed.
const SLUG_PATTERN = /^[a-z][a-z0-9_]{0,62}$/;

export function isValidSlug(value: string): boolean {
  return SLUG_PATTERN.test(value);
}

export interface CreateDirectoryInput {
  slug: string;
  name: string;
}

export interface ListDirectoriesParams {
  limit?: number | undefined;
  offset?: number | undefined;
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

function toRecord(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

function toDirectoryDto(raw: unknown): DirectoryDto {
  const record = toRecord(raw);
  return {
    id: readString(record, 'id'),
    slug: readString(record, 'slug'),
    name: readString(record, 'name'),
    is_system: record['is_system'] === true,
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

export type DirectoriesApiClientOptions = FieldsApiClientOptions;

let demoIdCounter = 0;

function nextDemoId(): string {
  demoIdCounter += 1;
  return `01JDEMOENTITYTYPE0000NEW${String(demoIdCounter).padStart(6, '0')}`;
}

export class DirectoriesApiClient {
  private readonly baseUrl: string;
  private readonly getAccessToken?: FieldsApiClientOptions['getAccessToken'];
  private readonly fetchFn: typeof fetch;
  private readonly demo?: boolean | undefined;
  // Listing types and counting their fields are the same calls the fields screen makes,
  // so they are delegated rather than written a second time.
  private readonly fields: FieldsApiClient;
  private demoCreated: DirectoryDto[] = [];

  constructor(options: DirectoriesApiClientOptions = {}) {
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
    this.fields = new FieldsApiClient(options);
  }

  private isDemo(): boolean {
    return this.demo !== undefined ? this.demo : isDemoMode();
  }

  async listDirectories(params: ListDirectoriesParams = {}): Promise<ListResult<DirectoryDto>> {
    const result = await this.fields.listEntityTypes({ limit: params.limit, offset: params.offset });
    const items = result.items.filter((item) => !item.is_system);
    if (this.isDemo()) {
      return { items: [...items, ...this.demoCreated.map((item) => ({ ...item }))] };
    }
    return { items };
  }

  async countFields(entityTypeId: string): Promise<number> {
    const result = await this.fields.listFieldDefinitions({ entity_type_id: entityTypeId });
    return result.items.length;
  }

  async createDirectory(input: CreateDirectoryInput): Promise<DirectoryDto> {
    if (this.isDemo()) {
      const taken = (await this.listDirectories()).items.some((item) => item.slug === input.slug);
      if (taken) {
        throw new ApiError('slug_taken', 'Slug already taken', 409, {
          error: { reason: 'slug_taken' },
        });
      }
      const now = new Date().toISOString();
      const created: DirectoryDto = {
        id: nextDemoId(),
        slug: input.slug,
        name: input.name,
        is_system: false,
        created_at: now,
        updated_at: now,
      };
      this.demoCreated = [...this.demoCreated, created];
      return { ...created };
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.getAccessToken) {
      const token = await this.getAccessToken();
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
    }

    const response = await this.fetchFn(`${this.baseUrl}/entity-types`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ slug: input.slug, name: input.name }),
    });

    if (!response.ok) {
      throw await parseErrorResponse(response);
    }

    let json: ItemEnvelope | null = null;
    try {
      json = (await response.json()) as ItemEnvelope;
    } catch {
      json = null;
    }
    return toDirectoryDto(json?.data ?? { ...input, is_system: false });
  }
}
