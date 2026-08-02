import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    globals: true,
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      'server/**/*.integration.test.ts',
      'e2e/**/*.spec.ts',
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html', 'lcov'],
      exclude: [
        'node_modules/**',
        'dist/**',
        '.vercel/**',
        'prisma/**',
        '**/*.config.{js,ts}',
        '**/*.d.ts',
        'src/main.tsx', // bootstrap
        'src/vite-env.d.ts',
      ],
      // A cobertura publicada mede apenas unidades com suíte dedicada.
      // Fluxos CRUD completos entram na futura suíte E2E/integração.
      include: [
        'server/_lib/auth.ts',
        'server/_lib/observability.ts',
        'src/lib/utils.ts',
        'src/lib/useNumberTicker.ts',
        'src/lib/useTheme.ts',
        'src/lib/orderStatus.ts',
        'src/components/CarSilhouette.tsx',
        'src/components/PageHeader.tsx',
        'src/components/StatusBadge.tsx',
      ],
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 75,
        statements: 80,
      },
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
