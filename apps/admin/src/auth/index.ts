export { AuthContext, AuthProvider } from './AuthContext.js';
export type { AuthContextValue, AuthProviderProps } from './AuthContext.js';

export { useAuth, useAuthSafe } from './useAuth.js';

export { AuthClient, AuthError, DEMO_ACCOUNTS, defaultAuthClient } from './auth-client.js';
export type { AuthClientOptions, DemoAccount } from './auth-client.js';

export type {
  AuthClientInterface,
  AuthCredentials,
  AuthState,
  AuthStatus,
  AuthTokens,
  SessionUser,
} from './types.js';
