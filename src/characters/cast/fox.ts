import { CylinderGeometry, Group, MeshPhysicalMaterial, SphereGeometry } from 'three';
import { add, turned, worldUV } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import { perch, pressed, seat, type Brow } from './hats';
import type { Rig } from '../rig';
import { capsule, ellipsoid, type Prim, type V3 } from '../sdf';
import type { BoneSpec, GarmentSpec } from '../spec';
import type { DressedSpec } from '../dressed';
import { along, mirror } from './build';

/** The Fox: "the dapper gent". Lean, with a huge tail. Pinstripe suit, bow tie, straw boater. */
const RUST = 0xb8643a, CREAM = 0xf1e3cc, SOCK = 0x2e1c14;
const SUIT = 0x4f3323, PIN = 0xa58a6a, SHIRT = 0xede0c4;

const HIP_Y = 0.6, KNEE_Y = 0.34, ANKLE_Y = 0.09, HIP_X = 0.09;
const SHOULDER: V3 = [0.17, 1.02, 0];

const TAIL: V3[] = [[0, 0.64, -0.09], [0, 0.62, -0.24], [0, 0.66, -0.4], [0, 0.76, -0.54], [0, 0.9, -0.62], [0, 1.02, -0.64]];
const TAIL_R = [0.05, 0.085, 0.11, 0.105, 0.07, 0.03];

function bones(): BoneSpec[] {
  const list: BoneSpec[] = [
    { name: 'root', parent: null, pos: [0, 0, 0] },
    { name: 'hips', parent: 'root', pos: [0, 0.62, 0] },
    { name: 'spine', parent: 'hips', pos: [0, 0.74, 0] },
    { name: 'chest', parent: 'spine', pos: [0, 0.9, 0] },
    { name: 'neck', parent: 'chest', pos: [0, 1.06, 0] },
    { name: 'head', parent: 'neck', pos: [0, 1.15, 0.005] },
  ];
  for (const [s, side] of [['L', 1], ['R', -1]] as const) {
    const sh = mirror(SHOULDER, side), elbow = along(sh, side, 0.23), wrist = along(elbow, side, 0.21);
    list.push(
      { name: `ear${s}`, parent: 'head', pos: [side * 0.115, 1.41, -0.04] },
      { name: `arm${s}`, parent: 'chest', pos: sh },
      { name: `fore${s}`, parent: `arm${s}`, pos: elbow },
      { name: `hand${s}`, parent: `fore${s}`, pos: wrist },
      { name: `thigh${s}`, parent: 'hips', pos: [side * HIP_X, HIP_Y, 0] },
      { name: `shin${s}`, parent: `thigh${s}`, pos: [side * HIP_X, KNEE_Y, 0] },
      { name: `foot${s}`, parent: `shin${s}`, pos: [side * HIP_X, ANKLE_Y, 0] },
    );
  }
  for (let i = 0; i < 5; i++) list.push({ name: `tail${i}`, parent: i ? `tail${i - 1}` : 'hips', pos: TAIL[i] });
  return list;
}

function body(): Prim[] {
  const p: Prim[] = [
    ellipsoid('hips', 'hips', [0, 0.63, 0], [0.14, 0.1, 0.105], { color: RUST, fur: 0.6, k: 0.05 }),
    ellipsoid('belly', 'spine', [0, 0.78, 0.005], [0.13, 0.13, 0.1], { color: RUST, fur: 0.6, k: 0.06 }),
    ellipsoid('chest', 'chest', [0, 0.95, 0], [0.15, 0.13, 0.11], { color: RUST, fur: 0.7, k: 0.06 }),
    capsule('neck', 'neck', [0, 1.04, 0], [0, 1.17, 0.01], 0.065, 0.06, { color: CREAM, fur: 0.8, k: 0.05 }),
    ellipsoid('skull', 'head', [0, 1.3, 0.02], [0.17, 0.15, 0.16], { color: RUST, fur: 0.4, k: 0.04 }),
    capsule('snout', 'head', [0, 1.275, 0.13], [0, 1.262, 0.3], 0.07, 0.032, { color: RUST, fur: 0.14, k: 0.05 }),
    ellipsoid('muzzle', 'head', [0, 1.222, 0.21], [0.065, 0.045, 0.125], { color: CREAM, fur: 0.14, paint: true }),
    ellipsoid('bib', 'head', [0, 1.14, 0.1], [0.11, 0.1, 0.09], { color: CREAM, fur: 0.9, paint: true }),
  ];
  for (let i = 0; i < 5; i++) {
    p.push(capsule(`tail${i}`, `tail${i}`, TAIL[i], TAIL[i + 1], TAIL_R[i], TAIL_R[i + 1], { color: i === 4 ? CREAM : RUST, fur: 1.5, k: 0.05 }));
  }
  p.push(ellipsoid('tailTip', 'tail4', [0, 0.99, -0.64], [0.09, 0.1, 0.09], { color: CREAM, fur: 1.5, paint: true }));
  for (const side of [1, -1] as const) {
    const s = side === 1 ? 'L' : 'R';
    const sh = mirror(SHOULDER, side), elbow = along(sh, side, 0.23), wrist = along(elbow, side, 0.21);
    p.push(
      ellipsoid(`cheek${s}`, 'head', [side * 0.135, 1.24, 0.03], [0.085, 0.06, 0.08], { color: CREAM, fur: 1.1, k: 0.05, rot: [0, 0, side * -0.5] }),
      capsule(`ear${s}`, `ear${s}`, [side * 0.112, 1.415, -0.04], [side * 0.162, 1.6, -0.055], 0.064, 0.02, { color: RUST, fur: 0.3, k: 0.03 }),
      ellipsoid(`earIn${s}`, `ear${s}`, [side * 0.128, 1.485, 0.012], [0.03, 0.065, 0.022], { color: CREAM, fur: 0.3, paint: true, rot: [0, 0, side * -0.26] }),
      ellipsoid(`earTip${s}`, `ear${s}`, [side * 0.166, 1.615, -0.056], [0.042, 0.045, 0.042], { color: SOCK, fur: 0.3, paint: true }),
      capsule(`arm${s}`, `arm${s}`, sh, elbow, 0.052, 0.043, { color: RUST, fur: 0.55, k: 0.05 }),
      capsule(`fore${s}`, `fore${s}`, elbow, wrist, 0.043, 0.036, { color: RUST, fur: 0.5, k: 0.03 }),
      capsule(`hand${s}`, `hand${s}`, along(wrist, side, 0.01), along(wrist, side, 0.085), 0.042, 0.044, { color: SOCK, fur: 0.22, k: 0.03 }),
      capsule(`thigh${s}`, `thigh${s}`, [side * HIP_X, HIP_Y, 0], [side * HIP_X, KNEE_Y, 0], 0.07, 0.052, { color: RUST, fur: 0.6, k: 0.05 }),
      capsule(`shin${s}`, `shin${s}`, [side * HIP_X, KNEE_Y, 0], [side * HIP_X, ANKLE_Y, 0], 0.052, 0.04, { color: RUST, fur: 0.5, k: 0.03 }),
      capsule(`foot${s}`, `foot${s}`, [side * HIP_X, 0.048, -0.01], [side * HIP_X, 0.042, 0.125], 0.047, 0.04, { color: SOCK, fur: 0.2, k: 0.03 }),
    );
  }
  return p;
}

function garments(): GarmentSpec[] {
  const trousers: Prim[] = [ellipsoid('seat', 'hips', [0, 0.63, 0], [0.158, 0.118, 0.122], { k: 0.05 })];
  const jacket: Prim[] = [
    ellipsoid('jChest', 'chest', [0, 0.95, 0], [0.176, 0.152, 0.134], { k: 0.06 }),
    ellipsoid('jBelly', 'spine', [0, 0.78, 0.005], [0.158, 0.15, 0.126], { k: 0.06 }),
    ellipsoid('jSkirt', 'hips', [0, 0.69, 0], [0.172, 0.09, 0.136], { k: 0.04 }),
  ];
  for (const side of [1, -1] as const) {
    const s = side === 1 ? 'L' : 'R';
    const sh = mirror(SHOULDER, side), elbow = along(sh, side, 0.23), cuff = along(elbow, side, 0.185);
    trousers.push(
      capsule(`tThigh${s}`, `thigh${s}`, [side * HIP_X, HIP_Y, 0], [side * HIP_X, KNEE_Y, 0], 0.088, 0.07, { k: 0.05 }),
      capsule(`tShin${s}`, `shin${s}`, [side * HIP_X, KNEE_Y, 0], [side * HIP_X, ANKLE_Y - 0.02, 0], 0.07, 0.064, { k: 0.03 }),
    );
    jacket.push(
      ellipsoid(`jPad${s}`, 'chest', [side * 0.165, 1.025, 0], [0.075, 0.066, 0.078], { k: 0.04 }),
      capsule(`jArm${s}`, `arm${s}`, sh, elbow, 0.071, 0.061, { k: 0.05 }),
      capsule(`jFore${s}`, `fore${s}`, elbow, cuff, 0.061, 0.056, { k: 0.03 }),
    );
  }
  const shirt: Prim[] = [
    ellipsoid('sChest', 'chest', [0, 0.95, 0], [0.164, 0.142, 0.123], { k: 0.06 }),
    ellipsoid('sBelly', 'spine', [0, 0.78, 0.005], [0.145, 0.14, 0.114], { k: 0.06 }),
    capsule('sCollar', 'neck', [0, 1.05, 0.004], [0, 1.1, 0.008], 0.082, 0.08, { k: 0.02 }),
  ];
  const ell = (x: number, y: number, z: number, c: V3, r: V3): number => {
    const qx = (x - c[0]) / r[0], qy = (y - c[1]) / r[1], qz = (z - c[2]) / r[2];
    return (Math.sqrt(qx * qx + qy * qy + qz * qz) - 1) * Math.min(r[0], r[1], r[2]);
  };
  return [
    { name: 'trousers', prims: trousers, color: SUIT, stripe: PIN, carve: (_x, y) => Math.min(y - 0.105, 0.75 - y) },
    { name: 'shirt', collar: true, prims: shirt, color: SHIRT, carve: (_x, y) => y - 0.7 },
    {
      name: 'jacket', lapels: true, buttons: { count: 2, color: 0xd8c8a0 }, drape: 0.16, prims: jacket, color: SUIT, stripe: PIN,
      // Open the front in a V down to the button, and cut the neck hole and hem.
      carve: (x, y, z) => Math.min(ell(x, y, z, [0, 1.02, 0.15], [0.06, 0.185, 0.1]), ell(x, y, z, [0, 1.13, 0.0], [0.1, 0.075, 0.1]), y - 0.635),
    },
  ];
}

/** Straw boater, bow tie and nose: rigid pieces fixed to bones. */
function dress(rig: Rig, mats: Materials, fit: Brow): void {
  const head = rig.bone('head'), headAt = rig.rest('head');
  const hat = seat(head, headAt, fit, 0.004);
  hat.rotation.set(0.1, 0, -0.1);
  add(hat, worldUV(turned([[0.06, 0], [0.118, 0], [0.121, 0.006], [0.118, 0.012], [0.078, 0.014], [0.075, 0.06], [0.07, 0.068], [0, 0.068]], 36), 0.25), mats.straw);
  add(hat, new CylinderGeometry(0.0775, 0.0785, 0.024, 36, 1, true), mats.felt(0x6e1423), { y: 0.027 });

  const nose = new MeshPhysicalMaterial({ color: 0x120c0a, roughness: 0.25, clearcoat: 0.8, envMapIntensity: 5 });
  const tip = add(head, new SphereGeometry(0.025, 16, 12), nose, { x: 0, y: 1.27 - headAt.y, z: 0.33 - headAt.z });
  tip.scale.set(1.15, 0.85, 0.9);

  const chest = rig.bone('chest'), chestAt = rig.rest('chest');
  const tie = new Group();
  tie.position.set(0, 1.07 - chestAt.y, 0.112 - chestAt.z);
  const silk = mats.velvet(0x6e1423);
  for (const side of [1, -1]) {
    const wing = add(tie, new SphereGeometry(1, 16, 12), silk, { x: side * 0.04 });
    wing.scale.set(0.042, 0.027, 0.013);
    wing.rotation.z = side * 0.12;
  }
  const knot = add(tie, new SphereGeometry(1, 12, 10), silk, { z: 0.006 });
  knot.scale.set(0.014, 0.017, 0.014);
  chest.add(tie);
}

export function fox(): DressedSpec {
  const prims = body(), fit = perch(prims, 0, 0.035, 0.078);
  return {
    name: 'Fox',
    bones: bones(),
    body: prims,
    garments: garments(),
    furMask: pressed(fit, 0.03, 0.004),
    furLength: 0.03,
    eyes: [
      { pos: [0.074, 1.335, 0.146], radius: 0.033, iris: 0xd9902a, yaw: 0.32 },
      { pos: [-0.074, 1.335, 0.146], radius: 0.033, iris: 0xd9902a, yaw: -0.32 },
    ],
    lid: 0x8f4a2a,
    legs: { thigh: HIP_Y - KNEE_Y, shin: KNEE_Y - ANKLE_Y, ankle: ANKLE_Y, hipWidth: HIP_X },
    seatRise: 0.1,
    tailBones: 5,
    dress: (rig, mats) => dress(rig, mats, fit),
  };
}
