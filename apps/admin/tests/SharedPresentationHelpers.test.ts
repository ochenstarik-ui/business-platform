import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { changeLanguage } from '@krona/config/i18n';
import { formatSafeDate } from '../src/crm/format-safe-date.js';
import { isUnavailable } from '../src/errors/is-unavailable.js';
import { ApiError } from '../src/crm/contacts-api-client.js';

const SOURCE_ROOT = join(process.cwd(), 'apps/admin/src');

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(?:ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}

function definitions(pattern: RegExp): string[] {
  return sourceFiles(SOURCE_ROOT).flatMap((path) => {
    const source = readFileSync(path, 'utf8');
    const repoPath = relative(process.cwd(), path).split(sep).join('/');
    return pattern.test(source) ? [repoPath] : [];
  });
}

describe('shared admin presentation helpers', () => {
  afterEach(async () => {
    await changeLanguage('ru');
  });

  it('keeps isUnavailable and formatSafeDate in one source file each', () => {
    const unavailableFiles = definitions(/(?:export\s+)?function\s+isUnavailable\s*\(/);
    const dateFiles = definitions(/(?:export\s+)?function\s+formatSafeDate\s*\(/);

    expect(unavailableFiles, `isUnavailable definitions: ${unavailableFiles.join(', ')}`).toEqual([
      'apps/admin/src/errors/is-unavailable.ts',
    ]);
    expect(dateFiles, `formatSafeDate definitions: ${dateFiles.join(', ')}`).toEqual([
      'apps/admin/src/crm/format-safe-date.ts',
    ]);
  });

  it('distinguishes unavailable API failures from ordinary failures', () => {
    expect(isUnavailable(new ApiError('gateway_error', 'gateway error', 503))).toBe(true);
    expect(isUnavailable(new ApiError('records_unavailable', 'records unavailable', 500))).toBe(true);
    expect(isUnavailable(new ApiError('internal_error', 'internal error', 500))).toBe(false);
  });

  it('formats a date in the interface locale and UTC, and preserves invalid input', async () => {
    await changeLanguage('ru');
    expect(formatSafeDate('2026-01-01T23:30:00-02:00')).toContain('2 января 2026');

    await changeLanguage('en');
    expect(formatSafeDate('2026-01-01T23:30:00-02:00')).toContain('January 2, 2026');
    expect(formatSafeDate('not-a-date')).toBe('not-a-date');
  });
});
