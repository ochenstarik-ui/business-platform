import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    environmentMatchGlobs: [
      ['apps/admin/**', 'jsdom'],
    ],
    testTransformMode: {
      ssr: ['**'],
    },
    include: [
      'tests/**/*.test.ts',
      'tests/**/*.test.tsx',
      'packages/**/__tests__/**/*.test.ts',
      'packages/**/tests/**/*.test.ts',
      'packages/**/tests/**/*.test.tsx',
      'apps/**/__tests__/**/*.test.ts',
      'apps/**/tests/**/*.test.ts',
      'apps/**/tests/**/*.test.tsx',
    ],
    setupFiles: ['./tests/setup-timezone.ts'],
    testTimeout: 20000,
  },
});
