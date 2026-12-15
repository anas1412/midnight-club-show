import { CylinderGeometry, SphereGeometry } from 'three';
import { add } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import { perch, pressed, seat, type Brow } from './hats';
import type { Rig } from '../rig';
import { capsule, ellipsoid, type Prim, type V3 } from '../sdf';
import type { GarmentSpec } from '../spec';
import type { DressedSpec } from '../dressed';
import { bipedBones, fingers, grow, limbs, nose, sleeves, trouserLegs, whiskers, type Build, type LimbLook, type Part } from './build';

/** The Cat: "the chanteuse". Slim, with a long tail. Beret, plum roll-neck, wide cream trousers. */
const BLUE = 0x70757f, WHITE = 0xe9e4da, PINK = 0xd49a94;
const PLUM = 0x5a2a4a, CREAM = 0xcfc2a6;

const TAIL: V3[] = [[0, 0.57, -0.09], [0, 0.56, -0.21], [0, 0.6, -0.33], [0, 0.7, -0.42], [0, 0.83, -0.46], [0, 0.96, -0.44], [0, 1.06, -0.38]];
const B: Build = {
  hips: 0.55, spine: 0.66, chest: 0.8, neck: 0.93, head: [0, 1.01, 0.005],
  shoulder: [0.135, 0.89, 0], upperArm: 0.2, foreArm: 0.185,
  hipX: 0.08, hipY: 0.53, kneeY: 0.295, ankleY: 0.08,
  ear: [0.1, 1.25, -0.02], tail: TAIL,
};
const LOOK: LimbLook = { color: BLUE, hand: WHITE, foot: WHITE, arm: [0.045, 0.038, 0.032], leg: [0.064, 0.048, 0.036], handR: 0.037, footR: 0.04, footLen: 0.115, fur: 0.6, pawFur: 0.4 };
const HIPS: Part = { c: [0, 0.56, 0], r: [0.12, 0.095, 0.1] };
const BELLY: Part = { c: [0, 0.7, 0.005], r: [0.11, 0.12, 0.092] };
const CHEST: Part = { c: [0, 0.84, 0], r: [0.125, 0.115, 0.098] };

function body(): Prim[] {
  const p: Prim[] = [
    ellipsoid('hips', 'hips', HIPS.c, HIPS.r, { color: BLUE, fur: 0.6, k: 0.05 }),
    ellipsoid('belly', 'spine', BELLY.c, BELLY.r, { color: BLUE, fur: 0.6, k: 0.06 }),
    ellipsoid('chest', 'chest', CHEST.c, CHEST.r, { color: BLUE, fur: 0.7, k: 0.06 }),
    capsule('neck', 'neck', [0, 0.92, 0], [0, 1.03, 0.01], 0.055, 0.052, { color: BLUE, fur: 0.8, k: 0.05 }),
    ellipsoid('skull', 'head', [0, 1.15, 0.02], [0.155, 0.135, 0.145], { color: BLUE, fur: 0.45, k: 0.04 }),
    ellipsoid('snout', 'head', [0, 1.112, 0.135], [0.066, 0.048, 0.06], { color: WHITE, fur: 0.2, k: 0.04 }),
    ellipsoid('blaze', 'head', [0, 1.17, 0.15], [0.03, 0.07, 0.05], { color: WHITE, fur: 0.3, paint: true }),
    ellipsoid('bib', 'head', [0, 1.02, 0.07], [0.08, 0.07, 0.07], { color: WHITE, fur: 0.9, paint: true }),
    ...limbs(B, LOOK),
  ];
  for (let i = 0; i < TAIL.length - 1; i++) {
    p.push(capsule(`tail${i}`, `tail${i}`, TAIL[i], TAIL[i + 1], 0.036 - i * 0.001, 0.035 - i * 0.001, { color: i === TAIL.length - 2 ? WHITE : BLUE, fur: 0.8, k: 0.03 }));
  }
  for (const side of [1, -1] as const) {
    const s = side === 1 ? 'L' : 'R';
    p.push(
      ellipsoid(`cheek${s}`, 'head', [side * 0.108, 1.1, 0.06], [0.07, 0.05, 0.065], { color: WHITE, fur: 1, k: 0.05, rot: [0, 0, side * -0.4] }),
      capsule(`ear${s}`, `ear${s}`, [side * 0.1, 1.25, -0.02], [side * 0.14, 1.375, -0.035], 0.06, 0.016, { color: BLUE, fur: 0.3, k: 0.03 }),
      ellipsoid(`earIn${s}`, `ear${s}`, [side * 0.112, 1.295, 0.02], [0.028, 0.05, 0.02], { color: PINK, fur: 0.1, paint: true, rot: [0, 0, side * -0.3] }),
    );
  }
  return p;
}

function garments(): GarmentSpec[] {
  // Wide trousers: the legs are cut fuller than the Fox's.
  const trousers: Prim[] = [ellipsoid('seat', 'hips', HIPS.c, grow(HIPS, 0.02), { k: 0.05 }), ...trouserLegs(B, LOOK, 0.034, B.ankleY)];
  const sweater: Prim[] = [
    ellipsoid('kChest', 'chest', CHEST.c, grow(CHEST, 0.02), { k: 0.06 }),
    ellipsoid('kBelly', 'spine', BELLY.c, grow(BELLY, 0.022), { k: 0.06 }),
    capsule('kRoll', 'neck', [0, 0.93, 0.004], [0, 0.985, 0.008], 0.08, 0.078, { k: 0.02 }),
    ...sleeves(B, LOOK, 0.018, 0.95, 'k'),
  ];
  return [
    { name: 'trousers', prims: trousers, color: CREAM, carve: (_x, y) => Math.min(y - 0.095, 0.69 - y) },
    { name: 'sweater', drape: 0.16, prims: sweater, color: PLUM, carve: (_x, y) => y - 0.6 },
  ];
}

/** Beret, nose, whiskers and fingers. */
function dress(rig: Rig, mats: Materials, fit: Brow): void {
  const head = rig.bone('head'), h = rig.rest('head');
  const felt = mats.felt(0x17151a);
  // The band sits on the head; the soft top spreads wider than the band and slouches to one side.
  const beret = seat(head, h, fit, -0.021);
  beret.rotation.set(0.08, 0, 0.2);
  add(beret, new SphereGeometry(1, 28, 14), felt).scale.set(0.105, 0.03, 0.105);
  add(beret, new CylinderGeometry(0.074, 0.078, 0.014, 28), felt, { y: -0.018 });
  add(beret, new CylinderGeometry(0.003, 0.004, 0.02, 6), felt, { y: 0.036 });
  nose(rig, [0, 1.128, 0.196], 0.012, 0xc98a8a, [1.3, 0.8, 0.8]);
  whiskers(rig, [0.05, 1.105, 0.165], 0.11);
  fingers(rig, B, LOOK.handR, 0xd8d2c8);
}

export function cat(): DressedSpec {
  const prims = body(), fit = perch(prims, -0.03, 0.02, 0.078);
  return {
    name: 'Cat',
    bones: bipedBones(B),
    body: prims,
    garments: garments(),
    furMask: pressed(fit, 0.02, 0.004),
    furLength: 0.02,
    eyes: [
      { pos: [0.068, 1.175, 0.137], radius: 0.031, iris: 0xb9c44a, yaw: 0.3 },
      { pos: [-0.068, 1.175, 0.137], radius: 0.031, iris: 0xb9c44a, yaw: -0.3 },
    ],
    lid: 0x595d66,
    legs: { thigh: B.hipY - B.kneeY, shin: B.kneeY - B.ankleY, ankle: B.ankleY, hipWidth: B.hipX },
    seatRise: 0.095,
    tailBones: TAIL.length - 1,
    dress: (rig, mats) => dress(rig, mats, fit),
  };
}
