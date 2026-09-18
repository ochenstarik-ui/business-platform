import { isDemoMode } from '../demo/index.js';
import { ApiError } from '../crm/contacts-api-client.js';

export const SETTING_TYPES = ['text', 'integer', 'boolean', 'json'] as const;

export type SettingType = (typeof SETTING_TYPES)[number];

export function isSettingType(value: string): value is SettingType {
  return (SETTING_TYPES as readonly string[]).includes(value);
}

export const MODULE_SETTINGS_UNAVAILABLE = 'module_settings_unavailable';

// The description came in a shape the screen cannot draw: not `{ groups: [{ fields }] }`.
export const SCHEMA_INVALID = 'module_settings_schema_invalid';

// One declared setting of a module. `type` is kept as the module declared it; kinds
// outside SETTING_TYPES are shown as plain text by the screen.
export interface SettingFieldDto {
  key: string;
  type: string;
  label: string;
  required: boolean;
  default?: unknown;
}

export type SettingsValues = Record<string, unknown>;

interface Envelope<T> {
  data?: T;
  meta?: {
    request_id?: string;
  };
}

function readString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === 'string' ? value : '';
}

function toSettingField(raw: unknown): SettingFieldDto {
  const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const field: SettingFieldDto = {
    key: readString(record, 'key'),
    type: readString(record, 'type'),
    label: readString(record, 'label'),
    required: record['required'] === true,
  };
  if (Object.prototype.hasOwnProperty.call(record, 'default')) {
    field.default = record['default'];
  }
  return field;
}

// The schema is the normalized descriptor the API answers with: `{ groups: [{ fields }] }`.
// Groups are flattened in their declared order. Anything else is refused, not guessed at.
export function fieldsFromSchema(raw: unknown): SettingFieldDto[] {
  const record =
    raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  if (!record || !Array.isArray(record['groups'])) {
    throw new ApiError(SCHEMA_INVALID, 'Module settings schema must be { groups: [{ fields }] }', 502);
  }
  const collected: SettingFieldDto[] = [];
  for (const group of record['groups'] as unknown[]) {
    const groupRecord =
      group && typeof group === 'object' && !Array.isArray(group)
        ? (group as Record<string, unknown>)
        : null;
    if (!groupRecord || !Array.isArray(groupRecord['fields'])) {
      throw new ApiError(SCHEMA_INVALID, 'Each settings group must carry a fields list', 502);
    }
    collected.push(...(groupRecord['fields'] as unknown[]).map(toSettingField));
  }
  return collected;
}

function toValues(raw: unknown): SettingsValues {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return { ...(raw as Record<string, unknown>) };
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

export interface ModuleSettingsApiClientOptions {
  baseUrl?: string | undefined;
  getAccessToken?: (() => string | null | undefined | Promise<string | null | undefined>) | undefined;
  fetch?: typeof fetch | undefined;
  demo?: boolean | undefined;
}

interface DemoModuleSettings {
  fields: SettingFieldDto[];
  values: SettingsValues;
}

const DEFAULT_DEMO_SETTINGS: Record<string, DemoModuleSettings> = {
  'ru.krona.staff': {
    fields: [
      { key: 'terminal_url', type: 'text', label: 'Terminal URL', required: true },
      { key: 'retention_days', type: 'integer', label: 'Retention, days', required: false, default: 90 },
      { key: 'night_mode', type: 'boolean', label: 'Night mode', required: false, default: false },
      { key: 'shifts', type: 'json', label: 'Shifts', required: false },
    ],
    values: {
      terminal_url: 'http://terminal.internal:9000',
      retention_days: 90,
      night_mode: false,
    },
  },
};

function cloneDemoSettings(source: Record<string, DemoModuleSettings>): Record<string, DemoModuleSettings> {
  const copy: Record<string, DemoModuleSettings> = {};
  for (const [moduleId, entry] of Object.entries(source)) {
    copy[moduleId] = {
      fields: entry.fields.map((field) => ({ ...field })),
      values: { ...entry.values },
    };
  }
  return copy;
}

function demoDefaults(fields: readonly SettingFieldDto[]): SettingsValues {
  const values: SettingsValues = {};
  for (const field of fields) {
    if (field.default !== undefined) values[field.key] = field.default;
  }
  return values;
}

export class ModuleSettingsApiClient {
  private readonly baseUrl: string;
  private readonly getAccessToken?: (() => string | null | undefined | Promise<string | null | undefined>) | undefined;
  private readonly fetchFn: typeof fetch;
  private readonly demo?: boolean | undefined;
  private inMemorySettings: Record<string, DemoModuleSettings>;

  constructor(options: ModuleSettingsApiClientOptions = {}) {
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
    this.inMemorySettings = cloneDemoSettings(DEFAULT_DEMO_SETTINGS);
  }

  private isDemo(): boolean {
    return this.demo !== undefined ? this.demo : isDemoMode();
  }

  private demoEntry(moduleId: string): DemoModuleSettings {
    const entry = this.inMemorySettings[moduleId];
    if (!entry) {
      throw new ApiError('not_found', 'Module has no settings', 404);
    }
    return entry;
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

  private settingsPath(moduleId: string, action: 'schema' | 'values' | 'reset'): string {
    return `/module-settings/${encodeURIComponent(moduleId)}/${action}`;
  }

  private async getJson<T>(path: string): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const headers = await this.getHeaders();

    const response = await this.fetchFn(url, { method: 'GET', headers });
    if (!response.ok) {
      throw await parseErrorResponse(response);
    }
    return (await response.json()) as T;
  }

  private async postJson<T>(path: string, payload: Record<string, unknown> | null): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const headers = await this.getHeaders();
    const init: RequestInit = { method: 'POST', headers };
    if (payload !== null) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(payload);
    }

    const response = await this.fetchFn(url, init);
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

  async getSchema(moduleId: string): Promise<SettingFieldDto[]> {
    if (this.isDemo()) {
      return this.demoEntry(moduleId).fields.map((field) => ({ ...field }));
    }
    const json = await this.getJson<Envelope<unknown>>(this.settingsPath(moduleId, 'schema'));
    return fieldsFromSchema(json?.data);
  }

  async getValues(moduleId: string): Promise<SettingsValues> {
    if (this.isDemo()) {
      return { ...this.demoEntry(moduleId).values };
    }
    const json = await this.getJson<Envelope<unknown>>(this.settingsPath(moduleId, 'values'));
    return toValues(json?.data);
  }

  // Sends the values exactly as given: keys the caller left out are not in the body.
  async setValues(moduleId: string, values: SettingsValues): Promise<SettingsValues> {
    if (this.isDemo()) {
      const entry = this.demoEntry(moduleId);
      entry.values = { ...demoDefaults(entry.fields), ...entry.values, ...values };
      return { ...entry.values };
    }
    const json = await this.postJson<Envelope<unknown> | null>(
      this.settingsPath(moduleId, 'values'),
      { values },
    );
    return json?.data === undefined ? { ...values } : toValues(json.data);
  }

  async resetValues(moduleId: string): Promise<SettingsValues> {
    if (this.isDemo()) {
      const entry = this.demoEntry(moduleId);
      entry.values = demoDefaults(entry.fields);
      return { ...entry.values };
    }
    const json = await this.postJson<Envelope<unknown> | null>(
      this.settingsPath(moduleId, 'reset'),
      null,
    );
    return toValues(json?.data);
  }
}
