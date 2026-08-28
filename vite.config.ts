import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Keep external access enabled while accepting the browser's forwarded host.
  server: { host: '0.0.0.0', port: 5173, allowedHosts: ['ishangsf.com', 'localhost', '127.0.0.1'] },
  preview: { host: '0.0.0.0', port: 4173, allowedHosts: ['ishangsf.com', 'localhost', '127.0.0.1'] },
  test: { testTimeout: 15_000, hookTimeout: 15_000 },
});
