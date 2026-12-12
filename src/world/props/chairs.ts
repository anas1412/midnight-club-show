import { CapsuleGeometry, Group } from 'three';
import { add, rbox, turned, worldUV } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import { PALETTE, type Prop } from '../prop';

function legs(g: Group, mats: Materials, hx: number, hz: number): void {
  const leg = turned([[0.018, 0], [0.03, 0.02], [0.022, 0.09], [0.035, 0.13], [0.04, 0.16]], 14);
  for (const x of [-hx, hx]) for (const z of [-hz, hz]) add(g, leg, mats.wood(PALETTE.mahogany), { x, z });
}

/** A tall wingback armchair in bottle-green velvet. Faces +Z. */
export function wingback(mats: Materials): Prop {
  const g = new Group();
  const cover = mats.velvet(PALETTE.green);
  legs(g, mats, 0.33, 0.3);
  add(g, rbox(0.8, 0.26, 0.76, 0.05), cover, { y: 0.29 });
  add(g, rbox(0.62, 0.14, 0.6, 0.06), mats.velvet(PALETTE.cream), { y: 0.46, z: 0.06 });
  add(g, rbox(0.76, 1.0, 0.17, 0.08), cover, { y: 0.92, z: -0.33, rx: -0.12 });
  const arm = worldUV(new CapsuleGeometry(0.095, 0.46, 6, 16));
  for (const s of [-1, 1]) {
    add(g, rbox(0.14, 0.3, 0.66, 0.05), cover, { x: s * 0.4, y: 0.5, z: 0.0 });
    add(g, arm, cover, { x: s * 0.4, y: 0.66, z: 0.02, rx: Math.PI / 2 });
    add(g, rbox(0.11, 0.62, 0.3, 0.05), cover, { x: s * 0.385, y: 1.1, z: -0.2, ry: s * -0.32, rx: -0.1 });
  }
  return { object: g, boxes: [{ x: 0, z: 0, w: 0.96, d: 0.92, h: 1.45 }], seats: [{ x: 0, y: 0.53, z: -0.08, tail: 2, width: 0.3 }] };
}

/** A low club armchair in mustard velvet. Faces +Z. */
export function armchair(mats: Materials): Prop {
  const g = new Group();
  const cover = mats.velvet(PALETTE.mustard);
  legs(g, mats, 0.35, 0.32);
  add(g, rbox(0.86, 0.26, 0.8, 0.06), cover, { y: 0.29 });
  add(g, rbox(0.6, 0.15, 0.62, 0.065), cover, { y: 0.47, z: 0.06 });
  add(g, rbox(0.84, 0.62, 0.2, 0.09), cover, { y: 0.7, z: -0.33, rx: -0.16 });
  const arm = worldUV(new CapsuleGeometry(0.11, 0.5, 6, 16));
  for (const s of [-1, 1]) {
    add(g, rbox(0.18, 0.3, 0.72, 0.06), cover, { x: s * 0.41, y: 0.5 });
    add(g, arm, cover, { x: s * 0.41, y: 0.68, z: 0.0, rx: Math.PI / 2 });
  }
  return { object: g, boxes: [{ x: 0, z: 0, w: 1.02, d: 0.96, h: 1.0 }], seats: [{ x: 0, y: 0.545, z: -0.08, tail: -2, width: 0.29 }] };
}
