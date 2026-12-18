import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/browser-compatibility',
  testMatch: ['**/*.spec.ts'],
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  reporter: [['line']],
  use: {
    trace: 'off',
    video: 'off',
    screenshot: 'off',
  },
});
