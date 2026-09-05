export {
  ProfileSettingsScreen,
  type ProfileSettingsScreenProps,
} from './ProfileSettingsScreen.js';

export {
  SettingsApiClient,
  defaultSettingsApiClient,
  SettingsError,
  calculatePasswordStrength,
  type SettingsApiClientOptions,
} from './settings-api-client.js';

export type {
  UserProfile,
  ChangePasswordPayload,
  UserSession,
  PasswordStrengthLevel,
  PasswordStrengthResult,
  SettingsClientInterface,
} from './types.js';
