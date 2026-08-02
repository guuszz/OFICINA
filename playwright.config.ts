import { defineConfig, devices } from '@playwright/test';

process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://oficina:oficina_test@localhost:54329/oficina_test?schema=public';
process.env.JWT_SECRET =
  process.env.JWT_SECRET ?? 'e2e-test-secret-at-least-32-characters-long';
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'silent';

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI
    ? [['line'], ['html', { open: 'never' }]]
    : [['list'], ['html', { open: 'never' }]],
  globalSetup: './e2e/global-setup.ts',
  globalTeardown: './e2e/global-teardown.ts',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run e2e:serve',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      RATE_LIMIT_ALLOW_MEMORY: '1',
    },
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
});
