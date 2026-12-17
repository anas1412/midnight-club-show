import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/**
 * The bounce bake (world/bounce.ts): `npm run babylon`, then open the page with ?bake=1. The page
 * captures each room's bounce and posts it here as a Babylon .env file, written to
 * babylon/public/bounce/<room>.env, which the game loads. Served by the dev server only.
 */
const ROOMS = new Set(['cinema', 'hall', 'street']);
function bounceBake(): Plugin {
  return {
    name: 'bounce-bake',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__bake', (req, res) => {
        const room = (req.url ?? '').replace(/^\//, '');
        if (req.method !== 'POST' || !ROOMS.has(room)) { res.statusCode = 404; res.end(); return; }
        const parts: Buffer[] = [];
        req.on('data', (c: Buffer) => parts.push(c));
        req.on('end', () => {
          const dir = resolve(import.meta.dirname, 'babylon/public/bounce');
          mkdirSync(dir, { recursive: true });
          const body = Buffer.concat(parts);
          writeFileSync(resolve(dir, `${room}.env`), body);
          server.config.logger.info(`bounce baked: ${room}.env, ${Math.round(body.length / 1024)} KB`);
          res.end('ok');
        });
      });
      // The baked light (babylon/render/lightmap.ts): ?bakeLight=1 posts each room's lightmaps here.
      server.middlewares.use('/__bakeLight', (req, res) => {
        const room = (req.url ?? '').replace(/^\//, '');
        if (req.method !== 'POST' || !ROOMS.has(room)) { res.statusCode = 404; res.end(); return; }
        const parts: Buffer[] = [];
        req.on('data', (c: Buffer) => parts.push(c));
        req.on('end', () => {
          const dir = resolve(import.meta.dirname, 'babylon/public/lightmaps');
          mkdirSync(dir, { recursive: true });
          const body = Buffer.concat(parts);
          writeFileSync(resolve(dir, `${room}.bin`), body);
          server.config.logger.info(`light baked: ${room}.bin, ${Math.round(body.length / 1024)} KB`);
          res.end('ok');
        });
      });
    },
  };
}

// The Babylon build (docs/BABYLON_PLAN.md): its own entry and its own output folder, so the game's
// build (vite.config.ts → dist/) is untouched.
export default defineConfig({
  plugins: [bounceBake()],
  root: 'babylon',
  base: './',
  server: { hmr: false, port: 5174 },
  preview: { port: 4174 },
  worker: { format: 'es' },
  // Havok finds its .wasm next to itself; pre-bundling would move it.
  optimizeDeps: { exclude: ['@babylonjs/havok'] },
  build: { outDir: '../dist-babylon', emptyOutDir: true, target: 'es2022', chunkSizeWarningLimit: 8000 },
});
