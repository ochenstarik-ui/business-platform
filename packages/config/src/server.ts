/**
 * @krona/config (server entry point)
 * Shared configuration constants, design tokens, and theme helpers without React.
 */
export const KRONA_CONFIG_VERSION = '0.1.0';

export * from './theme/types.js';
export * from './theme/palette.js';
export * from './theme/themes.js';
export * from './theme/tokens.js';
import type { ResolvedTheme, ThemePreference } from './theme/types.js';

export const DEFAULT_THEME_STORAGE_KEY = 'krona-theme';

export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark = false,
): ResolvedTheme {
  if (preference === 'system') {
    return systemPrefersDark ? 'dark' : 'soft-light';
  }
  if (preference === 'light' || preference === 'dark' || preference === 'soft-light') {
    return preference;
  }
  return 'soft-light';
}

export const ThemeContext: unknown = null;
export * from './env.js';
export * from './redact.js';
export * from './database-url.js';
export * from './env-typed.js';
export * from './redis-url.js';
export * from './env-enum.js';
export * from './redact-url.js';
export * from './env-json.js';
export * from './kv-list.js';
export * from './bytes.js';
export * from './cors-origins.js';
export * from './merge-layers.js';
export * from './freeze-deep.js';
export * from './env-overrides.js';
export * from './get-path.js';
export * from './set-path.js';
export * from './settings-schema.js';
export * from './settings-values.js';
export * from './settings-diff.js';
export * from './settings-storage.js';
export * from './settings-defaults.js';
export * from './settings-engine.js';
export * from './settings-migrate.js';
export type { SettingsValue } from './settings-storage.js';
export * from './tenant-base-domain.js';
export * from './smtp-config.js';
export * from './password-reset-config.js';
export * from './reset-link.js';
export * from './password-policy-config.js';
export * from './cabinet-url.js';
export * from './session-ttl.js';
export * from './login-throttle-config.js';
export * from './request-rate-limit.js';
export * from './logging-config.js';
export * from './file-storage-config.js';
export * from './notification-config.js';
export * from './request-limits.js';
export * from './retention-config.js';
export * from './secrets-config.js';
