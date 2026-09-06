import { defineConfig } from 'vitest/config';
import base from './vitest.config';

// Diagnostic report; the existing selected-unit gate stays in vitest.config.ts.
export default defineConfig({
  ...base,
  test: {
    ...base.test,
    coverage: {
      ...base.test?.coverage,
      include: ['src/**/*.{ts,tsx}', 'server/**/*.ts'],
      exclude: [...(base.test?.coverage?.exclude ?? []), '**/*.test.{ts,tsx}', '**/test/**', '**/__tests__/**'],
      reportsDirectory: 'coverage-full',
      thresholds: {},
    },
  },
});
