// The Rabbit: "the projectionist". Slim, all ears.
import { capsule, ellipsoid, type Prim } from '../sdf';
import { limbs, type LimbLook } from './limbs';
import { bipedBones, legsOf, SIDES, type Anatomy, type Build, type Fit } from './types';

export function rabbit(): Anatomy {
  const WHITE = 0xe6ddd0, PINK = 0xdba6a0, PAD = 0xcfc0b0;
  const B: Build = {
    hips: 0.56, spine: 0.67, chest: 0.82, neck: 0.96, head: [0, 1.04, 0.005],
    shoulder: [0.15, 0.92, 0], upperArm: 0.2, foreArm: 0.19,
    hipX: 0.085, hipY: 0.54, kneeY: 0.3, ankleY: 0.085,
    ear: [0.07, 1.31, -0.03], tail: [[0, 0.58, -0.09], [0, 0.6, -0.16]],
  };
  const LOOK: LimbLook = { color: WHITE, hand: WHITE, foot: WHITE, arm: [0.048, 0.04, 0.034], leg: [0.068, 0.05, 0.038], handR: 0.04, footR: 0.046, footLen: 0.165, fur: 0.6, pawFur: 0.35 };
  const fit: Fit = {
    build: B,
    hips: { c: [0, 0.57, 0], r: [0.135, 0.1, 0.105] },
    belly: { c: [0, 0.71, 0.005], r: [0.125, 0.125, 0.1] },
    chest: { c: [0, 0.86, 0], r: [0.14, 0.12, 0.105] },
    skull: { c: [0, 1.19, 0.02], r: [0.15, 0.14, 0.15] },
    arm: LOOK.arm,
    leg: LOOK.leg,
    neck: { a: [0, 0.94, 0], b: [0, 1.06, 0.01], r: [0.06, 0.056] },
  };
  const p: Prim[] = [
    ellipsoid('hips', 'hips', fit.hips.c, fit.hips.r, { color: WHITE, fur: 0.6, k: 0.05 }),
    ellipsoid('belly', 'spine', fit.belly.c, fit.belly.r, { color: WHITE, fur: 0.6, k: 0.06 }),
    ellipsoid('chest', 'chest', fit.chest.c, fit.chest.r, { color: WHITE, fur: 0.7, k: 0.06 }),
    capsule('neck', 'neck', fit.neck.a, fit.neck.b, fit.neck.r[0], fit.neck.r[1], { color: WHITE, fur: 0.8, k: 0.05 }),
    ellipsoid('skull', 'head', fit.skull.c, fit.skull.r, { color: WHITE, fur: 0.5, k: 0.04 }),
    capsule('snout', 'head', [0, 1.165, 0.11], [0, 1.155, 0.195], 0.07, 0.046, { color: WHITE, fur: 0.2, k: 0.05 }),
    ellipsoid('tail', 'tail0', [0, 0.6, -0.14], [0.07, 0.07, 0.07], { color: WHITE, fur: 1.5, k: 0.04 }),
    ...limbs(B, LOOK),
  ];
  for (const [s, side] of SIDES) {
    p.push(
      ellipsoid(`cheek${s}`, 'head', [side * 0.1, 1.13, 0.07], [0.075, 0.06, 0.075], { color: WHITE, fur: 1, k: 0.05 }),
      // Long ears, slightly splayed, the left one a touch lower so they are not twins.
      ellipsoid(`ear${s}`, `ear${s}`, [side * 0.09, 1.475, -0.05], [0.048, 0.175, 0.028], { color: WHITE, fur: 0.35, k: 0.03, rot: [-0.12, 0, side * -0.13] }),
      ellipsoid(`earIn${s}`, `ear${s}`, [side * 0.092, 1.48, -0.02], [0.026, 0.13, 0.018], { color: PINK, fur: 0.08, paint: true, rot: [-0.12, 0, side * -0.13] }),
    );
  }
  return {
    id: 'rabbit', name: 'Rabbit', fit, bones: bipedBones(B), body: p,
    parts: [
      { kind: 'nose', at: [0, 1.168, 0.238], radius: 0.016, squash: [1.2, 0.8, 0.8], gloss: { color: 0xc98a8a, roughness: 0.25, clearcoat: 0.8 } },
      { kind: 'whiskers', at: [0.05, 1.148, 0.19], length: 0.1, color: 0xe9e1d0 },
      { kind: 'fingers', palm: LOOK.handR, color: PAD, digits: 3 },
    ],
    furLength: 0.03,
    eyes: [
      { pos: [0.07, 1.215, 0.138], radius: 0.03, iris: 0x5a2e22, yaw: 0.4 },
      { pos: [-0.07, 1.215, 0.138], radius: 0.03, iris: 0x5a2e22, yaw: -0.4 },
    ],
    lid: 0xcbbfb0,
    legs: legsOf(B),
    seatRise: 0.1,
    tailBones: 1,
    outfit: { garments: ['brownTrousers', 'oxfordShirt', 'sweaterVest'], accessories: ['spectacles', 'navyBowTie'] },
  };
}
