import type { AuthClientInterface, AuthCredentials, AuthTokens, SessionUser } from '../auth/types.js';

export const DEMO_USER: SessionUser = {
  id: '01JDEMO0000000000000000001',
  email: 'demo@krona.local',
  name: 'Demo User',
  role: 'admin',
  tenantId: '01JDEMO0000000000000000000',
  permissions: ['*'],
};

export const DEMO_TOKENS: AuthTokens = {
  accessToken: 'demo-access-token',
  refreshToken: 'demo-refresh-token',
  accessExpiresAt: 1893456000000,
  refreshExpiresAt: 1924992000000,
};

export function isDemoMode(): boolean {
  throw new Error('Not implemented');
}

export function setDemoMode(_enabled?: boolean): void {
  throw new Error('Not implemented');
}

export function getDemoUser(): SessionUser {
  throw new Error('Not implemented');
}

export function getDemoTokens(): AuthTokens {
  throw new Error('Not implemented');
}

export class DemoAuthClient implements AuthClientInterface {
  async login(_credentials: AuthCredentials): Promise<{ user: SessionUser; tokens: AuthTokens }>;
  async login(_email: string, _password: string): Promise<{ user: SessionUser; tokens: AuthTokens }>;
  async login(
    _emailOrCredentials: string | AuthCredentials,
    _maybePassword?: string,
  ): Promise<{ user: SessionUser; tokens: AuthTokens }> {
    throw new Error('Not implemented');
  }

  async refresh(_refreshToken: string): Promise<AuthTokens> {
    throw new Error('Not implemented');
  }

  async logout(_accessToken: string): Promise<void> {
    throw new Error('Not implemented');
  }

  async getContext(_accessToken: string): Promise<SessionUser> {
    throw new Error('Not implemented');
  }
}

export const defaultDemoAuthClient = new DemoAuthClient();
