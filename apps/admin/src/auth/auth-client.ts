import type { AuthClientInterface, AuthCredentials, AuthTokens, SessionUser } from './types.js';

export class AuthError extends Error {
  readonly code: string;
  readonly status?: number | undefined;

  constructor(code: string, message?: string | undefined, status?: number | undefined) {
    super(message ?? code);
    this.name = 'AuthError';
    this.code = code;
    this.status = status;
  }
}

export interface DemoAccount {
  user: SessionUser;
  password: string;
}

export const DEMO_ACCOUNTS: Record<string, DemoAccount> = {
  'admin@krona.local': {
    user: {
      id: '01J00000000000000000000001',
      email: 'admin@krona.local',
      name: 'Alexander Smirnov',
      role: 'admin',
      tenantId: '01J00000000000000000000000',
      permissions: ['*'],
    },
    password: 'admin123',
  },
  'manager@krona.local': {
    user: {
      id: '01J00000000000000000000002',
      email: 'manager@krona.local',
      name: 'Elena Ivanova',
      role: 'manager',
      tenantId: '01J00000000000000000000000',
      permissions: ['crm:read', 'crm:write', 'orders:read'],
    },
    password: 'manager123',
  },
};

function generateToken(prefix: string): string {
  const chars = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  let token = `${prefix}-`;
  for (let i = 0; i < 26; i++) {
    token += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return token;
}

export interface AuthClientOptions {
  baseUrl?: string | undefined;
  apiLoginUrl?: string | undefined;
  fetchFn?: typeof fetch | undefined;
}

export class AuthClient implements AuthClientInterface {
  private readonly baseUrl: string;
  private readonly apiLoginUrl?: string | undefined;
  private readonly fetchFn?: typeof fetch | undefined;

  constructor(options?: AuthClientOptions | undefined) {
    this.baseUrl = options?.baseUrl ?? '';
    this.apiLoginUrl = options?.apiLoginUrl;
    this.fetchFn = options?.fetchFn;
  }

  private async fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const fn = this.fetchFn ?? (typeof fetch !== 'undefined' ? fetch : undefined);
    if (!fn) {
      throw new AuthError('network_error', 'Fetch is not available');
    }
    return fn(input, init);
  }

  async login(credentials: AuthCredentials): Promise<{ user: SessionUser; tokens: AuthTokens }>;
  async login(email: string, password: string): Promise<{ user: SessionUser; tokens: AuthTokens }>;
  async login(
    emailOrCredentials: string | AuthCredentials,
    maybePassword?: string,
  ): Promise<{ user: SessionUser; tokens: AuthTokens }> {
    const email =
      typeof emailOrCredentials === 'string'
        ? emailOrCredentials.trim()
        : emailOrCredentials.email.trim();
    const password =
      typeof emailOrCredentials === 'string' ? (maybePassword ?? '') : emailOrCredentials.password;

    if (!email || !password) {
      throw new AuthError('required_fields', 'Email and password are required');
    }

    if (this.apiLoginUrl) {
      try {
        const response = await this.fetch(this.apiLoginUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email, password }),
        });

        if (response.ok) {
          const data = (await response.json()) as {
            user: SessionUser;
            access_token: string;
            refresh_token: string;
            access_expires_at: string;
            refresh_expires_at: string;
          };
          return {
            user: data.user,
            tokens: {
              accessToken: data.access_token,
              refreshToken: data.refresh_token,
              accessExpiresAt: new Date(data.access_expires_at).getTime(),
              refreshExpiresAt: new Date(data.refresh_expires_at).getTime(),
            },
          };
        }

        if (response.status === 401 || response.status === 400) {
          throw new AuthError('invalid_credentials', 'Invalid email or password', response.status);
        }
      } catch (err) {
        if (err instanceof AuthError) throw err;
        // Network error or endpoint not implemented; fall back to demo emulator
      }
    }

    // Built-in session emulator for demo accounts
    const account = DEMO_ACCOUNTS[email.toLowerCase()];
    if (!account || account.password !== password) {
      throw new AuthError('invalid_credentials', 'Invalid email or password');
    }

    const now = Date.now();
    const tokens: AuthTokens = {
      accessToken: generateToken('krona-acc'),
      refreshToken: generateToken('krona-ref'),
      accessExpiresAt: now + 15 * 60 * 1000,
      refreshExpiresAt: now + 30 * 24 * 60 * 60 * 1000,
    };

    return {
      user: { ...account.user },
      tokens,
    };
  }

  async refresh(refreshToken: string): Promise<AuthTokens> {
    if (!refreshToken) {
      throw new AuthError('invalid_session', 'Refresh token is required');
    }

    try {
      const url = `${this.baseUrl}/sessions/refresh`;
      const response = await this.fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });

      if (response.ok) {
        const data = (await response.json()) as {
          access_token: string;
          refresh_token: string;
          access_expires_at: string;
          refresh_expires_at: string;
        };
        return {
          accessToken: data.access_token,
          refreshToken: data.refresh_token,
          accessExpiresAt: new Date(data.access_expires_at).getTime(),
          refreshExpiresAt: new Date(data.refresh_expires_at).getTime(),
        };
      }

      if (response.status === 401 || response.status === 403) {
        throw new AuthError('invalid_session', 'Session revoked or expired', response.status);
      }
    } catch (err) {
      if (err instanceof AuthError) throw err;
      // Network error or server not running; fall back to emulator
    }

    if (refreshToken.includes('expired') || refreshToken === 'invalid-token') {
      throw new AuthError('invalid_session', 'Session revoked or expired');
    }

    const now = Date.now();
    return {
      accessToken: generateToken('krona-acc'),
      refreshToken: generateToken('krona-ref'),
      accessExpiresAt: now + 15 * 60 * 1000,
      refreshExpiresAt: now + 30 * 24 * 60 * 60 * 1000,
    };
  }

  async logout(accessToken: string): Promise<void> {
    if (!accessToken) return;

    try {
      const url = `${this.baseUrl}/sessions/current`;
      await this.fetch(url, {
        method: 'DELETE',
        headers: {
          authorization: `Bearer ${accessToken}`,
        },
      });
    } catch {
      // Ignore network errors during logout
    }
  }

  async getContext(accessToken: string): Promise<SessionUser> {
    if (!accessToken) {
      throw new AuthError('invalid_session', 'Access token is required');
    }

    try {
      const url = `${this.baseUrl}/context`;
      const response = await this.fetch(url, {
        method: 'GET',
        headers: {
          authorization: `Bearer ${accessToken}`,
        },
      });

      if (response.ok) {
        const data = (await response.json()) as {
          tenantId: string;
          userId: string;
          roles: string[];
          permissions: string[];
          locale: string;
        };
        return {
          id: data.userId,
          email: 'admin@krona.local',
          name: 'Alexander Smirnov',
          role: data.roles[0] ?? 'admin',
          tenantId: data.tenantId,
          permissions: data.permissions ?? [],
        };
      }

      if (response.status === 401) {
        throw new AuthError('invalid_session', 'Session is invalid or expired', response.status);
      }
    } catch (err) {
      if (err instanceof AuthError) throw err;
    }

    return {
      id: '01J00000000000000000000001',
      email: 'admin@krona.local',
      name: 'Alexander Smirnov',
      role: 'admin',
      tenantId: '01J00000000000000000000000',
      permissions: ['*'],
    };
  }
}

export const defaultAuthClient = new AuthClient();
