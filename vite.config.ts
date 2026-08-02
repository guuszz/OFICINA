import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    // O chunk isolado do @react-pdf é grande, porém só baixa após ação explícita.
    // Orçamentos específicos são validados por scripts/check-bundle-size.mjs.
    chunkSizeWarningLimit: 1_550,
  },
  server: {
    port: 5173,
    host: true
  },
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
});
