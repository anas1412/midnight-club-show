// The Bear: "the host". The biggest guest.
import { capsule, ellipsoid, type Prim } from '../sdf';
import { limbs, type LimbLook } from './limbs';
import { bipedBones, legsOf, SIDES, type Anatomy, type Build, type Fit } from './types';

export function bear(): Anatomy {
  const BROWN = 0x6b4a32, TAN = 0xc9a57a, PAW = 0x2e1f17;
  const B: Build = {
    hips: 0.66, spine: 0.8, chest: 0.98, neck: 1.16, head: [0, 1.24, 0.01],
    shoulder: [0.24, 1.12, 0], upperArm: 0.25, foreArm: 0.22,
    hipX: 0.125, hipY: 0.62, kneeY: 0.35, ankleY: 0.1,
    ear: [0.15, 1.56, -0.02], tail: [[0, 0.68, -0.17], [0, 0.69, -0.24]],
  };
  const LOOK: LimbLook = { color: BROWN, hand: PAW, foot: PAW, arm: [0.085, 0.072, 0.062], leg: [0.115, 0.088, 0.068], handR: 0.066, footR: 0.07, footLen: 0.17, fur: 0.7, pawFur: 0.3 };
  const fit: Fit = {
    build: B,
    hips: { c: [0, 0.68, 0], r: [0.22, 0.15, 0.18] },
    belly: { c: [0, 0.86, 0.03], r: [0.24, 0.2, 0.2] },
    chest: { c: [0, 1.06, 0.01], r: [0.23, 0.17, 0.17] },
    skull: { c: [0, 1.42, 0.02], r: [0.2, 0.175, 0.18] },
    arm: LOOK.arm,
    leg: LOOK.leg,
    neck: { a: [0, 1.16, 0], b: [0, 1.27, 0.01], r: [0.1, 0.095] },
  };
  const p: Prim[] = [
    ellipsoid('hips', 'hips', fit.hips.c, fit.hips.r, { color: BROWN, fur: 0.7, k: 0.06 }),
    ellipsoid('belly', 'spine', fit.belly.c, fit.belly.r, { color: BROWN, fur: 0.7, k: 0.07 }),
    ellipsoid('chest', 'chest', fit.chest.c, fit.chest.r, { color: BROWN, fur: 0.8, k: 0.07 }),
    capsule('neck', 'neck', fit.neck.a, fit.neck.b, fit.neck.r[0], fit.neck.r[1], { color: BROWN, fur: 0.9, k: 0.06 }),
    ellipsoid('skull', 'head', fit.skull.c, fit.skull.r, { color: BROWN, fur: 0.6, k: 0.05 }),
    capsule('snout', 'head', [0, 1.385, 0.14], [0, 1.375, 0.255], 0.085, 0.062, { color: TAN, fur: 0.18, k: 0.05 }),
    ellipsoid('tail', 'tail0', [0, 0.69, -0.2], [0.06, 0.055, 0.06], { color: BROWN, fur: 1, k: 0.04 }),
    ...limbs(B, LOOK),
  ];
  for (const [s, side] of SIDES) {
    p.push(
      ellipsoid(`ear${s}`, `ear${s}`, [side * 0.158, 1.585, -0.02], [0.062, 0.062, 0.036], { color: BROWN, fur: 0.5, k: 0.03 }),
      ellipsoid(`earIn${s}`, `ear${s}`, [side * 0.158, 1.582, 0.012], [0.036, 0.036, 0.02], { color: TAN, fur: 0.2, paint: true }),
    );
  }
  return {
    id: 'bear', name: 'Bear', fit, bones: bipedBones(B), body: p,
    parts: [
      { kind: 'nose', at: [0, 1.39, 0.31], radius: 0.032, squash: [1.15, 0.85, 0.9], gloss: { color: 0x120c0a, roughness: 0.25, clearcoat: 0.8 } },
      { kind: 'fingers', palm: LOOK.handR, color: PAW, digits: 3 },
    ],
    furLength: 0.034,
    eyes: [
      { pos: [0.078, 1.455, 0.172], radius: 0.025, iris: 0x3a2414, yaw: 0.3 },
      { pos: [-0.078, 1.455, 0.172], radius: 0.025, iris: 0x3a2414, yaw: -0.3 },
    ],
    lid: 0x553a27,
    legs: legsOf(B),
    seatRise: 0.12,
    tailBones: 1,
    outfit: { garments: ['tweedTrousers', 'dressShirt', 'smokingJacket'], accessories: ['fez', 'blackBowTie'] },
  };
}
