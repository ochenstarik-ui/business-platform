import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

import { assertUlid, generateUlid, ValidationError } from '@krona/core';

import {
  mapRow,
  mapRows,
  rowsFrom,
  type MappedRows,
  type SkippedRow,
} from '../src/row-mapper.js';

const currentDir = dirname(fileURLToPath(import.meta.url));
const srcDir = resolve(currentDir, '../src');

describe('row-mapper: mapRows', () => {
  const validUlid1 = generateUlid();
  const validUlid2 = generateUlid();
  const validUlid3 = generateUlid();

  it('maps all valid rows into items with zero skipped count and empty skipped reasons', () => {
    const rows = [
      { id: validUlid1, name: 'First' },
      { id: validUlid2, name: 'Second' },
      { id: validUlid3, name: 'Third' },
    ];

    const result: MappedRows<{ id: string; name: string }> = mapRows(rows, (row) => ({
      id: assertUlid(row.id),
      name: row.name,
    }));

    expect(result.items).toHaveLength(3);
    expect(result.items[0]).toEqual({ id: validUlid1, name: 'First' });
    expect(result.items[1]).toEqual({ id: validUlid2, name: 'Second' });
    expect(result.items[2]).toEqual({ id: validUlid3, name: 'Third' });
    expect(result.skippedCount).toBe(0);
    expect(result.skippedReasons).toEqual([]);
  });

  it('incident reproduction: tolerates corrupted rows with non-ULID hex IDs, returns valid rows and reports skipped details', () => {
    // В базе было три записи; у двух опознаватель оказался шестнадцатеричной строкой
    const rows = [
      { id: validUlid1, title: 'Valid Position' },
      { id: '4a8b7c3d2e1f4a8b7c3d2e1f4a', title: 'Hex ID Position 1' },
      { id: 'deadbeef1234567890abcdef12', title: 'Hex ID Position 2' },
    ];

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const result = mapRows(rows, (row) => ({
        id: assertUlid(row.id),
        title: row.title,
      }));

      expect(result.items).toHaveLength(1);
      expect(result.items[0]?.id).toBe(validUlid1);
      expect(result.items[0]?.title).toBe('Valid Position');
      expect(result.skippedCount).toBe(2);
      expect(result.skippedReasons).toHaveLength(2);

      for (const skipped of result.skippedReasons) {
        const item: SkippedRow = skipped;
        expect(item.field).toBe('ulid');
        expect(item.reason).toBe('invalid_ulid');
      }
    } finally {
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });

  it('mutation guard 1: fails if corrupted row throws and kills the whole list', () => {
    const rows = [
      { id: validUlid1, value: 'ok' },
      { id: 'bad-hex-id', value: 'corrupted' },
    ];

    // Must NOT throw ValidationError or Error when mapping list with a bad row
    let result: MappedRows<{ id: string; value: string }> | undefined;
    expect(() => {
      result = mapRows(rows, (row) => ({
        id: assertUlid(row.id),
        value: row.value,
      }));
    }).not.toThrow();

    expect(result).toBeDefined();
    expect(result?.items).toHaveLength(1);
    expect(result?.items[0]?.id).toBe(validUlid1);
  });

  it('mutation guard 2: fails if skipped rows disappear silently without count and reasons or without logging', () => {
    const rows = [
      { id: validUlid1, name: 'Normal' },
      { id: 'corrupted-id', name: 'Corrupted' },
    ];

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const result = mapRows(rows, (row) => ({
        id: assertUlid(row.id),
        name: row.name,
      }));

      // Skipped count must not be 0
      expect(result.skippedCount).toBe(1);
      // Reasons must not be empty
      expect(result.skippedReasons).toHaveLength(1);
      const firstSkipped: SkippedRow = result.skippedReasons[0]!;
      expect(firstSkipped.field).toBe('ulid');
      expect(firstSkipped.reason).toBe('invalid_ulid');

      // Logging must not be silent
      const loggedCalls = [...warnSpy.mock.calls.flat(), ...errorSpy.mock.calls.flat()];
      expect(loggedCalls.length).toBeGreaterThan(0);
      const combinedLog = loggedCalls
        .map((c) => (typeof c === 'string' ? c : JSON.stringify(c)))
        .join(' ');
      expect(combinedLog).toMatch(/ulid|invalid_ulid/i);
    } finally {
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });

  it('reason reaches the human: reports field and reason from ValidationError details', () => {
    const rows = [
      { id: validUlid1, email: 'good@example.com' },
      { id: validUlid2, email: 'bad-email' },
    ];

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const result = mapRows(rows, (row) => {
        if (row.email === 'bad-email') {
          throw new ValidationError({ field: 'email', reason: 'invalid_email_format' });
        }
        return { id: assertUlid(row.id), email: row.email };
      });

      expect(result.items).toHaveLength(1);
      expect(result.skippedCount).toBe(1);
      const skipped: SkippedRow = result.skippedReasons[0]!;
      expect(skipped).toMatchObject({
        field: 'email',
        reason: 'invalid_email_format',
      });
    } finally {
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });

  it('handles generic Error thrown from mapper gracefully without crashing', () => {
    const rows = [
      { id: validUlid1, data: 'ok' },
      { id: validUlid2, data: 'broken' },
    ];

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const result = mapRows(rows, (row) => {
        if (row.data === 'broken') {
          throw new Error('something went wrong');
        }
        return { id: row.id, data: row.data };
      });

      expect(result.items).toHaveLength(1);
      expect(result.skippedCount).toBe(1);
      expect(result.skippedReasons).toHaveLength(1);
      expect(typeof result.skippedReasons[0]?.reason).toBe('string');
    } finally {
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });

  it('handles non-Error thrown from mapper gracefully without crashing', () => {
    const rows = [
      { id: validUlid1, status: 'ok' },
      { id: validUlid2, status: 'crash' },
    ];

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const result = mapRows(rows, (row) => {
        if (row.status === 'crash') {
          throw 'raw string error';
        }
        return { id: row.id, status: row.status };
      });

      expect(result.items).toHaveLength(1);
      expect(result.skippedCount).toBe(1);
      expect(result.skippedReasons).toHaveLength(1);
    } finally {
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });

  it('returns empty items and counts all skipped when all rows are corrupted', () => {
    const rows = [
      { id: 'invalid-1' },
      { id: 'invalid-2' },
      { id: 'invalid-3' },
    ];

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const result = mapRows(rows, (row) => ({
        id: assertUlid(row.id),
      }));

      expect(result.items).toHaveLength(0);
      expect(result.skippedCount).toBe(3);
      expect(result.skippedReasons).toHaveLength(3);
    } finally {
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });

  it('returns empty items and zero skipped for empty input array', () => {
    const result = mapRows([], (row: { id: string }) => ({ id: assertUlid(row.id) }));
    expect(result.items).toEqual([]);
    expect(result.skippedCount).toBe(0);
    expect(result.skippedReasons).toEqual([]);
  });

  it('preserves order of remaining valid items', () => {
    const rows = [
      { id: validUlid1, seq: 1 },
      { id: 'bad-1', seq: 2 },
      { id: validUlid2, seq: 3 },
      { id: 'bad-2', seq: 4 },
      { id: validUlid3, seq: 5 },
    ];

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const result = mapRows(rows, (row) => ({
        id: assertUlid(row.id),
        seq: row.seq,
      }));

      expect(result.items.map((i) => i.seq)).toEqual([1, 3, 5]);
      expect(result.skippedCount).toBe(2);
    } finally {
      warnSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });
});

describe('row-mapper: mapRow', () => {
  const validUlid = generateUlid();

  it('maps single valid row successfully', () => {
    const row = { id: validUlid, name: 'Single Entity' };
    const mapped = mapRow(row, (r) => ({
      id: assertUlid(r.id),
      name: r.name,
    }));

    expect(mapped).toEqual({ id: validUlid, name: 'Single Entity' });
  });

  it('mutation guard 3: fails if single row read answers with emptiness/null/undefined instead of error when row is corrupted', () => {
    // Отказ на одиночном чтении остаётся отказом. Когда просят одну запись по опознавателю и
    // она испорчена — это по-прежнему ошибка, а не пустота.
    const badRow = { id: 'corrupted-hex-identifier-not-ulid', name: 'Corrupted Single' };

    let threw = false;
    let caught: unknown;
    let returnedValue: unknown = 'sentinel';

    try {
      returnedValue = mapRow(badRow, (r) => ({
        id: assertUlid(r.id),
        name: r.name,
      }));
    } catch (err) {
      threw = true;
      caught = err;
    }

    expect(threw).toBe(true);
    expect(caught).toBeInstanceOf(ValidationError);
    expect((caught as ValidationError).details).toEqual({
      field: 'ulid',
      reason: 'invalid_ulid',
    });
    // Must NOT answer with null, undefined, empty object or sentinel
    expect(returnedValue).toBe('sentinel');
  });

  it('rethrows mapper error directly without swallowing or altering', () => {
    const customError = new ValidationError({ field: 'tenant_id', reason: 'mismatch' });
    const row = { id: validUlid };

    expect(() => {
      mapRow(row, () => {
        throw customError;
      });
    }).toThrow(customError);
  });
});

describe('row-mapper: rowsFrom', () => {
  it('extracts rows array from db query result object with { rows: [...] }', () => {
    const rawRows = [{ id: '1' }, { id: '2' }];
    const queryResult = { rows: rawRows, rowCount: 2 };

    const extracted = rowsFrom(queryResult);
    expect(extracted).toEqual(rawRows);
  });

  it('returns array directly if input is already an array', () => {
    const arrayRows = [{ id: 'a' }, { id: 'b' }];
    expect(rowsFrom(arrayRows)).toEqual(arrayRows);
  });

  it('returns empty array when rows is empty', () => {
    expect(rowsFrom({ rows: [] })).toEqual([]);
  });

  it('returns empty array safely when result is null or undefined or object without rows', () => {
    expect(rowsFrom(null)).toEqual([]);
    expect(rowsFrom(undefined)).toEqual([]);
    expect(rowsFrom({})).toEqual([]);
  });
});

describe('architectural guard: single row-mapper across all services', () => {
  const serviceFiles = [
    'companies.ts',
    'contacts.ts',
    'dashboard.ts',
    'entity-records.ts',
    'entity-types.ts',
    'field-definitions.ts',
    'history.ts',
    'invites.ts',
    'members.ts',
    'orders.ts',
    'roles.ts',
  ];

  it('there is only one shared row-mapper module in apps/api/src and no duplicate mapper utilities', () => {
    const entries = readdirSync(srcDir, { withFileTypes: true });
    const duplicateMappers = entries
      .filter((e) => e.isFile() && e.name.endsWith('.ts'))
      .map((e) => e.name)
      .filter((name) => {
        if (name === 'row-mapper.ts') return false;
        return (
          name.includes('row-mapper') ||
          name.includes('row-reader') ||
          name.includes('row-convert') ||
          name.includes('record-mapper')
        );
      });

    expect(duplicateMappers).toEqual([]);
  });

  it('mutation guard 4: fails if any service reads rows in bypass of the shared row-mapper (проверка сама проходит по службам)', () => {
    // 2. Есть проверка, которая сама проходит по службам и падает, если хоть одна читает строки
    //    в обход общего места. Именно она обязана ловить такое впредь.
    // Порча: служба читает строки мимо общего места.
    const violations: Array<{ file: string; issue: string }> = [];

    for (const filename of serviceFiles) {
      const filePath = resolve(srcDir, filename);
      const content = readFileSync(filePath, 'utf8');

      // 1. Each service querying entity collections must import mapRows or mapRow from row-mapper
      const importsRowMapper =
        /from\s+['"][^'"]*row-mapper(?:\.js)?['"]/.test(content) ||
        /import\s+.*?\bmapRows\b.*?from/.test(content);

      if (!importsRowMapper) {
        violations.push({
          file: filename,
          issue: 'Service does not import mapRows from row-mapper',
        });
      }

      // 2. Service must use mapRows for mapping collection rows
      const callsMapRows = /\bmapRows\s*\(/.test(content);
      if (!callsMapRows) {
        violations.push({
          file: filename,
          issue: 'Service does not call mapRows to map database collection rows',
        });
      }

      // 3. Service must not use raw .map on database rows bypassing mapRows
      // Matches rows.map(...), branchRows.map(...), recentRows.map(...), pageRows.map(...)
      const rawRowsMapMatches = content.match(/\b(?:[a-zA-Z0-9_]*rows|pageRows|branchRows|recentRows)\.map\s*\(/gi);
      if (rawRowsMapMatches) {
        violations.push({
          file: filename,
          issue: `Service maps database rows directly bypassing mapRows: ${rawRowsMapMatches.join(', ')}`,
        });
      }
    }

    expect(violations).toEqual([]);
  });
});
