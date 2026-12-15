import { CylinderGeometry, SphereGeometry } from 'three';
import { add } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import { cat as anatomy } from '../anatomy/cat';
import { sleeves, trouserLegs } from '../anatomy/limbs';
import { bodySpec, type Anatomy, type Fit } from '../anatomy/types';
import type { DressedSpec } from '../dressed';
import type { Rig } from '../rig';
import { capsule, ellipsoid, type Prim } from '../sdf';
import type { GarmentSpec } from '../spec';
import { grow } from './build';
import { perch, pressed, seat, type Brow } from './hats';
import { buildParts } from './parts';

/** The Cat: "the chanteuse". Beret, plum roll-neck, wide cream trousers, on the body anatomy/cat.ts describes. */
const PLUM = 0x5a2a4a, CREAM = 0xcfc2a6;

function garments(f: Fit): GarmentSpec[] {
  const B = f.build, HIPS = f.hips, BELLY = f.belly, CHEST = f.chest;
  // Wide trousers: the legs are cut fuller than the Fox's.
  const trousers: Prim[] = [ellipsoid('seat', 'hips', HIPS.c, grow(HIPS, 0.02), { k: 0.05 }), ...trouserLegs(B, f, 0.034, B.ankleY)];
  const sweater: Prim[] = [
    ellipsoid('kChest', 'chest', CHEST.c, grow(CHEST, 0.02), { k: 0.06 }),
    ellipsoid('kBelly', 'spine', BELLY.c, grow(BELLY, 0.022), { k: 0.06 }),
    capsule('kRoll', 'neck', [0, 0.93, 0.004], [0, 0.985, 0.008], 0.08, 0.078, { k: 0.02 }),
    ...sleeves(B, f, 0.018, 0.95, 'k'),
  ];
  return [
    { name: 'trousers', prims: trousers, color: CREAM, carve: (_x, y) => Math.min(y - 0.095, 0.69 - y) },
    { name: 'sweater', drape: 0.16, prims: sweater, color: PLUM, carve: (_x, y) => y - 0.6 },
  ];
}

/** Beret, and the body's own nose, whiskers and fingers. */
function dress(rig: Rig, mats: Materials, a: Anatomy, fit: Brow): void {
  buildParts(rig, mats, a);
  const head = rig.bone('head'), h = rig.rest('head');
  const felt = mats.felt(0x17151a);
  // The band sits on the head; the soft top spreads wider than the band and slouches to one side.
  const beret = seat(head, h, fit, -0.021);
  beret.rotation.set(0.08, 0, 0.2);
  add(beret, new SphereGeometry(1, 28, 14), felt).scale.set(0.105, 0.03, 0.105);
  add(beret, new CylinderGeometry(0.074, 0.078, 0.014, 28), felt, { y: -0.018 });
  add(beret, new CylinderGeometry(0.003, 0.004, 0.02, 6), felt, { y: 0.036 });
}

export function cat(): DressedSpec {
  const a = anatomy(), fit = perch(a.body, -0.03, 0.02, 0.078);
  return {
    ...bodySpec(a),
    garments: garments(a.fit),
    furMask: pressed(fit, 0.02, 0.004),
    dress: (rig, mats) => dress(rig, mats, a, fit),
  };
}
