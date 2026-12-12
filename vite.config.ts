import { defineConfig } from 'vite';

// Relative base so the built game can be hosted from any folder.
export default defineConfig({
  base: './',
  // No automatic reload: a save must not throw whoever is playing back to the title screen.
  // Press F5 to pick up changes.
  server: { hmr: false },
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
