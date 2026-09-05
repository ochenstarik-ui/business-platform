import { describe, expect, it, vi } from 'vitest';

import { createReadinessChecker } from '../src/readiness.js';

describe('readiness cache', () => {
  it('reuses one dependency check inside the TTL and refreshes after expiry', async () => {
    let now = 1_000;
    const query = vi.fn(async () => ({ rows: [], rowCount: 1 }));
    const redisCheck = vi.fn(async () => true);
    const check = createReadinessChecker({
      pool: { query },
      redisHost: 'redis',
      redisPort: 6379,
      cacheTtlMs: 1_500,
      now: () => now,
      redisCheck,
    });

    await expect(check()).resolves.toEqual({ postgres: true, redis: true });
    await expect(check()).resolves.toEqual({ postgres: true, redis: true });
    expect(query).toHaveBeenCalledTimes(1);
    expect(redisCheck).toHaveBeenCalledTimes(1);

    now += 1_501;
    await check();
    expect(query).toHaveBeenCalledTimes(2);
    expect(redisCheck).toHaveBeenCalledTimes(2);
  });
});
