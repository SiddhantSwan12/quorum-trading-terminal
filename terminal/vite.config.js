import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const apiProxy = process.env.QUORUM_API_PROXY ?? 'http://127.0.0.1:8000';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: { '/api': apiProxy },
  },
  preview: {
    proxy: { '/api': apiProxy },
  },
  build: {
    rollupOptions: { output: { manualChunks: { 'chart-engine': ['lightweight-charts'] } } },
  },
});
