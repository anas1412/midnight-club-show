import { SphereGeometry } from 'three';
import { add } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import { rat as anatomy } from '../anatomy/rat';
import { along, ball, bodySpec, mirror, type Anatomy, type Fit } from '../anatomy/types';
import type { DressedSpec } from '../dressed';
import type { Rig } from '../rig';
import { capsule, ellipsoid, type Prim } from '../sdf';
import type { GarmentSpec } from '../spec';
import { perch, pressed, seat, type Brow } from './hats';
import { buildParts } from './parts';

/** The Rat: "the bookie". Flat cap, waistcoat, rolled shirt sleeves, on the body anatomy/rat.ts describes. */
const CHARCOAL = 0x2f3a33, SHIRT = 0xe8dcc3, OXBLOOD = 0x6e1423;

function garments(f: Fit): GarmentSpec[] {
  const B = f.build, BELLY = f.belly;
  const trousers: Prim[] = [ellipsoid('seat', 'hips', f.hips.c, [0.142, 0.106, 0.116], { k: 0.05 })];
  const shirt: Prim[] = [
    ellipsoid('sChest', 'chest', f.chest.c, [0.138, 0.122, 0.112], { k: 0.06 }),
    ellipsoid('sBelly', 'spine', BELLY.c, [BELLY.r[0] + 0.012, BELLY.r[1] + 0.012, BELLY.r[2] + 0.012], { k: 0.06 }),
    capsule('sCollar', 'neck', [0, 0.845, 0.004], [0, 0.885, 0.008], 0.074, 0.072, { k: 0.02 }),
  ];
  const waistcoat: Prim[] = [
    ellipsoid('wChest', 'chest', f.chest.c, [0.15, 0.132, 0.124], { k: 0.06 }),
    ellipsoid('wBelly', 'spine', BELLY.c, [BELLY.r[0] + 0.026, BELLY.r[1] + 0.024, BELLY.r[2] + 0.026], { k: 0.06 }),
  ];
  for (const side of [1, -1] as const) {
    const s = side === 1 ? 'L' : 'R';
    const sh = mirror(B.shoulder, side), elbow = along(sh, side, B.upperArm);
    trousers.push(
      capsule(`tThigh${s}`, `thigh${s}`, [side * B.hipX, B.hipY, 0], [side * B.hipX, B.kneeY, 0], 0.078, 0.062, { k: 0.05 }),
      capsule(`tShin${s}`, `shin${s}`, [side * B.hipX, B.kneeY, 0], [side * B.hipX, B.ankleY - 0.015, 0], 0.062, 0.056, { k: 0.03 }),
    );
    // Sleeves rolled to mid-forearm.
    shirt.push(
      capsule(`sArm${s}`, `arm${s}`, sh, elbow, 0.058, 0.052, { k: 0.05 }),
      capsule(`sFore${s}`, `fore${s}`, elbow, along(elbow, side, 0.08), 0.052, 0.05, { k: 0.03 }),
    );
  }
  return [
    { name: 'trousers', prims: trousers, color: CHARCOAL, carve: (_x, y) => Math.min(y - 0.09, 0.6 - y) },
    { name: 'shirt', collar: true, prims: shirt, color: SHIRT, carve: (_x, y) => y - 0.56 },
    {
      name: 'waistcoat', buttons: { count: 3, color: 0xc9a24a }, drape: 0.08, prims: waistcoat, color: OXBLOOD,
      carve: (x, y, z) => Math.min(ball(x, y, z, [0, 0.83, 0.14], [0.05, 0.125, 0.09]), ball(x, y, z, [0, 0.9, 0], [0.088, 0.06, 0.088]), y - 0.535),
    },
  ];
}

/** Flat cap, and the body's own nose, teeth and whiskers. */
function dress(rig: Rig, mats: Materials, a: Anatomy, fit: Brow): void {
  buildParts(rig, mats, a);
  const head = rig.bone('head'), h = rig.rest('head');
  const tweed = mats.felt(0x6b5a3c);
  const cap = seat(head, h, fit, -0.026);
  cap.rotation.set(0.14, 0, 0.05);
  add(cap, new SphereGeometry(1, 24, 14), tweed).scale.set(0.076, 0.036, 0.1);
  add(cap, new SphereGeometry(1, 20, 10), tweed, { y: -0.012, z: 0.085 }).scale.set(0.062, 0.008, 0.05);
  add(cap, new SphereGeometry(0.009, 10, 8), tweed, { y: 0.036 });
}

export function rat(): DressedSpec {
  const a = anatomy(), fit = perch(a.body, 0, 0.04, 0.076);
  return {
    ...bodySpec(a),
    garments: garments(a.fit),
    furMask: pressed({ ...fit, rz: 0.1 }, 0.004, 0.004),
    dress: (rig, mats) => dress(rig, mats, a, fit),
  };
}
