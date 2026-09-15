import { describe, it, expect } from 'vitest';
import {
  parseTabularData,
  previewImport,
  objectSchema,
  stringSchema,
  intSchema,
  enumSchema,
  optionalSchema,
  isOk,
  isErr,
  DEFAULT_IMPORT_LIMITS,
  exportTabularToString,
  type ColumnMapping,
  type ValidationError,
  type ValidationIssue,
  type TabularExportColumn,
  type TabularParseOptions,
} from '../src/index.js';

describe('KRONA-DEV-40 Data Import & Matching (W-40)', () => {
  // Common contact schema for tests
  const contactSchema = objectSchema({
    email: stringSchema({ minLength: 5, maxLength: 100 }),
    name: stringSchema({ minLength: 2, maxLength: 50 }),
    age: optionalSchema(intSchema({ min: 18, max: 120 })),
    role: enumSchema(['admin', 'member', 'guest'] as const),
  });

  type Contact = {
    email: string;
    name: string;
    age?: number | undefined;
    role: 'admin' | 'member' | 'guest';
  };

  const baseMappings: readonly ColumnMapping<keyof Contact & string>[] = [
    { source: 'Email', target: 'email' },
    { source: 'Full Name', target: 'name' },
    { source: 'Age', target: 'age', transform: 'int' },
    { source: 'Role', target: 'role' },
  ];

  // ==========================================================================
  // Requirement 7.1: Значение с разделителем внутри кавычек
  // ==========================================================================
  describe('1. Delimiter inside quotes', () => {
    it('handles commas inside quoted values correctly in CSV', () => {
      const csv = [
        'Email,Full Name,Age,Role',
        'ivan@krona.local,"Иванов, Иван Иванович",30,member',
        'petr@krona.local,"Петров, Петр",25,admin',
      ].join('\n');

      const parseRes = parseTabularData(csv);
      expect(isOk(parseRes)).toBe(true);
      if (!parseRes.ok) return;

      expect(parseRes.value.headers).toEqual(['Email', 'Full Name', 'Age', 'Role']);
      expect(parseRes.value.rows).toHaveLength(2);
      expect(parseRes.value.rows[0]?.values['Full Name']).toBe('Иванов, Иван Иванович');
      expect(parseRes.value.rows[1]?.values['Full Name']).toBe('Петров, Петр');

      const previewRes = previewImport({
        data: parseRes.value,
        mappings: baseMappings,
        schema: contactSchema,
      });

      expect(isOk(previewRes)).toBe(true);
      if (!previewRes.ok) return;
      expect(previewRes.value.summary.validRows).toBe(2);
      expect(previewRes.value.toCreate[0]?.data.name).toBe('Иванов, Иван Иванович');
    });

    it('handles escaped quotes ("") inside quoted values', () => {
      const csv = [
        'Email,Full Name,Age,Role',
        'corp@krona.local,"Компания ""Северные Леса""",40,member',
      ].join('\n');

      const parseRes = parseTabularData(csv);
      expect(isOk(parseRes)).toBe(true);
      if (!parseRes.ok) return;

      expect(parseRes.value.rows[0]?.values['Full Name']).toBe('Компания "Северные Леса"');
    });
  });

  // ==========================================================================
  // Requirement 7.2: Перенос строки внутри значения
  // ==========================================================================
  describe('2. Newline inside quoted value', () => {
    it('preserves embedded newlines without breaking row alignment', () => {
      const csv = [
        'Email,Full Name,Age,Role',
        'multiline@krona.local,"Первая строка\nВторая строка\nТретья строка",35,guest',
        'next@krona.local,"Следующий пользователь",28,member',
      ].join('\n');

      const parseRes = parseTabularData(csv);
      expect(isOk(parseRes)).toBe(true);
      if (!parseRes.ok) return;

      expect(parseRes.value.rows).toHaveLength(2);
      expect(parseRes.value.rows[0]?.values['Full Name']).toBe(
        'Первая строка\nВторая строка\nТретья строка',
      );
      expect(parseRes.value.rows[1]?.values['Full Name']).toBe('Следующий пользователь');

      const previewRes = previewImport({
        data: parseRes.value,
        mappings: baseMappings,
        schema: contactSchema,
      });

      expect(isOk(previewRes)).toBe(true);
      if (!previewRes.ok) return;
      expect(previewRes.value.summary.validRows).toBe(2);
      expect(previewRes.value.toCreate[0]?.data.name).toBe(
        'Первая строка\nВторая строка\nТретья строка',
      );
    });
  });

  // ==========================================================================
  // Requirement 7.3: Несопоставленная колонка — не ошибка
  // ==========================================================================
  describe('3. Unmapped columns', () => {
    it('ignores extra columns in tabular input without raising errors', () => {
      const csv = [
        'Email,Full Name,Age,Role,InternalID,RandomNote,AuditTimestamp',
        'anna@krona.local,Анна Смирнова,32,admin,ID-999,"Внутренняя заметка",2026-09-05',
        'boris@krona.local,Борис Козлов,45,member,ID-888,"Еще заметка",2026-09-05',
      ].join('\n');

      const previewRes = previewImport({
        data: csv,
        mappings: baseMappings, // baseMappings only maps Email, Full Name, Age, Role
        schema: contactSchema,
      });

      expect(isOk(previewRes)).toBe(true);
      if (!previewRes.ok) return;

      expect(previewRes.value.summary.totalRows).toBe(2);
      expect(previewRes.value.summary.validRows).toBe(2);
      expect(previewRes.value.summary.invalidRows).toBe(0);
      expect(previewRes.value.errors).toHaveLength(0);
      expect(previewRes.value.toCreate[0]?.data).toEqual({
        email: 'anna@krona.local',
        name: 'Анна Смирнова',
        age: 32,
        role: 'admin',
      });
    });

    it('works with Record<string, TField> mapping notation', () => {
      const csv = [
        'UserEmail,UserName,UserAge,UserRole,Ignored1,Ignored2',
        'test@krona.local,Тест Тестов,22,guest,foo,bar',
      ].join('\n');

      const previewRes = previewImport({
        data: csv,
        mappings: {
          UserEmail: 'email',
          UserName: 'name',
          UserRole: 'role',
        },
        schema: contactSchema,
      });

      expect(isOk(previewRes)).toBe(true);
      if (!previewRes.ok) return;
      expect(previewRes.value.summary.validRows).toBe(1);
      expect(previewRes.value.toCreate[0]?.data.email).toBe('test@krona.local');
    });
  });

  // ==========================================================================
  // Requirement 7.4: Дубли по ключу обновления внутри самого файла
  // ==========================================================================
  describe('4. Duplicate update keys inside the same file', () => {
    it('rejects subsequent duplicates within the file and references first-seen row', () => {
      const csv = [
        'Email,Full Name,Age,Role',
        'first@krona.local,Оригинальная запись,30,member', // row 2
        'unique@krona.local,Уникальная запись,28,guest', // row 3
        'first@krona.local,Дублирующая запись,31,admin', // row 4 -> duplicate of row 2!
        'another@krona.local,Другая запись,40,member', // row 5
        'first@krona.local,Третий дубль,35,guest', // row 6 -> duplicate of row 2!
      ].join('\n');

      const previewRes = previewImport({
        data: csv,
        mappings: baseMappings,
        schema: contactSchema,
        updateKey: 'email', // matching key
      });

      expect(isOk(previewRes)).toBe(true);
      if (!previewRes.ok) return;

      const { summary, toCreate, rejected, errors } = previewRes.value;

      // 3 valid rows (first@ row 2, unique@ row 3, another@ row 5)
      expect(summary.validRows).toBe(3);
      // 2 rejected duplicate rows (row 4 and row 6)
      expect(summary.invalidRows).toBe(2);
      expect(rejected).toHaveLength(2);
      expect(errors).toHaveLength(2);

      expect(rejected[0]?.row).toBe(4);
      expect(rejected[0]?.errors[0]?.code).toBe('duplicate_key_in_file');
      expect(rejected[0]?.errors[0]?.message).toContain('already seen on row 2');

      expect(rejected[1]?.row).toBe(6);
      expect(rejected[1]?.errors[0]?.code).toBe('duplicate_key_in_file');
      expect(rejected[1]?.errors[0]?.message).toContain('already seen on row 2');

      // First occurrence is kept in toCreate
      expect(toCreate.find((a) => a.row === 2)?.data.name).toBe('Оригинальная запись');
      // Later duplicates are not in toCreate
      expect(toCreate.find((a) => a.row === 4)).toBeUndefined();
      expect(toCreate.find((a) => a.row === 6)).toBeUndefined();
    });

    it('case-insensitively identifies duplicate email strings within file', () => {
      const csv = [
        'Email,Full Name,Age,Role',
        'ALICE@krona.local,Алиса 1,25,member',
        'alice@krona.local,Алиса 2,26,admin', // duplicate in different case
      ].join('\n');

      const previewRes = previewImport({
        data: csv,
        mappings: baseMappings,
        schema: contactSchema,
        updateKey: 'email',
      });

      expect(isOk(previewRes)).toBe(true);
      if (!previewRes.ok) return;
      expect(previewRes.value.summary.validRows).toBe(1);
      expect(previewRes.value.summary.invalidRows).toBe(1);
      expect(previewRes.value.rejected[0]?.errors[0]?.code).toBe('duplicate_key_in_file');
    });
  });

  // ==========================================================================
  // Requirement 7.5: Превышение лимитов (maxRows, maxBytes)
  // ==========================================================================
  describe('5. Limit exceedance (maxRows, maxBytes)', () => {
    it('returns ValidationError when row limit is exceeded', () => {
      const csv = [
        'Email,Full Name,Age,Role',
        'u1@krona.local,User 1,20,member',
        'u2@krona.local,User 2,21,member',
        'u3@krona.local,User 3,22,member',
        'u4@krona.local,User 4,23,member',
        'u5@krona.local,User 5,24,member',
      ].join('\n');

      const previewRes = previewImport({
        data: csv,
        mappings: baseMappings,
        schema: contactSchema,
        limits: { maxRows: 3 }, // Limit to 3 data rows
      });

      expect(isErr(previewRes)).toBe(true);
      if (previewRes.ok) return;
      const issues = previewRes.error.details?.issues as { reason: string }[];
      expect(issues[0]?.reason).toContain('import_row_limit_exceeded');
    });

    it('returns ValidationError when byte/size limit is exceeded', () => {
      const csv = [
        'Email,Full Name,Age,Role',
        'huge@krona.local,Long Payload Data,20,member',
      ].join('\n');

      const previewRes = previewImport({
        data: csv,
        mappings: baseMappings,
        schema: contactSchema,
        limits: { maxBytes: 20 }, // 20 bytes is smaller than header
      });

      expect(isErr(previewRes)).toBe(true);
      if (previewRes.ok) return;
      const issues = previewRes.error.details?.issues as { reason: string }[];
      expect(issues[0]?.reason).toContain('import_size_exceeded');
    });
  });

  // ==========================================================================
  // Requirement 7.6: Строка с несколькими ошибками сразу и сбор всех ошибок
  // ==========================================================================
  describe('6. Multiple errors in a single row & collecting across all rows', () => {
    it('collects all errors for a single row without stopping at the first', () => {
      const csv = [
        'Email,Full Name,Age,Role',
        'bad,X,15,invalid_role', // email too short (<5), name too short (<2), age too small (<18), role invalid enum!
      ].join('\n');

      const previewRes = previewImport({
        data: csv,
        mappings: baseMappings,
        schema: contactSchema,
      });

      expect(isOk(previewRes)).toBe(true);
      if (!previewRes.ok) return;

      expect(previewRes.value.summary.validRows).toBe(0);
      expect(previewRes.value.summary.invalidRows).toBe(1);

      const rowErrors = previewRes.value.rejected[0]?.errors ?? [];
      // Expect 4 distinct validation issues on this single row!
      expect(rowErrors.length).toBeGreaterThanOrEqual(4);

      const fieldCodes = rowErrors.map((e) => ({ field: e.field, code: e.code }));
      expect(fieldCodes).toEqual(
        expect.arrayContaining([
          { field: 'email', code: 'string_too_short' },
          { field: 'name', code: 'string_too_short' },
          { field: 'age', code: 'int_too_small' },
          { field: 'role', code: 'invalid_enum' },
        ]),
      );

      // Verify row and column metadata
      const emailErr = rowErrors.find((e) => e.field === 'email');
      expect(emailErr?.row).toBe(2);
      expect(emailErr?.column).toBe(1);
      expect(emailErr?.columnName).toBe('Email');
    });

    it('collects errors across all rows without aborting on the first bad row', () => {
      const csv = [
        'Email,Full Name,Age,Role',
        'good1@krona.local,Хороший Пользователь 1,25,member', // row 2: valid
        'bad1,Невалидный 1,25,member', // row 3: bad email
        'good2@krona.local,Хороший Пользователь 2,30,admin', // row 4: valid
        'bad2@krona.local,X,25,member', // row 5: bad name
        'good3@krona.local,Хороший Пользователь 3,35,guest', // row 6: valid
        'bad3@krona.local,Невалидный 3,10,member', // row 7: bad age
      ].join('\n');

      const previewRes = previewImport({
        data: csv,
        mappings: baseMappings,
        schema: contactSchema,
      });

      expect(isOk(previewRes)).toBe(true);
      if (!previewRes.ok) return;

      expect(previewRes.value.summary.totalRows).toBe(6);
      expect(previewRes.value.summary.validRows).toBe(3);
      expect(previewRes.value.summary.invalidRows).toBe(3);

      expect(previewRes.value.toCreate.map((a) => a.row)).toEqual([2, 4, 6]);
      expect(previewRes.value.rejected.map((r) => r.row)).toEqual([3, 5, 7]);
    });
  });

  // ==========================================================================
  // Requirements 4 & 5: Предпросмотр, режим create_only vs update_or_create
  // ==========================================================================
  describe('7. Preview mode: create_only vs update_or_create', () => {
    it('defaults to create_only mode when updateKey is omitted', () => {
      const csv = [
        'Email,Full Name,Age,Role',
        'user@krona.local,Пользователь,28,member',
      ].join('\n');

      const previewRes = previewImport({
        data: csv,
        mappings: baseMappings,
        schema: contactSchema,
        existingRecords: [
          { email: 'user@krona.local', name: 'Старое имя', age: 25, role: 'member' },
        ],
        // No updateKey provided!
      });

      expect(isOk(previewRes)).toBe(true);
      if (!previewRes.ok) return;

      expect(previewRes.value.summary.mode).toBe('create_only');
      expect(previewRes.value.summary.updateKey).toBeUndefined();
      expect(previewRes.value.summary.toCreateCount).toBe(1);
      expect(previewRes.value.summary.toUpdateCount).toBe(0);
      expect(previewRes.value.toCreate).toHaveLength(1);
      expect(previewRes.value.toUpdate).toHaveLength(0);
    });

    it('categorizes rows into toCreate, toUpdate, and unchanged when updateKey is provided', () => {
      const existing: Contact[] = [
        { email: 'existing.updated@krona.local', name: 'Старое Имя', age: 40, role: 'member' },
        { email: 'existing.same@krona.local', name: 'Точно Такое Же', age: 30, role: 'guest' },
      ];

      const csv = [
        'Email,Full Name,Age,Role',
        'brand.new@krona.local,Новый Клиент,22,admin', // not existing -> toCreate
        'existing.updated@krona.local,Новое Имя Клиента,41,admin', // exists -> toUpdate (name, age, role changed)
        'existing.same@krona.local,Точно Такое Же,30,guest', // exists with exact same values -> unchanged
      ].join('\n');

      const previewRes = previewImport({
        data: csv,
        mappings: baseMappings,
        schema: contactSchema,
        updateKey: 'email',
        existingRecords: existing,
      });

      expect(isOk(previewRes)).toBe(true);
      if (!previewRes.ok) return;

      const { summary, toCreate, toUpdate, unchanged } = previewRes.value;
      expect(summary.mode).toBe('update_or_create');
      expect(summary.updateKey).toBe('email');
      expect(summary.toCreateCount).toBe(1);
      expect(summary.toUpdateCount).toBe(1);
      expect(summary.unchangedCount).toBe(1);

      expect(toCreate[0]?.data.email).toBe('brand.new@krona.local');

      expect(toUpdate[0]?.data.email).toBe('existing.updated@krona.local');
      expect(toUpdate[0]?.existing?.name).toBe('Старое Имя');
      expect(toUpdate[0]?.changedFields).toEqual(
        expect.arrayContaining(['name', 'age', 'role']),
      );

      expect(unchanged[0]?.data.email).toBe('existing.same@krona.local');
      expect(unchanged[0]?.changedFields).toEqual([]);
    });
  });

  // ==========================================================================
  // Delimiters & Formatting Variants
  // ==========================================================================
  describe('8. Delimiters and formats', () => {
    it('auto-detects semicolon delimiter and parses properly', () => {
      const tsv = [
        'Email;Full Name;Age;Role',
        'semi@krona.local;Семиколон Имя;33;member',
      ].join('\n');

      const previewRes = previewImport({
        data: tsv,
        mappings: baseMappings,
        schema: contactSchema,
      });

      expect(isOk(previewRes)).toBe(true);
      if (!previewRes.ok) return;
      expect(previewRes.value.summary.validRows).toBe(1);
      expect(previewRes.value.toCreate[0]?.data.name).toBe('Семиколон Имя');
    });

    it('auto-detects tab delimiter (TSV)', () => {
      const tsv = [
        'Email\tFull Name\tAge\tRole',
        'tab@krona.local\tТаб Имя\t29\tadmin',
      ].join('\n');

      const previewRes = previewImport({
        data: tsv,
        mappings: baseMappings,
        schema: contactSchema,
      });

      expect(isOk(previewRes)).toBe(true);
      if (!previewRes.ok) return;
      expect(previewRes.value.summary.validRows).toBe(1);
      expect(previewRes.value.toCreate[0]?.data.name).toBe('Таб Имя');
    });

    it('accepts array of pre-split lines as input', () => {
      const lines = [
        'Email,Full Name,Age,Role',
        'array1@krona.local,Массив Один,21,guest',
        'array2@krona.local,Массив Два,22,member',
      ];

      const previewRes = previewImport({
        data: lines,
        mappings: baseMappings,
        schema: contactSchema,
      });

      expect(isOk(previewRes)).toBe(true);
      if (!previewRes.ok) return;
      expect(previewRes.value.summary.validRows).toBe(2);
    });
  });
});


describe('FND-CORE-12 DEFAULT_IMPORT_LIMITS freeze & boundaries', () => {
  function issuesOf(error: ValidationError): ValidationIssue[] {
    const raw = error.details?.issues;
    if (!Array.isArray(raw)) return [];
    return raw as ValidationIssue[];
  }

  it('mutation of DEFAULT_IMPORT_LIMITS does not change values', () => {
    const snapshot = { ...DEFAULT_IMPORT_LIMITS };
    expect(snapshot.maxRows).toBe(10_000);
    expect(snapshot.maxBytes).toBe(10 * 1024 * 1024);
    expect(snapshot.maxColumns).toBe(100);
    expect(snapshot.maxCellLength).toBe(65_536);

    try {
      (DEFAULT_IMPORT_LIMITS as { maxRows: number }).maxRows = 1;
    } catch {
      /* frozen */
    }
    try {
      (DEFAULT_IMPORT_LIMITS as { maxBytes: number }).maxBytes = 1;
    } catch {
      /* frozen */
    }
    try {
      (DEFAULT_IMPORT_LIMITS as { maxColumns: number }).maxColumns = 1;
    } catch {
      /* frozen */
    }
    try {
      (DEFAULT_IMPORT_LIMITS as { maxCellLength: number }).maxCellLength = 1;
    } catch {
      /* frozen */
    }

    expect(DEFAULT_IMPORT_LIMITS.maxRows).toBe(snapshot.maxRows);
    expect(DEFAULT_IMPORT_LIMITS.maxBytes).toBe(snapshot.maxBytes);
    expect(DEFAULT_IMPORT_LIMITS.maxColumns).toBe(snapshot.maxColumns);
    expect(DEFAULT_IMPORT_LIMITS.maxCellLength).toBe(snapshot.maxCellLength);
  });

  it('default maxRows boundary pair: 10_000 accepted, 10_001 rejected', () => {
    const header = 'col';
    const atLimit = [header, ...Array.from({ length: 10_000 }, (_, i) => `r${i}`)].join('\n');
    const okRes = parseTabularData(atLimit, { hasHeader: true });
    expect(isOk(okRes)).toBe(true);
    if (okRes.ok) expect(okRes.value.rows).toHaveLength(10_000);

    const over = [header, ...Array.from({ length: 10_001 }, (_, i) => `r${i}`)].join('\n');
    const bad = parseTabularData(over, { hasHeader: true });
    expect(isErr(bad)).toBe(true);
    if (!bad.ok) {
      const issue = issuesOf(bad.error)[0];
      expect(issue?.path).toBe('(root)');
      expect(issue?.reason).toMatch(/^import_row_limit_exceeded:/);
    }
  });

  it('default maxBytes boundary pair: at limit accepted, one past rejected', () => {
    const limit = DEFAULT_IMPORT_LIMITS.maxBytes;
    // Use custom maxBytes for a fast pair that mirrors default comparison (length > maxBytes)
    const customLimit = 100;
    const at = 'x'.repeat(customLimit);
    const okRes = parseTabularData(at, { hasHeader: false, headers: ['a'] }, { maxBytes: customLimit });
    expect(isOk(okRes)).toBe(true);

    const over = 'x'.repeat(customLimit + 1);
    const bad = parseTabularData(over, { hasHeader: false, headers: ['a'] }, { maxBytes: customLimit });
    expect(isErr(bad)).toBe(true);
    if (!bad.ok) {
      const issue = issuesOf(bad.error)[0];
      expect(issue?.path).toBe('(root)');
      expect(issue?.reason).toMatch(/^import_size_exceeded:/);
    }

    // Defaults themselves still apply for the documented 10 MB ceiling semantics:
    expect(limit).toBe(10 * 1024 * 1024);
    const huge = 'y'.repeat(limit + 1);
    const defaultBad = parseTabularData(huge, { hasHeader: false, headers: ['a'] });
    expect(isErr(defaultBad)).toBe(true);
    if (!defaultBad.ok) {
      const issue = issuesOf(defaultBad.error)[0];
      expect(issue?.path).toBe('(root)');
      expect(issue?.reason).toMatch(/^import_size_exceeded:/);
    }
  });

  it('maxColumns boundary pair: exactly 100 accepted, 101 rejected with too_many_columns', () => {
    const headers100 = Array.from({ length: 100 }, (_, i) => `h${i}`);
    const row100 = Array(100).fill('x').join(',');
    const okRes = parseTabularData(row100 + '\n', { hasHeader: false, headers: headers100 });
    expect(isOk(okRes)).toBe(true);
    if (okRes.ok) {
      expect(okRes.value.rows[0]?.cells).toHaveLength(100);
      expect(okRes.value.parseErrors.filter((e) => e.code === 'too_many_columns')).toHaveLength(0);
    }

    const headers101 = Array.from({ length: 101 }, (_, i) => `h${i}`);
    const row101 = Array(101).fill('x').join(',');
    const over = parseTabularData(row101 + '\n', { hasHeader: false, headers: headers101 });
    expect(isOk(over)).toBe(true);
    if (over.ok) {
      const colErrs = over.value.parseErrors.filter((e) => e.code === 'too_many_columns');
      expect(colErrs).toHaveLength(1);
      expect(colErrs[0]?.code).toBe('too_many_columns');
      expect(colErrs[0]?.row).toBe(1);
      expect(colErrs[0]?.column).toBe(101);
    }
  });

  it('maxColumns+2 rejected with exactly one too_many_columns error per row', () => {
    const row102 = Array(102).fill('x').join(',');
    const over = parseTabularData(row102 + '\n', {
      hasHeader: false,
      headers: Array.from({ length: 102 }, (_, i) => `h${i}`),
    });
    expect(isOk(over)).toBe(true);
    if (over.ok) {
      const colErrs = over.value.parseErrors.filter((e) => e.code === 'too_many_columns');
      expect(colErrs).toHaveLength(1);
      expect(colErrs[0]?.code).toBe('too_many_columns');
      expect(colErrs[0]?.row).toBe(1);
      expect(colErrs[0]?.column).toBe(102);
    }
  });

  it('custom maxColumns boundary pair via params', () => {
    const custom = 3;
    const at = parseTabularData('a,b,c\n', { hasHeader: false, headers: ['a', 'b', 'c'] }, { maxColumns: custom });
    expect(isOk(at)).toBe(true);
    if (at.ok) {
      expect(at.value.rows[0]?.cells).toHaveLength(3);
      expect(at.value.parseErrors.filter((e) => e.code === 'too_many_columns')).toHaveLength(0);
    }

    const over = parseTabularData('a,b,c,d\n', {
      hasHeader: false,
      headers: ['a', 'b', 'c', 'd'],
    }, { maxColumns: custom });
    expect(isOk(over)).toBe(true);
    if (over.ok) {
      const colErrs = over.value.parseErrors.filter((e) => e.code === 'too_many_columns');
      expect(colErrs).toHaveLength(1);
      expect(colErrs[0]?.code).toBe('too_many_columns');
      expect(colErrs[0]?.row).toBe(1);
      expect(colErrs[0]?.column).toBe(4);
    }
  });

  it('trailing delimiter counts empty last cell as a column (a,b, → 3)', () => {
    const res = parseTabularData('a,b,\n', { hasHeader: false, headers: ['x', 'y', 'z'] }, { maxColumns: 2 });
    expect(isOk(res)).toBe(true);
    if (res.ok) {
      expect(res.value.rows[0]?.cells).toEqual(['a', 'b', '']);
      expect(res.value.rows[0]?.cells).toHaveLength(3);
      const colErrs = res.value.parseErrors.filter((e) => e.code === 'too_many_columns');
      expect(colErrs).toHaveLength(1);
      expect(colErrs[0]?.code).toBe('too_many_columns');
      expect(colErrs[0]?.column).toBe(3);
    }

    const okThree = parseTabularData('a,b,\n', { hasHeader: false, headers: ['x', 'y', 'z'] }, { maxColumns: 3 });
    expect(isOk(okThree)).toBe(true);
    if (okThree.ok) {
      expect(okThree.value.parseErrors.filter((e) => e.code === 'too_many_columns')).toHaveLength(0);
    }
  });

  it('last file line without trailing newline counts columns same as with newline', () => {
    const withNl = parseTabularData('a,b,c,d\n', { hasHeader: false, headers: ['a', 'b', 'c', 'd'] }, { maxColumns: 3 });
    const withoutNl = parseTabularData('a,b,c,d', { hasHeader: false, headers: ['a', 'b', 'c', 'd'] }, { maxColumns: 3 });
    expect(isOk(withNl)).toBe(true);
    expect(isOk(withoutNl)).toBe(true);
    if (withNl.ok && withoutNl.ok) {
      const errsNl = withNl.value.parseErrors.filter((e) => e.code === 'too_many_columns');
      const errsEof = withoutNl.value.parseErrors.filter((e) => e.code === 'too_many_columns');
      expect(errsNl).toHaveLength(1);
      expect(errsEof).toHaveLength(1);
      expect(errsNl[0]?.code).toBe('too_many_columns');
      expect(errsEof[0]?.code).toBe('too_many_columns');
      expect(errsNl[0]?.column).toBe(4);
      expect(errsEof[0]?.column).toBe(4);
      expect(errsNl[0]?.row).toBe(1);
      expect(errsEof[0]?.row).toBe(1);
      expect(withNl.value.rows[0]?.cells).toHaveLength(4);
      expect(withoutNl.value.rows[0]?.cells).toHaveLength(4);
    }

    const okWith = parseTabularData('a,b,c\n', { hasHeader: false, headers: ['a', 'b', 'c'] }, { maxColumns: 3 });
    const okWithout = parseTabularData('a,b,c', { hasHeader: false, headers: ['a', 'b', 'c'] }, { maxColumns: 3 });
    expect(isOk(okWith)).toBe(true);
    expect(isOk(okWithout)).toBe(true);
    if (okWith.ok && okWithout.ok) {
      expect(okWith.value.parseErrors.filter((e) => e.code === 'too_many_columns')).toHaveLength(0);
      expect(okWithout.value.parseErrors.filter((e) => e.code === 'too_many_columns')).toHaveLength(0);
    }
  });

  it('default maxCellLength boundary pair: 65_536 accepted, 65_537 rejected', () => {
    const at = 'a'.repeat(65_536);
    const okRes = parseTabularData(`h\n${at}\n`, { hasHeader: true });
    expect(isOk(okRes)).toBe(true);
    if (okRes.ok) {
      expect(okRes.value.parseErrors.filter((e) => e.code === 'cell_too_long')).toHaveLength(0);
      expect(okRes.value.rows[0]?.cells[0]?.length).toBe(65_536);
    }

    const overCell = 'b'.repeat(65_537);
    const over = parseTabularData(`h\n${overCell}\n`, { hasHeader: true });
    expect(isOk(over)).toBe(true);
    if (over.ok) {
      const errs = over.value.parseErrors.filter((e) => e.code === 'cell_too_long');
      expect(errs.length).toBeGreaterThan(0);
      expect(errs[0]?.code).toBe('cell_too_long');
    }
  });

  it('custom import limits work and do not mutate defaults', () => {
    const snapshot = { ...DEFAULT_IMPORT_LIMITS };
    const csv = ['a', 'r1', 'r2', 'r3', 'r4'].join('\n');
    const limited = parseTabularData(csv, { hasHeader: true }, { maxRows: 2 });
    expect(isErr(limited)).toBe(true);
    if (!limited.ok) {
      const issue = issuesOf(limited.error)[0];
      expect(issue?.path).toBe('(root)');
      expect(issue?.reason).toMatch(/^import_row_limit_exceeded:/);
    }
    expect(DEFAULT_IMPORT_LIMITS.maxRows).toBe(snapshot.maxRows);
    expect(DEFAULT_IMPORT_LIMITS.maxBytes).toBe(snapshot.maxBytes);
    expect(DEFAULT_IMPORT_LIMITS.maxColumns).toBe(snapshot.maxColumns);
    expect(DEFAULT_IMPORT_LIMITS.maxCellLength).toBe(snapshot.maxCellLength);
  });
});

// ==========================================================================
// FND-CORE-19: Обратный ход защитной кавычки (undoExportSafetyPrefix)
// ==========================================================================
describe('FND-CORE-19 undoExportSafetyPrefix', () => {
  const roundTripColumns: readonly TabularExportColumn[] = [
    { key: 'formula', header: '=FormulaCol' },
    { key: 'negative', header: '-NegativeCol' },
    { key: 'mention', header: '@UserCol' },
    { key: 'plus', header: '+ScoreCol' },
    { key: 'plain', header: 'NormalCol' },
    { key: 'tabVal', header: 'TabCol' },
    { key: 'crVal', header: 'CrCol' },
  ];

  it('round-trip: export cells and headers with formula characters and parse back with undoExportSafetyPrefix: true', () => {
    const records = [
      {
        formula: '=SUM(A1)',
        negative: '-5',
        mention: '@user',
        plus: '+42',
        plain: 'обычный текст',
        tabVal: '\tvalue',
        crVal: '\rvalue',
      },
      {
        formula: '=IF(B1>0, 1, 0)',
        negative: '-100',
        mention: '@admin',
        plus: '+79991234567',
        plain: 'простой текст с запятой, вот так',
        tabVal: '\tleading_tab',
        crVal: '\rleading_cr',
      },
    ];

    const csv = exportTabularToString(records, roundTripColumns);

    const parsedRes = parseTabularData(csv, { undoExportSafetyPrefix: true });
    expect(isOk(parsedRes)).toBe(true);
    if (!parsedRes.ok) return;

    // Headers must be stripped back to original headers
    expect(parsedRes.value.headers).toEqual([
      '=FormulaCol',
      '-NegativeCol',
      '@UserCol',
      '+ScoreCol',
      'NormalCol',
      'TabCol',
      'CrCol',
    ]);

    expect(parsedRes.value.rows).toHaveLength(2);

    // Row 0 cells & values
    const r0 = parsedRes.value.rows[0];
    expect(r0).toBeDefined();
    expect(r0?.cells).toEqual([
      '=SUM(A1)',
      '-5',
      '@user',
      '+42',
      'обычный текст',
      '\tvalue',
      '\rvalue',
    ]);
    expect(r0?.values['=FormulaCol']).toBe('=SUM(A1)');
    expect(r0?.values['-NegativeCol']).toBe('-5');
    expect(r0?.values['@UserCol']).toBe('@user');
    expect(r0?.values['+ScoreCol']).toBe('+42');
    expect(r0?.values['NormalCol']).toBe('обычный текст');
    expect(r0?.values['TabCol']).toBe('\tvalue');
    expect(r0?.values['CrCol']).toBe('\rvalue');

    // Row 1 cells & values
    const r1 = parsedRes.value.rows[1];
    expect(r1).toBeDefined();
    expect(r1?.cells).toEqual([
      '=IF(B1>0, 1, 0)',
      '-100',
      '@admin',
      '+79991234567',
      'простой текст с запятой, вот так',
      '\tleading_tab',
      '\rleading_cr',
    ]);
    expect(r1?.values['=FormulaCol']).toBe('=IF(B1>0, 1, 0)');
    expect(r1?.values['-NegativeCol']).toBe('-100');
    expect(r1?.values['@UserCol']).toBe('@admin');
    expect(r1?.values['+ScoreCol']).toBe('+79991234567');
    expect(r1?.values['NormalCol']).toBe('простой текст с запятой, вот так');
  });

  it('without flag (default false) or explicit false: apostrophe stays in place (old behavior)', () => {
    const records = [
      {
        formula: '=SUM(A1)',
        negative: '-5',
        mention: '@user',
        plus: '+42',
        plain: 'обычный текст',
        tabVal: '\tvalue',
        crVal: '\rvalue',
      },
    ];

    const csv = exportTabularToString(records, roundTripColumns);

    // 1. Default (omitted options)
    const parsedDefault = parseTabularData(csv);
    expect(isOk(parsedDefault)).toBe(true);
    if (parsedDefault.ok) {
      expect(parsedDefault.value.headers).toEqual([
        "'=FormulaCol",
        "'-NegativeCol",
        "'@UserCol",
        "'+ScoreCol",
        'NormalCol',
        'TabCol',
        'CrCol',
      ]);
      const r0 = parsedDefault.value.rows[0];
      expect(r0?.cells[0]).toBe("'=SUM(A1)");
      expect(r0?.cells[1]).toBe("'-5");
      expect(r0?.cells[2]).toBe("'@user");
      expect(r0?.cells[3]).toBe("'+42");
      expect(r0?.cells[4]).toBe('обычный текст');
      expect(r0?.values["'=FormulaCol"]).toBe("'=SUM(A1)");
      expect(r0?.values["'-NegativeCol"]).toBe("'-5");
      expect(r0?.values["'@UserCol"]).toBe("'@user");
      expect(r0?.values["'+ScoreCol"]).toBe("'+42");
      expect(r0?.values['NormalCol']).toBe('обычный текст');
    }

    // 2. Explicit false
    const parseOptions: TabularParseOptions = { undoExportSafetyPrefix: false };
    const parsedFalse = parseTabularData(csv, parseOptions);
    expect(isOk(parsedFalse)).toBe(true);
    if (parsedFalse.ok) {
      expect(parsedFalse.value.headers[0]).toBe("'=FormulaCol");
      expect(parsedFalse.value.rows[0]?.cells[0]).toBe("'=SUM(A1)");
      expect(parsedFalse.value.rows[0]?.values["'=FormulaCol"]).toBe("'=SUM(A1)");
    }
  });

  it("single strip invariant: ''=1 in export after parse gives '=1, not =1", () => {
    // In export, original '=1 was neutralized to ''=1.
    // When parsed with undoExportSafetyPrefix: true, only 1 apostrophe is stripped:
    // it must produce '=1 and NOT =1.
    const csv = [
      "Header,QuotedFormula,DoubleQuoted",
      "r1,''=1,''=SUM(A1)",
      "r2,''=text,''=42",
    ].join('\n');

    const parsedRes = parseTabularData(csv, { undoExportSafetyPrefix: true });
    expect(isOk(parsedRes)).toBe(true);
    if (!parsedRes.ok) return;

    const r0 = parsedRes.value.rows[0];
    expect(r0?.values['QuotedFormula']).toBe("'=1");
    expect(r0?.values['DoubleQuoted']).toBe("'=SUM(A1)");
    expect(r0?.cells[1]).toBe("'=1");
    expect(r0?.cells[2]).toBe("'=SUM(A1)");

    const r1 = parsedRes.value.rows[1];
    expect(r1?.values['QuotedFormula']).toBe("'=text");
    expect(r1?.values['DoubleQuoted']).toBe("'=42");

    // Also verify when undoExportSafetyPrefix is false: both quotes remain
    const parsedFalse = parseTabularData(csv, { undoExportSafetyPrefix: false });
    expect(isOk(parsedFalse)).toBe(true);
    if (parsedFalse.ok) {
      expect(parsedFalse.value.rows[0]?.values['QuotedFormula']).toBe("''=1");
      expect(parsedFalse.value.rows[0]?.values['DoubleQuoted']).toBe("''=SUM(A1)");
    }
  });

  it("escaped formula in header: ''=Header gives '=Header, not =Header", () => {
    const csv = "''=Header,Normal\nval1,val2\n";
    const parsedRes = parseTabularData(csv, { undoExportSafetyPrefix: true });
    expect(isOk(parsedRes)).toBe(true);
    if (!parsedRes.ok) return;

    expect(parsedRes.value.headers[0]).toBe("'=Header");
    expect(parsedRes.value.rows[0]?.values["'=Header"]).toBe('val1');
  });

  it("cell starting with apostrophe before ordinary text ('привет) does not change even with flag enabled", () => {
    const csv = [
      "Greeting,Note",
      "'привет,'hello",
      "'мир,'ordinary text",
    ].join('\n');

    const parsedRes = parseTabularData(csv, { undoExportSafetyPrefix: true });
    expect(isOk(parsedRes)).toBe(true);
    if (!parsedRes.ok) return;

    // Leading apostrophe before Russian / English normal letters is NOT a safety prefix
    expect(parsedRes.value.rows[0]?.values['Greeting']).toBe("'привет");
    expect(parsedRes.value.rows[0]?.values['Note']).toBe("'hello");
    expect(parsedRes.value.rows[0]?.cells[0]).toBe("'привет");
    expect(parsedRes.value.rows[0]?.cells[1]).toBe("'hello");

    expect(parsedRes.value.rows[1]?.values['Greeting']).toBe("'мир");
    expect(parsedRes.value.rows[1]?.values['Note']).toBe("'ordinary text");
  });

  it("header starting with apostrophe before ordinary text ('Заголовок) does not change with flag enabled", () => {
    const csv = "'Заголовок,'Title\nval1,val2\n";
    const parsedRes = parseTabularData(csv, { undoExportSafetyPrefix: true });
    expect(isOk(parsedRes)).toBe(true);
    if (!parsedRes.ok) return;

    expect(parsedRes.value.headers).toEqual(["'Заголовок", "'Title"]);
    expect(parsedRes.value.rows[0]?.values["'Заголовок"]).toBe('val1');
    expect(parsedRes.value.rows[0]?.values["'Title"]).toBe('val2');
  });

  it('order of operations: unquoting and trim precede safety prefix stripping', () => {
    // Padded unquoted cell: "  '=SUM(A1)  "
    // With trim: true (default): space trimmed -> '=SUM(A1) -> safety stripped -> =SUM(A1)
    const csvPadded = "Formula\n  '=SUM(A1)  \n";
    const parsedTrimmed = parseTabularData(csvPadded, { undoExportSafetyPrefix: true, trim: true });
    expect(isOk(parsedTrimmed)).toBe(true);
    if (parsedTrimmed.ok) {
      expect(parsedTrimmed.value.rows[0]?.values['Formula']).toBe('=SUM(A1)');
    }

    // With trim: false: whitespace preserved -> leading spaces mean not stripped
    const parsedUntrimmed = parseTabularData(csvPadded, { undoExportSafetyPrefix: true, trim: false });
    expect(isOk(parsedUntrimmed)).toBe(true);
    if (parsedUntrimmed.ok) {
      expect(parsedUntrimmed.value.rows[0]?.values['Formula']).toBe("  '=SUM(A1)  ");
    }

    // Escaped CSV quote around safety prefix: "''=1" -> CSV unquotes to ''=1 -> strip yields '=1
    const csvEscaped = 'Formula\n"\'\'=1"\n';
    const parsedEscaped = parseTabularData(csvEscaped, { undoExportSafetyPrefix: true });
    expect(isOk(parsedEscaped)).toBe(true);
    if (parsedEscaped.ok) {
      expect(parsedEscaped.value.rows[0]?.values['Formula']).toBe("'=1");
    }
  });

  it('supports hasHeader: false with undoExportSafetyPrefix: true', () => {
    const csv = "'=SUM(A1),'-5,'@user,обычный текст\n";
    const parsedRes = parseTabularData(csv, {
      hasHeader: false,
      undoExportSafetyPrefix: true,
    });
    expect(isOk(parsedRes)).toBe(true);
    if (!parsedRes.ok) return;

    expect(parsedRes.value.rows[0]?.cells).toEqual([
      '=SUM(A1)',
      '-5',
      '@user',
      'обычный текст',
    ]);
  });

  it('handles empty cells and non-dangerous single apostrophe safely', () => {
    const csv = 'A,B,C\n"",\' ,\'\n';
    const parsedRes = parseTabularData(csv, { undoExportSafetyPrefix: true, trim: true });
    expect(isOk(parsedRes)).toBe(true);
    if (!parsedRes.ok) return;

    expect(parsedRes.value.rows[0]?.cells[0]).toBe('');
    // Single apostrophe is not followed by formula prefix, so remains "'"
    expect(parsedRes.value.rows[0]?.cells[1]).toBe("'");
    expect(parsedRes.value.rows[0]?.cells[2]).toBe("'");
  });

  it('unconditionally trims headers regardless of trim option (FND-CORE-19 regression guard)', () => {
    const csv = '  Name  ,   ,B\n1,2,3\n';

    // 1. With trim: false and no undoExportSafetyPrefix
    const resUntrimmed = parseTabularData(csv, { trim: false });
    expect(isOk(resUntrimmed)).toBe(true);
    if (resUntrimmed.ok) {
      expect(resUntrimmed.value.headers).toEqual(['Name', '', 'B']);
      expect(resUntrimmed.value.rows[0]?.values['Name']).toBe('1');
      expect(resUntrimmed.value.rows[0]?.values['']).toBe('2');
      expect(resUntrimmed.value.rows[0]?.values['B']).toBe('3');
    }

    // 2. With trim: true
    const resTrimmed = parseTabularData(csv, { trim: true });
    expect(isOk(resTrimmed)).toBe(true);
    if (resTrimmed.ok) {
      expect(resTrimmed.value.headers).toEqual(['Name', 'col_2', 'B']);
      expect(resTrimmed.value.rows[0]?.values['Name']).toBe('1');
      expect(resTrimmed.value.rows[0]?.values['col_2']).toBe('2');
      expect(resTrimmed.value.rows[0]?.values['B']).toBe('3');
    }

    // 3. With trim: false and undoExportSafetyPrefix: true
    const csvProtected = "  '=Name  ,   ,B\n1,2,3\n";
    const resProtected = parseTabularData(csvProtected, { trim: false, undoExportSafetyPrefix: true });
    expect(isOk(resProtected)).toBe(true);
    if (resProtected.ok) {
      expect(resProtected.value.headers).toEqual(['=Name', '', 'B']);
      expect(resProtected.value.rows[0]?.values['=Name']).toBe('1');
    }
  });
});

