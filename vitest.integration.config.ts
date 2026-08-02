import { defineConfig } from 'vitest/config';

process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://oficina:oficina_test@localhost:54329/oficina_test?schema=public';
process.env.JWT_SECRET = process.env.JWT_SECRET ?? 'integration-test-secret-at-least-32-characters';
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';

export default defineConfig({
  test: {
    environment: 'node',
    include: [
      'server/*.integration.test.ts',
      'server/**/*.integration.test.ts',
    ],
    globalSetup: ['./server/test/global-setup.ts'],
    fileParallelism: false,
    sequence: {
      concurrent: false,
    },
    testTimeout: 15_000,
    hookTimeout: 60_000,
  },
});
