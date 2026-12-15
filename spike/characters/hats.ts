// Hats are fitted to the head they sit on (src/characters/cast/hats.ts, the measuring half of it):
// the hat's footprint is lowered onto the skull until its rim touches, and the fur under it is
// pressed flat. Plain arithmetic on the body's distance field.
import { fieldAt, type Field, type Prim } from '../../src/characters/sdf';

/** The outline of a head at the height a hat band sits: an oval, centred at `x`, `z`. */
export interface Brow { x: number; y: number; z: number; rx: number; rz: number }

/** Ears, horns and tufts stand outside a hat; they are not part of the head it fits. */
const skull = (body: Prim[]): Field => ({ prims: body.filter((p) => p.bone === 'head' && !p.paint) });

/** The height a round base of radius `r` centred at `x`, `z` comes to rest at on top of the head. */
export function perch(body: Prim[], x: number, z: number, r: number): Brow {
  const f = skull(body);
  let rest = Infinity;
  // The rim rests where the head is lowest under it, so no gap shows anywhere round the edge.
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
    // Scan down from above the head until the column meets it.
    for (let yy = 2.2; yy > 0.5; yy -= 0.002) if (fieldAt(f, px, yy, pz) <= 0) { rest = Math.min(rest, yy); break; }
  }
  return { x, y: rest, z, rx: r, rz: r };
}

/**
 * The fur pressed flat by a hat: everything under its footprint from just below the band
 * upward. `wide` is how far the brim reaches beyond the band. Negative inside.
 */
export function pressed(b: Brow, wide = 0, under = 0.012): (x: number, y: number, z: number) => number {
  const rx = b.rx + wide, rz = b.rz + wide, r = Math.min(rx, rz);
  return (x, y, z) => {
    const qx = (x - b.x) / rx, qz = (z - b.z) / rz;
    return Math.max((Math.sqrt(qx * qx + qz * qz) - 1) * r, b.y - under - y);
  };
}
