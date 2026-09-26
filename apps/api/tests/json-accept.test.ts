import { describe, expect, it } from 'vitest';

import { isErr, isOk, ValidationError } from '@krona/core';

import { requireJsonAccept } from '../src/json-accept.js';

describe('requireJsonAccept guard unit tests (API-11)', () => {
  describe('Surface signature and Result contract', () => {
    it('is exported as a function', () => {
      expect(typeof requireJsonAccept).toBe('function');
    });

    it('returns an Ok Result for acceptable input', () => {
      const result = requireJsonAccept('application/json');
      expect(typeof result).toBe('object');
      expect(result).not.toBeNull();
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toBeUndefined();
      }
    });

    it('returns an Err Result with ValidationError for unacceptable input', () => {
      const result = requireJsonAccept('text/html');
      expect(typeof result).toBe('object');
      expect(result).not.toBeNull();
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.code).toBe('VALIDATION_ERROR');
      }
    });
  });

  describe('Requirement 1: Missing, empty, or whitespace-only Accept header -> OK', () => {
    it('accepts undefined header (HTTP default = */*)', () => {
      const result = requireJsonAccept(undefined);
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toBeUndefined();
      }
    });

    it('accepts empty string header', () => {
      const result = requireJsonAccept('');
      expect(isOk(result)).toBe(true);
      if (result.ok) {
        expect(result.value).toBeUndefined();
      }
    });

    it('accepts whitespace-only headers', () => {
      const whitespaceHeaders = [
        ' ',
        '   ',
        '\t',
        '\n',
        '\r\n',
        '  \t  \n  ',
      ];

      for (const header of whitespaceHeaders) {
        const result = requireJsonAccept(header);
        expect(isOk(result), `expected "${JSON.stringify(header)}" to be accepted`).toBe(true);
      }
    });
  });

  describe('Requirement 2: application/json (case-insensitive, with parameters) -> OK', () => {
    it('accepts exact application/json', () => {
      const result = requireJsonAccept('application/json');
      expect(isOk(result)).toBe(true);
    });

    it('accepts application/json in any case', () => {
      const caseVariants = [
        'APPLICATION/JSON',
        'Application/Json',
        'application/JSON',
        'APPLICATION/json',
        'aPpLiCaTiOn/JsOn',
      ];

      for (const variant of caseVariants) {
        const result = requireJsonAccept(variant);
        expect(isOk(result), `expected "${variant}" to be accepted`).toBe(true);
      }
    });

    it('accepts application/json with parameters such as charset', () => {
      const paramsVariants = [
        'application/json; charset=utf-8',
        'application/json;charset=utf-8',
        'application/json; charset=UTF-8',
        'application/json;charset=UTF-8',
        'application/json; charset="utf-8"',
        'APPLICATION/JSON; CHARSET=UTF-8',
        'application/json; charset=utf-8; version=1',
        'application/json; profile="https://example.com/schema"',
        'application/json; q=1.0',
        'application/json; q=0.9',
        'application/json; q=0.5; charset=utf-8',
        'application/json; charset=utf-8; q=0.8',
      ];

      for (const variant of paramsVariants) {
        const result = requireJsonAccept(variant);
        expect(isOk(result), `expected "${variant}" to be accepted`).toBe(true);
      }
    });

    it('accepts application/json with leading and trailing whitespace', () => {
      const whitespaceVariants = [
        '  application/json',
        'application/json  ',
        '  application/json  ',
        '\tapplication/json\n',
        '  application/json; charset=utf-8  ',
        'application/json ; charset=utf-8',
        '  application/json ; charset=UTF-8  ',
      ];

      for (const variant of whitespaceVariants) {
        const result = requireJsonAccept(variant);
        expect(isOk(result), `expected "${variant}" to be accepted`).toBe(true);
      }
    });
  });

  describe('Requirement 3: Wildcard ranges */* and application/* -> OK', () => {
    it('accepts */* wildcard', () => {
      const result = requireJsonAccept('*/*');
      expect(isOk(result)).toBe(true);
    });

    it('accepts application/* wildcard', () => {
      const result = requireJsonAccept('application/*');
      expect(isOk(result)).toBe(true);
    });

    it('accepts wildcards with whitespace and case variations', () => {
      const wildcards = [
        '  */*  ',
        '  application/*  ',
        'APPLICATION/*',
        'Application/*',
        '\t*/*\n',
      ];

      for (const variant of wildcards) {
        const result = requireJsonAccept(variant);
        expect(isOk(result), `expected "${variant}" to be accepted`).toBe(true);
      }
    });

    it('accepts wildcards with parameters and q > 0', () => {
      const wildcardParams = [
        '*/*; q=0.8',
        '*/*;q=1',
        '*/*; q=0.5',
        'application/*; q=0.9',
        'application/*; charset=utf-8',
        'APPLICATION/*; Q=0.8',
        '*/*; charset=utf-8; q=0.9',
      ];

      for (const variant of wildcardParams) {
        const result = requireJsonAccept(variant);
        expect(isOk(result), `expected "${variant}" to be accepted`).toBe(true);
      }
    });
  });

  describe('Requirement 4: Comma-separated list containing acceptable json/wildcard -> OK', () => {
    it('accepts list containing text/html and application/json', () => {
      const result = requireJsonAccept('text/html, application/json');
      expect(isOk(result)).toBe(true);
    });

    it('accepts list where application/json is in different positions', () => {
      const lists = [
        'application/json, text/html',
        'text/plain, application/json, text/html',
        'application/xml, text/csv, application/json',
      ];

      for (const list of lists) {
        const result = requireJsonAccept(list);
        expect(isOk(result), `expected "${list}" to be accepted`).toBe(true);
      }
    });

    it('accepts list containing wildcards', () => {
      const lists = [
        'text/html, */*',
        'text/plain, application/*',
        'image/png, text/html;q=0.9, */*;q=0.8',
        'text/html, application/xhtml+xml, application/xml;q=0.9, */*;q=0.8',
      ];

      for (const list of lists) {
        const result = requireJsonAccept(list);
        expect(isOk(result), `expected "${list}" to be accepted`).toBe(true);
      }
    });

    it('accepts typical browser Accept headers', () => {
      const browserHeaders = [
        'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
        'text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.7',
        '*/*;q=0.5, text/html',
      ];

      for (const header of browserHeaders) {
        const result = requireJsonAccept(header);
        expect(isOk(result), `expected browser header "${header}" to be accepted`).toBe(true);
      }
    });

    it('handles irregular whitespace around commas and semicolons', () => {
      const whitespaceLists = [
        'text/html , application/json',
        'text/html,   application/json',
        '  text/html  ,  application/json; charset=utf-8  ',
        'text/html ; q=0.5 , application/json ; q=0.8',
      ];

      for (const header of whitespaceLists) {
        const result = requireJsonAccept(header);
        expect(isOk(result), `expected "${header}" to be accepted`).toBe(true);
      }
    });
  });

  describe('Requirement 5: Explicit refusal via q=0 -> ValidationError (not_acceptable)', () => {
    it('rejects application/json;q=0 with ValidationError', () => {
      const result = requireJsonAccept('application/json;q=0');
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error).toBeInstanceOf(ValidationError);
        expect(result.error.code).toBe('VALIDATION_ERROR');
        expect(result.error.details).toEqual({
          field: 'accept',
          reason: 'not_acceptable',
        });
      }
    });

    it('rejects application/json with various q=0 formats', () => {
      const qZeroVariants = [
        'application/json; q=0',
        'application/json;q=0.0',
        'application/json; q=0.00',
        'application/json; q=0.000',
        'APPLICATION/JSON; Q=0',
        'application/json;charset=utf-8;q=0',
        'application/json;q=0;charset=utf-8',
        '  application/json  ;  q=0  ',
      ];

      for (const variant of qZeroVariants) {
        const result = requireJsonAccept(variant);
        expect(isErr(result), `expected "${variant}" to be rejected with ValidationError`).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'accept',
            reason: 'not_acceptable',
          });
        }
      }
    });

    it('rejects */*;q=0 when no other acceptable media type is present', () => {
      const wildcardQZero = [
        '*/*;q=0',
        '*/*; q=0',
        '*/*; q=0.0',
        '*/*; q=0.000',
        '  */*  ;  q=0  ',
      ];

      for (const variant of wildcardQZero) {
        const result = requireJsonAccept(variant);
        expect(isErr(result), `expected "${variant}" to be rejected`).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'accept',
            reason: 'not_acceptable',
          });
        }
      }
    });

    it('rejects application/*;q=0 when no other acceptable media type is present', () => {
      const appWildcardQZero = [
        'application/*;q=0',
        'application/*; q=0',
        'application/*; q=0.0',
        'APPLICATION/*; Q=0',
      ];

      for (const variant of appWildcardQZero) {
        const result = requireJsonAccept(variant);
        expect(isErr(result), `expected "${variant}" to be rejected`).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.details).toEqual({
            field: 'accept',
            reason: 'not_acceptable',
          });
        }
      }
    });

    it('rejects when application/json has q=0 even if other non-json types have q > 0', () => {
      const rejectedLists = [
        'text/html, application/json;q=0',
        'text/html;q=1, application/json;q=0',
        'text/plain;q=0.9, application/json;q=0.0',
      ];

      for (const header of rejectedLists) {
        const result = requireJsonAccept(header);
        expect(isErr(result), `expected "${header}" to be rejected`).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'accept',
            reason: 'not_acceptable',
          });
        }
      }
    });

    it('rejects when explicit rejection of application/json overrides wildcard acceptance', () => {
      const overriddenWildcards = [
        '*/*;q=0.8, application/json;q=0',
        'application/*;q=0.9, application/json;q=0',
        '*/*, application/json;q=0',
      ];

      for (const header of overriddenWildcards) {
        const result = requireJsonAccept(header);
        expect(isErr(result), `expected specific q=0 in "${header}" to reject`).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'accept',
            reason: 'not_acceptable',
          });
        }
      }
    });

    it('accepts when wildcard has q=0 but application/json has q > 0', () => {
      const allowedOverrides = [
        '*/*;q=0, application/json',
        '*/*;q=0, application/json;q=0.8',
        'application/*;q=0, application/json;q=1',
      ];

      for (const header of allowedOverrides) {
        const result = requireJsonAccept(header);
        expect(isOk(result), `expected "${header}" to be accepted`).toBe(true);
      }
    });
  });

  describe('Requirement 6: Unacceptable media types without json/wildcard -> not_acceptable', () => {
    it('rejects single non-json media types', () => {
      const unacceptable = [
        'text/html',
        'text/plain',
        'application/xml',
        'text/xml',
        'application/octet-stream',
        'application/pdf',
        'image/png',
        'image/jpeg',
        'text/css',
        'text/javascript',
        'application/javascript',
      ];

      for (const header of unacceptable) {
        const result = requireJsonAccept(header);
        expect(isErr(result), `expected "${header}" to be rejected`).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.code).toBe('VALIDATION_ERROR');
          expect(result.error.details).toEqual({
            field: 'accept',
            reason: 'not_acceptable',
          });
        }
      }
    });

    it('rejects non-matching wildcards', () => {
      const nonMatchingWildcards = [
        'text/*',
        'image/*',
        'audio/*',
        'video/*',
      ];

      for (const header of nonMatchingWildcards) {
        const result = requireJsonAccept(header);
        expect(isErr(result), `expected "${header}" to be rejected`).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'accept',
            reason: 'not_acceptable',
          });
        }
      }
    });

    it('rejects lists of only unacceptable media types', () => {
      const unacceptableLists = [
        'text/html, text/plain',
        'application/xml, text/csv, image/png',
        'text/html;q=0.9, text/plain;q=0.8, application/xml;q=0.7',
      ];

      for (const header of unacceptableLists) {
        const result = requireJsonAccept(header);
        expect(isErr(result), `expected list "${header}" to be rejected`).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'accept',
            reason: 'not_acceptable',
          });
        }
      }
    });
  });

  describe('Requirement 7: Whitespace, case-insensitivity, and robust parsing', () => {
    it('correctly parses parameters with spaces around equal signs', () => {
      const spacedParams = [
        'application/json; charset = utf-8',
        'application/json; q = 0.8',
        'application/json; q = 1.0',
      ];

      for (const header of spacedParams) {
        const result = requireJsonAccept(header);
        expect(isOk(result), `expected "${header}" to be accepted`).toBe(true);
      }
    });

    it('rejects when q=0 has spaces around equal sign', () => {
      const spacedQZero = [
        'application/json; q = 0',
        'application/json; q = 0.0',
        '*/*; q = 0',
      ];

      for (const header of spacedQZero) {
        const result = requireJsonAccept(header);
        expect(isErr(result), `expected "${header}" to be rejected`).toBe(true);
      }
    });

    it('handles multiple parameters in varying order', () => {
      const multiParams = [
        'application/json; level=1; charset=utf-8; q=0.5',
        'application/json; q=0.5; level=1; charset=utf-8',
      ];

      for (const header of multiParams) {
        const result = requireJsonAccept(header);
        expect(isOk(result), `expected "${header}" to be accepted`).toBe(true);
      }
    });

    it('rejects malformed MIME types without throwing', () => {
      const malformed = [
        'not-a-valid-mime',
        'application/',
        '/json',
        '/',
        '???',
        ';;;',
      ];

      for (const header of malformed) {
        const result = requireJsonAccept(header);
        expect(isErr(result), `expected malformed "${header}" to be rejected`).toBe(true);
        if (!result.ok) {
          expect(result.error.details).toEqual({
            field: 'accept',
            reason: 'not_acceptable',
          });
        }
      }
    });
  });

  describe('Requirement 8: Pure Result contract, no throw, no header reflection', () => {
    it('never throws exceptions on adversarial or unexpected inputs', () => {
      const adversarialInputs = [
        undefined,
        '',
        '   ',
        '\0',
        'application/json\0',
        'application/' + 'a'.repeat(5000),
        'application/json; ' + 'k'.repeat(1000) + '=' + 'v'.repeat(1000),
        '<script>alert("xss")</script>',
        '${jndi:ldap://evil.com/x}',
        '../../../../etc/passwd',
        'application/json; q=invalid',
        'application/json; q=-1',
        'application/json; q=999',
      ];

      for (const input of adversarialInputs) {
        expect(() => requireJsonAccept(input)).not.toThrow();
      }
    });

    it('never reflects the raw Accept header value in error details or error message', () => {
      const canary = 'SECRET-CANARY-TOKEN-778899';
      const maliciousHeader = `text/html; token=${canary}`;

      const result = requireJsonAccept(maliciousHeader);
      expect(isErr(result)).toBe(true);
      if (!result.ok) {
        expect(result.error.details).toEqual({
          field: 'accept',
          reason: 'not_acceptable',
        });
        const serialized = JSON.stringify(result.error);
        expect(serialized).not.toContain(canary);
        expect(result.error.message).not.toContain(canary);
      }
    });

    it('behaves purely and idempotently across repeated invocations', () => {
      const inputs = [
        'application/json',
        'text/html',
        '*/*',
        'application/json; q=0',
        undefined,
      ];

      for (const input of inputs) {
        const first = requireJsonAccept(input);
        const second = requireJsonAccept(input);

        expect(first.ok).toBe(second.ok);
        if (first.ok && second.ok) {
          expect(first.value).toBe(second.value);
        } else if (!first.ok && !second.ok) {
          expect(first.error.code).toBe(second.error.code);
          expect(first.error.details).toEqual(second.error.details);
        }
      }
    });
  });

  describe('FND-API-95: Единый модуль разбора параметров заголовка (Accept)', () => {
    describe('1. Значения q=Infinity и q="  0.5 " (кавычки с пробелами внутри)', () => {
      it('отвергает q=Infinity как нечисловой вес и применяет значение по умолчанию 1', () => {
        const result = requireJsonAccept('application/json;q=Infinity');
        expect(isOk(result)).toBe(true);
        if (result.ok) {
          expect(result.value).toBeUndefined();
        }
      });

      it('отвергает q=-Infinity как нечисловой вес и применяет значение по умолчанию 1', () => {
        const result = requireJsonAccept('application/json;q=-Infinity');
        expect(isOk(result)).toBe(true);
        if (result.ok) {
          expect(result.value).toBeUndefined();
        }
      });

      it('пробелы внутри кавычек q="  0.5 " не мешают корректному разбору веса', () => {
        const result = requireJsonAccept('application/json;q="  0.5 "');
        expect(isOk(result)).toBe(true);
        if (result.ok) {
          expect(result.value).toBeUndefined();
        }
      });

      it('пробелы внутри кавычек q="  0  " дают q=0 и явно отвергают запрос (сверка причины отказа)', () => {
        const result = requireJsonAccept('application/json;q="  0  "');
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.code).toBe('VALIDATION_ERROR');
          expect(result.error.details).toEqual({
            field: 'accept',
            reason: 'not_acceptable',
          });
        }
      });
    });

    describe('2. Разделение с кавычками: запятая внутри кавычек не режет элемент', () => {
      it('параметр в кавычках с запятой не ломает media range application/json', () => {
        const result = requireJsonAccept('application/json;profile="a,b"');
        expect(isOk(result)).toBe(true);
      });

      it('параметр в кавычках с запятой у не-json типа не раскрывает ложный application/json (отказ not_acceptable)', () => {
        const result = requireJsonAccept('text/html;foo="x, application/json;q=1"');
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.code).toBe('VALIDATION_ERROR');
          expect(result.error.details).toEqual({
            field: 'accept',
            reason: 'not_acceptable',
          });
        }
      });

      it('параметр в кавычках с запятой у другого типа не ломает поиск application/json', () => {
        const result = requireJsonAccept('text/html;profile="a,b", application/json');
        expect(isOk(result)).toBe(true);
      });
    });

    describe('3. Чувствительность к порчам', () => {
      it('Tests: в новом модуле Number.isFinite -> Number.isNaN — падает проверка Accept', () => {
        // При Number.isFinite: -Infinity не конечно -> fallback q=1 -> application/json принимается
        // При Number.isNaN: -Infinity не NaN -> попадает в клампинг Math.max(0, -Infinity) = 0 -> q=0 -> отказ not_acceptable!
        const result = requireJsonAccept('application/json;q=-Infinity');
        expect(isOk(result)).toBe(true);
      });

      it('Tests: убрать повторный .trim() — падает проверка Accept', () => {
        // При повторном trim(): '"   "' после снятия кавычек тримится в '' -> пустой вес -> fallback q=1 -> принимается
        // Без повторного trim(): Number('   ') === 0 в JS -> вычисляется как q=0 -> явный отказ not_acceptable!
        const result = requireJsonAccept('application/json;q="   "');
        expect(isOk(result)).toBe(true);
      });

      it('Tests: в splitRespectingQuotes перестать учитывать кавычки — падает проверка Accept', () => {
        // При учёте кавычек: text/html;foo="x, application/json;q=1" разбирается как единый элемент text/html -> отказ not_acceptable
        // Если кавычки игнорируются (например inQuotes = false): строка режется по запятой внутри кавычек, появляется элемент application/json;q=1", и ответ ошибочно становится "принять" -> проверка падает!
        const result = requireJsonAccept('text/html;foo="x, application/json;q=1"');
        expect(isErr(result)).toBe(true);
        if (!result.ok) {
          expect(result.error).toBeInstanceOf(ValidationError);
          expect(result.error.code).toBe('VALIDATION_ERROR');
          expect(result.error.details).toEqual({
            field: 'accept',
            reason: 'not_acceptable',
          });
        }
      });
    });
  });
});
