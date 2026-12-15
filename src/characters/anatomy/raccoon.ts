// The Raccoon: "the card sharp". Stocky, masked, ringed tail.
import { capsule, ellipsoid, type Prim, type V3 } from '../sdf';
import { limbs, type LimbLook } from './limbs';
import { bipedBones, legsOf, SIDES, type Anatomy, type Build, type Fit } from './types';

export function raccoon(): Anatomy {
  const GREY = 0x827c75, DARK = 0x2b2624, PALE = 0xe4dccf;
  const TAIL: V3[] = [[0, 0.54, -0.1], [0, 0.5, -0.24], [0, 0.5, -0.38], [0, 0.55, -0.52], [0, 0.64, -0.63], [0, 0.74, -0.7]];
  const TAIL_R = [0.05, 0.075, 0.085, 0.08, 0.065, 0.035];
  const B: Build = {
    hips: 0.52, spine: 0.63, chest: 0.78, neck: 0.92, head: [0, 1.0, 0.005],
    shoulder: [0.16, 0.88, 0], upperArm: 0.19, foreArm: 0.18,
    hipX: 0.09, hipY: 0.5, kneeY: 0.28, ankleY: 0.08,
    ear: [0.125, 1.25, -0.02], tail: TAIL,
  };
  const LOOK: LimbLook = { color: GREY, hand: DARK, foot: DARK, arm: [0.056, 0.047, 0.04], leg: [0.078, 0.058, 0.044], handR: 0.044, footR: 0.048, footLen: 0.13, fur: 0.65, pawFur: 0.2 };
  const fit: Fit = {
    build: B,
    hips: { c: [0, 0.54, 0], r: [0.155, 0.105, 0.125] },
    belly: { c: [0, 0.67, 0.015], r: [0.16, 0.14, 0.135] },
    chest: { c: [0, 0.82, 0.005], r: [0.155, 0.125, 0.12] },
    skull: { c: [0, 1.14, 0.02], r: [0.17, 0.135, 0.15] },
    arm: LOOK.arm,
    leg: LOOK.leg,
    neck: { a: [0, 0.9, 0], b: [0, 1.02, 0.01], r: [0.07, 0.066] },
  };
  const p: Prim[] = [
    ellipsoid('hips', 'hips', fit.hips.c, fit.hips.r, { color: GREY, fur: 0.7, k: 0.05 }),
    ellipsoid('belly', 'spine', fit.belly.c, fit.belly.r, { color: GREY, fur: 0.7, k: 0.06 }),
    ellipsoid('chest', 'chest', fit.chest.c, fit.chest.r, { color: GREY, fur: 0.8, k: 0.06 }),
    capsule('neck', 'neck', fit.neck.a, fit.neck.b, fit.neck.r[0], fit.neck.r[1], { color: GREY, fur: 0.9, k: 0.05 }),
    ellipsoid('skull', 'head', fit.skull.c, fit.skull.r, { color: GREY, fur: 0.5, k: 0.04 }),
    capsule('snout', 'head', [0, 1.115, 0.12], [0, 1.1, 0.235], 0.062, 0.03, { color: PALE, fur: 0.14, k: 0.05 }),
    ellipsoid('brow', 'head', [0, 1.215, 0.13], [0.15, 0.022, 0.05], { color: PALE, fur: 0.4, paint: true }),
    ...limbs(B, LOOK),
  ];
  // Ringed tail: alternating bands.
  for (let i = 0; i < TAIL.length - 1; i++) p.push(capsule(`tail${i}`, `tail${i}`, TAIL[i], TAIL[i + 1], TAIL_R[i], TAIL_R[i + 1], { color: i % 2 ? DARK : GREY, fur: 1.4, k: 0.05 }));
  for (const [s, side] of SIDES) {
    p.push(
      ellipsoid(`mask${s}`, 'head', [side * 0.082, 1.158, 0.135], [0.075, 0.042, 0.06], { color: DARK, fur: 0.3, paint: true, rot: [0, 0, side * -0.3] }),
      ellipsoid(`cheek${s}`, 'head', [side * 0.15, 1.085, 0.035], [0.08, 0.058, 0.075], { color: PALE, fur: 1.2, k: 0.05, rot: [0, 0, side * -0.45] }),
      ellipsoid(`ear${s}`, `ear${s}`, [side * 0.132, 1.272, -0.02], [0.052, 0.056, 0.03], { color: DARK, fur: 0.35, k: 0.03 }),
      ellipsoid(`earRim${s}`, `ear${s}`, [side * 0.14, 1.3, -0.02], [0.04, 0.03, 0.035], { color: PALE, fur: 0.35, paint: true }),
    );
  }
  return {
    id: 'raccoon', name: 'Raccoon', fit, bones: bipedBones(B), body: p,
    parts: [
      { kind: 'nose', at: [0, 1.106, 0.262], radius: 0.02, squash: [1.15, 0.85, 0.9], gloss: { color: 0x120c0a, roughness: 0.25, clearcoat: 0.8 } },
      { kind: 'whiskers', at: [0.045, 1.095, 0.215], length: 0.1, color: 0xe9e1d0 },
      { kind: 'fingers', palm: LOOK.handR, color: DARK, digits: 3 },
    ],
    furLength: 0.03,
    eyes: [
      { pos: [0.074, 1.16, 0.146], radius: 0.027, iris: 0x4a2f18, yaw: 0.35 },
      { pos: [-0.074, 1.16, 0.146], radius: 0.027, iris: 0x4a2f18, yaw: -0.35 },
    ],
    lid: 0x221d1b,
    legs: legsOf(B),
    seatRise: 0.095,
    tailBones: TAIL.length - 1,
    outfit: { garments: ['slateTrousers', 'stripedShirt', 'blackWaistcoat'], accessories: ['eyeshade', 'sleeveGarters'] },
  };
}
