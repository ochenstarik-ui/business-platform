import { describe, expect, it } from 'vitest';
import { MockCRMService } from '../src/mock/index.js';

describe('KRONA-DEV-06 Mock Services', () => {
  it('CRMService.listContacts() returns typed data with a delay', async () => {
    const service = new MockCRMService();
    const result = await service.listContacts();
    
    expect(result.items).toBeInstanceOf(Array);
    expect(result.items.length).toBeGreaterThan(0);
    expect(result.items[0].id).toBe('C1');
    expect(result.items[0].name).toBe('John Doe');
  });
});

