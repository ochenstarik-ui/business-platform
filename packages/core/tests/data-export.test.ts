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

describe('FND-CORE-15 export roundtrip contract', () => {
  const DELIMITERS = [',', ';', '\t', '|'] as const;

  // --------------------------------------------------------------------------
  // 1. Reversibility: strip(neutralize(v)) === v for every string in the set
  // --------------------------------------------------------------------------
  describe('reversibility strip ∘ neutralize', () => {
    it('holds for a representative set of values (property loop)', () => {
      const values: string[] = [
        // normal / empty / edge spaces
        'hello',
        '',
        ' ',
        '  ',
        ' leading',
        'trailing ',
        ' both ',
        // quotes / delimiters / newlines / tab
        'say "hi"',
        'a,b',
        'a;b',
        'a|b',
        'a\tb',
        'line1\nline2',
        'line1\r\nline2',
        '\t',
        '\r',
        // non-Latin
        'Иванов',
        '日本語',
        'café',
        // each dangerous prefix
        '=1+1',
        '+cmd',
        '-1',
        '@SUM(A1)',
        '\t=1',
        '\r=1',
        // single dangerous char alone
        '=',
        '+',
        '-',
        '@',
        // already-leading apostrophe (contract re-prefixes so strip peels one)
        "'=1",
        "'hello",
        "''=1",
        // long string
        `${'x'.repeat(2000)}=tail`,
        `=${'y'.repeat(500)}`,
        // mid-string dangerous (not touched by neutralize, still reversible)
        'a=1',
        'x+y',
        'safe-value',
        'email@krona.local',
        // FND-CORE-16: formula after leading whitespace
        ' =1+1',
        '  @SUM(A1)',
        '\n=1',
        '\u00A0+cmd',
        'a =1',
      ];

      for (const v of values) {
        expect(stripExportSafetyPrefix(neutralizeFormulaInjection(v))).toBe(v);
      }
    });
  });

  // --------------------------------------------------------------------------
  // 2. Full circle export → parse for ALL delimiters
  // --------------------------------------------------------------------------
  describe('full circle export→parse for all delimiters', () => {
    const circleColumns: readonly TabularExportColumn[] = [
      { key: 'a', header: 'A' },
      { key: 'b', header: 'B' },
      { key: 'c', header: 'C' },
      { key: 'd', header: 'D' },
      { key: 'e', header: 'E' },
    ];

    /** Logical originals that must survive export → parse → strip. */
    function circleRecords(delimiter: (typeof DELIMITERS)[number]): Record<string, unknown>[] {
      return [
        {
          a: `has${delimiter}inside`,
          b: 'say "hi"',
          c: 'line1\nline2',
          d: '',
          e: '=HYPERLINK("http://evil")',
        },
        {
          a: '+1234',
          b: '-2+3',
          c: '@SUM(A1)',
          d: "'=kept",
          e: 'normal',
        },
        {
          a: 'пустой-рядом',
          b: '',
          c: 'a;b|c,\td',
          d: 'Иванов',
          e: '\tformula',
        },
      ];
    }

    for (const delimiter of DELIMITERS) {
      it(`round-trips delimiter-inside, quotes, newline, empty, formula for ${JSON.stringify(delimiter)}`, () => {
        const records = circleRecords(delimiter);
        const cells = roundTripCells(records, circleColumns, delimiter);
        expect(cells).toHaveLength(records.length);

        for (let i = 0; i < records.length; i++) {
          const row = records[i]!;
          const got = cells[i]!;
          const expected = circleColumns.map((col) => String(row[col.key] ?? ''));
          for (let j = 0; j < expected.length; j++) {
            const want = expected[j]!;
            const actual = got[j]!;
            if (actual !== want) {
              // FND-CORE-15: расхождение, см. отчёт
              expect
                .soft(
                  actual,
                  `full-circle fail delimiter=${JSON.stringify(delimiter)} row=${i} col=${circleColumns[j]!.key}: expected ${JSON.stringify(want)}, got ${JSON.stringify(actual)}`,
                )
                .toBe(want);
            } else {
              expect(actual).toBe(want);
            }
          }
        }
      });
    }
  });

  // --------------------------------------------------------------------------
  // 3. Neutralization cases (expectations FROM JSDoc contract)
  // --------------------------------------------------------------------------
  describe('neutralizeFormulaInjection contract', () => {
    it('recognizes each dangerous prefix (= + - @ TAB CR) and leading apostrophe', () => {
      expect(neutralizeFormulaInjection('=1+1')).toBe("'=1+1");
      expect(neutralizeFormulaInjection('+cmd')).toBe("'+cmd");
      expect(neutralizeFormulaInjection('-1')).toBe("'-1");
      expect(neutralizeFormulaInjection('@SUM(A1)')).toBe("'@SUM(A1)");
      expect(neutralizeFormulaInjection('\t=1')).toBe("'\t=1");
      expect(neutralizeFormulaInjection('\r=1')).toBe("'\r=1");
      expect(neutralizeFormulaInjection('=')).toBe("'=");
      expect(neutralizeFormulaInjection('+')).toBe("'+");
      expect(neutralizeFormulaInjection('-')).toBe("'-");
      expect(neutralizeFormulaInjection('@')).toBe("'@");
      expect(neutralizeFormulaInjection('\t')).toBe("'\t");
      expect(neutralizeFormulaInjection('\r')).toBe("'\r");
    });

    it('leaves mid-string dangerous chars unchanged', () => {
      expect(neutralizeFormulaInjection('a=1')).toBe('a=1');
      expect(neutralizeFormulaInjection('x+y')).toBe('x+y');
      expect(neutralizeFormulaInjection('safe-value')).toBe('safe-value');
      expect(neutralizeFormulaInjection('email@krona.local')).toBe('email@krona.local');
      expect(neutralizeFormulaInjection('a\tb')).toBe('a\tb');
    });

    it('re-prefixes already-leading apostrophe (contract: strip peels one layer)', () => {
      // Module contract intentionally DOES re-prefix leading `'`.
      expect(neutralizeFormulaInjection("'=1")).toBe("''=1");
      expect(neutralizeFormulaInjection("'hello")).toBe("''hello");
      expect(neutralizeFormulaInjection("''=1")).toBe("'''=1");
    });

    it('empty and whitespace-only return as-is', () => {
      expect(neutralizeFormulaInjection('')).toBe('');
      expect(neutralizeFormulaInjection(' ')).toBe(' ');
      expect(neutralizeFormulaInjection('  ')).toBe('  ');
      expect(neutralizeFormulaInjection('\n')).toBe('\n');
    });

    it('dangerous after leading whitespace: first non-whitespace in FORMULA_START (FND-CORE-16)', () => {
      // New contract: skip explicit leading whitespace, then check FORMULA_START / apostrophe.
      expect(neutralizeFormulaInjection(' =1+1')).toBe("' =1+1");
      expect(neutralizeFormulaInjection('\n=1')).toBe("'\n=1");
      expect(neutralizeFormulaInjection('  @SUM(A1)')).toBe("'  @SUM(A1)");
      expect(neutralizeFormulaInjection('\u00A0=1')).toBe("'\u00A0=1");
    });
  });

  // --------------------------------------------------------------------------
  // 4. escapeTabularField for each delimiter
  // --------------------------------------------------------------------------
  describe('escapeTabularField for each delimiter', () => {
    for (const delimiter of DELIMITERS) {
      describe(`delimiter ${JSON.stringify(delimiter)}`, () => {
        it('quotes field that contains the delimiter', () => {
          const field = `a${delimiter}b`;
          expect(escapeTabularField(field, delimiter)).toBe(`"a${delimiter}b"`);
        });

        it('quotes field with double quote and doubles internals', () => {
          expect(escapeTabularField('say "hi"', delimiter)).toBe('"say ""hi"""');
        });

        it('quotes field with LF', () => {
          expect(escapeTabularField('a\nb', delimiter)).toBe('"a\nb"');
        });

        it('quotes field with CR', () => {
          expect(escapeTabularField('a\rb', delimiter)).toBe('"a\rb"');
        });

        it('empty field stays empty (no quotes)', () => {
          expect(escapeTabularField('', delimiter)).toBe('');
        });

        it('quotes-only field "" is quoted with doubled internals', () => {
          expect(escapeTabularField('""', delimiter)).toBe('""""""');
        });
      });
    }
  });
});

describe('FND-CORE-16 formula after leading whitespace', () => {
  it('prefixes when first non-whitespace is in FORMULA_START', () => {
    expect(neutralizeFormulaInjection(' =1+1')).toBe("' =1+1");
    expect(neutralizeFormulaInjection('  @SUM(A1)')).toBe("'  @SUM(A1)");
    expect(neutralizeFormulaInjection('\n=1')).toBe("'\n=1");
    expect(neutralizeFormulaInjection('\r=1')).toBe("'\r=1");
    expect(neutralizeFormulaInjection('\t=1')).toBe("'\t=1");
    expect(neutralizeFormulaInjection('\u00A0=1+1')).toBe("'\u00A0=1+1");
    expect(neutralizeFormulaInjection(' \n =1')).toBe("' \n =1");
  });

  it('does not prefix empty or whitespace-only values', () => {
    expect(neutralizeFormulaInjection('')).toBe('');
    expect(neutralizeFormulaInjection(' ')).toBe(' ');
    expect(neutralizeFormulaInjection('  ')).toBe('  ');
    expect(neutralizeFormulaInjection('\n')).toBe('\n');
    expect(neutralizeFormulaInjection('\u00A0')).toBe('\u00A0');
    expect(neutralizeFormulaInjection(' \n ')).toBe(' \n ');
  });

  it('leaves mid-string space before formula unchanged', () => {
    expect(neutralizeFormulaInjection('a =1')).toBe('a =1');
  });

  it('strip is inverse of neutralize for whitespace-before-formula', () => {
    for (const v of [
      ' =1+1',
      '  @SUM(A1)',
      '\n=1',
      '\u00A0=1',
      ' ',
      '',
      'a =1',
      '=1+1',
      "'=1",
      "'hello",
      '\t=1',
      '\r=1',
    ]) {
      expect(stripExportSafetyPrefix(neutralizeFormulaInjection(v))).toBe(v);
    }
  });

  it('value starting with apostrophe still gets a second layer; strip peels one', () => {
    expect(neutralizeFormulaInjection("'=1")).toBe("''=1");
    expect(stripExportSafetyPrefix("''=1")).toBe("'=1");
    expect(neutralizeFormulaInjection("'hello")).toBe("''hello");
    expect(stripExportSafetyPrefix("''hello")).toBe("'hello");
  });

  it('full export→parse roundtrip restores space-before-formula original', () => {
    const cols: readonly TabularExportColumn[] = [
      { key: 'note', header: 'Note' },
    ];
    const records = [
      { note: ' =1+1' },
      { note: '  @SUM(A1)' },
      { note: '\n=1' },
    ];
    const cells = roundTripCells(records, cols);
    expect(cells[0]).toEqual([' =1+1']);
    expect(cells[1]).toEqual(['  @SUM(A1)']);
    expect(cells[2]).toEqual(['\n=1']);
  });
});

describe('FND-CORE-17 expanded leading whitespace set', () => {
  /** Characters added beyond FND-CORE-16: FF, VT, U+2000–U+200A, U+2028, U+2029, BOM. */
  const ADDED_LEADING = [
    '\f',
    '\v',
    '\u2000',
    '\u2001',
    '\u2002',
    '\u2003',
    '\u2004',
    '\u2005',
    '\u2006',
    '\u2007',
    '\u2008',
    '\u2009',
    '\u200A',
    '\u2028',
    '\u2029',
    '\uFEFF',
  ] as const;

  /** Full explicit skippable set after FND-CORE-17 (mirror of production intent). */
  const FULL_LEADING = [
    ' ',
    '\t',
    '\n',
    '\r',
    '\u00A0',
    ...ADDED_LEADING,
  ] as const;

  it('prefixes when each added character is followed by = (formula starter)', () => {
    for (const ch of ADDED_LEADING) {
      const v = `${ch}=`;
      expect(neutralizeFormulaInjection(v), `char U+${ch.codePointAt(0)!.toString(16).toUpperCase()}`).toBe(
        `'${v}`,
      );
    }
  });

  it('does not prefix a value that is ONLY the added character (no formula starter)', () => {
    for (const ch of ADDED_LEADING) {
      expect(
        neutralizeFormulaInjection(ch),
        `alone U+${ch.codePointAt(0)!.toString(16).toUpperCase()}`,
      ).toBe(ch);
    }
  });

  it('strip ∘ neutralize is reversible on expanded set and FND-CORE-16 cases', () => {
    const values: string[] = [];
    for (const ch of FULL_LEADING) {
      values.push(`${ch}=`);
      values.push(ch);
    }
    // FND-CORE-16 accepted cases still hold
    values.push(
      ' =1+1',
      '  @SUM(A1)',
      '\n=1',
      '\u00A0=1',
      ' ',
      '',
      'a =1',
      '=1+1',
      "'=1",
      "'hello",
      '\t=1',
      '\r=1',
    );
    for (const v of values) {
      expect(stripExportSafetyPrefix(neutralizeFormulaInjection(v))).toBe(v);
    }
  });

  it('full export→parse→strip roundtrip for new char before =', () => {
    const cols: readonly TabularExportColumn[] = [{ key: 'note', header: 'Note' }];
    // One representative from each new class (FF, VT, typographic, LS, PS, BOM)
    const samples = ['\f=', '\v=', '\u2003=', '\u2028=', '\u2029=', '\uFEFF='] as const;
    const records = samples.map((note) => ({ note }));
    const cells = roundTripCells(records, cols);
    expect(cells).toHaveLength(samples.length);
    for (let i = 0; i < samples.length; i++) {
      expect(cells[i], `roundtrip ${JSON.stringify(samples[i])}`).toEqual([samples[i]]);
    }
  });

  it('FND-CORE-16 accepted behavior unchanged', () => {
    expect(neutralizeFormulaInjection(' =1+1')).toBe("' =1+1");
    expect(neutralizeFormulaInjection('  @SUM(A1)')).toBe("'  @SUM(A1)");
    expect(neutralizeFormulaInjection('\n=1')).toBe("'\n=1");
    expect(neutralizeFormulaInjection('\u00A0=1+1')).toBe("'\u00A0=1+1");
    expect(neutralizeFormulaInjection(' ')).toBe(' ');
    expect(neutralizeFormulaInjection('\n')).toBe('\n');
    expect(neutralizeFormulaInjection('\u00A0')).toBe('\u00A0');
    expect(neutralizeFormulaInjection('a =1')).toBe('a =1');
  });
});

describe('FND-CORE-18 whitespace by Unicode category', () => {
  /** Audit follow-ups that enumeration never closed: ZWSP, ideographic, NNBSP, MMSP. */
  const AUDIT_LEADING = ['\u200B', '\u3000', '\u202F', '\u205F'] as const;

  /** Representatives across White_Space and Cf used in prior tasks + audit. */
  const CATEGORY_SAMPLES = [
    ' ', // space
    '\t', // tab (also FORMULA_START)
    '\n', // LF
    '\u00A0', // NBSP
    '\f', // FF
    '\u2003', // EM SPACE
    '\u2028', // LINE SEPARATOR
    '\uFEFF', // BOM (Cf)
    '\u200B', // ZWSP (Cf)
    '\u3000', // IDEOGRAPHIC SPACE
    '\u202F', // NARROW NO-BREAK SPACE
    '\u205F', // MEDIUM MATHEMATICAL SPACE
  ] as const;

  it('prefixes when audit chars are followed by = (formula starter)', () => {
    for (const ch of AUDIT_LEADING) {
      const v = `${ch}=`;
      expect(
        neutralizeFormulaInjection(v),
        `char U+${ch.codePointAt(0)!.toString(16).toUpperCase()}`,
      ).toBe(`'${v}`);
    }
  });

  it('does not prefix values made only of invisible / whitespace chars', () => {
    for (const ch of AUDIT_LEADING) {
      expect(
        neutralizeFormulaInjection(ch),
        `alone U+${ch.codePointAt(0)!.toString(16).toUpperCase()}`,
      ).toBe(ch);
    }
    expect(neutralizeFormulaInjection('\u200B\uFEFF\u3000')).toBe('\u200B\uFEFF\u3000');
  });

  it('ordinary letter before = is still not dangerous (rule not too broad)', () => {
    expect(neutralizeFormulaInjection('a=1')).toBe('a=1');
  });

  it('strip ∘ neutralize is reversible on audit + prior sets', () => {
    const values: string[] = [];
    for (const ch of AUDIT_LEADING) {
      values.push(`${ch}=`);
      values.push(ch);
    }
    values.push(
      ' =1+1',
      '\f=',
      '\u2003=',
      '\uFEFF=',
      '\u200B=',
      '\u3000=',
      '\u202F=',
      '\u205F=',
      'a=1',
      '=1+1',
      "'=1",
      '',
      ' ',
      '\u200B\uFEFF',
    );
    for (const v of values) {
      expect(stripExportSafetyPrefix(neutralizeFormulaInjection(v))).toBe(v);
    }
  });

  it('full export→parse→strip roundtrip for one sample per category class', () => {
    const cols: readonly TabularExportColumn[] = [{ key: 'note', header: 'Note' }];
    const samples = CATEGORY_SAMPLES.map((ch) => `${ch}=`);
    const records = samples.map((note) => ({ note }));
    const cells = roundTripCells(records, cols);
    expect(cells).toHaveLength(samples.length);
    for (let i = 0; i < samples.length; i++) {
      expect(cells[i], `roundtrip ${JSON.stringify(samples[i])}`).toEqual([samples[i]]);
    }
  });

  it('FND-CORE-16 and FND-CORE-17 accepted behavior unchanged', () => {
    expect(neutralizeFormulaInjection(' =1+1')).toBe("' =1+1");
    expect(neutralizeFormulaInjection('\n=1')).toBe("'\n=1");
    expect(neutralizeFormulaInjection('\u00A0=1+1')).toBe("'\u00A0=1+1");
    expect(neutralizeFormulaInjection('\f=')).toBe("'\f=");
    expect(neutralizeFormulaInjection('\u2003=')).toBe("'\u2003=");
    expect(neutralizeFormulaInjection('\uFEFF=')).toBe("'\uFEFF=");
    expect(neutralizeFormulaInjection(' ')).toBe(' ');
    expect(neutralizeFormulaInjection('\uFEFF')).toBe('\uFEFF');
    expect(neutralizeFormulaInjection('a =1')).toBe('a =1');
  });
});
