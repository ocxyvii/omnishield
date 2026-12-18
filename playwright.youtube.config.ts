import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/youtube',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 240_000,
  reporter: [['line']],
  use: {
    trace: 'off',
    video: 'off',
    screenshot: 'off',
  },
});
