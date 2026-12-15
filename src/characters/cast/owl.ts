import { ConeGeometry, CylinderGeometry, MeshPhysicalMaterial, TorusGeometry } from 'three';
import { add } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import type { Rig } from '../rig';
import { capsule, ellipsoid, type Prim, type V3 } from '../sdf';
import type { GarmentSpec } from '../spec';
import type { DressedSpec } from '../dressed';
import { ARM_DROP, along, ball, bipedBones, bowTie, grow, mirror, sleeves, talons, trouserLegs, type Build, type LimbLook, type Part } from './build';

/** The Owl: "the critic". Round and short, wings for arms. Tweed jacket, mustard bow tie, monocle. */
const TAWNY = 0x8a6a45, BARK = 0x5a4530, DISC = 0xe6d7b8, CLAW = 0x6b6250;
const TWEED = 0x5f5a3c, FLECK = 0x8c8458, SHIRT = 0xede0c4, UMBER = 0x3d2f24, MUSTARD = 0xc49a2e;

const TAIL: V3[] = [[0, 0.52, -0.12], [0, 0.43, -0.25], [0, 0.37, -0.37]];
const B: Build = {
  hips: 0.5, spine: 0.62, chest: 0.78, neck: 0.92, head: [0, 0.98, 0.005],
  shoulder: [0.175, 0.88, 0], upperArm: 0.19, foreArm: 0.17,
  hipX: 0.09, hipY: 0.48, kneeY: 0.27, ankleY: 0.075,
  ear: [0.11, 1.25, -0.01], tail: TAIL,
};
const LOOK: LimbLook = { color: TAWNY, hand: BARK, foot: CLAW, arm: [0.058, 0.052, 0.046], leg: [0.075, 0.048, 0.032], handR: 0.05, footR: 0.036, footLen: 0.12, fur: 0.9, pawFur: 0 };
const HIPS: Part = { c: [0, 0.52, 0], r: [0.16, 0.11, 0.13] };
const BELLY: Part = { c: [0, 0.66, 0.02], r: [0.175, 0.15, 0.15] };
const CHEST: Part = { c: [0, 0.82, 0.015], r: [0.17, 0.13, 0.135] };

function body(): Prim[] {
  const p: Prim[] = [
    ellipsoid('hips', 'hips', HIPS.c, HIPS.r, { color: TAWNY, fur: 0.8, k: 0.05 }),
    ellipsoid('belly', 'spine', BELLY.c, BELLY.r, { color: DISC, fur: 0.8, k: 0.06 }),
    ellipsoid('chest', 'chest', CHEST.c, CHEST.r, { color: TAWNY, fur: 0.9, k: 0.06 }),
    capsule('neck', 'neck', [0, 0.9, 0], [0, 0.99, 0.01], 0.105, 0.1, { color: TAWNY, fur: 1, k: 0.05 }),
    ellipsoid('skull', 'head', [0, 1.13, 0.02], [0.185, 0.165, 0.165], { color: TAWNY, fur: 0.6, k: 0.04 }),
    ellipsoid('crown', 'head', [0, 1.25, 0.06], [0.1, 0.05, 0.09], { color: BARK, fur: 0.6, paint: true }),
    // One short wedge of tail feathers, rooted inside the hips and moving as a single piece.
    capsule('tailA', 'tail0', [0, 0.53, -0.06], TAIL[1], 0.075, 0.07, { color: TAWNY, fur: 1.2, k: 0.05 }),
    capsule('tailB', 'tail0', TAIL[1], TAIL[2], 0.07, 0.045, { color: BARK, fur: 1.2, k: 0.04 }),
  ];
  for (const side of [1, -1] as const) {
    const s = side === 1 ? 'L' : 'R', x = side * B.hipX;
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
  return p;
}

function garments(): GarmentSpec[] {
  const trousers: Prim[] = [ellipsoid('seat', 'hips', HIPS.c, grow(HIPS, 0.016), { k: 0.05 }), ...trouserLegs(B, LOOK, 0.02, 0.13)];
  const shirt: Prim[] = [
    ellipsoid('sChest', 'chest', CHEST.c, grow(CHEST, 0.011), { k: 0.06 }),
    ellipsoid('sBelly', 'spine', BELLY.c, grow(BELLY, 0.011), { k: 0.06 }),
    capsule('sCollar', 'neck', [0, 0.905, 0.004], [0, 0.945, 0.008], 0.118, 0.116, { k: 0.02 }),
  ];
  const jacket: Prim[] = [
    ellipsoid('jChest', 'chest', CHEST.c, grow(CHEST, 0.027), { k: 0.06 }),
    ellipsoid('jBelly', 'spine', BELLY.c, grow(BELLY, 0.027), { k: 0.06 }),
    ellipsoid('jSkirt', 'hips', [0, 0.57, 0], [0.185, 0.09, 0.155], { k: 0.04 }),
    ...sleeves(B, LOOK, 0.022, 0.7, 'j'),
  ];
  return [
    { name: 'trousers', prims: trousers, color: UMBER, carve: (_x, y) => Math.min(y - 0.145, 0.63 - y) },
    { name: 'shirt', collar: true, prims: shirt, color: SHIRT, carve: (_x, y) => y - 0.57 },
    {
      name: 'jacket', lapels: true, buttons: { count: 2, color: 0x4a3320 }, drape: 0.16, prims: jacket, color: TWEED, stripe: FLECK,
      carve: (x, y, z) => Math.min(ball(x, y, z, [0, 0.88, 0.18], [0.065, 0.17, 0.12]), ball(x, y, z, [0, 0.97, 0], [0.13, 0.065, 0.13]), y - 0.52),
    },
  ];
}

/** Hooked beak, monocle on a chain, bow tie and claws. */
function dress(rig: Rig, mats: Materials): void {
  const head = rig.bone('head'), h = rig.rest('head');
  const horn = new MeshPhysicalMaterial({ color: 0xc9a24b, roughness: 0.3, clearcoat: 0.6, envMapIntensity: 3 });
  const beak = add(head, new ConeGeometry(0.03, 0.085, 16), horn, { y: 1.098 - h.y, z: 0.192 - h.z, rx: Math.PI - 0.55 });
  beak.scale.set(0.8, 1, 1);
  // Monocle over the left eye, its chain dropping to the collar.
  const rim = add(head, new TorusGeometry(0.05, 0.004, 8, 32), mats.brass, { x: 0.078, y: 1.145 - h.y, z: 0.196 - h.z, cast: false });
  rim.rotation.y = 0.14;
  add(head, new CylinderGeometry(0.0016, 0.0016, 0.17, 5), mats.brass, { x: 0.132, y: 1.03 - h.y, z: 0.165 - h.z, rz: 0.12, rx: 0.2, cast: false });
  bowTie(rig, mats, [0, 0.93, 0.135], MUSTARD, 1.15);
  talons(rig, B, LOOK.footLen + 0.01, 0x2a251d);
}

export function owl(): DressedSpec {
  return {
    name: 'Owl',
    bones: bipedBones(B),
    body: body(),
    garments: garments(),
    furLength: 0.024,
    eyes: [
      { pos: [0.078, 1.145, 0.15], radius: 0.043, iris: 0xe0a020, yaw: 0.14 },
      { pos: [-0.078, 1.145, 0.15], radius: 0.043, iris: 0xe0a020, yaw: -0.14 },
    ],
    lid: 0xb9a780,
    legs: { thigh: B.hipY - B.kneeY, shin: B.kneeY - B.ankleY, ankle: B.ankleY, hipWidth: B.hipX },
    seatRise: 0.1,
    tailBones: 1,
    tailSeat: 0.5,
    dress,
  };
}
