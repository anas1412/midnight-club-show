// The Fox: "the dapper gent". Lean, with a huge tail.
import { capsule, ellipsoid, type Prim, type V3 } from '../sdf';
import { along, bipedBones, legsOf, mirror, SIDES, type Anatomy, type Build, type Fit } from './types';

export function fox(): Anatomy {
  const RUST = 0xb8643a, CREAM = 0xf1e3cc, SOCK = 0x2e1c14;
  const TAIL: V3[] = [[0, 0.64, -0.09], [0, 0.62, -0.24], [0, 0.66, -0.4], [0, 0.76, -0.54], [0, 0.9, -0.62], [0, 1.02, -0.64]];
  const TAIL_R = [0.05, 0.085, 0.11, 0.105, 0.07, 0.03];
  const B: Build = {
    hips: 0.62, spine: 0.74, chest: 0.9, neck: 1.06, head: [0, 1.15, 0.005],
    shoulder: [0.17, 1.02, 0], upperArm: 0.23, foreArm: 0.21,
    hipX: 0.09, hipY: 0.6, kneeY: 0.34, ankleY: 0.09,
    ear: [0.115, 1.41, -0.04], tail: TAIL,
  };
  const fit: Fit = {
    build: B,
    hips: { c: [0, 0.63, 0], r: [0.14, 0.1, 0.105] },
    belly: { c: [0, 0.78, 0.005], r: [0.13, 0.13, 0.1] },
    chest: { c: [0, 0.95, 0], r: [0.15, 0.13, 0.11] },
    skull: { c: [0, 1.3, 0.02], r: [0.17, 0.15, 0.16] },
    arm: [0.052, 0.043, 0.036],
    leg: [0.07, 0.052, 0.04],
    neck: { a: [0, 1.04, 0], b: [0, 1.17, 0.01], r: [0.065, 0.06] },
  };
  const p: Prim[] = [
    ellipsoid('hips', 'hips', fit.hips.c, fit.hips.r, { color: RUST, fur: 0.6, k: 0.05 }),
    ellipsoid('belly', 'spine', fit.belly.c, fit.belly.r, { color: RUST, fur: 0.6, k: 0.06 }),
    ellipsoid('chest', 'chest', fit.chest.c, fit.chest.r, { color: RUST, fur: 0.7, k: 0.06 }),
    capsule('neck', 'neck', fit.neck.a, fit.neck.b, fit.neck.r[0], fit.neck.r[1], { color: CREAM, fur: 0.8, k: 0.05 }),
    ellipsoid('skull', 'head', fit.skull.c, fit.skull.r, { color: RUST, fur: 0.4, k: 0.04 }),
    capsule('snout', 'head', [0, 1.275, 0.13], [0, 1.262, 0.3], 0.07, 0.032, { color: RUST, fur: 0.14, k: 0.05 }),
    ellipsoid('muzzle', 'head', [0, 1.222, 0.21], [0.065, 0.045, 0.125], { color: CREAM, fur: 0.14, paint: true }),
    ellipsoid('bib', 'head', [0, 1.14, 0.1], [0.11, 0.1, 0.09], { color: CREAM, fur: 0.9, paint: true }),
  ];
  for (let i = 0; i < 5; i++) {
    p.push(capsule(`tail${i}`, `tail${i}`, TAIL[i], TAIL[i + 1], TAIL_R[i], TAIL_R[i + 1], { color: i === 4 ? CREAM : RUST, fur: 1.5, k: 0.05 }));
  }
  p.push(ellipsoid('tailTip', 'tail4', [0, 0.99, -0.64], [0.09, 0.1, 0.09], { color: CREAM, fur: 1.5, paint: true }));
  for (const [s, side] of SIDES) {
    const sh = mirror(B.shoulder, side), elbow = along(sh, side, B.upperArm), wrist = along(elbow, side, B.foreArm);
    p.push(
      ellipsoid(`cheek${s}`, 'head', [side * 0.135, 1.24, 0.03], [0.085, 0.06, 0.08], { color: CREAM, fur: 1.1, k: 0.05, rot: [0, 0, side * -0.5] }),
      capsule(`ear${s}`, `ear${s}`, [side * 0.112, 1.415, -0.04], [side * 0.162, 1.6, -0.055], 0.064, 0.02, { color: RUST, fur: 0.3, k: 0.03 }),
      ellipsoid(`earIn${s}`, `ear${s}`, [side * 0.128, 1.485, 0.012], [0.03, 0.065, 0.022], { color: CREAM, fur: 0.3, paint: true, rot: [0, 0, side * -0.26] }),
      ellipsoid(`earTip${s}`, `ear${s}`, [side * 0.166, 1.615, -0.056], [0.042, 0.045, 0.042], { color: SOCK, fur: 0.3, paint: true }),
      capsule(`arm${s}`, `arm${s}`, sh, elbow, fit.arm[0], fit.arm[1], { color: RUST, fur: 0.55, k: 0.05 }),
      capsule(`fore${s}`, `fore${s}`, elbow, wrist, fit.arm[1], fit.arm[2], { color: RUST, fur: 0.5, k: 0.03 }),
      capsule(`hand${s}`, `hand${s}`, along(wrist, side, 0.01), along(wrist, side, 0.085), 0.042, 0.044, { color: SOCK, fur: 0.22, k: 0.03 }),
      capsule(`thigh${s}`, `thigh${s}`, [side * B.hipX, B.hipY, 0], [side * B.hipX, B.kneeY, 0], fit.leg[0], fit.leg[1], { color: RUST, fur: 0.6, k: 0.05 }),
      capsule(`shin${s}`, `shin${s}`, [side * B.hipX, B.kneeY, 0], [side * B.hipX, B.ankleY, 0], fit.leg[1], fit.leg[2], { color: RUST, fur: 0.5, k: 0.03 }),
      capsule(`foot${s}`, `foot${s}`, [side * B.hipX, 0.048, -0.01], [side * B.hipX, 0.042, 0.125], 0.047, 0.04, { color: SOCK, fur: 0.2, k: 0.03 }),
    );
  }
  return {
    id: 'fox', name: 'Fox', fit, bones: bipedBones(B), body: p,
    parts: [{ kind: 'nose', at: [0, 1.27, 0.33], radius: 0.025, squash: [1.15, 0.85, 0.9], gloss: { color: 0x120c0a, roughness: 0.25, clearcoat: 0.8 } }],
    furLength: 0.03,
    eyes: [
      { pos: [0.074, 1.335, 0.146], radius: 0.033, iris: 0xd9902a, yaw: 0.32 },
      { pos: [-0.074, 1.335, 0.146], radius: 0.033, iris: 0xd9902a, yaw: -0.32 },
    ],
    lid: 0x8f4a2a,
    legs: legsOf(B),
    seatRise: 0.1,
    tailBones: 5,
    outfit: { garments: ['suitTrousers', 'dressShirt', 'suitJacket'], accessories: ['boater', 'bowTie'] },
  };
}
