// The Rat: "the bookie". Small and quick.
import { capsule, ellipsoid, type Prim, type V3 } from '../sdf';
import { along, bipedBones, legsOf, mirror, SIDES, type Anatomy, type Build, type Fit } from './types';

export function rat(): Anatomy {
  const GREY = 0x7d6c5f, CREAM = 0xdccfbb, PINK = 0xd7a096;
  const TAIL: V3[] = [[0, 0.5, -0.08], [0, 0.43, -0.2], [0, 0.33, -0.31], [0, 0.24, -0.43], [0, 0.2, -0.57], [0, 0.23, -0.7], [0, 0.31, -0.79]];
  const TAIL_R = [0.036, 0.034, 0.031, 0.028, 0.025, 0.022, 0.02];
  const B: Build = {
    hips: 0.49, spine: 0.59, chest: 0.72, neck: 0.85, head: [0, 0.925, 0.005],
    shoulder: [0.135, 0.82, 0], upperArm: 0.185, foreArm: 0.17,
    hipX: 0.075, hipY: 0.47, kneeY: 0.27, ankleY: 0.075,
    ear: [0.115, 1.12, -0.02], tail: TAIL,
  };
  const fit: Fit = {
    build: B,
    hips: { c: [0, 0.5, 0], r: [0.125, 0.09, 0.1] },
    belly: { c: [0, 0.62, 0.01], r: [0.13, 0.125, 0.115] },
    chest: { c: [0, 0.76, 0], r: [0.125, 0.11, 0.1] },
    skull: { c: [0, 1.05, 0.02], r: [0.14, 0.125, 0.135] },
    arm: [0.045, 0.038, 0.032],
    leg: [0.062, 0.046, 0.036],
    neck: { a: [0, 0.84, 0], b: [0, 0.94, 0.01], r: [0.058, 0.055] },
  };
  const p: Prim[] = [
    ellipsoid('hips', 'hips', fit.hips.c, fit.hips.r, { color: GREY, fur: 0.6, k: 0.05 }),
    ellipsoid('belly', 'spine', fit.belly.c, fit.belly.r, { color: GREY, fur: 0.6, k: 0.06 }),
    ellipsoid('chest', 'chest', fit.chest.c, fit.chest.r, { color: GREY, fur: 0.7, k: 0.06 }),
    capsule('neck', 'neck', fit.neck.a, fit.neck.b, fit.neck.r[0], fit.neck.r[1], { color: CREAM, fur: 0.7, k: 0.05 }),
    ellipsoid('skull', 'head', fit.skull.c, fit.skull.r, { color: GREY, fur: 0.45, k: 0.04 }),
    capsule('snout', 'head', [0, 1.04, 0.11], [0, 1.025, 0.275], 0.066, 0.026, { color: GREY, fur: 0.12, k: 0.05 }),
    ellipsoid('muzzle', 'head', [0, 0.995, 0.19], [0.06, 0.04, 0.11], { color: CREAM, fur: 0.12, paint: true }),
    ellipsoid('bib', 'head', [0, 0.92, 0.09], [0.09, 0.08, 0.08], { color: CREAM, fur: 0.8, paint: true }),
  ];
  for (let i = 0; i < TAIL.length - 1; i++) p.push(capsule(`tail${i}`, `tail${i}`, TAIL[i], TAIL[i + 1], TAIL_R[i], TAIL_R[i + 1], { color: PINK, fur: 0.03, k: 0.03 }));
  for (const [s, side] of SIDES) {
    const sh = mirror(B.shoulder, side), elbow = along(sh, side, B.upperArm), wrist = along(elbow, side, B.foreArm);
    p.push(
      ellipsoid(`ear${s}`, `ear${s}`, [side * 0.152, 1.165, -0.02], [0.078, 0.078, 0.03], { color: GREY, fur: 0.12, k: 0.025, rot: [0, side * -0.35, side * -0.15] }),
      ellipsoid(`earIn${s}`, `ear${s}`, [side * 0.158, 1.165, 0.012], [0.055, 0.055, 0.022], { color: PINK, fur: 0.04, paint: true, rot: [0, side * -0.35, 0] }),
      capsule(`arm${s}`, `arm${s}`, sh, elbow, fit.arm[0], fit.arm[1], { color: GREY, fur: 0.5, k: 0.05 }),
      capsule(`fore${s}`, `fore${s}`, elbow, wrist, fit.arm[1], fit.arm[2], { color: GREY, fur: 0.45, k: 0.03 }),
      capsule(`hand${s}`, `hand${s}`, along(wrist, side, 0.01), along(wrist, side, 0.07), 0.036, 0.038, { color: PINK, fur: 0.06, k: 0.03 }),
      capsule(`thigh${s}`, `thigh${s}`, [side * B.hipX, B.hipY, 0], [side * B.hipX, B.kneeY, 0], fit.leg[0], fit.leg[1], { color: GREY, fur: 0.6, k: 0.05 }),
      capsule(`shin${s}`, `shin${s}`, [side * B.hipX, B.kneeY, 0], [side * B.hipX, B.ankleY, 0], fit.leg[1], fit.leg[2], { color: GREY, fur: 0.45, k: 0.03 }),
      capsule(`foot${s}`, `foot${s}`, [side * B.hipX, 0.042, -0.01], [side * 0.08, 0.038, 0.115], 0.04, 0.034, { color: PINK, fur: 0.06, k: 0.03 }),
    );
  }
  return {
    id: 'rat', name: 'Rat', fit, bones: bipedBones(B), body: p,
    parts: [
      { kind: 'nose', at: [0, 1.03, 0.298], radius: 0.017, squash: [1, 1, 1], gloss: { color: 0xc97f80, roughness: 0.3, clearcoat: 0.6 } },
      { kind: 'teeth', at: [0, 0.994, 0.256], size: [0.026, 0.024, 0.008], round: 0.003, rx: 0.15 },
      { kind: 'whiskers', at: [0.0285, 1.018, 0.245], length: 0.11, color: 0xe9e1d0 },
    ],
    furLength: 0.022,
    eyes: [
      { pos: [0.062, 1.075, 0.128], radius: 0.026, iris: 0x2a1a14, yaw: 0.4 },
      { pos: [-0.062, 1.075, 0.128], radius: 0.026, iris: 0x2a1a14, yaw: -0.4 },
    ],
    lid: 0x65564b,
    legs: legsOf(B),
    seatRise: 0.09,
    tailBones: TAIL.length - 1,
    tailSeat: 0.7,
    outfit: { garments: ['workTrousers', 'rolledShirt', 'waistcoat'], accessories: ['flatCap'] },
  };
}
