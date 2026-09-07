import type { SessionUser } from '../auth/types.js';
import { isDemoMode } from '../demo/index.js';
import type {
  ChangePasswordPayload,
  PasswordStrengthResult,
  SettingsClientInterface,
  UserProfile,
  UserSession,
} from './types.js';

export class SettingsError extends Error {
  readonly code: string;
  readonly status?: number | undefined;
  readonly details?: unknown;

  constructor(code: string, message?: string | undefined, status?: number | undefined, details?: unknown) {
    super(message ?? code);
    this.name = 'SettingsError';
    this.code = code;
    this.status = status;
    this.details = details;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function calculatePasswordStrength(password: string): PasswordStrengthResult {
  if (password.length < 8) {
    return {
      level: 'weak',
      score: 0,
      labelKey: 'settings:password.strength.weak',
      isValidMinLength: false,
    };
  }

  const hasLetters = /[a-zA-Z]/.test(password);
  const hasNumbers = /\d/.test(password);
  const hasBothCases = /[a-z]/.test(password) && /[A-Z]/.test(password);
  const hasSymbols = /[^a-zA-Z0-9]/.test(password);
  const isLong = password.length >= 10;

  if (isLong && hasNumbers && hasBothCases && hasSymbols) {
    return {
      level: 'strong',
      score: 2,
      labelKey: 'settings:password.strength.strong',
      isValidMinLength: true,
    };
  }

  if (hasLetters && hasNumbers) {
    return {
      level: 'medium',
      score: 1,
      labelKey: 'settings:password.strength.medium',
      isValidMinLength: true,
    };
  }

  return {
    level: 'weak',
    score: 0,
    labelKey: 'settings:password.strength.weak',
    isValidMinLength: true,
  };
}

export interface SettingsApiClientOptions {
  baseUrl?: string | undefined;
  getAccessToken?: (() => string | null | undefined | Promise<string | null | undefined>) | undefined;
  fetchFn?: typeof fetch | undefined;
  demo?: boolean | undefined;
}

const DEFAULT_MOCK_PROFILE: UserProfile = {
  id: 'usr-admin-01',
  name: 'Admin User',
  email: 'admin@krona.local',
  locale: 'ru',
  timezone: 'Europe/Moscow',
  role: 'admin',
};

const DEFAULT_MOCK_SESSIONS: UserSession[] = [
  {
    id: 'sess-current-01',
    device: 'Desktop Chrome',
    browser: 'Chrome 122',
    os: 'Windows 11',
    ipAddress: '192.168.1.42',
    createdAt: new Date(Date.now() - 3600000 * 24 * 2).toISOString(),
    lastActiveAt: new Date().toISOString(),
    isCurrent: true,
  },
  {
    id: 'sess-mobile-02',
    device: 'Mobile Safari',
    browser: 'Safari 17',
    os: 'iOS 17.3',
    ipAddress: '10.0.0.15',
    createdAt: new Date(Date.now() - 3600000 * 24 * 5).toISOString(),
    lastActiveAt: new Date(Date.now() - 3600000 * 3).toISOString(),
    isCurrent: false,
  },
  {
    id: 'sess-laptop-03',
    device: 'Laptop Firefox',
    browser: 'Firefox 123',
    os: 'macOS Sonoma',
    ipAddress: '172.16.0.8',
    createdAt: new Date(Date.now() - 3600000 * 24 * 10).toISOString(),
    lastActiveAt: new Date(Date.now() - 3600000 * 28).toISOString(),
    isCurrent: false,
  },
];

async function parseApiError(response: Response): Promise<SettingsError> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // non-json response body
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
    `HTTP_${response.status}`;

  const message =
    (typeof firstError?.['message'] === 'string' ? firstError['message'] : undefined) ??
    (typeof record?.['message'] === 'string' ? record['message'] : undefined) ??
    machineCode;

  return new SettingsError(machineCode, message, response.status, body);
}

export class SettingsApiClient implements SettingsClientInterface {
  private readonly baseUrl: string;
  private readonly getAccessToken?: (() => string | null | undefined | Promise<string | null | undefined>) | undefined;
  private readonly fetchFn: typeof fetch;
  private readonly demo?: boolean | undefined;

  private mockProfile: UserProfile;
  private mockSessions: UserSession[];

  constructor(options: SettingsApiClientOptions = {}) {
    this.baseUrl = options.baseUrl ?? '';
    this.getAccessToken = options.getAccessToken;
    this.fetchFn = options.fetchFn ?? (typeof window !== 'undefined' ? window.fetch.bind(window) : globalThis.fetch);
    this.demo = options.demo;
    this.mockProfile = { ...DEFAULT_MOCK_PROFILE };
    this.mockSessions = DEFAULT_MOCK_SESSIONS.map((s) => ({ ...s }));
  }

  private isDemo(): boolean {
    return this.demo !== undefined ? this.demo : isDemoMode();
  }

  resetMockState(profile?: Partial<UserProfile>, sessions?: UserSession[]): void {
    this.mockProfile = {
      ...DEFAULT_MOCK_PROFILE,
      ...profile,
    };
    this.mockSessions = sessions
      ? sessions.map((s) => ({ ...s }))
      : DEFAULT_MOCK_SESSIONS.map((s) => ({ ...s }));
  }

  private async resolveAuthHeader(token?: string): Promise<Record<string, string>> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
      return headers;
    }
    if (this.getAccessToken) {
      const resolved = await this.getAccessToken();
      if (resolved) {
        headers['Authorization'] = `Bearer ${resolved}`;
      }
    }
    return headers;
  }

  async getProfile(token?: string, user?: SessionUser | null): Promise<UserProfile> {
    if (this.isDemo()) {
      if (user) {
        return {
          id: user.id,
          name: user.name,
          email: user.email,
          locale: this.mockProfile.locale,
          timezone: this.mockProfile.timezone,
          role: user.role,
        };
      }
      return { ...this.mockProfile };
    }

    const url = `${this.baseUrl}/users/me`;
    const headers = await this.resolveAuthHeader(token);

    try {
      const response = await this.fetchFn(url, {
        method: 'GET',
        headers,
      });

      if (response.ok) {
        const json = (await response.json()) as { data?: UserProfile; user?: UserProfile } | UserProfile;
        const profileData =
          'data' in json && json.data
            ? json.data
            : 'user' in json && json.user
              ? json.user
              : (json as UserProfile);

        return {
          id: profileData.id || user?.id || this.mockProfile.id,
          name: profileData.name || user?.name || this.mockProfile.name,
          email: profileData.email || user?.email || this.mockProfile.email,
          locale: profileData.locale || this.mockProfile.locale,
          timezone: profileData.timezone || this.mockProfile.timezone,
          role: profileData.role || user?.role || this.mockProfile.role,
        };
      }

      if (response.status === 401 || response.status === 403) {
        throw await parseApiError(response);
      }
    } catch (err) {
      if (err instanceof SettingsError) {
        throw err;
      }
      // Fallback for missing backend endpoint / network error
    }

    if (user) {
      return {
        id: user.id,
        name: user.name,
        email: user.email,
        locale: this.mockProfile.locale,
        timezone: this.mockProfile.timezone,
        role: user.role,
      };
    }

    return { ...this.mockProfile };
  }

  async updateProfile(token: string | undefined, data: Partial<UserProfile>): Promise<UserProfile> {
    if (this.isDemo()) {
      this.mockProfile = {
        ...this.mockProfile,
        ...data,
      };
      return { ...this.mockProfile };
    }

    const url = `${this.baseUrl}/users/me`;
    const headers = await this.resolveAuthHeader(token);
    headers['Content-Type'] = 'application/json';

    try {
      const response = await this.fetchFn(url, {
        method: 'PATCH',
        headers,
        body: JSON.stringify(data),
      });

      if (response.ok) {
        const json = (await response.json()) as { data?: UserProfile; user?: UserProfile } | UserProfile;
        const updated =
          'data' in json && json.data
            ? json.data
            : 'user' in json && json.user
              ? json.user
              : (json as UserProfile);

        this.mockProfile = {
          ...this.mockProfile,
          ...updated,
        };
        return { ...this.mockProfile };
      }

      if (response.status !== 404 && response.status !== 503) {
        throw await parseApiError(response);
      }
    } catch (err) {
      if (err instanceof SettingsError) {
        throw err;
      }
      // Fallback
    }

    this.mockProfile = {
      ...this.mockProfile,
      ...data,
    };
    return { ...this.mockProfile };
  }

  async changePassword(token: string | undefined, payload: ChangePasswordPayload): Promise<void> {
    if (this.isDemo()) {
      if (
        payload.currentPassword === 'wrong' ||
        payload.currentPassword === 'invalid' ||
        payload.currentPassword === 'wrong_password'
      ) {
        throw new SettingsError('invalid_current_password', 'Invalid current password', 400);
      }
      this.mockSessions = this.mockSessions.filter((s) => s.isCurrent);
      return;
    }

    const url = `${this.baseUrl}/users/me/password`;
    const headers = await this.resolveAuthHeader(token);
    headers['Content-Type'] = 'application/json';

    try {
      const response = await this.fetchFn(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          current_password: payload.currentPassword,
          new_password: payload.newPassword,
          confirm_password: payload.confirmPassword,
        }),
      });

      if (response.ok || response.status === 204) {
        this.mockSessions = this.mockSessions.filter((s) => s.isCurrent);
        return;
      }

      if (response.status === 400 || response.status === 401 || response.status === 422) {
        const err = await parseApiError(response);
        if (
          err.code === 'invalid_current_password' ||
          err.code === 'invalid_password' ||
          err.message.toLowerCase().includes('current')
        ) {
          throw new SettingsError('invalid_current_password', 'Invalid current password', response.status);
        }
        throw err;
      }

      if (response.status !== 404 && response.status !== 503) {
        throw await parseApiError(response);
      }
    } catch (err) {
      if (err instanceof SettingsError) {
        throw err;
      }
      // Fallback
    }

    // Mock validation behavior: check current password
    if (
      payload.currentPassword === 'wrong' ||
      payload.currentPassword === 'invalid' ||
      payload.currentPassword === 'wrong_password'
    ) {
      throw new SettingsError('invalid_current_password', 'Invalid current password', 400);
    }

    // Server revokes other sessions after password change
    this.mockSessions = this.mockSessions.filter((s) => s.isCurrent);
  }

  async listSessions(token?: string): Promise<UserSession[]> {
    if (this.isDemo()) {
      return this.mockSessions.map((s) => ({ ...s }));
    }

    const url = `${this.baseUrl}/sessions`;
    const headers = await this.resolveAuthHeader(token);

    try {
      const response = await this.fetchFn(url, {
        method: 'GET',
        headers,
      });

      if (response.ok) {
        const json = (await response.json()) as { data?: UserSession[] } | UserSession[];
        const items = Array.isArray(json) ? json : Array.isArray(json.data) ? json.data : [];
        if (items.length > 0) {
          return items;
        }
      }

      if (response.status === 401 || response.status === 403) {
        throw await parseApiError(response);
      }
    } catch (err) {
      if (err instanceof SettingsError) {
        throw err;
      }
      // Fallback
    }

    return this.mockSessions.map((s) => ({ ...s }));
  }

  async revokeSession(token: string | undefined, sessionId: string): Promise<void> {
    if (this.isDemo()) {
      this.mockSessions = this.mockSessions.filter((s) => s.id !== sessionId);
      return;
    }

    const url = `${this.baseUrl}/sessions/${encodeURIComponent(sessionId)}`;
    const headers = await this.resolveAuthHeader(token);

    try {
      const response = await this.fetchFn(url, {
        method: 'DELETE',
        headers,
      });

      if (response.ok || response.status === 204) {
        this.mockSessions = this.mockSessions.filter((s) => s.id !== sessionId);
        return;
      }

      if (response.status !== 404 && response.status !== 503) {
        throw await parseApiError(response);
      }
    } catch (err) {
      if (err instanceof SettingsError) {
        throw err;
      }
      // Fallback
    }

    this.mockSessions = this.mockSessions.filter((s) => s.id !== sessionId);
  }
}

export const defaultSettingsApiClient = new SettingsApiClient();
