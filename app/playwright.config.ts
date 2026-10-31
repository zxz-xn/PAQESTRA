import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests drive the real Electron build with a synthetic sidecar
 * (`e2e/stub-sidecar.mjs`) and a throw-away data directory.
 *
 * Run `npm run build` (or `electron-vite build`) before `npm run test:e2e`.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  outputDir: 'test-results',
  use: {
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
