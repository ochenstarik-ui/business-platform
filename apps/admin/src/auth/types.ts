/**
 * Authentication and session types for Krona Admin SPA.
 */

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: string;
  tenantId: string;
  permissions: string[];
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: number;
  refreshExpiresAt: number;
}

export type AuthStatus = 'unauthenticated' | 'authenticating' | 'authenticated' | 'refreshing';

export interface AuthState {
  user: SessionUser | null;
  tokens: AuthTokens | null;
  status: AuthStatus;
  error: string | null;
}

export interface AuthCredentials {
  email: string;
  password: string;
}

export interface AuthClientInterface {
  login(): Promise<{ user: SessionUser; tokens: AuthTokens }>;
  login(credentials: AuthCredentials): Promise<{ user: SessionUser; tokens: AuthTokens }>;
  login(email: string, password: string): Promise<{ user: SessionUser; tokens: AuthTokens }>;
  login(
    emailOrCredentials?: string | AuthCredentials,
    password?: string,
  ): Promise<{ user: SessionUser; tokens: AuthTokens }>;
  refresh(refreshToken?: string): Promise<AuthTokens>;
  logout(accessToken?: string): Promise<void>;
  getContext(accessToken?: string): Promise<SessionUser>;
}
