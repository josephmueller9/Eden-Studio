import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: {
    alias: {
      '@eden/core': fileURLToPath(new URL('./packages/core/src/index.ts', import.meta.url)),
    },
  },
  test: {
    include: ['packages/*/test/**/*.test.ts', 'apps/studio/src/**/*.test.ts', 'tools/test/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30000,
  },
});
