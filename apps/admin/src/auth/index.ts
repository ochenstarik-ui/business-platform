export { AuthContext, AuthProvider } from './AuthContext.js';
export type { AuthContextValue, AuthProviderProps } from './AuthContext.js';

export { useAuth, useAuthSafe } from './useAuth.js';

export { AuthClient, AuthError, defaultAuthClient } from './auth-client.js';
export type { AuthClientOptions } from './auth-client.js';

export { registerAuthResources, extraCommonRu, extraCommonEn } from './i18n-resources.js';

export type {
  AuthClientInterface,
  AuthCredentials,
  AuthState,
  AuthStatus,
  AuthTokens,
  DomainLookupResult,
  SessionUser,
} from './types.js';
