import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MockCRMService } from '../testing/index.js';

const productionEntries = [
  ['Node', '../src/index.ts', () => import('../src/index.js')],
  ['browser', '../src/index.browser.ts', () => import('../src/index.browser.js')],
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

  it.each(productionEntries)('%s production entry does not export test doubles', async (_name, relativePath, loadEntry) => {
    const productionExports = Object.keys(await loadEntry());
    const entryPath = fileURLToPath(new URL(relativePath, import.meta.url));
    const source = readFileSync(entryPath, 'utf8');

    expect(productionExports.filter((exportName) => exportName.startsWith('Mock'))).toEqual([]);
    expect(source).not.toMatch(/Mock(?:Projects|CRM|Settings|Update)Service/);
    expect(source).not.toMatch(/export\s+\*\s+from\s+['"].*mock/i);
  });
});
