// The Owl: "the critic". Round and short, wings for arms.
import { capsule, ellipsoid, type Prim, type V3 } from '../sdf';
import type { LimbLook } from './limbs';
import { ARM_DROP, along, bipedBones, legsOf, mirror, SIDES, type Anatomy, type Build, type Fit } from './types';

export function owl(): Anatomy {
  const TAWNY = 0x8a6a45, BARK = 0x5a4530, DISC = 0xe6d7b8, CLAW = 0x6b6250;
  const TAIL: V3[] = [[0, 0.52, -0.12], [0, 0.43, -0.25], [0, 0.37, -0.37]];
  const B: Build = {
    hips: 0.5, spine: 0.62, chest: 0.78, neck: 0.92, head: [0, 0.98, 0.005],
    shoulder: [0.175, 0.88, 0], upperArm: 0.19, foreArm: 0.17,
    hipX: 0.09, hipY: 0.48, kneeY: 0.27, ankleY: 0.075,
    ear: [0.11, 1.25, -0.01], tail: TAIL,
  };
  const LOOK: LimbLook = { color: TAWNY, hand: BARK, foot: CLAW, arm: [0.058, 0.052, 0.046], leg: [0.075, 0.048, 0.032], handR: 0.05, footR: 0.036, footLen: 0.12, fur: 0.9, pawFur: 0 };
  const fit: Fit = {
    build: B,
    hips: { c: [0, 0.52, 0], r: [0.16, 0.11, 0.13] },
    belly: { c: [0, 0.66, 0.02], r: [0.175, 0.15, 0.15] },
    chest: { c: [0, 0.82, 0.015], r: [0.17, 0.13, 0.135] },
    skull: { c: [0, 1.13, 0.02], r: [0.185, 0.165, 0.165] },
    arm: LOOK.arm,
    leg: LOOK.leg,
    neck: { a: [0, 0.9, 0], b: [0, 0.99, 0.01], r: [0.105, 0.1] },
  };
  const p: Prim[] = [
    ellipsoid('hips', 'hips', fit.hips.c, fit.hips.r, { color: TAWNY, fur: 0.8, k: 0.05 }),
    ellipsoid('belly', 'spine', fit.belly.c, fit.belly.r, { color: DISC, fur: 0.8, k: 0.06 }),
    ellipsoid('chest', 'chest', fit.chest.c, fit.chest.r, { color: TAWNY, fur: 0.9, k: 0.06 }),
    capsule('neck', 'neck', fit.neck.a, fit.neck.b, fit.neck.r[0], fit.neck.r[1], { color: TAWNY, fur: 1, k: 0.05 }),
    ellipsoid('skull', 'head', fit.skull.c, fit.skull.r, { color: TAWNY, fur: 0.6, k: 0.04 }),
    ellipsoid('crown', 'head', [0, 1.25, 0.06], [0.1, 0.05, 0.09], { color: BARK, fur: 0.6, paint: true }),
    // One short wedge of tail feathers, rooted inside the hips and moving as a single piece.
    capsule('tailA', 'tail0', [0, 0.53, -0.06], TAIL[1], 0.075, 0.07, { color: TAWNY, fur: 1.2, k: 0.05 }),
    capsule('tailB', 'tail0', TAIL[1], TAIL[2], 0.07, 0.045, { color: BARK, fur: 1.2, k: 0.04 }),
  ];
  for (const [s, side] of SIDES) {
    const x = side * B.hipX;
    const sh = mirror(B.shoulder, side), elbow = along(sh, side, B.upperArm), wrist = along(elbow, side, B.foreArm);
    p.push(
      // The pale discs round the eyes are what make it an owl.
      ellipsoid(`disc${s}`, 'head', [side * 0.08, 1.14, 0.15], [0.09, 0.09, 0.05], { color: DISC, fur: 0.3, paint: true }),
      capsule(`tuft${s}`, `ear${s}`, [side * 0.11, 1.25, -0.01], [side * 0.175, 1.355, -0.04], 0.04, 0.014, { color: BARK, fur: 1.3, k: 0.03 }),
      capsule(`arm${s}`, `arm${s}`, sh, elbow, LOOK.arm[0], LOOK.arm[1], { color: TAWNY, fur: 0.9, k: 0.05 }),
      capsule(`fore${s}`, `fore${s}`, elbow, wrist, LOOK.arm[1], LOOK.arm[2], { color: TAWNY, fur: 0.9, k: 0.03 }),
      ellipsoid(`hand${s}`, `hand${s}`, along(wrist, side, 0.075), [0.11, 0.05, 0.038], { color: BARK, fur: 1.3, k: 0.03, rot: [0, 0, -side * ARM_DROP] }),
      capsule(`thigh${s}`, `thigh${s}`, [x, B.hipY, 0], [x, B.kneeY, 0], LOOK.leg[0], LOOK.leg[1], { color: TAWNY, fur: 0.9, k: 0.05 }),
      capsule(`shin${s}`, `shin${s}`, [x, B.kneeY, 0], [x, B.ankleY, 0], LOOK.leg[1], LOOK.leg[2], { color: CLAW, fur: 0, k: 0.03 }),
      capsule(`foot${s}`, `foot${s}`, [x, 0.04, -0.02], [x, 0.036, LOOK.footLen], 0.036, 0.03, { color: CLAW, fur: 0, k: 0.03 }),
    );
  }
  return {
    id: 'owl', name: 'Owl', fit, bones: bipedBones(B), body: p,
    parts: [
      {
        kind: 'beak',
        cones: [{ at: [0, 1.098, 0.192], radius: 0.03, length: 0.085, segments: 16, rx: Math.PI - 0.55, scale: [0.8, 1, 1] }],
        gloss: { color: 0xc9a24b, roughness: 0.3, clearcoat: 0.6 },
      },
      { kind: 'talons', reach: LOOK.footLen + 0.01, color: 0x2a251d, size: 0.012 },
    ],
    furLength: 0.024,
    eyes: [
      { pos: [0.078, 1.145, 0.15], radius: 0.043, iris: 0xe0a020, yaw: 0.14 },
      { pos: [-0.078, 1.145, 0.15], radius: 0.043, iris: 0xe0a020, yaw: -0.14 },
    ],
    lid: 0xb9a780,
    legs: legsOf(B),
    seatRise: 0.1,
    tailBones: 1,
    tailSeat: 0.5,
    outfit: { garments: ['umberTrousers', 'dressShirt', 'tweedJacket'], accessories: ['monocle', 'mustardBowTie'] },
  };
}
