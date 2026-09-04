import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: [
      'tests/**/*.test.ts',
      'packages/**/__tests__/**/*.test.ts',
      'packages/**/tests/**/*.test.ts',
      'apps/**/__tests__/**/*.test.ts',
      'apps/**/tests/**/*.test.ts',
    ],
    testTimeout: 20000,
  },
});
