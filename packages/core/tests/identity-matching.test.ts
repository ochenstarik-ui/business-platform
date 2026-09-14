import { describe, it, expect } from 'vitest';
import {
  normalizeEmail,
  normalizePhone,
  identityMatchKey,
  nameSimilarity,
  findNameCandidates,
  editDistance,
  normalizeName,
} from '../src/index';

describe('normalizeEmail', () => {
  it('same mailbox in different case', () => {
    const a = normalizeEmail('Alex.Ivanov@Example.COM');
    const b = normalizeEmail('alex.ivanov@example.com');
    expect(a.normalized).toBe('alex.ivanov@example.com');
    expect(b.normalized).toBe(a.normalized);
    expect(a.gmailRulesApplied).toBe(false);
  });

  it('gmail plus-tag and dots collapse; other domains keep them', () => {
    const gmail = normalizeEmail('a.l.ex+promo@gmail.com');
    expect(gmail.normalized).toBe('alex@gmail.com');
    expect(gmail.gmailRulesApplied).toBe(true);

    const googlemail = normalizeEmail('A.B+x@googlemail.com');
    expect(googlemail.normalized).toBe('ab@googlemail.com');

    const yahoo = normalizeEmail('a.l.ex+promo@yahoo.com');
    expect(yahoo.normalized).toBe('a.l.ex+promo@yahoo.com');
    expect(yahoo.gmailRulesApplied).toBe(false);
  });
});

describe('normalizePhone', () => {
  const cc = '7';
  const expected = '+79232550577';

  it('four formats with explicit country code converge', () => {
    expect(normalizePhone('+7 923 255-05-77', cc).e164).toBe(expected);
    expect(normalizePhone('7-923-255-05-77', cc).e164).toBe(expected);
    expect(normalizePhone('7 (923) 255 05 77', cc).e164).toBe(expected);
    expect(normalizePhone('9232550577', cc).e164).toBe(expected);
    expect(normalizePhone('+79232550577', cc).countryCodeApplied).toBe(false);
    expect(normalizePhone('9232550577', cc).countryCodeApplied).toBe(true);
  });

  it('without country code stays partial and visible', () => {
    const n = normalizePhone('923 255-05-77');
    expect(n.digits).toBe('9232550577');
    expect(n.e164).toBeNull();
    expect(n.countryCodeApplied).toBe(false);
    expect(n.countryCode).toBeNull();
  });
});

describe('identityMatchKey', () => {
  it('exact key for same normalized email/phone', () => {
    const a = identityMatchKey({
      email: 'Alex+news@gmail.com',
      phone: '9232550577',
      defaultCountryCode: '7',
    });
    const b = identityMatchKey({
      email: 'a.lex@gmail.com',
      phone: '+7 (923) 255-05-77',
      defaultCountryCode: '7',
    });
    expect(a.key).not.toBe('');
    expect(a.key).toBe(b.key);
    expect(a.email).toBe('alex@gmail.com');
    expect(a.phoneE164).toBe('+79232550577');
    expect(a.phonePartial).toBe(false);
  });

  it('partial phone still contributes a distinct key signal', () => {
    const partial = identityMatchKey({ phone: '9232550577' });
    expect(partial.phonePartial).toBe(true);
    expect(partial.phoneE164).toBeNull();
    expect(partial.key).not.toBe('');
    const full = identityMatchKey({ phone: '9232550577', defaultCountryCode: '7' });
    expect(full.key).not.toBe(partial.key);
  });
});

describe('name similarity', () => {
  it('word reorder is similar', () => {
    expect(nameSimilarity('Анна Петрова', 'Петрова Анна')).toBe(1);
  });

  it('one-letter typo is high similarity', () => {
    const s = nameSimilarity('Иван Иванов', 'Иван Иваноф');
    expect(s).toBeGreaterThan(0.85);
    expect(editDistance('иван иванов', 'иван иваноф')).toBe(1);
  });

  it('different people with similar names stay below a strict threshold', () => {
    const s = nameSimilarity('Иван Иванов', 'Иван Иваненко');
    expect(s).toBeGreaterThan(0.5);
    expect(s).toBeLessThan(0.95);
    const people = [
      { id: 1, name: 'Иван Иванов' },
      { id: 2, name: 'Иван Иваненко' },
      { id: 3, name: 'Пётр Сидоров' },
    ];
    const hits = findNameCandidates('Иван Иванов', people, (p) => p.name, {
      threshold: 0.95,
    });
    expect(hits.map((h) => h.item.id)).toEqual([1]);
    expect(hits[0]?.similarity).toBe(1);
    // Lookalike appears only when the caller lowers the threshold; still no merge flag.
    const loose = findNameCandidates('Иван Иванов', people, (p) => p.name, {
      threshold: s,
    });
    expect(loose.some((h) => h.item.id === 2)).toBe(true);
    expect(loose.every((h) => typeof h.similarity === 'number')).toBe(true);
  });
});


describe('normalizeName (FND-CORE-11)', () => {
  it('trims, lowercases, and collapses internal whitespace (happy path)', () => {
    expect(normalizeName('  Anna   Petrova  ')).toBe('anna petrova');
    expect(normalizeName('ИВАН Иванов')).toBe('иван иванов');
  });

  it('empty and whitespace-only become empty string', () => {
    expect(normalizeName('')).toBe('');
    expect(normalizeName('   ')).toBe('');
    expect(normalizeName('\t\n')).toBe('');
  });

  it('handles wrong case, non-Latin, and very long input', () => {
    expect(normalizeName('McDonald')).toBe('mcdonald');
    expect(normalizeName('ÄÖÜ')).toBe('äöü');
    const long = `${'Name '.repeat(2000)}X`;
    const out = normalizeName(long);
    expect(out.startsWith('name ')).toBe(true);
    expect(out.endsWith(' x') || out.endsWith('x')).toBe(true);
    expect(out.includes('  ')).toBe(false);
  });

  it('passes through __proto__ from JSON.parse without prototype pollution side effects', () => {
    const payload = JSON.parse('{"name":"__proto__"}') as { name: string };
    expect(normalizeName(payload.name)).toBe('__proto__');
    const spaced = JSON.parse('{"name":"  __Proto__  "}') as { name: string };
    expect(normalizeName(spaced.name)).toBe('__proto__');
  });
});
