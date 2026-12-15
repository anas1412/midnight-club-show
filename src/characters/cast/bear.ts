import { CylinderGeometry, SphereGeometry } from 'three';
import { add, turned } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import { perch, pressed, seat, type Brow } from './hats';
import type { Rig } from '../rig';
import { capsule, ellipsoid, type Prim } from '../sdf';
import type { GarmentSpec } from '../spec';
import type { DressedSpec } from '../dressed';
import { ball, bipedBones, bowTie, fingers, grow, limbs, nose, sleeves, trouserLegs, type Build, type LimbLook, type Part } from './build';

/** The Bear: "the host". The biggest guest. Fez, bottle-green smoking jacket, bow tie. */
const BROWN = 0x6b4a32, TAN = 0xc9a57a, PAW = 0x2e1f17;
const GREEN = 0x1f4a3a, SHIRT = 0xede0c4, TWEED = 0x8a6d47, OXBLOOD = 0x8e1f2a;

const B: Build = {
  hips: 0.66, spine: 0.8, chest: 0.98, neck: 1.16, head: [0, 1.24, 0.01],
  shoulder: [0.24, 1.12, 0], upperArm: 0.25, foreArm: 0.22,
  hipX: 0.125, hipY: 0.62, kneeY: 0.35, ankleY: 0.1,
  ear: [0.15, 1.56, -0.02], tail: [[0, 0.68, -0.17], [0, 0.69, -0.24]],
};
const LOOK: LimbLook = { color: BROWN, hand: PAW, foot: PAW, arm: [0.085, 0.072, 0.062], leg: [0.115, 0.088, 0.068], handR: 0.066, footR: 0.07, footLen: 0.17, fur: 0.7, pawFur: 0.3 };
const HIPS: Part = { c: [0, 0.68, 0], r: [0.22, 0.15, 0.18] };
const BELLY: Part = { c: [0, 0.86, 0.03], r: [0.24, 0.2, 0.2] };
const CHEST: Part = { c: [0, 1.06, 0.01], r: [0.23, 0.17, 0.17] };

function body(): Prim[] {
  const p: Prim[] = [
    ellipsoid('hips', 'hips', HIPS.c, HIPS.r, { color: BROWN, fur: 0.7, k: 0.06 }),
    ellipsoid('belly', 'spine', BELLY.c, BELLY.r, { color: BROWN, fur: 0.7, k: 0.07 }),
    ellipsoid('chest', 'chest', CHEST.c, CHEST.r, { color: BROWN, fur: 0.8, k: 0.07 }),
    capsule('neck', 'neck', [0, 1.16, 0], [0, 1.27, 0.01], 0.1, 0.095, { color: BROWN, fur: 0.9, k: 0.06 }),
    ellipsoid('skull', 'head', [0, 1.42, 0.02], [0.2, 0.175, 0.18], { color: BROWN, fur: 0.6, k: 0.05 }),
    capsule('snout', 'head', [0, 1.385, 0.14], [0, 1.375, 0.255], 0.085, 0.062, { color: TAN, fur: 0.18, k: 0.05 }),
    ellipsoid('tail', 'tail0', [0, 0.69, -0.2], [0.06, 0.055, 0.06], { color: BROWN, fur: 1, k: 0.04 }),
    ...limbs(B, LOOK),
  ];
  for (const side of [1, -1] as const) {
    const s = side === 1 ? 'L' : 'R';
    p.push(
      ellipsoid(`ear${s}`, `ear${s}`, [side * 0.158, 1.585, -0.02], [0.062, 0.062, 0.036], { color: BROWN, fur: 0.5, k: 0.03 }),
      ellipsoid(`earIn${s}`, `ear${s}`, [side * 0.158, 1.582, 0.012], [0.036, 0.036, 0.02], { color: TAN, fur: 0.2, paint: true }),
    );
  }
  return p;
}

function garments(): GarmentSpec[] {
  const trousers: Prim[] = [ellipsoid('seat', 'hips', HIPS.c, grow(HIPS, 0.018), { k: 0.06 }), ...trouserLegs(B, LOOK, 0.02, B.ankleY - 0.015)];
  const shirt: Prim[] = [
    ellipsoid('sChest', 'chest', CHEST.c, grow(CHEST, 0.012), { k: 0.07 }),
    ellipsoid('sBelly', 'spine', BELLY.c, grow(BELLY, 0.012), { k: 0.07 }),
    capsule('sCollar', 'neck', [0, 1.17, 0.004], [0, 1.23, 0.008], 0.118, 0.115, { k: 0.02 }),
  ];
  const jacket: Prim[] = [
    ellipsoid('jChest', 'chest', CHEST.c, grow(CHEST, 0.028), { k: 0.07 }),
    ellipsoid('jBelly', 'spine', BELLY.c, grow(BELLY, 0.028), { k: 0.07 }),
    ellipsoid('jSkirt', 'hips', [0, 0.74, 0], [0.25, 0.11, 0.21], { k: 0.05 }),
    ...sleeves(B, LOOK, 0.024, 0.88, 'j'),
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

/** Fez with a tassel, bow tie, nose and fingers. */
function dress(rig: Rig, mats: Materials, fit: Brow): void {
  const head = rig.bone('head'), h = rig.rest('head');
  const fez = seat(head, h, fit, 0.004);
  fez.rotation.set(-0.05, 0, -0.08);
  add(fez, turned([[0, 0], [0.08, 0], [0.066, 0.092], [0.06, 0.096], [0, 0.096]], 32), mats.felt(OXBLOOD));
  const black = mats.felt(0x15120f);
  add(fez, new CylinderGeometry(0.003, 0.003, 0.07, 6), black, { x: 0.035, y: 0.1, rz: Math.PI / 2 });
  add(fez, new CylinderGeometry(0.003, 0.003, 0.06, 6), black, { x: 0.07, y: 0.07 });
  add(fez, new SphereGeometry(0.011, 10, 8), black, { x: 0.07, y: 0.035 }).scale.y = 1.7;
  nose(rig, [0, 1.39, 0.31], 0.032, 0x120c0a);
  bowTie(rig, mats, [0, 1.19, 0.158], 0x15120f, 1.35);
  fingers(rig, B, LOOK.handR, PAW);
}

export function bear(): DressedSpec {
  const prims = body(), fit = perch(prims, 0.01, 0, 0.08);
  return {
    name: 'Bear',
    bones: bipedBones(B),
    body: prims,
    garments: garments(),
    furMask: pressed(fit, 0.006, 0.004),
    furLength: 0.034,
    eyes: [
      { pos: [0.078, 1.455, 0.172], radius: 0.025, iris: 0x3a2414, yaw: 0.3 },
      { pos: [-0.078, 1.455, 0.172], radius: 0.025, iris: 0x3a2414, yaw: -0.3 },
    ],
    lid: 0x553a27,
    legs: { thigh: B.hipY - B.kneeY, shin: B.kneeY - B.ankleY, ankle: B.ankleY, hipWidth: B.hipX },
    seatRise: 0.12,
    tailBones: 1,
    dress: (rig, mats) => dress(rig, mats, fit),
  };
}
