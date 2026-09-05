import { describe, expect, it } from 'vitest';

describe('test environment', () => {
  it('runs in UTC so local results match CI', () => {
    expect(process.env.TZ).toBe('UTC');
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('UTC');
    expect(new Date('2026-09-06T22:30:00Z').getDate()).toBe(6);
  });
});
