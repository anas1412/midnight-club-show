import { DoubleSide, MeshStandardMaterial, RingGeometry, TorusGeometry } from 'three';
import { add } from '../../render/geometry';
import { skipOcclusion } from '../../render/layers';
import type { Materials } from '../../render/materials/library';
import { brow, oval, seat, type Brow } from './hats';
import type { Rig } from '../rig';
import { capsule, ellipsoid, type Prim, type V3 } from '../sdf';
import type { CharacterSpec, GarmentSpec } from '../spec';
import { ARM_DROP, along, ball, bipedBones, fingers, grow, limbs, mirror, nose, sleeves, trouserLegs, whiskers, type Build, type LimbLook, type Part } from './build';

/** The Raccoon: "the card sharp". Stocky, masked, ringed tail. Dealer's eyeshade, striped shirt, black waistcoat, sleeve garters. */
const GREY = 0x827c75, DARK = 0x2b2624, PALE = 0xe4dccf;
const SHIRT = 0xece2cc, STRIPE = 0x6f88ad, BLACK = 0x1d1b1e, SLATE = 0x4a4a50, OXBLOOD = 0x6e1423;

const TAIL: V3[] = [[0, 0.54, -0.1], [0, 0.5, -0.24], [0, 0.5, -0.38], [0, 0.55, -0.52], [0, 0.64, -0.63], [0, 0.74, -0.7]];
const TAIL_R = [0.05, 0.075, 0.085, 0.08, 0.065, 0.035];
const B: Build = {
  hips: 0.52, spine: 0.63, chest: 0.78, neck: 0.92, head: [0, 1.0, 0.005],
  shoulder: [0.16, 0.88, 0], upperArm: 0.19, foreArm: 0.18,
  hipX: 0.09, hipY: 0.5, kneeY: 0.28, ankleY: 0.08,
  ear: [0.125, 1.25, -0.02], tail: TAIL,
};
const LOOK: LimbLook = { color: GREY, hand: DARK, foot: DARK, arm: [0.056, 0.047, 0.04], leg: [0.078, 0.058, 0.044], handR: 0.044, footR: 0.048, footLen: 0.13, fur: 0.65, pawFur: 0.2 };
const HIPS: Part = { c: [0, 0.54, 0], r: [0.155, 0.105, 0.125] };
const BELLY: Part = { c: [0, 0.67, 0.015], r: [0.16, 0.14, 0.135] };
const CHEST: Part = { c: [0, 0.82, 0.005], r: [0.155, 0.125, 0.12] };

function body(): Prim[] {
  const p: Prim[] = [
    ellipsoid('hips', 'hips', HIPS.c, HIPS.r, { color: GREY, fur: 0.7, k: 0.05 }),
    ellipsoid('belly', 'spine', BELLY.c, BELLY.r, { color: GREY, fur: 0.7, k: 0.06 }),
    ellipsoid('chest', 'chest', CHEST.c, CHEST.r, { color: GREY, fur: 0.8, k: 0.06 }),
    capsule('neck', 'neck', [0, 0.9, 0], [0, 1.02, 0.01], 0.07, 0.066, { color: GREY, fur: 0.9, k: 0.05 }),
    ellipsoid('skull', 'head', [0, 1.14, 0.02], [0.17, 0.135, 0.15], { color: GREY, fur: 0.5, k: 0.04 }),
    capsule('snout', 'head', [0, 1.115, 0.12], [0, 1.1, 0.235], 0.062, 0.03, { color: PALE, fur: 0.14, k: 0.05 }),
    ellipsoid('brow', 'head', [0, 1.215, 0.13], [0.15, 0.022, 0.05], { color: PALE, fur: 0.4, paint: true }),
    ...limbs(B, LOOK),
  ];
  // Ringed tail: alternating bands.
  for (let i = 0; i < TAIL.length - 1; i++) p.push(capsule(`tail${i}`, `tail${i}`, TAIL[i], TAIL[i + 1], TAIL_R[i], TAIL_R[i + 1], { color: i % 2 ? DARK : GREY, fur: 1.4, k: 0.05 }));
  for (const side of [1, -1] as const) {
    const s = side === 1 ? 'L' : 'R';
    p.push(
      ellipsoid(`mask${s}`, 'head', [side * 0.082, 1.158, 0.135], [0.075, 0.042, 0.06], { color: DARK, fur: 0.3, paint: true, rot: [0, 0, side * -0.3] }),
      ellipsoid(`cheek${s}`, 'head', [side * 0.15, 1.085, 0.035], [0.08, 0.058, 0.075], { color: PALE, fur: 1.2, k: 0.05, rot: [0, 0, side * -0.45] }),
      ellipsoid(`ear${s}`, `ear${s}`, [side * 0.132, 1.272, -0.02], [0.052, 0.056, 0.03], { color: DARK, fur: 0.35, k: 0.03 }),
      ellipsoid(`earRim${s}`, `ear${s}`, [side * 0.14, 1.3, -0.02], [0.04, 0.03, 0.035], { color: PALE, fur: 0.35, paint: true }),
    );
  }
  return p;
}

function garments(): GarmentSpec[] {
  const trousers: Prim[] = [ellipsoid('seat', 'hips', HIPS.c, grow(HIPS, 0.016), { k: 0.05 }), ...trouserLegs(B, LOOK, 0.018, B.ankleY - 0.01)];
  const shirt: Prim[] = [
    ellipsoid('sChest', 'chest', CHEST.c, grow(CHEST, 0.011), { k: 0.06 }),
    ellipsoid('sBelly', 'spine', BELLY.c, grow(BELLY, 0.011), { k: 0.06 }),
    capsule('sCollar', 'neck', [0, 0.905, 0.004], [0, 0.95, 0.008], 0.086, 0.084, { k: 0.02 }),
    ...sleeves(B, LOOK, 0.014, 0.85),
  ];
  const waistcoat: Prim[] = [
    ellipsoid('wChest', 'chest', CHEST.c, grow(CHEST, 0.026), { k: 0.06 }),
    ellipsoid('wBelly', 'spine', BELLY.c, grow(BELLY, 0.026), { k: 0.06 }),
  ];
  return [
    { name: 'trousers', prims: trousers, color: SLATE, carve: (_x, y) => Math.min(y - 0.095, 0.64 - y) },
    { name: 'shirt', collar: true, prims: shirt, color: SHIRT, stripe: STRIPE, carve: (_x, y) => y - 0.58 },
    {
      name: 'waistcoat', buttons: { count: 4, color: 0xd8d2c8 }, drape: 0.08, prims: waistcoat, color: BLACK,
      carve: (x, y, z) => Math.min(ball(x, y, z, [0, 0.9, 0.16], [0.06, 0.14, 0.1]), ball(x, y, z, [0, 0.96, 0], [0.105, 0.06, 0.105]), y - 0.555),
    },
  ];
}

/** Green eyeshade, sleeve garters, nose, whiskers and fingers. */
function dress(rig: Rig, mats: Materials, fit: Brow): void {
  const head = rig.bone('head'), h = rig.rest('head');
  // The band hugs the head all the way round; the brim stays clear of the eyes.
  const shade = seat(head, h, fit);
  shade.rotation.x = -0.13;
  oval(shade, fit, [[1, -0.011], [1.03, -0.013], [1.045, 0], [1.03, 0.013], [1, 0.011]], mats.bakelite, 0.004);
  const visor = new MeshStandardMaterial({ color: 0x1c8a52, roughness: 0.35, transparent: true, opacity: 0.82, side: DoubleSide, emissive: 0x0a3a20 });
  const brim = add(shade, new RingGeometry(1.02, 1.62, 40, 1, Math.PI * 0.14, Math.PI * 0.72), visor, { rx: Math.PI / 2 + 0.16, z: 0.005, cast: false });
  brim.scale.set(fit.rx, fit.rz, 1);
  skipOcclusion(brim);
  nose(rig, [0, 1.106, 0.262], 0.02, 0x120c0a);
  whiskers(rig, [0.045, 1.095, 0.215], 0.1);

  // Sleeve garters, one round each upper arm.
  for (const side of [1, -1]) {
    const s = side === 1 ? 'L' : 'R', at = rig.rest(`arm${s}`);
    const mid = along(mirror(B.shoulder, side), side, B.upperArm * 0.62);
    const garter = add(rig.bone(`arm${s}`), new TorusGeometry(LOOK.arm[1] + 0.02, 0.006, 8, 24), mats.velvet(OXBLOOD), { x: mid[0] - at.x, y: mid[1] - at.y, z: mid[2] - at.z });
    garter.rotation.set(0, Math.PI / 2, 0);
    garter.rotateX(side * ARM_DROP);
  }
  fingers(rig, B, LOOK.handR, DARK);
}

export function raccoon(): CharacterSpec {
  const prims = body(), fit = brow(prims, 1.212);
  return {
    name: 'Raccoon',
    bones: bipedBones(B),
    body: prims,
    garments: garments(),
    furLength: 0.03,
    eyes: [
      { pos: [0.074, 1.16, 0.146], radius: 0.027, iris: 0x4a2f18, yaw: 0.35 },
      { pos: [-0.074, 1.16, 0.146], radius: 0.027, iris: 0x4a2f18, yaw: -0.35 },
    ],
    lid: 0x221d1b,
    legs: { thigh: B.hipY - B.kneeY, shin: B.kneeY - B.ankleY, ankle: B.ankleY, hipWidth: B.hipX },
    seatRise: 0.095,
    tailBones: TAIL.length - 1,
    dress: (rig, mats) => dress(rig, mats, fit),
  };
}
