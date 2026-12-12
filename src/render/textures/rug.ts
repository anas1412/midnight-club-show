import { bake, type PBRMaps } from './bake';
import { TileNoise } from './noise';

type RGB = [number, number, number];
const OX: RGB = [0.40, 0.07, 0.12], GREEN: RGB = [0.11, 0.27, 0.19], GOLD: RGB = [0.74, 0.56, 0.24], CREAM: RGB = [0.86, 0.8, 0.66], NAVY: RGB = [0.1, 0.12, 0.2];

/** A patterned wool rug, 4:3. Used once, not repeated. */
export function rug(size = 512): PBRMaps {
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
