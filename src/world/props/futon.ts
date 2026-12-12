import { CapsuleGeometry, Group } from 'three';
import { add, rbox, turned, worldUV } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import { PALETTE, type Prop } from '../prop';

/** A low two-seat futon sofa on a slatted wooden frame. Faces +Z. */
export function futon(mats: Materials): Prop {
  const g = new Group();
  const frame = mats.wood(PALETTE.walnut), cover = mats.velvet(PALETTE.oxblood);
  const leg = turned([[0.02, 0], [0.032, 0.03], [0.026, 0.1], [0.04, 0.14]], 14);
  for (const x of [-0.95, 0.95]) for (const z of [-0.38, 0.38]) add(g, leg, frame, { x, z });
  add(g, rbox(2.06, 0.07, 0.94, 0.02), frame, { y: 0.175 });
  for (let i = 0; i < 9; i++) add(g, rbox(0.14, 0.02, 0.9, 0.008), frame, { x: -0.92 + i * 0.23, y: 0.22 });
  add(g, rbox(2.06, 0.5, 0.06, 0.02), frame, { y: 0.47, z: -0.45, rx: -0.1 });
  // Seat and back cushions: two of each, so the seam reads as two places.
  for (const x of [-0.5, 0.5]) {
    add(g, rbox(0.99, 0.2, 0.84, 0.075), cover, { x, y: 0.33, z: 0.03 });
    add(g, rbox(0.97, 0.46, 0.2, 0.09), cover, { x, y: 0.66, z: -0.32, rx: -0.2 });
  }
  const bolster = worldUV(new CapsuleGeometry(0.1, 0.62, 6, 16));
  for (const x of [-0.96, 0.96]) add(g, bolster, cover, { x, y: 0.5, z: 0.02, rx: Math.PI / 2 });
  // One throw pillow in the middle, clear of both sitters and their tails.
  add(g, rbox(0.36, 0.34, 0.13, 0.06), mats.velvet(PALETTE.mustard), { x: 0, y: 0.6, z: -0.15, rx: -0.42, rz: 0.1 });
  return {
    object: g,
    boxes: [{ x: 0, z: 0, w: 2.16, d: 1.0, h: 0.9 }],
    seats: [{ x: -0.5, y: 0.43, z: -0.02, tail: 1, width: 0.45 }, { x: 0.5, y: 0.43, z: -0.02, tail: -1, width: 0.45 }],
  };
}
