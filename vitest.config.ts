import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: [
      'tests/unit/**/*.test.ts',
      'tests/integration/**/*.test.ts',
      'tests/privacy/**/*.test.ts',
      'tests/security/**/*.test.ts',
      'tests/browser-compatibility/**/*.test.ts',
    ],
    reporters: ['default'],
  },
});
