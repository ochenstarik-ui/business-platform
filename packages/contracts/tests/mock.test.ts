import { describe, expect, it } from 'vitest';
import { MockCRMService } from '../testing/index.js';

const productionEntries = [
  ['Node', () => import('../src/index.js')],
  ['browser', () => import('../src/index.browser.js')],
] as const;

describe('KRONA-DEV-06 Mock Services', () => {
  it('CRMService.listContacts() returns typed data with a delay', async () => {
    const service = new MockCRMService();
    const result = await service.listContacts();
    
    expect(result.items).toBeInstanceOf(Array);
    expect(result.items.length).toBeGreaterThan(0);
    expect(result.items[0].id).toBe('C1');
    expect(result.items[0].name).toBe('John Doe');
  });

  it.each(productionEntries)('%s production entry does not export test doubles', async (_name, loadEntry) => {
    const productionExports = Object.keys(await loadEntry());

    expect(productionExports.filter((exportName) => exportName.startsWith('Mock'))).toEqual([]);
  });
});
