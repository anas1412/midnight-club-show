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

/** The neck opening of a garment: its top edge, and the oval of the neck just under it. */
export interface NeckLine { y: number; z: number; rx: number; rz: number }

/** Finds where a garment ends round the neck. `z` is the neck's own depth; the search runs from `from` down to `to`. */
export function neckLine(f: Field, z: number, from: number, to: number, cap: number): NeckLine | null {
  const out = (y: number, zz: number, dx: number, dz: number): number => {
    let r = 0;
    while (r < 0.2 && fieldAt(f, dx * (r + 0.003), y, zz + dz * (r + 0.003)) <= 0) r += 0.003;
    return r;
  };
  for (let y = from; y > to; y -= 0.004) {
    if (fieldAt(f, 0, y, z) > 0) continue;
    // Never higher than `cap`: a collar tucked up under the chin would not be seen.
    y = Math.min(y, cap);
    const at = y - 0.018, front = out(at, z, 0, 1), back = out(at, z, 0, -1), cz = z + (front - back) / 2;
    return { y, z: cz, rx: out(at, cz, 1, 0), rz: (front + back) / 2 };
  }
  return null;
}

/**
 * A turned-down collar: it stands at the neck, rolls over and falls to two
 * points either side of a gap at the throat. Built round the origin, to be
 * placed at the neck line.
 */
export function collar(n: NeckLine): BufferGeometry {
  const gap = 0.42, steps = 40, fall = 0.026 + n.rx * 0.2, rows: number[][][] = [];
  for (let i = 0; i <= steps; i++) {
    const a = gap + ((Math.PI * 2 - gap * 2) * i) / steps;
    // 1 at the two points by the throat, 0 round the back.
    const point = Math.max(0, 1 - Math.min(a - gap, Math.PI * 2 - gap - a) / 0.8);
    const sx = Math.sin(a), cz = Math.cos(a);
    const ring = (grow: number, y: number): number[] => [sx * (n.rx + grow), y, cz * (n.rz + grow)];
    rows.push([ring(0.002, -0.014), ring(0.008, 0.006), ring(0.016 + 0.004 * point, 0.002), ring(0.024 + 0.014 * point, -fall * (0.75 + 0.75 * point))]);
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
