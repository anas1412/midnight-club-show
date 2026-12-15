// The Cat: "the chanteuse". Slim, with a long tail.
import { capsule, ellipsoid, type Prim, type V3 } from '../sdf';
import { limbs, type LimbLook } from './limbs';
import { bipedBones, legsOf, SIDES, type Anatomy, type Build, type Fit } from './types';

export function cat(): Anatomy {
  const BLUE = 0x70757f, WHITE = 0xe9e4da, PINK = 0xd49a94;
  const TAIL: V3[] = [[0, 0.57, -0.09], [0, 0.56, -0.21], [0, 0.6, -0.33], [0, 0.7, -0.42], [0, 0.83, -0.46], [0, 0.96, -0.44], [0, 1.06, -0.38]];
  const B: Build = {
    hips: 0.55, spine: 0.66, chest: 0.8, neck: 0.93, head: [0, 1.01, 0.005],
    shoulder: [0.135, 0.89, 0], upperArm: 0.2, foreArm: 0.185,
    hipX: 0.08, hipY: 0.53, kneeY: 0.295, ankleY: 0.08,
    ear: [0.1, 1.25, -0.02], tail: TAIL,
  };
  const LOOK: LimbLook = { color: BLUE, hand: WHITE, foot: WHITE, arm: [0.045, 0.038, 0.032], leg: [0.064, 0.048, 0.036], handR: 0.037, footR: 0.04, footLen: 0.115, fur: 0.6, pawFur: 0.4 };
  const fit: Fit = {
    build: B,
    hips: { c: [0, 0.56, 0], r: [0.12, 0.095, 0.1] },
    belly: { c: [0, 0.7, 0.005], r: [0.11, 0.12, 0.092] },
    chest: { c: [0, 0.84, 0], r: [0.125, 0.115, 0.098] },
    skull: { c: [0, 1.15, 0.02], r: [0.155, 0.135, 0.145] },
    arm: LOOK.arm,
    leg: LOOK.leg,
    neck: { a: [0, 0.92, 0], b: [0, 1.03, 0.01], r: [0.055, 0.052] },
  };
  const p: Prim[] = [
    ellipsoid('hips', 'hips', fit.hips.c, fit.hips.r, { color: BLUE, fur: 0.6, k: 0.05 }),
    ellipsoid('belly', 'spine', fit.belly.c, fit.belly.r, { color: BLUE, fur: 0.6, k: 0.06 }),
    ellipsoid('chest', 'chest', fit.chest.c, fit.chest.r, { color: BLUE, fur: 0.7, k: 0.06 }),
    capsule('neck', 'neck', fit.neck.a, fit.neck.b, fit.neck.r[0], fit.neck.r[1], { color: BLUE, fur: 0.8, k: 0.05 }),
    ellipsoid('skull', 'head', fit.skull.c, fit.skull.r, { color: BLUE, fur: 0.45, k: 0.04 }),
    ellipsoid('snout', 'head', [0, 1.112, 0.135], [0.066, 0.048, 0.06], { color: WHITE, fur: 0.2, k: 0.04 }),
    ellipsoid('blaze', 'head', [0, 1.17, 0.15], [0.03, 0.07, 0.05], { color: WHITE, fur: 0.3, paint: true }),
    ellipsoid('bib', 'head', [0, 1.02, 0.07], [0.08, 0.07, 0.07], { color: WHITE, fur: 0.9, paint: true }),
    ...limbs(B, LOOK),
  ];
  for (let i = 0; i < TAIL.length - 1; i++) {
    p.push(capsule(`tail${i}`, `tail${i}`, TAIL[i], TAIL[i + 1], 0.036 - i * 0.001, 0.035 - i * 0.001, { color: i === TAIL.length - 2 ? WHITE : BLUE, fur: 0.8, k: 0.03 }));
  }
  for (const [s, side] of SIDES) {
    p.push(
      ellipsoid(`cheek${s}`, 'head', [side * 0.108, 1.1, 0.06], [0.07, 0.05, 0.065], { color: WHITE, fur: 1, k: 0.05, rot: [0, 0, side * -0.4] }),
      capsule(`ear${s}`, `ear${s}`, [side * 0.1, 1.25, -0.02], [side * 0.14, 1.375, -0.035], 0.06, 0.016, { color: BLUE, fur: 0.3, k: 0.03 }),
      ellipsoid(`earIn${s}`, `ear${s}`, [side * 0.112, 1.295, 0.02], [0.028, 0.05, 0.02], { color: PINK, fur: 0.1, paint: true, rot: [0, 0, side * -0.3] }),
    );
  }
  return {
    id: 'cat', name: 'Cat', fit, bones: bipedBones(B), body: p,
    parts: [
      { kind: 'nose', at: [0, 1.128, 0.196], radius: 0.012, squash: [1.3, 0.8, 0.8], gloss: { color: 0xc98a8a, roughness: 0.25, clearcoat: 0.8 } },
      { kind: 'whiskers', at: [0.05, 1.105, 0.165], length: 0.11, color: 0xe9e1d0 },
      { kind: 'fingers', palm: LOOK.handR, color: 0xd8d2c8, digits: 3 },
    ],
    furLength: 0.02,
    eyes: [
      { pos: [0.068, 1.175, 0.137], radius: 0.031, iris: 0xb9c44a, yaw: 0.3 },
      { pos: [-0.068, 1.175, 0.137], radius: 0.031, iris: 0xb9c44a, yaw: -0.3 },
    ],
    lid: 0x595d66,
    legs: legsOf(B),
    seatRise: 0.095,
    tailBones: TAIL.length - 1,
    outfit: { garments: ['wideTrousers', 'rollNeck'], accessories: ['beret'] },
  };
}
