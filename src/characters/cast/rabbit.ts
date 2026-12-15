import { CylinderGeometry, Group, TorusGeometry } from 'three';
import { add } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import type { Rig } from '../rig';
import { capsule, ellipsoid, type Prim } from '../sdf';
import type { GarmentSpec } from '../spec';
import type { DressedSpec } from '../dressed';
import { ball, bipedBones, bowTie, fingers, grow, limbs, nose, sleeves, trouserLegs, whiskers, type Build, type LimbLook, type Part } from './build';

/** The Rabbit: "the projectionist". Slim, all ears. Round spectacles, sweater vest, bow tie. */
const WHITE = 0xe6ddd0, PINK = 0xdba6a0, PAD = 0xcfc0b0;
const VEST = 0x5f7f9a, SHIRT = 0xf0e6cf, BROWN = 0x5a4632, NAVY = 0x1f2a44;

const B: Build = {
  hips: 0.56, spine: 0.67, chest: 0.82, neck: 0.96, head: [0, 1.04, 0.005],
  shoulder: [0.15, 0.92, 0], upperArm: 0.2, foreArm: 0.19,
  hipX: 0.085, hipY: 0.54, kneeY: 0.3, ankleY: 0.085,
  ear: [0.07, 1.31, -0.03], tail: [[0, 0.58, -0.09], [0, 0.6, -0.16]],
};
const LOOK: LimbLook = { color: WHITE, hand: WHITE, foot: WHITE, arm: [0.048, 0.04, 0.034], leg: [0.068, 0.05, 0.038], handR: 0.04, footR: 0.046, footLen: 0.165, fur: 0.6, pawFur: 0.35 };
const HIPS: Part = { c: [0, 0.57, 0], r: [0.135, 0.1, 0.105] };
const BELLY: Part = { c: [0, 0.71, 0.005], r: [0.125, 0.125, 0.1] };
const CHEST: Part = { c: [0, 0.86, 0], r: [0.14, 0.12, 0.105] };

function body(): Prim[] {
  const p: Prim[] = [
    ellipsoid('hips', 'hips', HIPS.c, HIPS.r, { color: WHITE, fur: 0.6, k: 0.05 }),
    ellipsoid('belly', 'spine', BELLY.c, BELLY.r, { color: WHITE, fur: 0.6, k: 0.06 }),
    ellipsoid('chest', 'chest', CHEST.c, CHEST.r, { color: WHITE, fur: 0.7, k: 0.06 }),
    capsule('neck', 'neck', [0, 0.94, 0], [0, 1.06, 0.01], 0.06, 0.056, { color: WHITE, fur: 0.8, k: 0.05 }),
    ellipsoid('skull', 'head', [0, 1.19, 0.02], [0.15, 0.14, 0.15], { color: WHITE, fur: 0.5, k: 0.04 }),
    capsule('snout', 'head', [0, 1.165, 0.11], [0, 1.155, 0.195], 0.07, 0.046, { color: WHITE, fur: 0.2, k: 0.05 }),
    ellipsoid('tail', 'tail0', [0, 0.6, -0.14], [0.07, 0.07, 0.07], { color: WHITE, fur: 1.5, k: 0.04 }),
    ...limbs(B, LOOK),
  ];
  for (const side of [1, -1] as const) {
    const s = side === 1 ? 'L' : 'R';
    p.push(
      ellipsoid(`cheek${s}`, 'head', [side * 0.1, 1.13, 0.07], [0.075, 0.06, 0.075], { color: WHITE, fur: 1, k: 0.05 }),
      // Long ears, slightly splayed, the left one a touch lower so they are not twins.
      ellipsoid(`ear${s}`, `ear${s}`, [side * 0.09, 1.475, -0.05], [0.048, 0.175, 0.028], { color: WHITE, fur: 0.35, k: 0.03, rot: [-0.12, 0, side * -0.13] }),
      ellipsoid(`earIn${s}`, `ear${s}`, [side * 0.092, 1.48, -0.02], [0.026, 0.13, 0.018], { color: PINK, fur: 0.08, paint: true, rot: [-0.12, 0, side * -0.13] }),
    );
  }
  return p;
}

function garments(): GarmentSpec[] {
  const trousers: Prim[] = [ellipsoid('seat', 'hips', HIPS.c, grow(HIPS, 0.016), { k: 0.05 }), ...trouserLegs(B, LOOK, 0.018, B.ankleY)];
  const shirt: Prim[] = [
    ellipsoid('sChest', 'chest', CHEST.c, grow(CHEST, 0.011), { k: 0.06 }),
    ellipsoid('sBelly', 'spine', BELLY.c, grow(BELLY, 0.011), { k: 0.06 }),
    capsule('sCollar', 'neck', [0, 0.945, 0.004], [0, 0.99, 0.008], 0.076, 0.074, { k: 0.02 }),
    ...sleeves(B, LOOK, 0.013, 0.9),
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

/** Round spectacles, nose, whiskers, bow tie and fingers. */
function dress(rig: Rig, mats: Materials): void {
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
  nose(rig, [0, 1.168, 0.238], 0.016, 0xc98a8a, [1.2, 0.8, 0.8]);
  whiskers(rig, [0.05, 1.148, 0.19], 0.1);
  bowTie(rig, mats, [0, 0.965, 0.1], NAVY, 0.95);
  fingers(rig, B, LOOK.handR, PAD);
}

export function rabbit(): DressedSpec {
  return {
    name: 'Rabbit',
    bones: bipedBones(B),
    body: body(),
    garments: garments(),
    furLength: 0.03,
    eyes: [
      { pos: [0.07, 1.215, 0.138], radius: 0.03, iris: 0x5a2e22, yaw: 0.4 },
      { pos: [-0.07, 1.215, 0.138], radius: 0.03, iris: 0x5a2e22, yaw: -0.4 },
    ],
    lid: 0xcbbfb0,
    legs: { thigh: B.hipY - B.kneeY, shin: B.kneeY - B.ankleY, ankle: B.ankleY, hipWidth: B.hipX },
    seatRise: 0.1,
    tailBones: 1,
    dress,
  };
}
