import { bake, type Baked } from './bake';
import { TileNoise } from './noise';

type RGB = [number, number, number];
const OX: RGB = [0.40, 0.07, 0.12], GREEN: RGB = [0.11, 0.27, 0.19], GOLD: RGB = [0.74, 0.56, 0.24], CREAM: RGB = [0.86, 0.8, 0.66], NAVY: RGB = [0.1, 0.12, 0.2];

/** A patterned wool rug, 4:3. Used once, not repeated. */
export function rug(size = 512): Baked {
  const noise = new TileNoise(301);
  return bake(size, (u, v, t) => {
    const x = Math.abs(u - 0.5) * 2, y = Math.abs(v - 0.5) * 2;
    const edge = Math.max(x, y);
    let c: RGB = GREEN;
    // Field: small repeating diamonds.
    const fx = ((u * 16) % 1) - 0.5, fy = ((v * 12) % 1) - 0.5;
    if (Math.abs(fx) + Math.abs(fy) < 0.22) c = GOLD;
    else if (Math.abs(fx) + Math.abs(fy) < 0.3) c = NAVY;
    // Centre medallion.
    const r = Math.hypot((u - 0.5) * 1.33, v - 0.5);
    const ang = Math.atan2(v - 0.5, (u - 0.5) * 1.33);
    const lobe = 0.27 + 0.035 * Math.cos(ang * 8);
    if (r < lobe) c = OX;
    if (r < lobe && r > lobe - 0.02) c = GOLD;
    if (r < 0.17 + 0.02 * Math.cos(ang * 16)) c = CREAM;
    if (r < 0.12) c = NAVY;
    if (r < 0.06 + 0.012 * Math.cos(ang * 6)) c = GOLD;
    // Borders, from the outside in.
    if (edge > 0.74) c = OX;
    if (edge > 0.76 && edge < 0.9) {
      const along = x > y ? v : u;
      const tooth = Math.abs(((along * 28) % 1) - 0.5);
      c = tooth < 0.2 ? CREAM : tooth < 0.32 ? GOLD : OX;
    }
    if (edge > 0.72 && edge <= 0.74) c = GOLD;
    if (edge >= 0.9 && edge < 0.92) c = GOLD;
    if (edge >= 0.92) c = NAVY;
    if (edge > 0.975) c = CREAM;

    const knot = (0.5 + 0.5 * Math.sin(u * size * 0.9)) * (0.5 + 0.5 * Math.sin(v * size * 0.9));
    const wear = noise.fbm(u, v, 6, 6, 4);
    const shade = 0.78 + knot * 0.16 + (wear - 0.5) * 0.3;
    t.r = c[0] * shade; t.g = c[1] * shade; t.b = c[2] * shade;
    t.h = knot * 0.7 + wear * 0.3;
    t.rough = 0.92;
  }, 1.2);
}

/** The hall's runner, in metres: as wide and as long as it lies. */
export const RUNNER = { w: 1.3, l: 3.4 };

/**
 * The hall's runner: a long wool runner in the manner of a stair carpet, its own design, not the
 * cinema's rug. Drawn in metres on its real proportions, across `u` and along `v`, so the square
 * texture stretches nothing: an oxblood field with a row of octagonal medallions down the middle,
 * a navy border with a gold chain round all four sides, and a fringe at both ends.
 */
export function runner(size = 1024): Baked {
  const noise = new TileNoise(457);
  const { w: W, l: L } = RUNNER;
  return bake(size, (u, v, t) => {
    const x = u * W, z = v * L;
    const side = Math.min(x, W - x), end = Math.min(z, L - z), edge = Math.min(side, end);
    let c: RGB = OX;
    // The field: a fine lattice of small cream lozenges.
    const lx = ((x / 0.09) % 1) - 0.5, lz = ((z / 0.09) % 1) - 0.5;
    if (Math.abs(lx) + Math.abs(lz) < 0.13) c = CREAM;
    // Medallions down the middle, one every 0.62 m, centred on the runner's length.
    const k = Math.round((z - L / 2) / 0.62), mz = z - (L / 2 + k * 0.62), mx = x - W / 2;
    if (Math.abs(k) <= 2) {
      const ax = Math.abs(mx), az = Math.abs(mz);
      const oct = Math.max(ax, az, (ax + az) / 1.35);
      if (oct < 0.24) c = NAVY;
      if (oct < 0.225) c = GOLD;
      if (oct < 0.205) c = GREEN;
      if (oct < 0.15) c = CREAM;
      if (oct < 0.13) c = OX;
      if (Math.max(ax, az) < 0.075 && Math.min(ax, az) < 0.022) c = GOLD;
      if (ax + az < 0.03) c = CREAM;
    }
    // The border, from the outside in: navy binding, a gold line, the chain band, a gold line.
    const BAND0 = 0.06, BAND1 = 0.2;
    if (edge < BAND1 + 0.014) {
      if (edge >= BAND1) c = GOLD;
      else if (edge >= BAND0) {
        // A chain of gold links on navy, running along whichever edge this is.
        const along = side < end ? z : x, across = edge - (BAND0 + BAND1) / 2;
        const f = (((along / 0.13) % 1) + 1) % 1 - 0.5;
        const ring = Math.hypot((f * 0.13) / 0.055, across / 0.045);
        c = ring < 0.55 ? OX : ring < 1 ? GOLD : NAVY;
      } else if (edge >= BAND0 - 0.014) c = GOLD;
      else c = NAVY;
    }
    // The fringe: loose cream strands past the ends' binding.
    let fringe = false;
    if (end < 0.035) { fringe = true; c = (x / 0.012) % 1 < 0.55 ? CREAM : [0.3, 0.27, 0.22]; }

    // Knotted pile, about a centimetre a knot whichever way it runs.
    const knot = (0.5 + 0.5 * Math.sin(x * 628)) * (0.5 + 0.5 * Math.sin(z * 628));
    const wear = noise.fbm(u, v, 3, 8, 4);
    // Worn paler down the middle, where everyone walks.
    const walked = Math.exp(-((x - W / 2) ** 2) / 0.08) * 0.1;
    const shade = (0.8 + knot * 0.14 + (wear - 0.5) * 0.26) * (1 + walked);
    t.r = c[0] * shade; t.g = c[1] * shade; t.b = c[2] * shade;
    t.h = fringe ? 0.3 + knot * 0.3 : knot * 0.7 + wear * 0.3;
    t.rough = 0.93;
  }, 1.2);
}
