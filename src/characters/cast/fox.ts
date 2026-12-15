import { CylinderGeometry, Group, SphereGeometry } from 'three';
import { add, turned, worldUV } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import { fox as anatomy } from '../anatomy/fox';
import { along, ball, bodySpec, mirror, type Anatomy, type Fit } from '../anatomy/types';
import type { DressedSpec } from '../dressed';
import type { Rig } from '../rig';
import { capsule, ellipsoid, type Prim } from '../sdf';
import type { GarmentSpec } from '../spec';
import { perch, pressed, seat, type Brow } from './hats';
import { buildParts } from './parts';

/** The Fox: "the dapper gent". Pinstripe suit, bow tie, straw boater, on the body anatomy/fox.ts describes. */
const SUIT = 0x4f3323, PIN = 0xa58a6a, SHIRT = 0xede0c4;

function garments(f: Fit): GarmentSpec[] {
  const B = f.build;
  const trousers: Prim[] = [ellipsoid('seat', 'hips', f.hips.c, [0.158, 0.118, 0.122], { k: 0.05 })];
  const jacket: Prim[] = [
    ellipsoid('jChest', 'chest', f.chest.c, [0.176, 0.152, 0.134], { k: 0.06 }),
    ellipsoid('jBelly', 'spine', f.belly.c, [0.158, 0.15, 0.126], { k: 0.06 }),
    ellipsoid('jSkirt', 'hips', [0, 0.69, 0], [0.172, 0.09, 0.136], { k: 0.04 }),
  ];
  for (const side of [1, -1] as const) {
    const s = side === 1 ? 'L' : 'R';
    const sh = mirror(B.shoulder, side), elbow = along(sh, side, B.upperArm), cuff = along(elbow, side, 0.185);
    trousers.push(
      capsule(`tThigh${s}`, `thigh${s}`, [side * B.hipX, B.hipY, 0], [side * B.hipX, B.kneeY, 0], 0.088, 0.07, { k: 0.05 }),
      capsule(`tShin${s}`, `shin${s}`, [side * B.hipX, B.kneeY, 0], [side * B.hipX, B.ankleY - 0.02, 0], 0.07, 0.064, { k: 0.03 }),
    );
    jacket.push(
      ellipsoid(`jPad${s}`, 'chest', [side * 0.165, 1.025, 0], [0.075, 0.066, 0.078], { k: 0.04 }),
      capsule(`jArm${s}`, `arm${s}`, sh, elbow, 0.071, 0.061, { k: 0.05 }),
      capsule(`jFore${s}`, `fore${s}`, elbow, cuff, 0.061, 0.056, { k: 0.03 }),
    );
  }
  const shirt: Prim[] = [
    ellipsoid('sChest', 'chest', f.chest.c, [0.164, 0.142, 0.123], { k: 0.06 }),
    ellipsoid('sBelly', 'spine', f.belly.c, [0.145, 0.14, 0.114], { k: 0.06 }),
    capsule('sCollar', 'neck', [0, 1.05, 0.004], [0, 1.1, 0.008], 0.082, 0.08, { k: 0.02 }),
  ];
  return [
    { name: 'trousers', prims: trousers, color: SUIT, stripe: PIN, carve: (_x, y) => Math.min(y - 0.105, 0.75 - y) },
    { name: 'shirt', collar: true, prims: shirt, color: SHIRT, carve: (_x, y) => y - 0.7 },
    {
      name: 'jacket', lapels: true, buttons: { count: 2, color: 0xd8c8a0 }, drape: 0.16, prims: jacket, color: SUIT, stripe: PIN,
      // Open the front in a V down to the button, and cut the neck hole and hem.
      carve: (x, y, z) => Math.min(ball(x, y, z, [0, 1.02, 0.15], [0.06, 0.185, 0.1]), ball(x, y, z, [0, 1.13, 0.0], [0.1, 0.075, 0.1]), y - 0.635),
    },
  ];
}

/** Straw boater and bow tie, and the body's own rigid parts: pieces fixed to bones. */
function dress(rig: Rig, mats: Materials, a: Anatomy, fit: Brow): void {
  buildParts(rig, mats, a);
  const head = rig.bone('head'), headAt = rig.rest('head');
  const hat = seat(head, headAt, fit, 0.004);
  hat.rotation.set(0.1, 0, -0.1);
  add(hat, worldUV(turned([[0.06, 0], [0.118, 0], [0.121, 0.006], [0.118, 0.012], [0.078, 0.014], [0.075, 0.06], [0.07, 0.068], [0, 0.068]], 36), 0.25), mats.straw);
  add(hat, new CylinderGeometry(0.0775, 0.0785, 0.024, 36, 1, true), mats.felt(0x6e1423), { y: 0.027 });

  const chest = rig.bone('chest'), chestAt = rig.rest('chest');
  const tie = new Group();
  tie.position.set(0, 1.07 - chestAt.y, 0.112 - chestAt.z);
  const silk = mats.velvet(0x6e1423);
  for (const side of [1, -1]) {
    const wing = add(tie, new SphereGeometry(1, 16, 12), silk, { x: side * 0.04 });
    wing.scale.set(0.042, 0.027, 0.013);
    wing.rotation.z = side * 0.12;
  }
  const knot = add(tie, new SphereGeometry(1, 12, 10), silk, { z: 0.006 });
  knot.scale.set(0.014, 0.017, 0.014);
  chest.add(tie);
}

export function fox(): DressedSpec {
  const a = anatomy(), fit = perch(a.body, 0, 0.035, 0.078);
  return {
    ...bodySpec(a),
    garments: garments(a.fit),
    furMask: pressed(fit, 0.03, 0.004),
    dress: (rig, mats) => dress(rig, mats, a, fit),
  };
}
