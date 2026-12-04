import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

/* The frontend lives in client/ and builds into public/, which Vercel serves from its CDN. */
export default defineConfig({
  root: 'client',
  build: { outDir: '../public', emptyOutDir: true },
  server: {
    port: 5173,
    proxy: { '/api': `http://localhost:${process.env.PORT || 3001}` },
  },
  test: { dir: fileURLToPath(new URL('./test', import.meta.url)), fileParallelism: false },
});
