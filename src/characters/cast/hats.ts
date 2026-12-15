import { Group, type Material, type Mesh } from 'three';
import { add, turned } from '../../render/geometry';

// Hats are fitted to the head they sit on: the measuring is engine-free and shared
// (anatomy/brow.ts); the pieces of a hat are built here with three.js.
export { brow, dome, perch, pressed, type Brow } from '../anatomy/brow';
import type { Brow } from '../anatomy/brow';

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
