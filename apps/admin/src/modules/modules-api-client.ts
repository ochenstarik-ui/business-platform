import type { Page, Cursor } from '@krona/contracts';
import { isDemoMode } from '../demo/index.js';
import { ApiError } from '../crm/contacts-api-client.js';

export const MODULE_STATES = ['installed', 'enabled', 'disabled'] as const;

export type ModuleState = (typeof MODULE_STATES)[number];

export function isModuleState(value: string): value is ModuleState {
  return (MODULE_STATES as readonly string[]).includes(value);
}

export interface ModuleDto {
  module_id: string;
  service_url: string;
  api_prefix: string;
  state: ModuleState;
  created_at: string;
  updated_at: string;
}

export interface InstallModuleInput {
  module_id: string;
  service_url: string;
  api_prefix: string;
  manifest: Record<string, unknown>;
}

export interface InstallConflict {
  kind: string;
  count: number;
}

export interface ListModulesParams {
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

function toModuleState(value: string): ModuleState {
  return isModuleState(value) ? value : 'installed';
}

function toModuleDto(raw: unknown): ModuleDto {
  const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    module_id: readString(record, 'module_id'),
    service_url: readString(record, 'service_url'),
    api_prefix: readString(record, 'api_prefix'),
    state: toModuleState(readString(record, 'state')),
    created_at: readString(record, 'created_at'),
    updated_at: readString(record, 'updated_at'),
  };
}

function toInstallConflict(raw: unknown): InstallConflict {
  const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const count = record['count'];
  return {
    kind: readString(record, 'kind'),
    count: typeof count === 'number' && Number.isFinite(count) ? count : 0,
  };
}

// A 409 answer carries { error: { reason: 'install_conflicts', conflicts: [{ kind, count }] } }.
// Returns the conflicts for such an answer and null for any other error.
export function installConflictsOf(err: unknown): readonly InstallConflict[] | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null;
  const body =
    err.details && typeof err.details === 'object' ? (err.details as Record<string, unknown>) : null;
  const error =
    body?.['error'] && typeof body['error'] === 'object'
      ? (body['error'] as Record<string, unknown>)
      : null;
  if (error?.['reason'] !== 'install_conflicts') return null;
  const conflicts = Array.isArray(error['conflicts']) ? (error['conflicts'] as unknown[]) : [];
  return conflicts.map(toInstallConflict);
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

function pageFromEnvelope(json: ListEnvelope<unknown>): Page<ModuleDto> {
  const items = Array.isArray(json.data) ? json.data.map(toModuleDto) : [];
  const rawNextCursor = json.meta?.next_cursor;
  return {
    items,
    nextCursor: rawNextCursor ? (rawNextCursor as Cursor) : null,
    hasMore: Boolean(json.meta?.has_more),
  };
}

function sliceDemoPage(
  items: readonly ModuleDto[],
  cursor: Cursor | string | null | undefined,
  limit: number,
): Page<ModuleDto> {
  const startIndex = cursor
    ? Math.max(0, items.findIndex((item) => item.module_id === cursor) + 1)
    : 0;
  const paged = items.slice(startIndex, startIndex + limit).map((item) => ({ ...item }));
  const hasMore = startIndex + limit < items.length;
  const lastItem = paged[paged.length - 1];
  return {
    items: paged,
    nextCursor: hasMore && lastItem ? (lastItem.module_id as unknown as Cursor) : null,
    hasMore,
  };
}

export interface ModulesApiClientOptions {
  baseUrl?: string | undefined;
  getAccessToken?: (() => string | null | undefined | Promise<string | null | undefined>) | undefined;
  fetch?: typeof fetch | undefined;
  demo?: boolean | undefined;
}

const DEFAULT_DEMO_MODULES: ModuleDto[] = [
  {
    module_id: 'ru.krona.staff',
    service_url: 'http://staff-service.internal:8080',
    api_prefix: '/api/v1/staff',
    state: 'enabled',
    created_at: '2026-01-10T09:00:00.000Z',
    updated_at: '2026-01-10T09:00:00.000Z',
  },
  {
    module_id: 'ru.krona.loyalty',
    service_url: 'http://loyalty-service.internal:8080',
    api_prefix: '/api/v1/loyalty',
    state: 'disabled',
    created_at: '2026-02-03T12:30:00.000Z',
    updated_at: '2026-02-03T12:30:00.000Z',
  },
];

export class ModulesApiClient {
  private readonly baseUrl: string;
  private readonly getAccessToken?: (() => string | null | undefined | Promise<string | null | undefined>) | undefined;
  private readonly fetchFn: typeof fetch;
  private readonly demo?: boolean | undefined;
  private inMemoryModules: ModuleDto[];

  constructor(options: ModulesApiClientOptions = {}) {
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
    this.inMemoryModules = DEFAULT_DEMO_MODULES.map((m) => ({ ...m }));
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

  async listModules(params: ListModulesParams = {}): Promise<Page<ModuleDto>> {
    if (this.isDemo()) {
      return sliceDemoPage(this.inMemoryModules, params.cursor, params.limit ?? 25);
    }

    const queryParams = new URLSearchParams();
    if (params.limit !== undefined) {
      queryParams.set('limit', String(params.limit));
    }
    if (params.cursor !== undefined && params.cursor !== null) {
      queryParams.set('cursor', String(params.cursor));
    }

    const json = await this.getJson<ListEnvelope<unknown>>('/modules', queryParams);
    return pageFromEnvelope(json);
  }

  async installModule(input: InstallModuleInput): Promise<ModuleDto> {
    if (this.isDemo()) {
      const now = new Date().toISOString();
      const created: ModuleDto = {
        module_id: input.module_id,
        service_url: input.service_url,
        api_prefix: input.api_prefix,
        state: 'installed',
        created_at: now,
        updated_at: now,
      };
      this.inMemoryModules = [
        created,
        ...this.inMemoryModules.filter((m) => m.module_id !== input.module_id),
      ];
      return { ...created };
    }

    const json = await this.postJson<{ data?: unknown } | null>('/modules', {
      module_id: input.module_id,
      service_url: input.service_url,
      api_prefix: input.api_prefix,
      manifest: input.manifest,
    });
    return toModuleDto(json?.data ?? { ...input, state: 'installed' });
  }

  async setModuleState(module_id: string, state: ModuleState): Promise<ModuleDto> {
    if (this.isDemo()) {
      const index = this.inMemoryModules.findIndex((m) => m.module_id === module_id);
      if (index === -1) {
        throw new ApiError('not_found', 'Module not found', 404);
      }
      const updated: ModuleDto = {
        ...this.inMemoryModules[index]!,
        state,
        updated_at: new Date().toISOString(),
      };
      this.inMemoryModules[index] = updated;
      return { ...updated };
    }

    const json = await this.postJson<{ data?: unknown } | null>('/modules/state', {
      module_id,
      state,
    });
    return toModuleDto(json?.data ?? { module_id, state });
  }

  async removeModule(module_id: string): Promise<void> {
    if (this.isDemo()) {
      this.inMemoryModules = this.inMemoryModules.filter((m) => m.module_id !== module_id);
      return;
    }

    await this.postJson<unknown>('/modules/remove', { module_id });
  }
}
