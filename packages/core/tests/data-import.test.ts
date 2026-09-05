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
  type ColumnMapping,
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
