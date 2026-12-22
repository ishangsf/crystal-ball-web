import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Keep external access enabled while accepting the browser's forwarded host.
  server: { host: '0.0.0.0', watch: { ignored: ['**/artifacts/**', '**/tmp/**', '**/src/src/**', '**/src/node_modules/**'] }, port: 5173, allowedHosts: ['ishangsf.com', 'localhost', '127.0.0.1'], proxy: { '/api': { target: 'http://127.0.0.1:8787', changeOrigin: true }, '/ready': { target: 'http://127.0.0.1:8787', changeOrigin: true } } },
  preview: { host: '0.0.0.0', port: 4173, allowedHosts: ['ishangsf.com', 'localhost', '127.0.0.1'], proxy: { '/api': { target: 'http://127.0.0.1:8787', changeOrigin: true }, '/ready': { target: 'http://127.0.0.1:8787', changeOrigin: true } } },
  test: { include: ['tests/**/*.{test,spec}.{ts,tsx}'], maxWorkers: 4, testTimeout: 15_000, hookTimeout: 15_000 },
});
