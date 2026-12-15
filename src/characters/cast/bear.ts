import { CylinderGeometry, SphereGeometry } from 'three';
import { add, turned } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import { bear as anatomy } from '../anatomy/bear';
import { sleeves, trouserLegs } from '../anatomy/limbs';
import { ball, bodySpec, type Anatomy, type Fit } from '../anatomy/types';
import type { DressedSpec } from '../dressed';
import type { Rig } from '../rig';
import { capsule, ellipsoid, type Prim } from '../sdf';
import type { GarmentSpec } from '../spec';
import { bowTie, grow } from './build';
import { perch, pressed, seat, type Brow } from './hats';
import { buildParts } from './parts';

/** The Bear: "the host". Fez, bottle-green smoking jacket, bow tie, on the body anatomy/bear.ts describes. */
const GREEN = 0x1f4a3a, SHIRT = 0xede0c4, TWEED = 0x8a6d47, OXBLOOD = 0x8e1f2a;

function garments(f: Fit): GarmentSpec[] {
  const B = f.build, HIPS = f.hips, BELLY = f.belly, CHEST = f.chest;
  const trousers: Prim[] = [ellipsoid('seat', 'hips', HIPS.c, grow(HIPS, 0.018), { k: 0.06 }), ...trouserLegs(B, f, 0.02, B.ankleY - 0.015)];
  const shirt: Prim[] = [
    ellipsoid('sChest', 'chest', CHEST.c, grow(CHEST, 0.012), { k: 0.07 }),
    ellipsoid('sBelly', 'spine', BELLY.c, grow(BELLY, 0.012), { k: 0.07 }),
    capsule('sCollar', 'neck', [0, 1.17, 0.004], [0, 1.23, 0.008], 0.118, 0.115, { k: 0.02 }),
  ];
  const jacket: Prim[] = [
    ellipsoid('jChest', 'chest', CHEST.c, grow(CHEST, 0.028), { k: 0.07 }),
    ellipsoid('jBelly', 'spine', BELLY.c, grow(BELLY, 0.028), { k: 0.07 }),
    ellipsoid('jSkirt', 'hips', [0, 0.74, 0], [0.25, 0.11, 0.21], { k: 0.05 }),
    ...sleeves(B, f, 0.024, 0.88, 'j'),
  ];
  return [
    { name: 'trousers', prims: trousers, color: TWEED, carve: (_x, y) => Math.min(y - 0.11, 0.82 - y) },
    { name: 'shirt', collar: true, prims: shirt, color: SHIRT, carve: (_x, y) => y - 0.76 },
    {
      name: 'jacket', buttons: { count: 3, color: 0xc9a24a }, drape: 0.2, prims: jacket, color: GREEN,
      carve: (x, y, z) => Math.min(ball(x, y, z, [0, 1.12, 0.24], [0.08, 0.21, 0.15]), ball(x, y, z, [0, 1.27, 0], [0.14, 0.085, 0.14]), y - 0.67),
    },
  ];
}

/** Fez with a tassel and bow tie, and the body's own nose and fingers. */
function dress(rig: Rig, mats: Materials, a: Anatomy, fit: Brow): void {
  buildParts(rig, mats, a);
  const head = rig.bone('head'), h = rig.rest('head');
  const fez = seat(head, h, fit, 0.004);
  fez.rotation.set(-0.05, 0, -0.08);
  add(fez, turned([[0, 0], [0.08, 0], [0.066, 0.092], [0.06, 0.096], [0, 0.096]], 32), mats.felt(OXBLOOD));
  const black = mats.felt(0x15120f);
  add(fez, new CylinderGeometry(0.003, 0.003, 0.07, 6), black, { x: 0.035, y: 0.1, rz: Math.PI / 2 });
  add(fez, new CylinderGeometry(0.003, 0.003, 0.06, 6), black, { x: 0.07, y: 0.07 });
  add(fez, new SphereGeometry(0.011, 10, 8), black, { x: 0.07, y: 0.035 }).scale.y = 1.7;
  bowTie(rig, mats, [0, 1.19, 0.158], 0x15120f, 1.35);
}

export function bear(): DressedSpec {
  const a = anatomy(), fit = perch(a.body, 0.01, 0, 0.08);
  return {
    ...bodySpec(a),
    garments: garments(a.fit),
    furMask: pressed(fit, 0.006, 0.004),
    dress: (rig, mats) => dress(rig, mats, a, fit),
  };
}
