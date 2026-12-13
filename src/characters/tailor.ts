import { BufferAttribute, BufferGeometry } from 'three';
import { fieldAt, type Field } from './sdf';

/**
 * The tailor's finishing: the pieces a garment has that a body does not.
 * Each is cut from the garment it belongs to, by measuring that garment,
 * so the same code dresses every guest.
 */

/** A strip of cloth through rows of points, each row running across the strip. */
function strip(rows: number[][][]): BufferGeometry {
  const across = rows[0].length, pos: number[] = [], idx: number[] = [];
  for (const row of rows) for (const p of row) pos.push(p[0], p[1], p[2]);
  for (let r = 0; r < rows.length - 1; r++) for (let c = 0; c < across - 1; c++) {
    const a = r * across + c, b = a + 1, d = a + across, e = d + 1;
    idx.push(a, d, b, b, d, e);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * The front surface of a garment at `x`, `y`: how far forward the cloth is, or 0
 * where it has been cut away. A garment is a solid shape with its openings
 * scooped out, so a scoop has a floor; cloth only counts where it is still at
 * the surface the garment had before it was cut.
 */
export function frontOf(f: Field, x: number, y: number): number {
  const whole: Field = { prims: f.prims };
  for (let z = 0.5; z > 0.02; z -= 0.003) {
    if (fieldAt(whole, x, y, z) > 0) continue;
    return fieldAt(f, x, y, z - 0.004) <= 0 && fieldAt(f, x, y, z) <= 0.004 ? z : 0;
  }
  return 0;
}

/** The neck opening of a garment: the height of its top edge, and the depth of the neck it goes round. */
export interface NeckLine { y: number; z: number }

/** Finds where a garment ends round the neck. `z` is the neck's own depth; the search runs from `from` down to `to`. */
export function neckLine(f: Field, z: number, from: number, to: number, cap: number): NeckLine | null {
  for (let y = from; y > to; y -= 0.004) {
    if (fieldAt(f, 0, y, z) > 0) continue;
    // Never higher than `cap`: a collar tucked up under the chin would not be seen.
    return { y: Math.min(y, cap), z };
  }
  return null;
}

/** How far out from (0, y, z) the solid `f` reaches, in the direction (dx, dz). */
function reach(f: Field, y: number, z: number, dx: number, dz: number, limit = 0.25): number {
  let r = 0;
  while (r < limit && fieldAt(f, dx * (r + 0.002), y, z + dz * (r + 0.002)) <= 0) r += 0.002;
  return r;
}

/** The height of the top of the solid `f` at (x, z), searching down from `top` to `bottom`; `bottom` if there is none. */
function surfaceUnder(f: Field, x: number, z: number, top: number, bottom: number): number {
  for (let y = top; y > bottom; y -= 0.0015) if (fieldAt(f, x, y, z) <= 0) return y;
  return bottom;
}

/**
 * A turned-down collar: it stands round the neck, rolls over and falls to two
 * points either side of a gap at the throat. It is cut by measuring, all the way
 * round: the stand hugs the neck of `body`, and the fall is laid on the surface of
 * the garment `f` below it, so it rests on the shoulders and chest whatever their
 * shape instead of standing off them. Where one of the garments worn `over` it
 * covers the fall, the fall is tucked in against the stand, as a shirt collar is
 * under a jacket: the jacket moves with the arms and the collar does not, so a
 * collar laid out under it would cut through it. Built round the origin, to be placed at the neck line.
 */
export function collar(f: Field, body: Field, n: NeckLine, over: Field[] = []): BufferGeometry {
  // Within this of an outer garment's surface, or inside it, counts as covered.
  const covered = (x: number, y: number, z: number): boolean => over.some((o) => fieldAt(o, x, y, z) < 0.012);
  const gap = 0.42, steps = 40, rows: number[][][] = [];
  for (let i = 0; i <= steps; i++) {
    const a = gap + ((Math.PI * 2 - gap * 2) * i) / steps;
    // 1 at the two points by the throat, 0 round the back.
    const point = Math.max(0, 1 - Math.min(a - gap, Math.PI * 2 - gap - a) / 0.8);
    const dx = Math.sin(a), dz = Math.cos(a);
    // The stand sits on the garment's neckband, but never further from the neck than a band would:
    // lower down the garment widens into the shoulders, which is no part of a collar.
    const neck = reach(body, n.y - 0.01, n.z, dx, dz);
    const band = Math.min(Math.max(reach(f, n.y - 0.012, n.z, dx, dz), neck + 0.004), neck + 0.022);
    const at = (r: number, y: number): number[] => [dx * r, y, dz * r];
    const row = [at(band - 0.002, -0.014), at(band + 0.002, 0.008), at(band + 0.009, 0.005)];
    // The fall: each step out is laid just above the garment there, and never climbs back up.
    const width = 0.022 + 0.014 * point;
    let y = 0.002;
    for (const t of [0.4, 0.75, 1]) {
      const r = band + 0.009 + width * t;
      const surface = surfaceUnder(f, dx * r, n.z + dz * r, n.y + 0.01, n.y - 0.07) - n.y;
      y = Math.min(y - 0.002, surface + 0.003);
      if (covered(dx * r, n.y + y, n.z + dz * r)) {
        // Tucked: the rest of the fall turns down close against the stand.
        for (let k = row.length; k < 6; k++) { y -= 0.006; row.push(at(band + 0.004, y)); }
        break;
      }
      row.push(at(r, y));
    }
    rows.push(row);
  }
  return strip(rows);
}

/**
 * One lapel, for the wearer's left; mirror it for the right. It follows the edge
 * of the front opening up from where the garment closes, lying on the cloth and
 * widening to a notch below the neck.
 */
export function lapel(f: Field, closes: number, neck: number): BufferGeometry | null {
  const front = (x: number, y: number): number => frontOf(f, x, y);
  const rows: number[][][] = [];
  const top = neck - 0.012, steps = 16;
  let last = 0;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, y = closes + (top - closes) * t;
    let edge = -1;
    for (let x = 0; x < 0.17; x += 0.003) if (front(x, y)) { edge = x; break; }
    if (edge < 0) break;
    edge = Math.max(edge, last - 0.004);
    last = edge;
    // Narrow where the jacket closes, widest at the notch, then the collar above it.
    const width = t < 0.7 ? 0.008 + 0.036 * Math.sin((t / 0.7) * Math.PI / 2) : t < 0.76 ? 0.026 : 0.034;
    const row: number[][] = [];
    for (let c = 0; c <= 3; c++) {
      const x = edge - 0.003 + (width * c) / 3;
      let z = front(x, y);
      if (!z) z = row.length ? row[row.length - 1][2] - 0.004 : 0;
      // It lies on the cloth at its inner edge and lifts a little toward its outer edge.
      row.push([x, y, z + 0.004 + 0.004 * Math.sin((c / 3) * Math.PI)]);
    }
    rows.push(row);
  }
  return rows.length > 3 ? strip(rows) : null;
}
