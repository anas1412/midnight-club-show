import { bake, type PBRMaps } from './bake';
import { hash2, TileNoise } from './noise';

/**
 * Floorboards. One tile is 2 m square: eight boards across, each about a metre long.
 * Colour is near-neutral so the material's colour sets the species.
 */
export function planks(size = 512): PBRMaps {
  const noise = new TileNoise(11);
  const ROWS = 12;
  return bake(size, (u, v, t) => {
    const row = Math.floor(v * ROWS);
    const along = u * 2 + hash2(row, 7) * 2;
    const board = Math.floor(along) % 2;
    const tone = hash2(row, board + 3);
    const grain = noise.fbm(u, v, 3, 96, 4);
    const streak = noise.fbm(u + tone, v, 2, 24, 3);
    const edgeV = Math.min(v * ROWS - row, row + 1 - v * ROWS);
    const edgeU = Math.min(along - Math.floor(along), Math.ceil(along) - along) / 2;
    const gap = Math.min(1, Math.min(edgeV * 26, edgeU * 140));
    const lum = (0.7 + tone * 0.18) * (0.8 + grain * 0.32) * (0.9 + streak * 0.18) * (0.35 + 0.65 * gap);
    t.r = lum * 1.04; t.g = lum * 0.98; t.b = lum * 0.9;
    t.h = gap * 0.75 + grain * 0.25;
    t.rough = 0.42 + grain * 0.22 + (1 - gap) * 0.3 + streak * 0.1;
  }, 0.55);
}

/** Straight furniture grain, one tile per metre. Neutral, tinted by the material. */
export function grain(size = 256): PBRMaps {
  const noise = new TileNoise(23);
  return bake(size, (u, v, t) => {
    const g = noise.fbm(u, v, 2, 96, 4);
    const wave = noise.fbm(u, v, 2, 3, 2);
    const ring = 0.5 + 0.5 * Math.sin((v * 9 + wave * 2.2) * Math.PI * 2);
    const lum = 0.8 + g * 0.14 + ring * 0.04;
    t.r = lum * 1.03; t.g = lum * 0.98; t.b = lum * 0.92;
    t.h = g * 0.9 + ring * 0.1;
    t.rough = 0.38 + g * 0.25;
  }, 0.15);
}
