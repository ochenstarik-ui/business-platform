/* eslint-disable boundaries/dependencies */
import {
  type Result,
  type ValidationError,
} from '@krona/core';

export const NOTIFICATION_ENV: Readonly<{
  mode: 'NOTIFICATION_MODE';
  digestAt: 'NOTIFICATION_DIGEST_AT';
  quietFrom: 'NOTIFICATION_QUIET_FROM';
  quietTo: 'NOTIFICATION_QUIET_TO';
  maxPerHour: 'NOTIFICATION_MAX_PER_HOUR';
  mutedEvents: 'NOTIFICATION_MUTED_EVENTS';
}> = Object.freeze({
  mode: 'NOTIFICATION_MODE',
  digestAt: 'NOTIFICATION_DIGEST_AT',
  quietFrom: 'NOTIFICATION_QUIET_FROM',
  quietTo: 'NOTIFICATION_QUIET_TO',
  maxPerHour: 'NOTIFICATION_MAX_PER_HOUR',
  mutedEvents: 'NOTIFICATION_MUTED_EVENTS',
});

export type NotificationMode = 'instant' | 'digest' | 'off';

export type NotificationConfig = Readonly<{
  mode: NotificationMode;
  digestAt: string;
  quietFrom: string;
  quietTo: string;
  maxPerHour: number;
  mutedEvents: readonly string[];
}>;

export const DEFAULT_NOTIFICATION_MODE: NotificationMode = 'instant';
export const DEFAULT_NOTIFICATION_DIGEST_AT = '09:00';
export const DEFAULT_NOTIFICATION_QUIET_FROM = '';
export const DEFAULT_NOTIFICATION_QUIET_TO = '';
export const DEFAULT_NOTIFICATION_MAX_PER_HOUR = 20;
export const DEFAULT_NOTIFICATION_MUTED_EVENTS: readonly string[] = Object.freeze([]);

export const NOTIFICATION_MODES: readonly NotificationMode[] = Object.freeze([
  'instant',
  'digest',
  'off',
]);

export const NOTIFICATION_MAX_PER_HOUR_MIN = 1;
export const NOTIFICATION_MAX_PER_HOUR_MAX = 1000;

export const DEFAULT_NOTIFICATION_CONFIG: NotificationConfig = Object.freeze({
  mode: DEFAULT_NOTIFICATION_MODE,
  digestAt: DEFAULT_NOTIFICATION_DIGEST_AT,
  quietFrom: DEFAULT_NOTIFICATION_QUIET_FROM,
  quietTo: DEFAULT_NOTIFICATION_QUIET_TO,
  maxPerHour: DEFAULT_NOTIFICATION_MAX_PER_HOUR,
  mutedEvents: DEFAULT_NOTIFICATION_MUTED_EVENTS,
});

export function readNotificationConfig(
  _env?: Readonly<Record<string, string | undefined>>,
): Result<NotificationConfig, ValidationError> {
  throw new Error('не реализовано');
}
