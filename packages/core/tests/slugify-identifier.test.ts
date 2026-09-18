import { describe, it, expect } from 'vitest';
import {
  slugifyIdentifier,
  uniqueIdentifier,
  ValidationError,
  isOk,
  isErr,
} from '../src/index';

describe('packages/core slugify identifier (FND-CORE-71)', () => {
  describe('Rule 1: invalid_type (non-string inputs)', () => {
    const invalidInputs: unknown[] = [
      null,
      undefined,
      123,
      0,
      -1,
      NaN,
      Infinity,
      true,
      false,
      {},
      { name: 'Товары' },
      [],
      ['название'],
      Symbol('id'),
      () => 'identifier',
      BigInt(42),
    ];

    it.each(invalidInputs)('rejects non-string input %s with invalid_type', (input) => {
      const res = slugifyIdentifier(input);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details?.reason).toBe('invalid_type');
      }
    });
  });

  describe('Rule 2: Cyrillic transliteration, underscore delimiters, and collapsing', () => {
    it('transliterates Cyrillic to Latin using CYRILLIC_TO_LATIN table', () => {
      const cases: [string, string][] = [
        ['Товары', 'tovary'],
        ['Название', 'nazvanie'],
        ['Склад', 'sklad'],
        ['Артикул', 'artikul'],
        ['Категория', 'kategoriya'],
        ['Цена', 'tsena'],
        ['Описание', 'opisanie'],
        ['Единица измерения', 'edinitsa_izmereniya'],
        ['Остаток на складе', 'ostatok_na_sklade'],
      ];

      for (const [input, expected] of cases) {
        const res = slugifyIdentifier(input);
        expect(isOk(res), `Expected "${input}" -> "${expected}"`).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(expected);
        }
      }
    });

    it('transliterates multi-letter Cyrillic characters correctly', () => {
      const cases: [string, string][] = [
        ['Жилье', 'zhile'],
        ['Хлеб', 'khleb'],
        ['Цвет', 'tsvet'],
        ['Чек', 'chek'],
        ['Штрихкод', 'shtrikhkod'],
        ['Щука', 'shchuka'],
        ['Юрист', 'yurist'],
        ['Яблоко', 'yabloko'],
        ['Ёмкость', 'emkost'],
        ['Элемент', 'element'],
        ['Мой товар', 'moy_tovar'],
        ['Рыба', 'ryba'],
      ];

      for (const [input, expected] of cases) {
        const res = slugifyIdentifier(input);
        expect(isOk(res), `Expected "${input}" -> "${expected}"`).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(expected);
        }
      }
    });

    it('removes hard (ъ) and soft (ь) signs without turning them into delimiters', () => {
      const cases: [string, string][] = [
        ['Объект', 'obekt'],
        ['Модель', 'model'],
        ['Подъёмник', 'podemnik'],
        ['Связь', 'svyaz'],
        ['Роль', 'rol'],
        ['Семья', 'semya'],
      ];

      for (const [input, expected] of cases) {
        const res = slugifyIdentifier(input);
        expect(isOk(res), `Expected "${input}" -> "${expected}"`).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(expected);
        }
      }
    });

    it('replaces non-alphanumeric characters with underscore delimiter (not hyphen)', () => {
      const cases: [string, string][] = [
        ['hello world', 'hello_world'],
        ['hello-world', 'hello_world'],
        ['user.name', 'user_name'],
        ['foo/bar:baz', 'foo_bar_baz'],
        ['Товары / Услуги (2026)!', 'tovary_uslugi_2026'],
        ['price $ amount # qty', 'price_amount_qty'],
        ['status+type=active', 'status_type_active'],
      ];

      for (const [input, expected] of cases) {
        const res = slugifyIdentifier(input);
        expect(isOk(res), `Expected "${input}" -> "${expected}"`).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(expected);
          expect(res.value).not.toContain('-');
        }
      }
    });

    it('collapses consecutive underscores into a single underscore', () => {
      const cases: [string, string][] = [
        ['foo___bar', 'foo_bar'],
        ['foo   bar', 'foo_bar'],
        ['foo---bar', 'foo_bar'],
        ['foo_-_bar', 'foo_bar'],
        ['foo...bar', 'foo_bar'],
      ];

      for (const [input, expected] of cases) {
        const res = slugifyIdentifier(input);
        expect(isOk(res), `Expected "${input}" -> "${expected}"`).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(expected);
        }
      }
    });

    it('trims leading and trailing underscores from edges', () => {
      const cases: [string, string][] = [
        ['_hello_world_', 'hello_world'],
        ['___hello_world___', 'hello_world'],
        ['   hello_world   ', 'hello_world'],
        ['---hello_world---', 'hello_world'],
        ['...hello_world...', 'hello_world'],
        ['!_!hello!_!', 'hello'],
      ];

      for (const [input, expected] of cases) {
        const res = slugifyIdentifier(input);
        expect(isOk(res), `Expected "${input}" -> "${expected}"`).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(expected);
          expect(res.value.startsWith('_')).toBe(false);
          expect(res.value.endsWith('_')).toBe(false);
        }
      }
    });

    it('handles uppercase Latin and Cyrillic without locale dependency', () => {
      const cases: [string, string][] = [
        ['ITEM_NAME', 'item_name'],
        ['НАЗВАНИЕ_ТОВАРА', 'nazvanie_tovara'],
        ['ISTANBUL_CITY', 'istanbul_city'],
      ];

      for (const [input, expected] of cases) {
        const res = slugifyIdentifier(input);
        expect(isOk(res), `Expected "${input}" -> "${expected}"`).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(expected);
        }
      }
    });
  });

  describe('Rule 3: Non-letter start prefixing with "x"', () => {
    it('prepends "x" when string starts with a digit ("1С" -> "x1s")', () => {
      const res = slugifyIdentifier('1С');
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('x1s');
      }
    });

    it('prepends "x" for various digit-prefixed strings', () => {
      const cases: [string, string][] = [
        ['1c', 'x1c'],
        ['123', 'x123'],
        ['0', 'x0'],
        ['42 items', 'x42_items'],
        ['99 бутылок', 'x99_butylok'],
        ['  1st item  ', 'x1st_item'],
        ['2026_q1', 'x2026_q1'],
      ];

      for (const [input, expected] of cases) {
        const res = slugifyIdentifier(input);
        expect(isOk(res), `Expected "${input}" -> "${expected}"`).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(expected);
        }
      }
    });

    it('does NOT prepend "x" when string already starts with a letter', () => {
      const cases: [string, string][] = [
        ['item1', 'item1'],
        ['tovar42', 'tovar42'],
        ['a1', 'a1'],
        ['товар1', 'tovar1'],
      ];

      for (const [input, expected] of cases) {
        const res = slugifyIdentifier(input);
        expect(isOk(res), `Expected "${input}" -> "${expected}"`).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(expected);
          expect(res.value.startsWith('x')).toBe(input.startsWith('x'));
        }
      }
    });
  });

  describe('Rule 4: Truncation to 63 characters without trailing underscore', () => {
    it('truncates strings longer than 63 characters to exactly 63 characters', () => {
      const longInput = 'a'.repeat(100);
      const res = slugifyIdentifier(longInput);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.length).toBe(63);
        expect(res.value).toBe('a'.repeat(63));
      }
    });

    it('accepts string of exactly 63 characters as is', () => {
      const exact63 = 'b'.repeat(63);
      const res = slugifyIdentifier(exact63);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.length).toBe(63);
        expect(res.value).toBe(exact63);
      }
    });

    it('does not leave a trailing underscore when truncated at underscore boundary', () => {
      // 62 characters of 'a', then underscore, then 'b' (total 64 chars)
      // Slicing to 63 characters gives 62 'a's + '_'
      // Rule 4 requires removing trailing underscore, yielding 62 'a's
      const boundaryInput = 'a'.repeat(62) + '_b';
      const res = slugifyIdentifier(boundaryInput);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('a'.repeat(62));
        expect(res.value.length).toBe(62);
        expect(res.value.endsWith('_')).toBe(false);
      }
    });

    it('strips trailing underscore when boundary at 63 chars ends with delimiter', () => {
      const boundaryInput = 'c'.repeat(62) + ' def';
      const res = slugifyIdentifier(boundaryInput);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('c'.repeat(62));
        expect(res.value.length).toBe(62);
        expect(res.value.endsWith('_')).toBe(false);
      }
    });

    it('limits length to <= 63 for long Cyrillic strings expanding into multi-char Latin', () => {
      // 'щ' transliterates to 'shch' (4 chars)
      const cyrillicLong = 'щ'.repeat(30);
      const res = slugifyIdentifier(cyrillicLong);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.length).toBeLessThanOrEqual(63);
        expect(res.value.endsWith('_')).toBe(false);
      }
    });
  });

  describe('Rule 5: Empty result after modifications returns empty error', () => {
    const emptyInputs: string[] = [
      '',
      '   ',
      '___',
      '---',
      '!!!',
      'ъ',
      'ь',
      'ъьъь',
      '  -._-  ',
      '@#$%^&*()',
      '«»""\'\'',
    ];

    it.each(emptyInputs)('rejects input %j with empty error', (input) => {
      const res = slugifyIdentifier(input);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details?.reason).toBe('empty');
      }
    });
  });

  describe('Rule 6: Format conformity ^[a-z][a-z0-9_]{0,62}$', () => {
    const validInputs = [
      'Товары',
      '1С',
      'hello_world',
      'a',
      'item_123',
      'a'.repeat(100),
      'Юг',
      'Price in USD',
    ];

    it.each(validInputs)('produces an identifier matching pattern for %s', (input) => {
      const res = slugifyIdentifier(input);
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toMatch(/^[a-z][a-z0-9_]{0,62}$/);
      }
    });
  });

  describe('uniqueIdentifier', () => {
    it('returns base unchanged when base is not in taken list', () => {
      expect(uniqueIdentifier('item', [])).toBe('item');
      expect(uniqueIdentifier('item', ['other', 'another'])).toBe('item');
    });

    it('appends _2 when base is in taken list', () => {
      expect(uniqueIdentifier('item', ['item'])).toBe('item_2');
    });

    it('appends sequential suffixes (_3, _4, ...) when previous suffixes are taken', () => {
      expect(uniqueIdentifier('item', ['item', 'item_2'])).toBe('item_3');
      expect(uniqueIdentifier('item', ['item', 'item_2', 'item_3'])).toBe('item_4');
    });

    it('finds first available suffix when there are gaps in taken list', () => {
      expect(uniqueIdentifier('item', ['item', 'item_3'])).toBe('item_2');
    });

    it('observes the 63-character limit when base is 61 characters', () => {
      const base61 = 'a'.repeat(61);
      const taken = [base61];
      const result = uniqueIdentifier(base61, taken);

      expect(result.length).toBe(63);
      expect(result).toBe('a'.repeat(61) + '_2');
    });

    it('observes the 63-character limit when base is 62 characters', () => {
      const base62 = 'a'.repeat(62);
      const taken = [base62];
      const result = uniqueIdentifier(base62, taken);

      expect(result.length).toBeLessThanOrEqual(63);
      expect(result).toBe('a'.repeat(61) + '_2');
    });

    it('observes the 63-character limit when base is already 63 characters', () => {
      const base63 = 'a'.repeat(63);
      const taken = [base63];
      const result = uniqueIdentifier(base63, taken);

      expect(result.length).toBeLessThanOrEqual(63);
      expect(result).toBe('a'.repeat(61) + '_2');
    });

    it('observes 63-character limit with multi-digit suffixes (_10, etc.)', () => {
      const base63 = 'b'.repeat(63);
      // Create taken list with base and suffixes _2 through _9
      const taken: string[] = [base63];
      for (let i = 2; i <= 9; i++) {
        taken.push('b'.repeat(61) + `_${i}`);
      }

      const result = uniqueIdentifier(base63, taken);
      expect(result.length).toBeLessThanOrEqual(63);
      expect(result).toBe('b'.repeat(60) + '_10');
    });

    it('preserves taken array without mutating it', () => {
      const taken = Object.freeze(['item', 'item_2']);
      expect(() => uniqueIdentifier('item', taken)).not.toThrow();
    });
  });

  describe('Acceptance Criteria Mutation Safeguards', () => {
    it('Safeguard 1: fails if Cyrillic is dropped instead of transliterated', () => {
      const res = slugifyIdentifier('Товары');
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('tovary');
        expect(res.value.length).toBeGreaterThan(0);
      }

      const resMixed = slugifyIdentifier('Товар1');
      expect(isOk(resMixed)).toBe(true);
      if (resMixed.ok) {
        expect(resMixed.value).toBe('tovar1');
      }
    });

    it('Safeguard 2: fails if delimiter becomes hyphen instead of underscore', () => {
      const res = slugifyIdentifier('hello world');
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('hello_world');
        expect(res.value).not.toContain('-');
      }

      const resHyphen = slugifyIdentifier('user-profile-data');
      expect(isOk(resHyphen)).toBe(true);
      if (resHyphen.ok) {
        expect(resHyphen.value).toBe('user_profile_data');
        expect(resHyphen.value).not.toContain('-');
      }
    });

    it('Safeguard 3: fails if string starting with digit is accepted as is without "x"', () => {
      const res1 = slugifyIdentifier('1С');
      expect(isOk(res1)).toBe(true);
      if (res1.ok) {
        expect(res1.value).toBe('x1s');
        expect(res1.value.startsWith('1')).toBe(false);
      }

      const res2 = slugifyIdentifier('123');
      expect(isOk(res2)).toBe(true);
      if (res2.ok) {
        expect(res2.value).toBe('x123');
        expect(res2.value.startsWith('1')).toBe(false);
      }

      const res3 = slugifyIdentifier('42_items');
      expect(isOk(res3)).toBe(true);
      if (res3.ok) {
        expect(res3.value).toBe('x42_items');
        expect(res3.value.startsWith('4')).toBe(false);
      }
    });

    it('Safeguard 4: fails if length limit is removed', () => {
      const res = slugifyIdentifier('a'.repeat(100));
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value.length).toBe(63);
      }

      const uniqueRes = uniqueIdentifier('a'.repeat(63), ['a'.repeat(63)]);
      expect(uniqueRes.length).toBe(63);
    });

    it('Safeguard 5: fails if taken name is returned when base is taken', () => {
      const taken = ['item'];
      const result = uniqueIdentifier('item', taken);
      expect(result).not.toBe('item');
      expect(result).toBe('item_2');

      const resultMulti = uniqueIdentifier('item', ['item', 'item_2']);
      expect(resultMulti).not.toBe('item');
      expect(resultMulti).not.toBe('item_2');
      expect(resultMulti).toBe('item_3');
    });
  });
});
