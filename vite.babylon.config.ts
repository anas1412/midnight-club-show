import { defineConfig } from 'vite';

// The Babylon build (docs/BABYLON_PLAN.md): its own entry and its own output folder, so the game's
// build (vite.config.ts → dist/) is untouched.
export default defineConfig({
  root: 'babylon',
  base: './',
  server: { hmr: false, port: 5174 },
  preview: { port: 4174 },
  worker: { format: 'es' },
  // Havok finds its .wasm next to itself; pre-bundling would move it.
  optimizeDeps: { exclude: ['@babylonjs/havok'] },
  build: { outDir: '../dist-babylon', emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 8000 },
});
