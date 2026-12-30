import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    name: 'protocol',
    environment: 'node',
    include: ['test/**/*.test.ts'],
    exclude: ['test/integration/**', 'test/conformance/**'],
    testTimeout: 20_000,
  },
});
