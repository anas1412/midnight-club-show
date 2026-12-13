import { defineConfig } from 'vite';

// Relative base so the built game can be hosted from any folder.
export default defineConfig({
  base: './',
  // No automatic reload: a save must not throw whoever is playing back to the title screen.
  // Press F5 to pick up changes.
  server: { hmr: false },
  // The loading worker is a module of its own, sharing code with the page.
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
    // three.js is two thirds of the script and changes only when it is upgraded. In a file of its own,
    // a returning player keeps it across deploys and fetches only the game's own code again.
    rolldownOptions: { output: { advancedChunks: { groups: [{ name: 'three', test: /node_modules[\\/]three[\\/]/ }] } } },
  },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
