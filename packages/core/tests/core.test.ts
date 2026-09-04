import { describe, it, expect } from 'vitest';
import { KRONA_CORE_VERSION, KRONA_PLATFORM_NAME } from '../src/index';

describe('packages/core', () => {
  it('exports core version and product name invariant', () => {
    expect(KRONA_CORE_VERSION).toBe('0.1.0');
    expect(KRONA_PLATFORM_NAME).toBe('Business Platform');
  });
});
