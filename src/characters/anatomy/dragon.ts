// The Dragon: "the illusionist". Violet hide, ivory horns, small wings.
import { capsule, ellipsoid, type Prim, type V3 } from '../sdf';
import { limbs, type LimbLook } from './limbs';
import { bipedBones, legsOf, SIDES, type Anatomy, type Build, type Fit } from './types';

export function dragon(): Anatomy {
  const VIOLET = 0x6a3f9a, DEEP = 0x432767, LILAC = 0xcdb7e0, IVORY = 0xe9dfc8, PLUM = 0x8a4a86;
  const TAIL: V3[] = [[0, 0.6, -0.1], [0, 0.52, -0.26], [0, 0.42, -0.44], [0, 0.36, -0.63], [0, 0.4, -0.82], [0, 0.52, -0.96]];
  const TAIL_R = [0.09, 0.075, 0.058, 0.042, 0.03, 0.022];
  const B: Build = {
    hips: 0.6, spine: 0.72, chest: 0.89, neck: 1.05, head: [0, 1.16, 0.01],
    shoulder: [0.175, 1.0, 0], upperArm: 0.22, foreArm: 0.2,
    hipX: 0.095, hipY: 0.58, kneeY: 0.33, ankleY: 0.09,
    tail: TAIL,
  };
  const LOOK: LimbLook = { color: VIOLET, hand: DEEP, foot: DEEP, arm: [0.058, 0.048, 0.042], leg: [0.082, 0.06, 0.048], handR: 0.045, footR: 0.05, footLen: 0.15, fur: 0, pawFur: 0 };
  const fit: Fit = {
    build: B,
    hips: { c: [0, 0.62, 0], r: [0.15, 0.11, 0.125] },
    belly: { c: [0, 0.77, 0.015], r: [0.145, 0.14, 0.12] },
    chest: { c: [0, 0.94, 0.005], r: [0.16, 0.135, 0.118] },
    skull: { c: [0, 1.28, 0.02], r: [0.135, 0.115, 0.14] },
    arm: LOOK.arm,
    leg: LOOK.leg,
    neck: { a: [0, 1.03, 0], b: [0, 1.18, 0.015], r: [0.07, 0.066] },
  };
  const hide = { color: VIOLET, fur: 0 };
  const p: Prim[] = [
    ellipsoid('hips', 'hips', fit.hips.c, fit.hips.r, { ...hide, k: 0.05 }),
    ellipsoid('belly', 'spine', fit.belly.c, fit.belly.r, { ...hide, k: 0.06 }),
    ellipsoid('chest', 'chest', fit.chest.c, fit.chest.r, { ...hide, k: 0.06 }),
    capsule('neck', 'neck', fit.neck.a, fit.neck.b, fit.neck.r[0], fit.neck.r[1], { ...hide, k: 0.05 }),
    ellipsoid('skull', 'head', fit.skull.c, fit.skull.r, { ...hide, k: 0.04 }),
    ellipsoid('snout', 'head', [0, 1.255, 0.2], [0.078, 0.06, 0.125], { ...hide, k: 0.05 }),
    ellipsoid('jaw', 'head', [0, 1.212, 0.17], [0.062, 0.03, 0.11], { color: LILAC, fur: 0, k: 0.02 }),
    ellipsoid('throat', 'head', [0, 1.13, 0.07], [0.07, 0.11, 0.05], { color: LILAC, fur: 0, paint: true }),
    ...limbs(B, LOOK),
  ];
  for (let i = 0; i < TAIL.length - 1; i++) p.push(capsule(`tail${i}`, `tail${i}`, TAIL[i], TAIL[i + 1], TAIL_R[i], TAIL_R[i + 1], { color: i > 2 ? DEEP : VIOLET, fur: 0, k: 0.05 }));
  for (const [s, side] of SIDES) {
    p.push(
      ellipsoid(`brow${s}`, 'head', [side * 0.072, 1.348, 0.095], [0.052, 0.028, 0.055], { color: DEEP, fur: 0, k: 0.03 }),
      ellipsoid(`nostril${s}`, 'head', [side * 0.034, 1.288, 0.3], [0.026, 0.024, 0.028], { color: DEEP, fur: 0, k: 0.025 }),
    );
  }
  return {
    id: 'dragon', name: 'Dragon', fit, bones: bipedBones(B), body: p,
    parts: [
      // The horns grow from the sides of the head and sweep back, clear of a hat's brim.
      { kind: 'horns', path: [[0.115, 1.3, -0.05], [0.2, 1.35, -0.11], [0.225, 1.45, -0.2], [0.21, 1.51, -0.29]], radius: 0.03, gloss: { color: IVORY, roughness: 0.4, clearcoat: 0.3 } },
      // The dark of the nostrils.
      { kind: 'studs', at: [0.036, 1.296, 0.326], radius: 0.006, color: 0x1e1230, roughness: 0.6 },
      // Rooted on the shoulder blades and swept back and out, the same on both sides.
      {
        kind: 'wings', root: [0.055, 0.99, -0.14], yaw: 1.0, roll: 0.12, scale: 1.2,
        outline: [{ to: [0, 0] }, { to: [0.1, 0.2] }, { to: [0.34, 0.26] }, { via: [0.27, 0.12], to: [0.3, -0.02] }, { via: [0.21, 0.02], to: [0.2, -0.12] }, { via: [0.12, -0.06], to: [0.08, -0.2] }, { via: [0.05, -0.08], to: [0, 0] }],
        hub: [0.1, 0.2], fingers: [[0.34, 0.26], [0.3, -0.02], [0.2, -0.12], [0.08, -0.2]],
        membrane: PLUM, strut: DEEP,
      },
      { kind: 'spines', color: DEEP, neck: { count: 3, y: 1.06, z: -0.068, step: 0.045 }, tail: { joints: TAIL, radii: TAIL_R }, spade: { radius: 0.06, length: 0.12 } },
      { kind: 'fingers', palm: LOOK.handR, color: DEEP, digits: 3 },
    ],
    furLength: 0,
    scales: 58,
    eyes: [
      { pos: [0.072, 1.31, 0.122], radius: 0.028, iris: 0x3fc4b0, yaw: 0.35 },
      { pos: [-0.072, 1.31, 0.122], radius: 0.028, iris: 0x3fc4b0, yaw: -0.35 },
    ],
    lid: 0x3a2259,
    legs: legsOf(B),
    seatRise: 0.1,
    tailBones: TAIL.length - 1,
    tailSeat: 0.4,
    outfit: { garments: ['eveningTrousers', 'whiteShirt', 'tailcoat'], accessories: ['topHat', 'whiteTie'] },
  };
}
