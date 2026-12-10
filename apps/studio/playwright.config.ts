import { defineConfig, devices } from '@playwright/test';
import { SYNC_PORT, SYNC_TOKEN, SYNC_URL } from './e2e/env';

/**
 * End-to-end tests of the built studio (run `npm run test:e2e` from the repository root, which
 * builds first). Desktop and phone layouts are both tested.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 2,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4173/',
    trace: 'off',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: 'npx vite preview --port 4173 --strictPort',
      cwd: '.',
      url: 'http://localhost:4173/',
      reuseExistingServer: true,
    },
    {
      // the Eden sync server, also serving the built studio as a second "device" origin
      command: `node ../../packages/sync-server/dist/cli.js --port ${SYNC_PORT} --host 127.0.0.1 --data ../../.eden-data/e2e --token ${SYNC_TOKEN} --static dist`,
      cwd: '.',
      url: `${SYNC_URL}/api/health`,
      reuseExistingServer: true,
    },
  ],
  projects: [
    { name: 'desktop', use: { browserName: 'chromium', viewport: { width: 1440, height: 900 } }, testIgnore: /mobile\.spec/ },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: /mobile\.spec/ },
  ],
});
