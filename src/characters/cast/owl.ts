import { CylinderGeometry, TorusGeometry } from 'three';
import { add } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import { owl as anatomy } from '../anatomy/owl';
import { sleeves, trouserLegs } from '../anatomy/limbs';
import { ball, bodySpec, type Anatomy, type Fit } from '../anatomy/types';
import type { DressedSpec } from '../dressed';
import type { Rig } from '../rig';
import { capsule, ellipsoid, type Prim } from '../sdf';
import type { GarmentSpec } from '../spec';
import { bowTie, grow } from './build';
import { buildParts } from './parts';

/** The Owl: "the critic". Tweed jacket, mustard bow tie, monocle, on the body anatomy/owl.ts describes. */
const TWEED = 0x5f5a3c, FLECK = 0x8c8458, SHIRT = 0xede0c4, UMBER = 0x3d2f24, MUSTARD = 0xc49a2e;

function garments(f: Fit): GarmentSpec[] {
  const B = f.build, HIPS = f.hips, BELLY = f.belly, CHEST = f.chest;
  const trousers: Prim[] = [ellipsoid('seat', 'hips', HIPS.c, grow(HIPS, 0.016), { k: 0.05 }), ...trouserLegs(B, f, 0.02, 0.13)];
  const shirt: Prim[] = [
    ellipsoid('sChest', 'chest', CHEST.c, grow(CHEST, 0.011), { k: 0.06 }),
    ellipsoid('sBelly', 'spine', BELLY.c, grow(BELLY, 0.011), { k: 0.06 }),
    capsule('sCollar', 'neck', [0, 0.905, 0.004], [0, 0.945, 0.008], 0.118, 0.116, { k: 0.02 }),
  ];
  const jacket: Prim[] = [
    ellipsoid('jChest', 'chest', CHEST.c, grow(CHEST, 0.027), { k: 0.06 }),
    ellipsoid('jBelly', 'spine', BELLY.c, grow(BELLY, 0.027), { k: 0.06 }),
    ellipsoid('jSkirt', 'hips', [0, 0.57, 0], [0.185, 0.09, 0.155], { k: 0.04 }),
    ...sleeves(B, f, 0.022, 0.7, 'j'),
  ];
  return [
    { name: 'trousers', prims: trousers, color: UMBER, carve: (_x, y) => Math.min(y - 0.145, 0.63 - y) },
    { name: 'shirt', collar: true, prims: shirt, color: SHIRT, carve: (_x, y) => y - 0.57 },
    {
      name: 'jacket', lapels: true, buttons: { count: 2, color: 0x4a3320 }, drape: 0.16, prims: jacket, color: TWEED, stripe: FLECK,
      carve: (x, y, z) => Math.min(ball(x, y, z, [0, 0.88, 0.18], [0.065, 0.17, 0.12]), ball(x, y, z, [0, 0.97, 0], [0.13, 0.065, 0.13]), y - 0.52),
    },
  ];
}

/** Monocle on a chain and bow tie, and the body's own beak and claws. */
function dress(rig: Rig, mats: Materials, a: Anatomy): void {
  buildParts(rig, mats, a);
  const head = rig.bone('head'), h = rig.rest('head');
  // Monocle over the left eye, its chain dropping to the collar.
  const rim = add(head, new TorusGeometry(0.05, 0.004, 8, 32), mats.brass, { x: 0.078, y: 1.145 - h.y, z: 0.196 - h.z, cast: false });
  rim.rotation.y = 0.14;
  add(head, new CylinderGeometry(0.0016, 0.0016, 0.17, 5), mats.brass, { x: 0.132, y: 1.03 - h.y, z: 0.165 - h.z, rz: 0.12, rx: 0.2, cast: false });
  bowTie(rig, mats, [0, 0.93, 0.135], MUSTARD, 1.15);
}

export function owl(): DressedSpec {
  const a = anatomy();
  return {
    ...bodySpec(a),
    garments: garments(a.fit),
    dress: (rig, mats) => dress(rig, mats, a),
  };
}
