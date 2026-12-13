import { bake, type Baked } from './bake';
import { hash2, TileNoise } from './noise';

const COURSES = 14, PER_ROW = 4, MORTAR = 0.12;

/**
 * Old London stock brick in running bond, with sunken lime mortar. One tile is a metre
 * square: fourteen courses of four bricks, each course set half a brick along from the last.
 * The colour is the brick's own, so the material's colour should be left white.
 */
export function bricks(size = 256): Baked {
  const noise = new TileNoise(41);
  return bake(size, (u, v, t) => {
    const row = Math.floor(v * COURSES), fy = v * COURSES - row;
    const along = u * PER_ROW + (row % 2) * 0.5, col = Math.floor(along), fx = along - col;
    // Distance into the brick from its nearest edge, in brick heights: mortar where it is small.
    const edge = Math.min(fy, 1 - fy, (Math.min(fx, 1 - fx) * COURSES) / PER_ROW);
    const brick = Math.min(1, Math.max(0, (edge - MORTAR * 0.5) / 0.06));
    const id = hash2(((col % PER_ROW) + PER_ROW) % PER_ROW, row);
    const grit = noise.fbm(u, v, 32, 32, 3), soot = noise.fbm(u, v, 3, 3, 3);
    // Each brick fired a little differently: browns, reds, the odd dark header.
    const fired = id < 0.12 ? 0.55 : 0.8 + id * 0.35;
    const br = [0.42 * fired, 0.2 * fired, 0.13 * fired];
    const mortar = 0.5 + grit * 0.12;
    const dirt = 0.78 + soot * 0.3 + grit * 0.12;
    t.r = (br[0] * brick + mortar * 0.92 * (1 - brick)) * dirt;
    t.g = (br[1] * brick + mortar * 0.88 * (1 - brick)) * dirt;
    t.b = (br[2] * brick + mortar * 0.8 * (1 - brick)) * dirt;
    t.h = brick * (0.75 + grit * 0.25);
    t.rough = 0.8 + grit * 0.15 + (1 - brick) * 0.05;
  }, 3);
}
