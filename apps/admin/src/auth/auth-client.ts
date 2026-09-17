import type { AuthClientInterface, AuthCredentials, AuthTokens, DomainLookupResult, SessionUser } from './types.js';
import { getDemoTokens, getDemoUser, isDemoMode } from '../demo/index.js';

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

export interface AuthClientOptions {
  baseUrl?: string | undefined;
  domainUrl?: string | undefined;
  loginUrl?: string | undefined;
  refreshUrl?: string | undefined;
  logoutUrl?: string | undefined;
  contextUrl?: string | undefined;
  fetchFn?: typeof fetch | undefined;
  demo?: boolean | undefined;
}

export class AuthClient implements AuthClientInterface {
  private readonly baseUrl: string;
  private readonly domainUrl: string;
  private readonly loginUrl: string;
  private readonly refreshUrl: string;
  private readonly logoutUrl: string;
  private readonly contextUrl: string;
  private readonly fetchFn?: typeof fetch | undefined;
  private readonly demo?: boolean | undefined;

  constructor(options?: AuthClientOptions | undefined) {
    this.baseUrl = options?.baseUrl ?? '';
    this.domainUrl = options?.domainUrl ?? `${this.baseUrl}/sessions/domain`;
    this.loginUrl = options?.loginUrl ?? `${this.baseUrl}/sessions`;
    this.refreshUrl = options?.refreshUrl ?? `${this.baseUrl}/sessions/refresh`;
    this.logoutUrl = options?.logoutUrl ?? `${this.baseUrl}/sessions/current`;
    this.contextUrl = options?.contextUrl ?? `${this.baseUrl}/context`;
    this.fetchFn = options?.fetchFn;
    this.demo = options?.demo;
  }

  private async fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const fn = this.fetchFn ?? (typeof fetch !== 'undefined' ? fetch : undefined);
    if (!fn) {
      throw new AuthError('network_error', 'Fetch API is not available in current environment');
    }
    try {
      return await fn(input, init);
    } catch (error) {
      if (error instanceof AuthError) throw error;
      throw new AuthError(
        'network_error',
        error instanceof Error ? error.message : 'Network error during authorization request',
      );
    }
  }

  private isDemo(): boolean {
    return this.demo !== undefined ? this.demo : isDemoMode();
  }

  async lookupDomain(_domain: string): Promise<DomainLookupResult> {
    throw new Error('Not implemented');
  }

  async login(): Promise<{ user: SessionUser; tokens: AuthTokens }>;
  async login(credentials: AuthCredentials): Promise<{ user: SessionUser; tokens: AuthTokens }>;
  async login(email: string, password: string): Promise<{ user: SessionUser; tokens: AuthTokens }>;
  async login(
    domain: string,
    email: string,
    password: string,
  ): Promise<{ user: SessionUser; tokens: AuthTokens }>;
  async login(
    emailOrCredentials?: string | AuthCredentials,
    maybePassword?: string,
  ): Promise<{ user: SessionUser; tokens: AuthTokens }> {
    if (this.isDemo()) {
      return {
        user: getDemoUser(),
        tokens: getDemoTokens(),
      };
    }

    if (!emailOrCredentials) {
      throw new AuthError('required_fields', 'Email and password are required');
    }

    const email =
      typeof emailOrCredentials === 'string'
        ? emailOrCredentials.trim()
        : emailOrCredentials.email.trim();
    const password =
      typeof emailOrCredentials === 'string' ? (maybePassword ?? '') : emailOrCredentials.password;

    if (!email || !password) {
      throw new AuthError('required_fields', 'Email and password are required');
    }

    const response = await this.fetch(this.loginUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({ email, password }),
    });

    if (response.ok) {
      const data = (await response.json()) as {
        user?: SessionUser | undefined;
        access_token?: string | undefined;
        refresh_token?: string | undefined;
        access_expires_at?: string | number | undefined;
        refresh_expires_at?: string | number | undefined;
        tokens?: AuthTokens | undefined;
      };

      if (data.tokens && data.user) {
        return { user: data.user, tokens: data.tokens };
      }

      if (data.access_token && data.refresh_token) {
        const accessExp = data.access_expires_at
          ? new Date(data.access_expires_at).getTime()
          : Date.now() + 15 * 60 * 1000;
        const refreshExp = data.refresh_expires_at
          ? new Date(data.refresh_expires_at).getTime()
          : Date.now() + 30 * 24 * 60 * 60 * 1000;

        const resolvedUser: SessionUser = data.user ?? {
          id: 'user',
          email,
          name: email.split('@')[0] ?? 'User',
          role: 'admin',
          tenantId: 'tenant',
          permissions: [],
        };

        return {
          user: resolvedUser,
          tokens: {
            accessToken: data.access_token,
            refreshToken: data.refresh_token,
            accessExpiresAt: accessExp,
            refreshExpiresAt: refreshExp,
          },
        };
      }

      throw new AuthError('invalid_response', 'Malformed authentication response from server');
    }

    let errorBody: { status?: string; message?: string; error?: string } | undefined;
    try {
      errorBody = (await response.json()) as { status?: string; message?: string; error?: string };
    } catch {
      // Body may not be json or might be empty
    }

    if (
      response.status === 429 ||
      errorBody?.status === 'too_many_requests' ||
      errorBody?.error === 'too_many_requests'
    ) {
      throw new AuthError(
        'too_many_requests',
        errorBody?.message ?? 'Too many login attempts. Please wait a moment before trying again',
        response.status,
      );
    }

    if (response.status === 400 || response.status === 401 || response.status === 403) {
      throw new AuthError(
        'invalid_credentials',
        errorBody?.message ?? 'Invalid email or password',
        response.status,
      );
    }

    throw new AuthError(
      'server_error',
      errorBody?.message ?? `Authorization server error: ${response.status}`,
      response.status,
    );
  }

  async refresh(refreshToken?: string): Promise<AuthTokens> {
    if (this.isDemo()) {
      return getDemoTokens();
    }

    if (!refreshToken) {
      throw new AuthError('invalid_session', 'Refresh token is required');
    }

    const response = await this.fetch(this.refreshUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });

    if (response.ok) {
      const data = (await response.json()) as {
        access_token: string;
        refresh_token: string;
        access_expires_at: string | number;
        refresh_expires_at: string | number;
      };

      return {
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        accessExpiresAt: new Date(data.access_expires_at).getTime(),
        refreshExpiresAt: new Date(data.refresh_expires_at).getTime(),
      };
    }

    let errorBody: { status?: string; message?: string; error?: string } | undefined;
    try {
      errorBody = (await response.json()) as { status?: string; message?: string; error?: string };
    } catch {
      // Body may not be json or might be empty
    }

    if (
      response.status === 429 ||
      errorBody?.status === 'too_many_requests' ||
      errorBody?.error === 'too_many_requests'
    ) {
      throw new AuthError(
        'too_many_requests',
        errorBody?.message ?? 'Too many requests. Please wait a moment before trying again',
        response.status,
      );
    }

    const isCompromised =
      errorBody?.status === 'session_compromised' ||
      errorBody?.error === 'session_compromised' ||
      (typeof errorBody?.message === 'string' &&
        /compromis|reuse detected|reused/i.test(errorBody.message));

    if (isCompromised) {
      throw new AuthError(
        'session_compromised',
        errorBody?.message ?? 'Session terminated for security reasons. Please log in again',
        response.status,
      );
    }

    if (response.status === 401 || response.status === 403) {
      throw new AuthError(
        'invalid_session',
        errorBody?.message ?? 'Session revoked or expired',
        response.status,
      );
    }

    throw new AuthError(
      'server_error',
      errorBody?.message ?? `Authorization server error during refresh: ${response.status}`,
      response.status,
    );
  }

  async logout(accessToken?: string): Promise<void> {
    if (this.isDemo()) return Promise.resolve();
    if (!accessToken) return;

    try {
      await this.fetch(this.logoutUrl, {
        method: 'DELETE',
        headers: {
          authorization: `Bearer ${accessToken}`,
        },
      });
    } catch {
      // Network errors during logout do not block client session clearance
    }
  }

  async getContext(accessToken?: string): Promise<SessionUser> {
    if (this.isDemo()) {
      return getDemoUser();
    }

    if (!accessToken) {
      throw new AuthError('invalid_session', 'Access token is required');
    }

    const response = await this.fetch(this.contextUrl, {
      method: 'GET',
      headers: {
        authorization: `Bearer ${accessToken}`,
        accept: 'application/json',
      },
    });

    if (response.ok) {
      const data = (await response.json()) as {
        tenantId: string;
        userId: string;
        roles: string[];
        permissions: string[];
        locale?: string | undefined;
      };

      return {
        id: data.userId,
        email: 'user@krona.local',
        name: 'User',
        role: data.roles[0] ?? 'admin',
        tenantId: data.tenantId,
        permissions: data.permissions ?? [],
      };
    }

    if (response.status === 401 || response.status === 403) {
      throw new AuthError('invalid_session', 'Session is invalid or expired', response.status);
    }

    throw new AuthError(
      'server_error',
      `Authorization server error during getContext: ${response.status}`,
      response.status,
    );
  }
}

export const defaultAuthClient = new AuthClient();
