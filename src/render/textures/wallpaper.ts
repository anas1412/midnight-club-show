import { bake, type PBRMaps } from './bake';
import { TileNoise } from './noise';

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Flocked damask wallpaper. One tile is 1 m square with two motif columns. */
export function damask(size = 512): PBRMaps {
  const noise = new TileNoise(5);
  const base = [0.47, 0.30, 0.21], flock = [0.37, 0.2, 0.14], gilt = [0.78, 0.6, 0.3];

  /** A soft-edged ornament centred on the origin, in a cell about 0.5 wide. */
  const motif = (x: number, y: number): number => {
    const ax = Math.abs(x), ay = Math.abs(y);
    const diamond = 0.16 - (ax * 1.25 + ay * 0.8);
    const petal = 0.07 - Math.hypot(ax - 0.11, ay - 0.1);
    const crown = 0.045 - Math.hypot(ax, ay - 0.2);
    const foot = 0.035 - Math.hypot(ax - 0.06, ay - 0.19) * 1.0;
    const d = Math.max(diamond, petal, crown, foot);
    return Math.max(0, Math.min(1, d * 60));
  };

  return bake(size, (u, v, t) => {
    const col = Math.floor(u * 2);
    const cx = (u * 2 - col) - 0.5;
    const cy = ((v * 2 + col * 0.5) % 1) - 0.5;
    const m = motif(cx * 0.5, cy * 0.5);
    const stripe = Math.abs(cx) > 0.44 ? 1 : 0;
    const paper = noise.fbm(u, v, 64, 64, 3);
    const age = noise.fbm(u, v, 3, 3, 3);
    const shade = 0.86 + paper * 0.12 + (age - 0.5) * 0.2;
    t.r = mix(mix(base[0], flock[0], m), gilt[0], stripe * 0.75) * shade;
    t.g = mix(mix(base[1], flock[1], m), gilt[1], stripe * 0.75) * shade;
    t.b = mix(mix(base[2], flock[2], m), gilt[2], stripe * 0.75) * shade;
    t.h = m * 0.8 + paper * 0.2;
    t.rough = mix(0.78, 0.95, m) - stripe * 0.35;
  }, 0.35);
}

/** Aged ceiling and wall plaster. One tile is 2 m. */
export function plaster(size = 256): PBRMaps {
  const noise = new TileNoise(77);
  return bake(size, (u, v, t) => {
    const bump = noise.fbm(u, v, 24, 24, 4);
    const stain = noise.fbm(u, v, 3, 3, 4);
    const lum = 0.74 + bump * 0.1 + (stain - 0.5) * 0.26;
    t.r = lum; t.g = lum * 0.95; t.b = lum * 0.85;
    t.h = bump;
    t.rough = 0.88;
  }, 0.4);
}
