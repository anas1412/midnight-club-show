// The Crow: "the impresario". Sleek black feathers, wings for arms.
import { capsule, ellipsoid, type Prim, type V3 } from '../sdf';
import { ARM_DROP, along, bipedBones, legsOf, mirror, SIDES, type Anatomy, type Build, type Fit } from './types';

export function crow(): Anatomy {
  const INK = 0x2a2c3a, SLATE = 0x40455a, FACE = 0x5f6682, LEG = 0x4a4640;
  const TAIL: V3[] = [[0, 0.6, -0.1], [0, 0.5, -0.26], [0, 0.43, -0.42]];
  const B: Build = {
    hips: 0.58, spine: 0.7, chest: 0.86, neck: 1.0, head: [0, 1.09, 0.005],
    shoulder: [0.16, 0.97, 0], upperArm: 0.22, foreArm: 0.2,
    hipX: 0.085, hipY: 0.56, kneeY: 0.32, ankleY: 0.085,
    tail: TAIL,
  };
  const fit: Fit = {
    build: B,
    hips: { c: [0, 0.59, 0], r: [0.14, 0.1, 0.11] },
    belly: { c: [0, 0.74, 0.015], r: [0.14, 0.13, 0.12] },
    chest: { c: [0, 0.9, 0.025], r: [0.155, 0.14, 0.13] },
    skull: { c: [0, 1.22, 0.02], r: [0.135, 0.13, 0.14] },
    arm: [0.055, 0.05, 0.045],
    leg: [0.068, 0.045, 0.032],
    neck: { a: [0, 0.98, 0], b: [0, 1.11, 0.01], r: [0.07, 0.065] },
  };
  const p: Prim[] = [
    ellipsoid('hips', 'hips', fit.hips.c, fit.hips.r, { color: INK, fur: 0.7, k: 0.05 }),
    ellipsoid('belly', 'spine', fit.belly.c, fit.belly.r, { color: INK, fur: 0.7, k: 0.06 }),
    ellipsoid('chest', 'chest', fit.chest.c, fit.chest.r, { color: INK, fur: 0.8, k: 0.06 }),
    capsule('neck', 'neck', fit.neck.a, fit.neck.b, fit.neck.r[0], fit.neck.r[1], { color: INK, fur: 1, k: 0.05 }),
    ellipsoid('skull', 'head', fit.skull.c, fit.skull.r, { color: INK, fur: 0.5, k: 0.04 }),
    capsule('brow', 'head', [0, 1.21, 0.1], [0, 1.195, 0.17], 0.07, 0.052, { color: INK, fur: 0.2, k: 0.05 }),
    // Smooth swept-back feathers on the nape, and a paler throat so the head is not one dark mass.
    ellipsoid('nape', 'head', [0, 1.245, -0.095], [0.1, 0.095, 0.09], { color: SLATE, fur: 1.1, k: 0.05, rot: [0.5, 0, 0] }),
    ellipsoid('hackle', 'neck', [0, 1.1, 0.07], [0.085, 0.08, 0.06], { color: FACE, fur: 1.2, paint: true }),
    // One wedge of tail feathers, rooted inside the hips and moving as a single piece.
    capsule('tailA', 'tail0', [0, 0.61, -0.05], TAIL[1], 0.07, 0.068, { color: INK, fur: 1.2, k: 0.05 }),
    capsule('tailB', 'tail0', TAIL[1], TAIL[2], 0.068, 0.04, { color: SLATE, fur: 1.3, k: 0.04 }),
  ];
  for (const [s, side] of SIDES) {
    const sh = mirror(B.shoulder, side), elbow = along(sh, side, B.upperArm), wrist = along(elbow, side, B.foreArm);
    const mid = along(elbow, side, B.foreArm * 0.5), tip = along(wrist, side, 0.07);
    p.push(
      ellipsoid(`face${s}`, 'head', [side * 0.085, 1.245, 0.11], [0.065, 0.055, 0.06], { color: FACE, fur: 0.5, paint: true }),
      capsule(`arm${s}`, `arm${s}`, sh, elbow, fit.arm[0], fit.arm[1], { color: INK, fur: 0.8, k: 0.05 }),
      capsule(`fore${s}`, `fore${s}`, elbow, wrist, fit.arm[1], fit.arm[2], { color: INK, fur: 0.9, k: 0.03 }),
      // Flight feathers hang under the forearm; the wing tip stands in for a hand.
      ellipsoid(`quill${s}`, `fore${s}`, [mid[0], mid[1] - 0.045, mid[2] - 0.01], [0.115, 0.05, 0.032], { color: INK, fur: 1.2, k: 0.03, rot: [0, 0, -side * ARM_DROP] }),
      ellipsoid(`hand${s}`, `hand${s}`, tip, [0.105, 0.048, 0.036], { color: SLATE, fur: 1.3, k: 0.03, rot: [0, 0, -side * ARM_DROP] }),
      capsule(`thigh${s}`, `thigh${s}`, [side * B.hipX, B.hipY, 0], [side * B.hipX, B.kneeY, 0], fit.leg[0], fit.leg[1], { color: INK, fur: 0.8, k: 0.05 }),
      capsule(`shin${s}`, `shin${s}`, [side * B.hipX, B.kneeY, 0], [side * B.hipX, B.ankleY, 0], fit.leg[1], fit.leg[2], { color: LEG, fur: 0, k: 0.03 }),
      capsule(`foot${s}`, `foot${s}`, [side * B.hipX, 0.04, -0.02], [side * 0.09, 0.036, 0.13], 0.036, 0.03, { color: LEG, fur: 0, k: 0.03 }),
    );
  }
  return {
    id: 'crow', name: 'Crow', fit, bones: bipedBones(B), body: p,
    parts: [
      {
        kind: 'beak',
        cones: [
          { at: [0, 1.186, 0.262], radius: 0.055, length: 0.21, segments: 24, rx: Math.PI / 2 + 0.1, scale: [0.82, 1, 1] },
          { at: [0, 1.166, 0.225], radius: 0.04, length: 0.15, segments: 20, rx: Math.PI / 2 + 0.2, scale: [0.8, 1, 0.7] },
        ],
        gloss: { color: 0x16161b, roughness: 0.28, clearcoat: 0.7, clearcoatRoughness: 0.2 },
      },
      { kind: 'talons', reach: 0.14, color: 0x1c1b18, size: 0.012 },
    ],
    furLength: 0.02,
    eyes: [
      { pos: [0.07, 1.25, 0.125], radius: 0.028, iris: 0xd9d3ad, yaw: 0.45 },
      { pos: [-0.07, 1.25, 0.125], radius: 0.028, iris: 0xd9d3ad, yaw: -0.45 },
    ],
    lid: 0x24252c,
    legs: legsOf(B),
    seatRise: 0.1,
    tailBones: 1,
    tailSeat: 0.5,
    outfit: { garments: ['stripedTrousers', 'mustardWaistcoat', 'cravat'], accessories: ['bowler'] },
  };
}
