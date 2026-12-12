import { CapsuleGeometry, CylinderGeometry, Group, SphereGeometry } from 'three';
import { add, rbox, turned } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import { PALETTE, type Prop } from '../prop';

/** A pedestal table with a rotary telephone. */
export function phoneTable(mats: Materials): Prop {
  const g = new Group();
  const wood = mats.wood(PALETTE.mahogany, 0.9);
  add(g, turned([[0, 0], [0.2, 0], [0.21, 0.02], [0.1, 0.05], [0.035, 0.09], [0.05, 0.2], [0.028, 0.34], [0.045, 0.52], [0.03, 0.64], [0.06, 0.69], [0, 0.69]], 20), wood);
  add(g, turned([[0, 0], [0.3, 0], [0.31, 0.012], [0.3, 0.028], [0, 0.028]], 32), wood, { y: 0.69 });
  add(g, new CylinderGeometry(0.2, 0.2, 0.004, 28), mats.felt(PALETTE.cream), { y: 0.72, cast: false });

  const phone = new Group();
  phone.position.set(0.02, 0.722, 0);
  phone.rotation.y = 0.5;
  g.add(phone);
  add(phone, rbox(0.2, 0.07, 0.16, 0.03), mats.bakelite, { y: 0.035 });
  add(phone, rbox(0.14, 0.05, 0.12, 0.025), mats.bakelite, { y: 0.085, z: -0.01 });
  add(phone, new CylinderGeometry(0.052, 0.052, 0.012, 24), mats.paper, { y: 0.05, z: 0.06, rx: 1.0 });
  for (let i = 0; i < 10; i++) {
    const a = 0.6 + (i / 10) * 5.1;
    add(phone, new CylinderGeometry(0.007, 0.007, 0.014, 8), mats.bakelite, { x: Math.cos(a) * 0.036, y: 0.05 + Math.sin(a) * 0.02, z: 0.062 + Math.sin(a) * 0.03, rx: 1.0, cast: false });
  }
  for (const s of [-1, 1]) add(phone, rbox(0.02, 0.04, 0.05, 0.008), mats.bakelite, { x: s * 0.06, y: 0.125, z: -0.01 });
  add(phone, new CapsuleGeometry(0.016, 0.16, 4, 10), mats.bakelite, { y: 0.158, z: -0.01, rz: Math.PI / 2 });
  for (const s of [-1, 1]) add(phone, new SphereGeometry(0.03, 14, 10), mats.bakelite, { x: s * 0.1, y: 0.15, z: -0.01 });
  return { object: g, boxes: [{ x: 0, z: 0, w: 0.62, d: 0.62, h: 0.9 }], seats: [] };
}
