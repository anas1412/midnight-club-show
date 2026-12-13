import { Group, type Material, type Mesh } from 'three';
import { add, turned } from '../../render/geometry';
import { fieldAt, type Field, type Prim } from '../sdf';

/**
 * Hats are fitted to the head they sit on, not placed by eye. Every guest's
 * head is measured from the same shapes its skin is made of, and the hat, the
 * way it sits and the patch of fur pressed flat under it all come from that
 * one measurement.
 */

/** The outline of a head at the height a hat band sits: an oval, centred at `x`, `z`. */
export interface Brow { x: number; y: number; z: number; rx: number; rz: number }

/** Ears, horns and tufts stand outside a hat; they are not part of the head it fits. */
const skull = (body: Prim[]): Field => ({ prims: body.filter((p) => p.bone === 'head' && !p.paint) });

/** How far the solid reaches from a point inside it, along one direction. */
function reach(f: Field, x: number, y: number, z: number, dx: number, dz: number): number {
  let inside = 0, outside = 0.5;
  if (fieldAt(f, x, y, z) > 0) return 0;
  for (let i = 0; i < 22; i++) {
    const mid = (inside + outside) / 2;
    if (fieldAt(f, x + dx * mid, y, z + dz * mid) <= 0) inside = mid; else outside = mid;
  }
  return inside;
}

/** Measures the head at height `y`. `z` is any point inside the head at that height. */
export function brow(body: Prim[], y: number, z = 0.02): Brow {
  const f = skull(body);
  const front = reach(f, 0, y, z, 0, 1), back = reach(f, 0, y, z, 0, -1);
  const cz = z + (front - back) / 2;
  return { x: 0, y, z: cz, rx: reach(f, 0, y, cz, 1, 0), rz: (front + back) / 2 };
}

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
 * The fur pressed flat by a hat: everything under its footprint from just
 * below the band upward. `wide` is how far the brim reaches beyond the band.
 * Negative inside, for `CharacterSpec.furMask`.
 */
export function pressed(b: Brow, wide = 0, under = 0.012): (x: number, y: number, z: number) => number {
  const rx = b.rx + wide, rz = b.rz + wide, r = Math.min(rx, rz);
  return (x, y, z) => {
    const qx = (x - b.x) / rx, qz = (z - b.z) / rz;
    return Math.max((Math.sqrt(qx * qx + qz * qz) - 1) * r, b.y - under - y);
  };
}

/** A hat group standing on the brow, ready to be filled with parts and tilted. */
export function seat(head: { add(o: Group): unknown }, rest: { x: number; y: number; z: number }, b: Brow, sink = 0): Group {
  const hat = new Group();
  hat.position.set(b.x - rest.x, b.y - sink - rest.y, b.z - rest.z);
  head.add(hat);
  return hat;
}

/**
 * A part turned on a lathe and stretched to the oval of the head. The profile's
 * radii are in multiples of the band: 1 is the head itself at the brow.
 */
export function oval(hat: Group, b: Brow, profile: [number, number][], material: Material, pad = 0, segments = 40): Mesh {
  const m = add(hat, turned(profile, segments), material);
  m.scale.set(b.rx + pad, 1, b.rz + pad);
  return m;
}

/** Points along a quarter-round, for a domed crown: from radius `r` at height `y` up to the centre at `y + h`. */
export function dome(r: number, y: number, h: number, steps = 8): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i <= steps; i++) { const a = (i / steps) * Math.PI / 2; out.push([r * Math.cos(a), y + h * Math.sin(a)]); }
  return out;
}
