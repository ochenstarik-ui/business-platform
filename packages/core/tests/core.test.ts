import { describe, it, expect } from 'vitest';
import { CORE_PACKAGE_NAME } from '../src/index.js';

describe('@business-platform/core skeleton', () => {
  it('should export core package identifier', () => {
    expect(CORE_PACKAGE_NAME).toBe('@business-platform/core');
  });
});
