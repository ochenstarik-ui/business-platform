import { describe, it, expect } from 'vitest';
import {
  exportTabular,
  exportTabularToString,
  stringifyExportValue,
  neutralizeFormulaInjection,
  stripExportSafetyPrefix,
  escapeTabularField,
  parseTabularData,
  isOk,
} from '../src/index.js';
import type { TabularExportColumn } from '../src/index.js';

const columns: readonly TabularExportColumn[] = [
  { key: 'email', header: 'Email' },
  { key: 'name', header: 'Full Name' },
  { key: 'note', header: 'Note' },
];

function roundTripCells(
  records: Record<string, unknown>[],
  cols: readonly TabularExportColumn[] = columns,
  delimiter: ',' | ';' | '\t' | '|' = ',',
): string[][] {
  const csv = exportTabularToString(records, cols, { delimiter });
  // Default trim:true — safety prefix must survive it
  const parsed = parseTabularData(csv, { delimiter });
  expect(isOk(parsed)).toBe(true);
  if (!parsed.ok) return [];
  return parsed.value.rows.map((row) =>
    cols.map((c) => stripExportSafetyPrefix(row.values[c.header] ?? '')),
  );
}

describe('KRONA-DEV-44 Data Export (W-44)', () => {
  describe('stringifyExportValue', () => {
    it('maps null/undefined to empty, booleans and numbers without locale', () => {
      expect(stringifyExportValue(null)).toBe('');
      expect(stringifyExportValue(undefined)).toBe('');
      expect(stringifyExportValue(true)).toBe('true');
      expect(stringifyExportValue(false)).toBe('false');
      expect(stringifyExportValue(1234567.89)).toBe('1234567.89');
      expect(stringifyExportValue(0)).toBe('0');
    });
  });

  describe('column order and missing values', () => {
    it('writes columns in declared order; missing/empty become empty cells', () => {
      const csv = exportTabularToString(
        [{ email: 'a@krona.local', name: 'Ann' }, { email: 'b@krona.local', note: '' }],
        columns,
      );
      const parsed = parseTabularData(csv);
      expect(isOk(parsed)).toBe(true);
      if (!parsed.ok) return;
      expect(parsed.value.headers).toEqual(['Email', 'Full Name', 'Note']);
      expect(parsed.value.rows).toHaveLength(2);
      expect(parsed.value.rows[0]?.cells).toEqual(['a@krona.local', 'Ann', '']);
      expect(parsed.value.rows[1]?.cells).toEqual(['b@krona.local', '', '']);
    });
  });

  describe('RFC 4180 escaping + round-trip via W-40', () => {
    it('round-trips delimiter, quotes, and newlines inside values', () => {
      const records = [
        {
          email: 'ivan@krona.local',
          name: 'Иванов, Иван',
          note: 'строка1\nстрока2',
        },
        {
          email: 'corp@krona.local',
          name: 'Компания "Север"',
          note: 'a;b|c',
        },
      ];
      const cells = roundTripCells(records);
      expect(cells[0]).toEqual([
        'ivan@krona.local',
        'Иванов, Иван',
        'строка1\nстрока2',
      ]);
      expect(cells[1]).toEqual([
        'corp@krona.local',
        'Компания "Север"',
        'a;b|c',
      ]);
    });

    it('round-trips with semicolon delimiter', () => {
      const records = [{ email: 'x@y.z', name: 'a,b', note: 'c;d' }];
      const cells = roundTripCells(records, columns, ';');
      expect(cells[0]).toEqual(['x@y.z', 'a,b', 'c;d']);
    });

    it('escapeTabularField quotes when needed', () => {
      expect(escapeTabularField('plain', ',')).toBe('plain');
      expect(escapeTabularField('a,b', ',')).toBe('"a,b"');
      expect(escapeTabularField('say "hi"', ',')).toBe('"say ""hi"""');
      expect(escapeTabularField('a\nb', ',')).toBe('"a\nb"');
    });
  });

  describe('formula injection', () => {
    it('prefixes dangerous starters with apostrophe', () => {
      expect(neutralizeFormulaInjection('=1+1')).toBe("'=1+1");
      expect(neutralizeFormulaInjection('+cmd')).toBe("'+cmd");
      expect(neutralizeFormulaInjection('-1')).toBe("'-1");
      expect(neutralizeFormulaInjection('@SUM(A1)')).toBe("'@SUM(A1)");
      expect(neutralizeFormulaInjection("'=1")).toBe("''=1");
      expect(neutralizeFormulaInjection('safe')).toBe('safe');
      expect(neutralizeFormulaInjection('')).toBe('');
    });

    it('strip reverses neutralize including values that already started with quote', () => {
      for (const v of ['=1+1', '+x', '-y', '@z', "'=1", "'hello", 'ok', '', '\t=1']) {
        expect(stripExportSafetyPrefix(neutralizeFormulaInjection(v))).toBe(v);
      }
    });

    it('round-trips formula-like values through W-40 + strip', () => {
      const records = [
        { email: '=HYPERLINK("http://evil")', name: '+1234', note: '-2+3' },
        { email: '@SUM(A1:A2)', name: 'normal', note: "'=kept" },
      ];
      const cells = roundTripCells(records);
      expect(cells[0]).toEqual([
        '=HYPERLINK("http://evil")',
        '+1234',
        '-2+3',
      ]);
      expect(cells[1]).toEqual(['@SUM(A1:A2)', 'normal', "'=kept"]);
    });

    it('exported CSV cells are neutralized before spreadsheet open', () => {
      const csv = exportTabularToString(
        [{ email: '=1+1', name: 'n', note: 'x' }],
        columns,
      );
      const parsed = parseTabularData(csv);
      expect(isOk(parsed)).toBe(true);
      if (!parsed.ok) return;
      const emailCell = parsed.value.rows[0]?.values['Email'];
      expect(emailCell?.startsWith("'")).toBe(true);
      expect(emailCell?.startsWith('=')).toBe(false);
    });
  });

  describe('streaming', () => {
    it('yields header then one chunk per record without requiring full materialization', () => {
      function* records() {
        yield { email: '1@a', name: 'one', note: '' };
        yield { email: '2@a', name: 'two', note: '' };
      }
      const chunks = [...exportTabular(records(), columns)];
      expect(chunks).toHaveLength(3);
      expect(chunks[0]).toBe('Email,Full Name,Note\n');
      expect(chunks[1]).toBe('1@a,one,\n');
      expect(chunks[2]).toBe('2@a,two,\n');
    });

    it('can omit header', () => {
      const chunks = [
        ...exportTabular([{ email: 'a', name: 'b', note: 'c' }], columns, {
          includeHeader: false,
        }),
      ];
      expect(chunks).toEqual(['a,b,c\n']);
    });
  });
});
