import { defineConfig } from 'vite';

export default defineConfig({
  // Relative URLs work at any path, including https://<user>.github.io/<repo>/.
  base: './',
  // assets/ is copied as-is, so art can be swapped without touching code.
  publicDir: 'assets',
  build: { assetsDir: 'app', target: 'es2022' },
  // Added to art URLs, so a new deploy never shows stale sprites.
  define: { __BUILD_ID__: JSON.stringify(Date.now().toString(36)) },
});
