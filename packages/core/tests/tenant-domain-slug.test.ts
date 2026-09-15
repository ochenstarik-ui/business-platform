import { describe, it, expect } from 'vitest';
import {
  CYRILLIC_TO_LATIN,
  slugifyTenantDomain,
  ValidationError,
  isOk,
  isErr,
} from '../src/index';

describe('packages/core tenant domain slugification (FND-CORE-24)', () => {
  describe('CYRILLIC_TO_LATIN constant', () => {
    it('is a frozen object', () => {
      expect(typeof CYRILLIC_TO_LATIN).toBe('object');
      expect(CYRILLIC_TO_LATIN).not.toBeNull();
      expect(Object.isFrozen(CYRILLIC_TO_LATIN)).toBe(true);
      expect(() => {
        // @ts-expect-error verifying runtime immutability
        (CYRILLIC_TO_LATIN as Record<string, string>)['a'] = 'test';
      }).toThrow();
    });

    it('contains exactly 33 lowercase Russian letters', () => {
      const keys = Object.keys(CYRILLIC_TO_LATIN);
      expect(keys.length).toBe(33);
      // Ensure only lowercase Cyrillic letters are keys
      for (const k of keys) {
        expect(k).toMatch(/^[а-яё]$/);
      }
    });

    it('has exact mappings according to the specification table', () => {
      const expectedMappings: Record<string, string> = {
        а: 'a',
        б: 'b',
        в: 'v',
        г: 'g',
        д: 'd',
        е: 'e',
        ё: 'e',
        ж: 'zh',
        з: 'z',
        и: 'i',
        й: 'y',
        к: 'k',
        л: 'l',
        м: 'm',
        н: 'n',
        о: 'o',
        п: 'p',
        р: 'r',
        с: 's',
        т: 't',
        у: 'u',
        ф: 'f',
        х: 'kh',
        ц: 'ts',
        ч: 'ch',
        ш: 'sh',
        щ: 'shch',
        ъ: '',
        ы: 'y',
        ь: '',
        э: 'e',
        ю: 'yu',
        я: 'ya',
      };

      expect(CYRILLIC_TO_LATIN).toEqual(expectedMappings);
    });

    it('maps ъ and ь to empty strings', () => {
      expect(CYRILLIC_TO_LATIN['ъ']).toBe('');
      expect(CYRILLIC_TO_LATIN['ь']).toBe('');
    });
  });

  describe('slugifyTenantDomain - type validation (rule 1)', () => {
    const invalidTypes: unknown[] = [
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
      { name: 'ООО Ромашка' },
      [],
      ['суши'],
      Symbol('domain'),
      () => 'суши',
      BigInt(42),
    ];

    it.each(invalidTypes)('rejects non-string input %s with invalid_type', (input) => {
      const res = slugifyTenantDomain(input);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'domain', reason: 'invalid_type' });
      }
    });
  });

  describe('slugifyTenantDomain - Cyrillic transliteration and examples from task', () => {
    it('transliterates "Суши и Гедза" -> "sushi-i-gedza" (owner core example)', () => {
      const res = slugifyTenantDomain('Суши и Гедза');
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('sushi-i-gedza');
      }
    });

    it('transliterates "суши_и_гедза" -> "sushi-i-gedza" (underscore becomes hyphen)', () => {
      const res = slugifyTenantDomain('суши_и_гедза');
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('sushi-i-gedza');
      }
    });

    it('correctly handles multi-letter transliterations (щука, жёлтый, хлеб, цапля, чай)', () => {
      const cases = [
        ['щука', 'shchuka'],
        ['жёлтый', 'zheltyy'],
        ['хлеб', 'khleb'],
        ['цапля', 'tsaplya'],
        ['чайная', 'chaynaya'],
        ['шар', 'shar'],
      ];
      for (const [input, expected] of cases) {
        const res = slugifyTenantDomain(input);
        expect(isOk(res), `Expected "${input}" -> "${expected}"`).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(expected);
        }
      }
    });

    it('completely removes hard and soft signs without turning them into separators', () => {
      const cases = [
        ['подъезд', 'podezd'],
        ['соль', 'sol'],
        ['объявление', 'obyavlenie'],
        ['ночь', 'noch'],
        ['съезд', 'sezd'],
        ['вьюга', 'vyuga'],
        ['компьютер', 'kompyuter'],
        ['объект', 'obekt'],
        ['день', 'den'],
      ];
      for (const [input, expected] of cases) {
        const res = slugifyTenantDomain(input);
        expect(isOk(res), `Expected "${input}" -> "${expected}"`).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(expected);
        }
      }
    });
  });

  describe('slugifyTenantDomain - delimiter replacement and collapsing', () => {
    it('collapses separators and strips them at edges: "  ООО  «Ромашка»!! " -> "ooo-romashka"', () => {
      const res = slugifyTenantDomain('  ООО  «Ромашка»!! ');
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('ooo-romashka');
      }
    });

    it('handles mixed Latin, Cyrillic, digits and symbols: "Kofe & Чай 24" -> "kofe-chay-24"', () => {
      const res = slugifyTenantDomain('Kofe & Чай 24');
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('kofe-chay-24');
      }
    });

    it('collapses multiple hyphens and never produces invalid_hyphen for "а--б"', () => {
      const res = slugifyTenantDomain('а--б');
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('a-b');
      }
    });

    it('replaces all non-alphanumeric punctuation and whitespace with single hyphen', () => {
      const cases = [
        ['alpha.beta', 'alpha-beta'],
        ['alpha,beta', 'alpha-beta'],
        ['alpha/beta', 'alpha-beta'],
        ['alpha\\beta', 'alpha-beta'],
        ['alpha:beta', 'alpha-beta'],
        ['alpha;beta', 'alpha-beta'],
        ['alpha+beta', 'alpha-beta'],
        ['alpha=beta', 'alpha-beta'],
        ['alpha@beta', 'alpha-beta'],
        ['alpha#beta', 'alpha-beta'],
        ['alpha$beta', 'alpha-beta'],
        ['alpha%beta', 'alpha-beta'],
        ['alpha^beta', 'alpha-beta'],
        ['alpha*beta', 'alpha-beta'],
        ['alpha(beta)', 'alpha-beta'],
        ['alpha[beta]', 'alpha-beta'],
        ['alpha{beta}', 'alpha-beta'],
        ['alpha?beta', 'alpha-beta'],
        ['alpha!beta', 'alpha-beta'],
        ['alpha~beta', 'alpha-beta'],
        ['alpha`beta', 'alpha-beta'],
        ['alpha|beta', 'alpha-beta'],
        ['alpha<beta>', 'alpha-beta'],
        ['alpha "beta"', 'alpha-beta'],
        ['alpha \'beta\'', 'alpha-beta'],
        ['alpha—beta', 'alpha-beta'], // em-dash
        ['alpha–beta', 'alpha-beta'], // en-dash
      ];
      for (const [input, expected] of cases) {
        const res = slugifyTenantDomain(input);
        expect(isOk(res), `Expected "${input}" -> "${expected}"`).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(expected);
        }
      }
    });

    it('treats accented Latin characters as delimiters', () => {
      const cases = [
        ['café bistro', 'caf-bistro'],
        ['münchen beer', 'm-nchen-beer'],
        ['año nuevo', 'a-o-nuevo'],
        ['naïve art', 'na-ve-art'],
      ];
      for (const [input, expected] of cases) {
        const res = slugifyTenantDomain(input);
        expect(isOk(res), `Expected "${input}" -> "${expected}"`).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(expected);
        }
      }
    });

    it('treats non-Russian Cyrillic characters as delimiters', () => {
      // Ukrainian / Belarusian letters not in Russian alphabet (і, ї, є, ґ, ў) become delimiters
      const cases = [
        ['київ тур', 'ki-v-tur'],
        ['мінск авто', 'm-nsk-avto'],
        ['поїздка', 'po-zdka'],
      ];
      for (const [input, expected] of cases) {
        const res = slugifyTenantDomain(input);
        expect(isOk(res), `Expected "${input}" -> "${expected}"`).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(expected);
        }
      }
    });

    it('trims hyphens from both ends completely', () => {
      const cases = [
        ['--alpha-beta--', 'alpha-beta'],
        ['...alpha-beta...', 'alpha-beta'],
        ['___alpha_beta___', 'alpha-beta'],
        ['  !  alpha beta  !  ', 'alpha-beta'],
      ];
      for (const [input, expected] of cases) {
        const res = slugifyTenantDomain(input);
        expect(isOk(res), `Expected "${input}" -> "${expected}"`).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(expected);
        }
      }
    });
  });

  describe('slugifyTenantDomain - case handling without locale', () => {
    it('converts uppercase Cyrillic and Latin to lowercase without locale dependency', () => {
      const res1 = slugifyTenantDomain('МОСКВА СИТИ');
      expect(isOk(res1)).toBe(true);
      if (res1.ok) {
        expect(res1.value).toBe('moskva-siti');
      }

      const res2 = slugifyTenantDomain('COMPANY NAME');
      expect(isOk(res2)).toBe(true);
      if (res2.ok) {
        expect(res2.value).toBe('company-name');
      }

      // Turkish dotted/dotless I behavior: standard toLowerCase() turns 'I' into 'i'
      const res3 = slugifyTenantDomain('ISTANBUL');
      expect(isOk(res3)).toBe(true);
      if (res3.ok) {
        expect(res3.value).toBe('istanbul');
      }
    });

    it('correctly handles uppercase letters that map to multi-letter sequences', () => {
      expect(slugifyTenantDomain('ЩУКА')).toEqual({ ok: true, value: 'shchuka' });
      expect(slugifyTenantDomain('ЖЁЛТЫЙ')).toEqual({ ok: true, value: 'zheltyy' });
      expect(slugifyTenantDomain('ЦАРЬ')).toEqual({ ok: true, value: 'tsar' });
      expect(slugifyTenantDomain('ЧАША')).toEqual({ ok: true, value: 'chasha' });
      expect(slugifyTenantDomain('ШАЛАШ')).toEqual({ ok: true, value: 'shalash' });
      expect(slugifyTenantDomain('ЭХО')).toEqual({ ok: true, value: 'ekho' });
      expect(slugifyTenantDomain('ЮГ')).toEqual({ ok: true, value: 'yug' });
    });
  });

  describe('slugifyTenantDomain - delegation to normalizeTenantDomain', () => {
    it('accepts short valid domain: "Ёж" -> "ezh" (length 3)', () => {
      const res = slugifyTenantDomain('Ёж');
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('ezh');
      }
    });

    it('rejects with too_short when result length < 3: "Я" -> "ya" (length 2)', () => {
      const res = slugifyTenantDomain('Я');
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'domain', reason: 'too_short' });
      }
    });

    it('rejects with too_short for other single/double letter names ("Ю", "А", "Ё", "И")', () => {
      const shortCases = ['Ю', 'А', 'Ё', 'И', 'да', 'он', 'ай'];
      for (const sc of shortCases) {
        const res = slugifyTenantDomain(sc);
        expect(isErr(res), `Expected "${sc}" to fail with too_short`).toBe(true);
        if (!res.ok) {
          expect(res.error.details).toEqual({ field: 'domain', reason: 'too_short' });
        }
      }
    });

    it('rejects with too_short when input reduces to empty string', () => {
      const emptyLikeCases = [
        '',
        '   ',
        '---',
        '___',
        '!!!',
        '«»""\'\'',
        'ъ',
        'ь',
        'ъьъь',
        '-ъ-ь-',
        '...',
        '@#$%',
      ];
      for (const el of emptyLikeCases) {
        const res = slugifyTenantDomain(el);
        expect(isErr(res), `Expected "${el}" to reduce to empty string and fail with too_short`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'domain', reason: 'too_short' });
        }
      }
    });

    it('rejects reserved domains: "Крона" -> "krona" -> reserved', () => {
      const res = slugifyTenantDomain('Крона');
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'domain', reason: 'reserved' });
      }
    });

    it('rejects other reserved domains through transliteration and normalization', () => {
      const reservedInputs = [
        'Админ', // -> admin
        'WWW',   // -> www
        'Api',   // -> api
        'App',   // -> app
        'Auth',  // -> auth
        'Login', // -> login
        'Mail',  // -> mail
        'Help',  // -> help
        'Support', // -> support
        'Docs',  // -> docs
        'Blog',  // -> blog
        'Dev',   // -> dev
        'Test',  // -> test
        'Stage', // -> stage
        'Staging', // -> staging
        'Demo',  // -> demo
        'Root',  // -> root
        'System', // -> system
      ];
      for (const ri of reservedInputs) {
        const res = slugifyTenantDomain(ri);
        expect(isErr(res), `Expected "${ri}" to fail with reserved`).toBe(true);
        if (!res.ok) {
          expect(res.error).toBeInstanceOf(ValidationError);
          expect(res.error.details).toEqual({ field: 'domain', reason: 'reserved' });
        }
      }
    });

    it('rejects with too_long when resulting slug exceeds 63 characters', () => {
      // щука = shchuka (7 chars). 10 repeats with hyphens = 79 chars > 63
      const longInput = 'щука '.repeat(10);
      const res = slugifyTenantDomain(longInput);
      expect(isErr(res)).toBe(true);
      if (!res.ok) {
        expect(res.error).toBeInstanceOf(ValidationError);
        expect(res.error.details).toEqual({ field: 'domain', reason: 'too_long' });
      }
    });

    it('accepts domain of exactly 63 characters and rejects 64 characters', () => {
      const exact63 = 'a'.repeat(63);
      const res63 = slugifyTenantDomain(exact63);
      expect(isOk(res63)).toBe(true);
      if (res63.ok) {
        expect(res63.value).toBe(exact63);
      }

      const exact64 = 'a'.repeat(64);
      const res64 = slugifyTenantDomain(exact64);
      expect(isErr(res64)).toBe(true);
      if (!res64.ok) {
        expect(res64.error.details).toEqual({ field: 'domain', reason: 'too_long' });
      }
    });
  });

  describe('slugifyTenantDomain - edge cases and order of operations', () => {
    it('hard and soft signs surrounded by hyphens collapse properly', () => {
      // 'под-ъезд' -> 'pod-ezd'
      const res1 = slugifyTenantDomain('под-ъезд');
      expect(isOk(res1)).toBe(true);
      if (res1.ok) {
        expect(res1.value).toBe('pod-ezd');
      }

      // 'съ-езд' -> 's-ezd'
      const res2 = slugifyTenantDomain('съ-езд');
      expect(isOk(res2)).toBe(true);
      if (res2.ok) {
        expect(res2.value).toBe('s-ezd');
      }
    });

    it('preserves numbers inside company names', () => {
      const cases = [
        ['123', '123'],
        ['Шаг 24', 'shag-24'],
        ['36 и 6', '36-i-6'],
        ['Торт #1', 'tort-1'],
        ['777 Авто', '777-avto'],
      ];
      for (const [input, expected] of cases) {
        const res = slugifyTenantDomain(input);
        expect(isOk(res), `Expected "${input}" -> "${expected}"`).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(expected);
        }
      }
    });

    it('converts to lowercase BEFORE transliteration lookup', () => {
      // If uppercase 'Ё' is first lowercased to 'ё', then looked up in table:
      // 'ё' -> 'e', 'ж' -> 'zh' => 'ezh'
      const res = slugifyTenantDomain('ЁЖ');
      expect(isOk(res)).toBe(true);
      if (res.ok) {
        expect(res.value).toBe('ezh');
      }
    });

    it('handles complex real-world Russian company titles', () => {
      const cases = [
        ['ИП Иванов И.И.', 'ip-ivanov-i-i'],
        ['АО "Торговый Дом «Север»"', 'ao-torgovyy-dom-sever'],
        ['Кафе-кондитерская "Сладкоежка"', 'kafe-konditerskaya-sladkoezhka'],
        ['Фитнес-клуб «Энергия+»', 'fitnes-klub-energiya'],
        ['Сеть аптек "36,6"', 'set-aptek-36-6'],
        ['Автосервис "100 коней"', 'avtoservis-100-koney'],
        ['Ювелирный салон «Янтарь & Жемчуг»', 'yuvelirnyy-salon-yantar-zhemchug'],
      ];
      for (const [input, expected] of cases) {
        const res = slugifyTenantDomain(input);
        expect(isOk(res), `Expected "${input}" -> "${expected}"`).toBe(true);
        if (res.ok) {
          expect(res.value).toBe(expected);
        }
      }
    });
  });
});
