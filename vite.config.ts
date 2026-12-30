import { publicAssets } from './taedi-build.mjs';
import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  server: {
    port: 3000,
    host: '0.0.0.0',
  },
  plugins: [react(), publicAssets()],
      build: {rollupOptions: {output: {manualChunks(id: string) {
        if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'ui-core';
      }}}},
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    }
  }
});
