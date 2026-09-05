import type { SessionUser } from '../auth/types.js';

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  locale: string;
  timezone: string;
  role: string;
}

export interface ChangePasswordPayload {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

export interface UserSession {
  id: string;
  device: string;
  browser: string;
  os: string;
  ipAddress: string;
  createdAt: string;
  lastActiveAt: string;
  isCurrent: boolean;
}

export type PasswordStrengthLevel = 'weak' | 'medium' | 'strong';

export interface PasswordStrengthResult {
  level: PasswordStrengthLevel;
  score: number;
  labelKey: string;
  isValidMinLength: boolean;
}

export interface SettingsClientInterface {
  getProfile(token?: string, user?: SessionUser | null): Promise<UserProfile>;
  updateProfile(token: string | undefined, data: Partial<UserProfile>): Promise<UserProfile>;
  changePassword(token: string | undefined, payload: ChangePasswordPayload): Promise<void>;
  listSessions(token?: string): Promise<UserSession[]>;
  revokeSession(token: string | undefined, sessionId: string): Promise<void>;
}
