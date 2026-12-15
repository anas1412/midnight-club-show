import { ConeGeometry, MeshPhysicalMaterial } from 'three';
import { add } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import type { Rig } from '../rig';
import { capsule, ellipsoid, type Prim, type V3 } from '../sdf';
import type { GarmentSpec } from '../spec';
import type { DressedSpec } from '../dressed';
import { brow, dome, oval, pressed, seat, type Brow } from './hats';
import { ARM_DROP, along, ball, bipedBones, mirror, talons, type Build } from './build';

/** The Crow: "the impresario". Sleek black feathers, wings for arms. Bowler hat, mustard waistcoat, cravat. */
const INK = 0x2a2c3a, SLATE = 0x40455a, FACE = 0x5f6682, LEG = 0x4a4640;
const STRIPE_GREY = 0x45464c, MUSTARD = 0xb98a2e, OXBLOOD = 0x6e1423;

/** Where the hat band sits, and the room it leaves for the feathers pressed under it. */
const BAND = 1.3, PAD = 0.006;

const TAIL: V3[] = [[0, 0.6, -0.1], [0, 0.5, -0.26], [0, 0.43, -0.42]];
const B: Build = {
  hips: 0.58, spine: 0.7, chest: 0.86, neck: 1.0, head: [0, 1.09, 0.005],
  shoulder: [0.16, 0.97, 0], upperArm: 0.22, foreArm: 0.2,
  hipX: 0.085, hipY: 0.56, kneeY: 0.32, ankleY: 0.085,
  tail: TAIL,
};

function body(): Prim[] {
  const p: Prim[] = [
    ellipsoid('hips', 'hips', [0, 0.59, 0], [0.14, 0.1, 0.11], { color: INK, fur: 0.7, k: 0.05 }),
    ellipsoid('belly', 'spine', [0, 0.74, 0.015], [0.14, 0.13, 0.12], { color: INK, fur: 0.7, k: 0.06 }),
    ellipsoid('chest', 'chest', [0, 0.9, 0.025], [0.155, 0.14, 0.13], { color: INK, fur: 0.8, k: 0.06 }),
    capsule('neck', 'neck', [0, 0.98, 0], [0, 1.11, 0.01], 0.07, 0.065, { color: INK, fur: 1, k: 0.05 }),
    ellipsoid('skull', 'head', [0, 1.22, 0.02], [0.135, 0.13, 0.14], { color: INK, fur: 0.5, k: 0.04 }),
    capsule('brow', 'head', [0, 1.21, 0.1], [0, 1.195, 0.17], 0.07, 0.052, { color: INK, fur: 0.2, k: 0.05 }),
    // Smooth swept-back feathers on the nape, and a paler throat so the head is not one dark mass.
    ellipsoid('nape', 'head', [0, 1.245, -0.095], [0.1, 0.095, 0.09], { color: SLATE, fur: 1.1, k: 0.05, rot: [0.5, 0, 0] }),
    ellipsoid('hackle', 'neck', [0, 1.1, 0.07], [0.085, 0.08, 0.06], { color: FACE, fur: 1.2, paint: true }),
    // One wedge of tail feathers, rooted inside the hips and moving as a single piece.
    capsule('tailA', 'tail0', [0, 0.61, -0.05], TAIL[1], 0.07, 0.068, { color: INK, fur: 1.2, k: 0.05 }),
    capsule('tailB', 'tail0', TAIL[1], TAIL[2], 0.068, 0.04, { color: SLATE, fur: 1.3, k: 0.04 }),
  ];
  for (const side of [1, -1] as const) {
    const s = side === 1 ? 'L' : 'R';
    const sh = mirror(B.shoulder, side), elbow = along(sh, side, B.upperArm), wrist = along(elbow, side, B.foreArm);
    const mid = along(elbow, side, B.foreArm * 0.5), tip = along(wrist, side, 0.07);
    p.push(
      ellipsoid(`face${s}`, 'head', [side * 0.085, 1.245, 0.11], [0.065, 0.055, 0.06], { color: FACE, fur: 0.5, paint: true }),
      capsule(`arm${s}`, `arm${s}`, sh, elbow, 0.055, 0.05, { color: INK, fur: 0.8, k: 0.05 }),
      capsule(`fore${s}`, `fore${s}`, elbow, wrist, 0.05, 0.045, { color: INK, fur: 0.9, k: 0.03 }),
      // Flight feathers hang under the forearm; the wing tip stands in for a hand.
      ellipsoid(`quill${s}`, `fore${s}`, [mid[0], mid[1] - 0.045, mid[2] - 0.01], [0.115, 0.05, 0.032], { color: INK, fur: 1.2, k: 0.03, rot: [0, 0, -side * ARM_DROP] }),
      ellipsoid(`hand${s}`, `hand${s}`, tip, [0.105, 0.048, 0.036], { color: SLATE, fur: 1.3, k: 0.03, rot: [0, 0, -side * ARM_DROP] }),
      capsule(`thigh${s}`, `thigh${s}`, [side * B.hipX, B.hipY, 0], [side * B.hipX, B.kneeY, 0], 0.068, 0.045, { color: INK, fur: 0.8, k: 0.05 }),
      capsule(`shin${s}`, `shin${s}`, [side * B.hipX, B.kneeY, 0], [side * B.hipX, B.ankleY, 0], 0.045, 0.032, { color: LEG, fur: 0, k: 0.03 }),
      capsule(`foot${s}`, `foot${s}`, [side * B.hipX, 0.04, -0.02], [side * 0.09, 0.036, 0.13], 0.036, 0.03, { color: LEG, fur: 0, k: 0.03 }),
    );
  }
  return p;
}

function garments(): GarmentSpec[] {
  const trousers: Prim[] = [ellipsoid('seat', 'hips', [0, 0.59, 0], [0.158, 0.117, 0.127], { k: 0.05 })];
  for (const side of [1, -1] as const) {
    const s = side === 1 ? 'L' : 'R';
    trousers.push(
      capsule(`tThigh${s}`, `thigh${s}`, [side * B.hipX, B.hipY, 0], [side * B.hipX, B.kneeY, 0], 0.086, 0.064, { k: 0.05 }),
      capsule(`tShin${s}`, `shin${s}`, [side * B.hipX, B.kneeY, 0], [side * B.hipX, 0.13, 0], 0.064, 0.056, { k: 0.03 }),
    );
  }
  const waistcoat: Prim[] = [
    ellipsoid('wChest', 'chest', [0, 0.9, 0.025], [0.172, 0.158, 0.148], { k: 0.06 }),
    ellipsoid('wBelly', 'spine', [0, 0.74, 0.015], [0.16, 0.15, 0.14], { k: 0.06 }),
  ];
  const cravat: Prim[] = [
    capsule('cBand', 'neck', [0, 1.0, 0.005], [0, 1.04, 0.01], 0.088, 0.086, { k: 0.02 }),
    ellipsoid('cKnot', 'chest', [0, 0.985, 0.105], [0.046, 0.052, 0.03], { k: 0.02 }),
  ];
  return [
    { name: 'trousers', prims: trousers, color: STRIPE_GREY, stripe: 0x9a9ba3, carve: (_x, y) => Math.min(y - 0.17, 0.72 - y) },
    {
      name: 'waistcoat', buttons: { count: 4, color: 0x1a1a1e }, drape: 0.08, prims: waistcoat, color: MUSTARD,
      carve: (x, y, z) => Math.min(ball(x, y, z, [0, 0.98, 0.17], [0.055, 0.15, 0.09]), ball(x, y, z, [0, 1.07, 0], [0.1, 0.07, 0.1]), y - 0.66),
    },
    { name: 'cravat', prims: cravat, color: OXBLOOD },
  ];
}

/** Bowler hat and beak. */
function dress(rig: Rig, mats: Materials, fit: Brow): void {
  const head = rig.bone('head'), h = rig.rest('head');
  const felt = mats.felt(0x5b5854);
  // A bowler the size of the head it sits on: curled brim, straight band, round crown.
  const hat = seat(head, h, fit);
  hat.rotation.set(-0.04, 0, 0.05);
  oval(hat, fit, [[1, 0], [1.34, -0.003], [1.42, 0.006], [1.4, 0.019], [1.33, 0.011], [1.02, 0.012], [1.02, 0.046], ...dome(1.02, 0.046, 0.068)], felt, PAD);
  oval(hat, fit, [[1.028, 0.013], [1.028, 0.04]], mats.felt(OXBLOOD), PAD);

  const horn = new MeshPhysicalMaterial({ color: 0x16161b, roughness: 0.28, clearcoat: 0.7, clearcoatRoughness: 0.2, envMapIntensity: 5 });
  const upper = add(head, new ConeGeometry(0.055, 0.21, 24), horn, { y: 1.186 - h.y, z: 0.262 - h.z, rx: Math.PI / 2 + 0.1 });
  upper.scale.set(0.82, 1, 1);
  const lower = add(head, new ConeGeometry(0.04, 0.15, 20), horn, { y: 1.166 - h.y, z: 0.225 - h.z, rx: Math.PI / 2 + 0.2 });
  lower.scale.set(0.8, 1, 0.7);
  talons(rig, B, 0.14, 0x1c1b18);
}

export function crow(): DressedSpec {
  const prims = body(), fit = brow(prims, BAND);
  return {
    name: 'Crow',
    bones: bipedBones(B),
    body: prims,
    garments: garments(),
    furMask: pressed(fit, fit.rx * 0.42),
    furLength: 0.02,
    eyes: [
      { pos: [0.07, 1.25, 0.125], radius: 0.028, iris: 0xd9d3ad, yaw: 0.45 },
      { pos: [-0.07, 1.25, 0.125], radius: 0.028, iris: 0xd9d3ad, yaw: -0.45 },
    ],
    lid: 0x24252c,
    legs: { thigh: B.hipY - B.kneeY, shin: B.kneeY - B.ankleY, ankle: B.ankleY, hipWidth: B.hipX },
    seatRise: 0.1,
    tailBones: 1,
    tailSeat: 0.5,
    dress: (rig, mats) => dress(rig, mats, fit),
  };
}
