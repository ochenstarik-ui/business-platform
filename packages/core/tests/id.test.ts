import { describe, it, expect } from 'vitest';
import { generateUlid, isValidUlid, parseUlid } from '../src/types/id.js';

describe('ULID Identifiers', () => {
  it('should generate valid 26-char Base32 ULIDs', () => {
    const id = generateUlid();
    expect(id).toHaveLength(26);
    expect(isValidUlid(id)).toBe(true);
  });

  it('should generate monotonically ordered prefixes for time', () => {
    const t1 = 1700000000000;
    const t2 = 1700000001000;
    const id1 = generateUlid(t1);
    const id2 = generateUlid(t2);

    expect(id1.slice(0, 10) < id2.slice(0, 10)).toBe(true);
  });

  it('should validate and parse valid ULIDs', () => {
    const valid = '01ARZ3NDEKTSV4RRFFQ69G5FAV';
    expect(isValidUlid(valid)).toBe(true);
    expect(parseUlid(valid)).toBe(valid);
  });

  it('should reject invalid ULID strings', () => {
    expect(isValidUlid('short')).toBe(false);
    expect(isValidUlid('01ARZ3NDEKTSV4RRFFQ69G5FA!')).toBe(false);
    expect(() => parseUlid('invalid')).toThrow(/Invalid ULID format/);
  });
});
