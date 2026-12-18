import { mkdirSync, writeFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';

/**
 * The light bake's way home: the dev server only, never the built site. `?bakeLight=1` draws each
 * room's light in the browser and posts it here; it is written to public/lightmaps/<room>.bin and
 * shipped with the game (render/lightmap.ts).
 */
function lightBake(): Plugin {
  return {
    name: 'light-bake',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__bakeLight/', (req, res) => {
        const room = (req.url ?? '').replace(/^\//, '');
        if (req.method !== 'POST' || !/^(hall|cinema|street)$/.test(room)) { res.statusCode = 400; res.end(); return; }
        const parts: Buffer[] = [];
        req.on('data', (b: Buffer) => parts.push(b));
        req.on('end', () => {
          mkdirSync('public/lightmaps', { recursive: true });
          writeFileSync(`public/lightmaps/${room}.bin`, Buffer.concat(parts));
          res.statusCode = 204;
          res.end();
        });
      });
    },
  };
}

// Relative base so the built game can be hosted from any folder.
export default defineConfig({
  base: './',
  plugins: [lightBake()],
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
