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
  domain?: string | undefined;
  email: string;
  password: string;
}

export interface DomainLookupResult {
  domain: string;
  tenantName: string;
  defaultLocale?: string | undefined;
}

export interface AuthClientInterface {
  lookupDomain(domain: string): Promise<DomainLookupResult>;
  login(): Promise<{ user: SessionUser; tokens: AuthTokens }>;
  login(credentials: AuthCredentials): Promise<{ user: SessionUser; tokens: AuthTokens }>;
  login(email: string, password: string): Promise<{ user: SessionUser; tokens: AuthTokens }>;
  login(
    domain: string,
    email: string,
    password: string,
  ): Promise<{ user: SessionUser; tokens: AuthTokens }>;
  login(
    domainOrEmailOrCredentials?: string | AuthCredentials,
    emailOrPassword?: string,
    password?: string,
  ): Promise<{ user: SessionUser; tokens: AuthTokens }>;
  refresh(refreshToken?: string): Promise<AuthTokens>;
  logout(accessToken?: string): Promise<void>;
  getContext(accessToken?: string): Promise<SessionUser>;
}
