import { describe, expect, it } from 'vitest';

import {
  getRequestContext,
  runWithRequestContext,
  type RequestContext,
} from '../src/request-context.js';

const context: RequestContext = {
  tenantId: '01J00000000000000000000000',
  userId: '01J00000000000000000000001',
  roles: ['admin'],
  permissions: ['foundation:read'],
  locale: 'ru-RU',
  requestId: 'request-1',
};

describe('request context', () => {
  it('propagates through asynchronous layers without manual parameters', async () => {
    const result = await runWithRequestContext(context, async () => {
      await Promise.resolve();
      return getRequestContext();
    });
    expect(result).toEqual(context);
  });

  it('fails closed outside a request', () => {
    expect(() => getRequestContext()).toThrow('Request context is not available');
  });
});
