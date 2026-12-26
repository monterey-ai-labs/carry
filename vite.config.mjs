import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  server: { port: 5199, strictPort: true, host: '127.0.0.1', hmr: false },
  build: { outDir: 'dist', assetsInlineLimit: 0, chunkSizeWarningLimit: 4000 },
});
