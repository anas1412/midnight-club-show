import { CylinderGeometry, Group, TorusGeometry } from 'three';
import { add } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import { rabbit as anatomy } from '../anatomy/rabbit';
import { sleeves, trouserLegs } from '../anatomy/limbs';
import { ball, bodySpec, type Anatomy, type Fit } from '../anatomy/types';
import type { DressedSpec } from '../dressed';
import type { Rig } from '../rig';
import { capsule, ellipsoid, type Prim } from '../sdf';
import type { GarmentSpec } from '../spec';
import { bowTie, grow } from './build';
import { buildParts } from './parts';

/** The Rabbit: "the projectionist". Round spectacles, sweater vest, bow tie, on the body anatomy/rabbit.ts describes. */
const VEST = 0x5f7f9a, SHIRT = 0xf0e6cf, BROWN = 0x5a4632, NAVY = 0x1f2a44;

function garments(f: Fit): GarmentSpec[] {
  const B = f.build, HIPS = f.hips, BELLY = f.belly, CHEST = f.chest;
  const trousers: Prim[] = [ellipsoid('seat', 'hips', HIPS.c, grow(HIPS, 0.016), { k: 0.05 }), ...trouserLegs(B, f, 0.018, B.ankleY)];
  const shirt: Prim[] = [
    ellipsoid('sChest', 'chest', CHEST.c, grow(CHEST, 0.011), { k: 0.06 }),
    ellipsoid('sBelly', 'spine', BELLY.c, grow(BELLY, 0.011), { k: 0.06 }),
    capsule('sCollar', 'neck', [0, 0.945, 0.004], [0, 0.99, 0.008], 0.076, 0.074, { k: 0.02 }),
    ...sleeves(B, f, 0.013, 0.9),
  ];
  const vest: Prim[] = [
    ellipsoid('vChest', 'chest', CHEST.c, grow(CHEST, 0.026), { k: 0.06 }),
    ellipsoid('vBelly', 'spine', BELLY.c, grow(BELLY, 0.026), { k: 0.06 }),
  ];
  return [
    { name: 'trousers', prims: trousers, color: BROWN, carve: (_x, y) => Math.min(y - 0.1, 0.68 - y) },
    { name: 'shirt', collar: true, prims: shirt, color: SHIRT, carve: (_x, y) => y - 0.62 },
    {
      name: 'vest', buttons: { count: 3, color: 0xf0ead8 }, drape: 0.08, prims: vest, color: VEST,
      carve: (x, y, z) => Math.min(ball(x, y, z, [0, 0.95, 0.14], [0.058, 0.13, 0.1]), ball(x, y, z, [0, 1.0, 0], [0.095, 0.06, 0.095]), y - 0.6),
    },
  ];
}

/** Round spectacles and bow tie, and the body's own nose, whiskers and fingers. */
function dress(rig: Rig, mats: Materials, a: Anatomy): void {
  buildParts(rig, mats, a);
  const head = rig.bone('head'), h = rig.rest('head');
  const specs = new Group();
  specs.position.set(0, 1.213 - h.y, 0.168 - h.z);
  for (const side of [1, -1]) {
    const rim = add(specs, new TorusGeometry(0.04, 0.004, 8, 28), mats.brass, { x: side * 0.068, cast: false });
    rim.rotation.y = side * 0.32;
    // The arm runs back from the rim to behind the ear.
    add(specs, new CylinderGeometry(0.003, 0.003, 0.14, 6), mats.brass, { x: side * 0.118, z: -0.075, rx: Math.PI / 2, ry: 0, rz: 0, cast: false }).rotation.set(Math.PI / 2, 0, side * 0.16);
  }
  add(specs, new CylinderGeometry(0.003, 0.003, 0.058, 6), mats.brass, { z: 0.014, rz: Math.PI / 2, cast: false });
  head.add(specs);
  bowTie(rig, mats, [0, 0.965, 0.1], NAVY, 0.95);
}

export function rabbit(): DressedSpec {
  const a = anatomy();
  return {
    ...bodySpec(a),
    garments: garments(a.fit),
    dress: (rig, mats) => dress(rig, mats, a),
  };
}
