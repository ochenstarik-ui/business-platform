import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MockCRMService } from '../testing/index.js';

const productionEntries = ['../src/index.ts', '../src/index.browser.ts'] as const;

describe('KRONA-DEV-06 Mock Services', () => {
  it('CRMService.listContacts() returns typed data with a delay', async () => {
    const service = new MockCRMService();
    const result = await service.listContacts();
    
    expect(result.items).toBeInstanceOf(Array);
    expect(result.items.length).toBeGreaterThan(0);
    expect(result.items[0].id).toBe('C1');
    expect(result.items[0].name).toBe('John Doe');
  });

  it.each(productionEntries)('%s does not export test doubles', (relativePath) => {
    const entryPath = fileURLToPath(new URL(relativePath, import.meta.url));
    const exports = readFileSync(entryPath, 'utf8');

    expect(exports).not.toMatch(/Mock(?:Projects|CRM|Settings|Update)Service/);
    expect(exports).not.toMatch(/export\s+\*\s+from\s+['"].*mock/i);
  });
});
