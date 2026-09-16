/* eslint-disable boundaries/dependencies */
import {
  type Result,
  type ValidationError,
} from '@krona/core';

export const RETENTION_ENV: Readonly<{
  retentionDays: 'ATTACHMENT_RETENTION_DAYS';
  trashRetentionDays: 'ATTACHMENT_TRASH_RETENTION_DAYS';
  orphanGraceHours: 'ATTACHMENT_ORPHAN_GRACE_HOURS';
}> = Object.freeze({
  retentionDays: 'ATTACHMENT_RETENTION_DAYS',
  trashRetentionDays: 'ATTACHMENT_TRASH_RETENTION_DAYS',
  orphanGraceHours: 'ATTACHMENT_ORPHAN_GRACE_HOURS',
});

export const ATTACHMENT_RETENTION_ENV = RETENTION_ENV;

export type RetentionConfig = Readonly<{
  retentionMs: number;
  trashRetentionMs: number;
  orphanGraceMs: number;
}>;

export type AttachmentRetentionConfig = RetentionConfig;

export const DEFAULT_RETENTION_DAYS = 365;
export const DEFAULT_ATTACHMENT_RETENTION_DAYS = DEFAULT_RETENTION_DAYS;

export const DEFAULT_TRASH_RETENTION_DAYS = 30;
export const DEFAULT_ATTACHMENT_TRASH_RETENTION_DAYS = DEFAULT_TRASH_RETENTION_DAYS;

export const DEFAULT_ORPHAN_GRACE_HOURS = 24;
export const DEFAULT_ATTACHMENT_ORPHAN_GRACE_HOURS = DEFAULT_ORPHAN_GRACE_HOURS;

export const RETENTION_DAYS_MIN = 1;
export const RETENTION_DAYS_MAX = 3650;
export const ATTACHMENT_RETENTION_DAYS_MIN = RETENTION_DAYS_MIN;
export const ATTACHMENT_RETENTION_DAYS_MAX = RETENTION_DAYS_MAX;

export const TRASH_RETENTION_DAYS_MIN = 1;
export const TRASH_RETENTION_DAYS_MAX = 365;
export const ATTACHMENT_TRASH_RETENTION_DAYS_MIN = TRASH_RETENTION_DAYS_MIN;
export const ATTACHMENT_TRASH_RETENTION_DAYS_MAX = TRASH_RETENTION_DAYS_MAX;

export const ORPHAN_GRACE_HOURS_MIN = 1;
export const ORPHAN_GRACE_HOURS_MAX = 720;
export const ATTACHMENT_ORPHAN_GRACE_HOURS_MIN = ORPHAN_GRACE_HOURS_MIN;
export const ATTACHMENT_ORPHAN_GRACE_HOURS_MAX = ORPHAN_GRACE_HOURS_MAX;

export const MS_PER_HOUR = 60 * 60 * 1000;
export const MS_PER_DAY = 24 * MS_PER_HOUR;

export const DEFAULT_RETENTION_MS = DEFAULT_RETENTION_DAYS * MS_PER_DAY;
export const DEFAULT_TRASH_RETENTION_MS = DEFAULT_TRASH_RETENTION_DAYS * MS_PER_DAY;
export const DEFAULT_ORPHAN_GRACE_MS = DEFAULT_ORPHAN_GRACE_HOURS * MS_PER_HOUR;

export const DEFAULT_RETENTION_CONFIG: RetentionConfig = Object.freeze({
  retentionMs: DEFAULT_RETENTION_MS,
  trashRetentionMs: DEFAULT_TRASH_RETENTION_MS,
  orphanGraceMs: DEFAULT_ORPHAN_GRACE_MS,
});

export function readRetentionConfig(
  _env?: Readonly<Record<string, string | undefined>>,
): Result<RetentionConfig, ValidationError> {
  throw new Error('не реализовано');
}

export const readAttachmentRetentionConfig = readRetentionConfig;
