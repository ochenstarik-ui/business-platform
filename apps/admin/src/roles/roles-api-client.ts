import type { Page, Cursor } from '@krona/contracts';
import { isDemoMode } from '../demo/index.js';
import { ApiError } from '../crm/contacts-api-client.js';
import { PERMISSION_SECTIONS } from './permission-sections.js';

export const OWNER_ROLE_NAME = 'owner';

export interface RoleDto {
  id: string;
  name: string;
  permissions: string[];
  members_count: number;
  invites_count: number;
  created_at: string;
}

export interface RoleWrite {
  name?: string | undefined;
  permissions?: readonly string[] | undefined;
}

export interface ListRolesParams {
  limit?: number | undefined;
  cursor?: Cursor | string | null | undefined;
  query?: string | undefined;
}

interface ListEnvelope<T> {
  data: T[];
  meta?: {
    request_id?: string;
    next_cursor?: string | null;
    has_more?: boolean;
    skipped_count?: number;
    skipped_reasons?: Array<{ field: string; reason: string; message?: string }>;
  };
}

function readString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === 'string' ? value : '';
}

function readCount(record: Record<string, unknown>, key: string): number {
  const value = record[key];
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) return value;
  if (typeof value === 'string') {
    const parsed = Number.parseInt(value, 10);
    if (Number.isSafeInteger(parsed) && parsed >= 0) return parsed;
  }
  return 0;
}

function readPermissions(record: Record<string, unknown>): string[] {
  const value = record['permissions'];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

export function toRoleDto(raw: unknown): RoleDto {
  const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    id: readString(record, 'id'),
    name: readString(record, 'name'),
    permissions: readPermissions(record),
    members_count: readCount(record, 'members_count'),
    invites_count: readCount(record, 'invites_count'),
    created_at: readString(record, 'created_at'),
  };
}

export function isOwnerRole(role: Pick<RoleDto, 'name'>): boolean {
  return role.name === OWNER_ROLE_NAME;
}

/**
 * The api answers a refusal with `errors[0].details.reason` (validation, conflict) or with a
 * bare `status` (not found, unavailable). The reason becomes the error code, and the details
 * travel along, so the screen can tell the user exactly why the api said no.
 */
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
      : {};

  const code =
    (typeof details['reason'] === 'string' ? details['reason'] : undefined) ??
    (typeof record?.['status'] === 'string' ? record['status'] : undefined) ??
    (typeof firstError?.['code'] === 'string' ? firstError['code'] : undefined) ??
    `HTTP_${response.status}`;

  const message =
    (typeof firstError?.['message'] === 'string' ? firstError['message'] : undefined) ??
    (typeof record?.['message'] === 'string' ? record['message'] : undefined) ??
    code;

  return new ApiError(code, message, response.status, details);
}

function pageFromEnvelope<TRaw, TDto>(
  json: ListEnvelope<TRaw>,
  convert: (raw: TRaw) => TDto,
): Page<TDto> & { skippedCount?: number | undefined; skippedReasons?: readonly unknown[] | undefined } {
  const items = Array.isArray(json.data) ? json.data.map(convert) : [];
  const rawNextCursor = json.meta?.next_cursor;
  const rawDataRecord =
    json.data && typeof json.data === 'object' && !Array.isArray(json.data)
      ? (json.data as Record<string, unknown>)
      : undefined;
  const skippedCount =
    typeof json.meta?.skipped_count === 'number'
      ? json.meta.skipped_count
      : typeof rawDataRecord?.['skippedCount'] === 'number'
        ? (rawDataRecord['skippedCount'] as number)
        : undefined;
  const skippedReasons =
    json.meta?.skipped_reasons ??
    (Array.isArray(rawDataRecord?.['skippedReasons'])
      ? (rawDataRecord['skippedReasons'] as readonly unknown[])
      : undefined);
  return {
    items,
    nextCursor: rawNextCursor ? (rawNextCursor as Cursor) : null,
    hasMore: Boolean(json.meta?.has_more),
    ...(skippedCount !== undefined ? { skippedCount } : {}),
    ...(skippedReasons !== undefined ? { skippedReasons } : {}),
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

const DEMO_ALL_PERMISSIONS: readonly string[] = PERMISSION_SECTIONS.flatMap((section) => [
  ...(section.view === undefined ? [] : [section.view]),
  ...(section.edit === undefined ? [] : [section.edit]),
]);

const DEFAULT_DEMO_ROLES: RoleDto[] = [
  {
    id: '01JROLE0000000000000000001',
    name: 'owner',
    permissions: [...DEMO_ALL_PERMISSIONS],
    members_count: 1,
    invites_count: 0,
    created_at: '2026-01-10T09:00:00.000Z',
  },
  {
    id: '01JROLE0000000000000000002',
    name: 'admin',
    permissions: DEMO_ALL_PERMISSIONS.filter((p) => p !== 'organization:write' && p !== 'settings:write'),
    members_count: 1,
    invites_count: 0,
    created_at: '2026-01-10T09:00:00.000Z',
  },
  {
    id: '01JROLE0000000000000000003',
    name: 'member',
    permissions: ['contacts:read', 'context:read', 'orders:read', 'records:read'],
    members_count: 1,
    invites_count: 1,
    created_at: '2026-01-10T09:00:00.000Z',
  },
];

export interface RolesApiClientOptions {
  baseUrl?: string | undefined;
  getAccessToken?: (() => string | null | undefined | Promise<string | null | undefined>) | undefined;
  fetch?: typeof fetch | undefined;
  demo?: boolean | undefined;
}

export class RolesApiClient {
  private readonly baseUrl: string;
  private readonly getAccessToken?: (() => string | null | undefined | Promise<string | null | undefined>) | undefined;
  private readonly fetchFn: typeof fetch;
  private readonly demo?: boolean | undefined;
  private inMemoryRoles: RoleDto[];

  constructor(options: RolesApiClientOptions = {}) {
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
    this.inMemoryRoles = DEFAULT_DEMO_ROLES.map((r) => ({ ...r, permissions: [...r.permissions] }));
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

  private async request<T>(
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    path: string,
    payload?: Record<string, unknown>,
    queryParams?: URLSearchParams,
  ): Promise<T> {
    const qs = queryParams?.toString() ?? '';
    const url = `${this.baseUrl}${path}${qs ? `?${qs}` : ''}`;
    const headers = await this.getHeaders();
    const init: RequestInit = { method, headers };
    if (payload !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(payload);
    }
    const response = await this.fetchFn(url, init);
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

  async listRoles(params: ListRolesParams = {}): Promise<Page<RoleDto>> {
    if (this.isDemo()) {
      let items = [...this.inMemoryRoles];
      if (params.query) {
        const q = params.query.toLowerCase();
        items = items.filter((r) => r.name.toLowerCase().includes(q));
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
    if (params.query !== undefined && params.query.trim()) {
      queryParams.set('query', params.query.trim());
    }

    const json = await this.request<ListEnvelope<unknown>>('GET', '/roles', undefined, queryParams);
    return pageFromEnvelope(json, toRoleDto);
  }

  async createRole(input: { name: string; permissions?: readonly string[] | undefined }): Promise<RoleDto> {
    const permissions = [...(input.permissions ?? [])];
    if (this.isDemo()) {
      const name = input.name.trim();
      if (this.inMemoryRoles.some((r) => r.name === name)) {
        throw new ApiError('name_taken', 'CONFLICT', 409, { reason: 'name_taken', name });
      }
      const created: RoleDto = {
        id: `01JROLE${String(Date.now()).padStart(19, '0')}`,
        name,
        permissions,
        members_count: 0,
        invites_count: 0,
        created_at: new Date().toISOString(),
      };
      this.inMemoryRoles.push(created);
      return { ...created, permissions: [...created.permissions] };
    }

    const json = await this.request<{ data?: unknown } | null>('POST', '/roles', {
      name: input.name,
      permissions,
    });
    return toRoleDto(json?.data ?? { name: input.name, permissions });
  }

  async updateRole(id: string, input: RoleWrite): Promise<RoleDto> {
    const payload: Record<string, unknown> = {};
    if (input.name !== undefined) payload['name'] = input.name;
    if (input.permissions !== undefined) payload['permissions'] = [...input.permissions];

    if (this.isDemo()) {
      const index = this.inMemoryRoles.findIndex((r) => r.id === id);
      if (index === -1) {
        throw new ApiError('not_found', 'Role not found', 404);
      }
      const current = this.inMemoryRoles[index]!;
      if (isOwnerRole(current) && input.name !== undefined && input.name !== OWNER_ROLE_NAME) {
        throw new ApiError('owner_protected', 'VALIDATION_ERROR', 422, { reason: 'owner_protected' });
      }
      const updated: RoleDto = {
        ...current,
        name: input.name !== undefined ? input.name.trim() : current.name,
        permissions: input.permissions !== undefined ? [...input.permissions] : [...current.permissions],
      };
      this.inMemoryRoles[index] = updated;
      return { ...updated, permissions: [...updated.permissions] };
    }

    const json = await this.request<{ data?: unknown } | null>('PATCH', `/roles/${encodeURIComponent(id)}`, payload);
    return toRoleDto(json?.data ?? { id, ...payload });
  }

  async deleteRole(id: string): Promise<void> {
    if (this.isDemo()) {
      const target = this.inMemoryRoles.find((r) => r.id === id);
      if (target === undefined) {
        throw new ApiError('not_found', 'Role not found', 404);
      }
      if (isOwnerRole(target)) {
        throw new ApiError('owner_protected', 'VALIDATION_ERROR', 422, { reason: 'owner_protected' });
      }
      if (target.members_count > 0 || target.invites_count > 0) {
        throw new ApiError('in_use', 'VALIDATION_ERROR', 422, {
          reason: 'in_use',
          members_count: target.members_count,
          invites_count: target.invites_count,
        });
      }
      this.inMemoryRoles = this.inMemoryRoles.filter((r) => r.id !== id);
      return;
    }

    await this.request<unknown>('DELETE', `/roles/${encodeURIComponent(id)}`);
  }
}
