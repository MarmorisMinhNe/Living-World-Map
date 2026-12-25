import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

/*
 * The frontend lives in client/ and builds into dist/, which Vercel serves from its CDN.
 * Two pages: the map (client/index.html) and the API docs (client/docs/index.html, at /docs/).
 */
export default defineConfig({
  root: 'client',
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./client/index.html', import.meta.url)),
        docs: fileURLToPath(new URL('./client/docs/index.html', import.meta.url)),
      },
    },
  },
  server: {
    port: 5173,
    proxy: { '/api': `http://localhost:${process.env.PORT || 3001}` },
  },
  test: { dir: fileURLToPath(new URL('./test', import.meta.url)), fileParallelism: false },
});
