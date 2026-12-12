import { bake, type PBRMaps } from './bake';
import { TileNoise } from './noise';

/**
 * Woven or napped cloth. Near-white so the material's colour tints it.
 * `nap` 0 gives a visible weave; 1 gives a soft pile like velvet or felt.
 */
export function cloth(nap: number, seed: number, size = 256): PBRMaps {
  const noise = new TileNoise(seed);
  const threads = 48;
  return bake(size, (u, v, t) => {
    const warp = 0.5 + 0.5 * Math.sin(u * threads * Math.PI * 2);
    const weft = 0.5 + 0.5 * Math.sin(v * threads * Math.PI * 2);
    const weave = ((Math.floor(u * threads) + Math.floor(v * threads)) % 2 ? warp : weft) * (1 - nap);
    const fuzz = noise.fbm(u, v, 96, 96, 2);
    const crush = noise.fbm(u, v, 5, 5, 3);
    const lum = 0.78 + weave * 0.14 + fuzz * 0.12 * nap + (crush - 0.5) * 0.22 * nap;
    t.r = t.g = t.b = lum;
    t.h = weave * 0.7 + fuzz * 0.5 * nap + crush * 0.2;
    t.rough = 0.82 + fuzz * 0.15 - crush * 0.1 * nap;
  }, 0.4);
}

/** Woven straw for the boater: tight diagonal plait. */
export function straw(size = 256): PBRMaps {
  const noise = new TileNoise(41);
  return bake(size, (u, v, t) => {
    const a = 0.5 + 0.5 * Math.sin((u + v) * 40 * Math.PI * 2);
    const b = 0.5 + 0.5 * Math.sin((u - v) * 40 * Math.PI * 2);
    const plait = Math.max(a, b);
    const tone = noise.fbm(u, v, 12, 12, 3);
    const lum = 0.7 + plait * 0.22 + tone * 0.1;
    t.r = lum; t.g = lum * 0.95; t.b = lum * 0.8;
    t.h = plait;
    t.rough = 0.6 + (1 - plait) * 0.25;
  }, 2);
}
