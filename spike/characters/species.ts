// The species: each one's bones, body shapes, eyes and measurements, without clothes or
// accessories (those are in garments.ts and accessories.ts). The numbers are the game's own
// (src/characters/cast/fox.ts, rat.ts); only the clothes have moved out. Worker-safe: plain data.
import { capsule, ellipsoid, type Prim, type V3 } from '../../src/characters/sdf';
import { along, bipedBones, mirror, SIDES, type Anatomy, type Build, type Fit, type SpeciesId } from './anatomy';

// --- The Fox: "the dapper gent". Lean, with a huge tail.
function fox(): Anatomy {
  const RUST = 0xb8643a, CREAM = 0xf1e3cc, SOCK = 0x2e1c14;
  const TAIL: V3[] = [[0, 0.64, -0.09], [0, 0.62, -0.24], [0, 0.66, -0.4], [0, 0.76, -0.54], [0, 0.9, -0.62], [0, 1.02, -0.64]];
  const TAIL_R = [0.05, 0.085, 0.11, 0.105, 0.07, 0.03];
  // fox.ts lists its bones by hand; they are the standard biped's, at these joints.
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
    furLength: 0.03,
    eyes: [
      { pos: [0.074, 1.335, 0.146], radius: 0.033, iris: 0xd9902a, yaw: 0.32 },
      { pos: [-0.074, 1.335, 0.146], radius: 0.033, iris: 0xd9902a, yaw: -0.32 },
    ],
    lid: 0x8f4a2a,
    legs: { thigh: B.hipY - B.kneeY, shin: B.kneeY - B.ankleY, ankle: B.ankleY, hipWidth: B.hipX },
    seatRise: 0.1,
    tailBones: 5,
    outfit: { garments: ['suitTrousers', 'dressShirt', 'suitJacket'], accessories: ['boater', 'bowTie'] },
  };
}

// --- The Rat: "the bookie". Small and quick.
function rat(): Anatomy {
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
    furLength: 0.022,
    eyes: [
      { pos: [0.062, 1.075, 0.128], radius: 0.026, iris: 0x2a1a14, yaw: 0.4 },
      { pos: [-0.062, 1.075, 0.128], radius: 0.026, iris: 0x2a1a14, yaw: -0.4 },
    ],
    lid: 0x65564b,
    legs: { thigh: B.hipY - B.kneeY, shin: B.kneeY - B.ankleY, ankle: B.ankleY, hipWidth: B.hipX },
    seatRise: 0.09,
    tailBones: TAIL.length - 1,
    tailSeat: 0.7,
    outfit: { garments: ['workTrousers', 'rolledShirt', 'waistcoat'], accessories: ['flatCap'] },
  };
}

/** Every species ported so far. Each call makes a fresh body (prims carry closures, so they are not shared). */
export const SPECIES: Record<SpeciesId, () => Anatomy> = { fox, rat };
