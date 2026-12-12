import { CylinderGeometry, Group, MeshPhysicalMaterial, MeshStandardMaterial, SphereGeometry } from 'three';
import { add, rbox } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import type { Rig } from '../rig';
import { capsule, ellipsoid, type Prim, type V3 } from '../sdf';
import type { CharacterSpec, GarmentSpec } from '../spec';
import { along, ball, bipedBones, mirror, type Build } from './build';

/** The Rat: "the bookie". Small and quick. Flat cap, waistcoat, rolled shirt sleeves. */
const GREY = 0x7d6c5f, CREAM = 0xdccfbb, PINK = 0xd7a096;
const CHARCOAL = 0x2f3a33, SHIRT = 0xe8dcc3, OXBLOOD = 0x6e1423;

const TAIL: V3[] = [[0, 0.5, -0.08], [0, 0.43, -0.2], [0, 0.33, -0.31], [0, 0.24, -0.43], [0, 0.2, -0.57], [0, 0.23, -0.7], [0, 0.31, -0.79]];
const TAIL_R = [0.036, 0.034, 0.031, 0.028, 0.025, 0.022, 0.02];
const B: Build = {
  hips: 0.49, spine: 0.59, chest: 0.72, neck: 0.85, head: [0, 0.925, 0.005],
  shoulder: [0.135, 0.82, 0], upperArm: 0.185, foreArm: 0.17,
  hipX: 0.075, hipY: 0.47, kneeY: 0.27, ankleY: 0.075,
  ear: [0.115, 1.12, -0.02], tail: TAIL,
};
const BELLY: { c: V3; r: V3 } = { c: [0, 0.62, 0.01], r: [0.13, 0.125, 0.115] };

function body(): Prim[] {
  const p: Prim[] = [
    ellipsoid('hips', 'hips', [0, 0.5, 0], [0.125, 0.09, 0.1], { color: GREY, fur: 0.6, k: 0.05 }),
    ellipsoid('belly', 'spine', BELLY.c, BELLY.r, { color: GREY, fur: 0.6, k: 0.06 }),
    ellipsoid('chest', 'chest', [0, 0.76, 0], [0.125, 0.11, 0.1], { color: GREY, fur: 0.7, k: 0.06 }),
    capsule('neck', 'neck', [0, 0.84, 0], [0, 0.94, 0.01], 0.058, 0.055, { color: CREAM, fur: 0.7, k: 0.05 }),
    ellipsoid('skull', 'head', [0, 1.05, 0.02], [0.14, 0.125, 0.135], { color: GREY, fur: 0.45, k: 0.04 }),
    capsule('snout', 'head', [0, 1.04, 0.11], [0, 1.025, 0.275], 0.066, 0.026, { color: GREY, fur: 0.12, k: 0.05 }),
    ellipsoid('muzzle', 'head', [0, 0.995, 0.19], [0.06, 0.04, 0.11], { color: CREAM, fur: 0.12, paint: true }),
    ellipsoid('bib', 'head', [0, 0.92, 0.09], [0.09, 0.08, 0.08], { color: CREAM, fur: 0.8, paint: true }),
  ];
  for (let i = 0; i < TAIL.length - 1; i++) p.push(capsule(`tail${i}`, `tail${i}`, TAIL[i], TAIL[i + 1], TAIL_R[i], TAIL_R[i + 1], { color: PINK, fur: 0.03, k: 0.03 }));
  for (const side of [1, -1] as const) {
    const s = side === 1 ? 'L' : 'R';
    const sh = mirror(B.shoulder, side), elbow = along(sh, side, B.upperArm), wrist = along(elbow, side, B.foreArm);
    p.push(
      ellipsoid(`ear${s}`, `ear${s}`, [side * 0.152, 1.165, -0.02], [0.078, 0.078, 0.03], { color: GREY, fur: 0.12, k: 0.025, rot: [0, side * -0.35, side * -0.15] }),
      ellipsoid(`earIn${s}`, `ear${s}`, [side * 0.158, 1.165, 0.012], [0.055, 0.055, 0.022], { color: PINK, fur: 0.04, paint: true, rot: [0, side * -0.35, 0] }),
      capsule(`arm${s}`, `arm${s}`, sh, elbow, 0.045, 0.038, { color: GREY, fur: 0.5, k: 0.05 }),
      capsule(`fore${s}`, `fore${s}`, elbow, wrist, 0.038, 0.032, { color: GREY, fur: 0.45, k: 0.03 }),
      capsule(`hand${s}`, `hand${s}`, along(wrist, side, 0.01), along(wrist, side, 0.07), 0.036, 0.038, { color: PINK, fur: 0.06, k: 0.03 }),
      capsule(`thigh${s}`, `thigh${s}`, [side * B.hipX, B.hipY, 0], [side * B.hipX, B.kneeY, 0], 0.062, 0.046, { color: GREY, fur: 0.6, k: 0.05 }),
      capsule(`shin${s}`, `shin${s}`, [side * B.hipX, B.kneeY, 0], [side * B.hipX, B.ankleY, 0], 0.046, 0.036, { color: GREY, fur: 0.45, k: 0.03 }),
      capsule(`foot${s}`, `foot${s}`, [side * B.hipX, 0.042, -0.01], [side * 0.08, 0.038, 0.115], 0.04, 0.034, { color: PINK, fur: 0.06, k: 0.03 }),
    );
  }
  return p;
}

function garments(): GarmentSpec[] {
  const trousers: Prim[] = [ellipsoid('seat', 'hips', [0, 0.5, 0], [0.142, 0.106, 0.116], { k: 0.05 })];
  const shirt: Prim[] = [
    ellipsoid('sChest', 'chest', [0, 0.76, 0], [0.138, 0.122, 0.112], { k: 0.06 }),
    ellipsoid('sBelly', 'spine', BELLY.c, [BELLY.r[0] + 0.012, BELLY.r[1] + 0.012, BELLY.r[2] + 0.012], { k: 0.06 }),
    capsule('sCollar', 'neck', [0, 0.845, 0.004], [0, 0.885, 0.008], 0.074, 0.072, { k: 0.02 }),
  ];
  const waistcoat: Prim[] = [
    ellipsoid('wChest', 'chest', [0, 0.76, 0], [0.15, 0.132, 0.124], { k: 0.06 }),
    ellipsoid('wBelly', 'spine', BELLY.c, [BELLY.r[0] + 0.026, BELLY.r[1] + 0.024, BELLY.r[2] + 0.026], { k: 0.06 }),
  ];
  for (const side of [1, -1] as const) {
    const s = side === 1 ? 'L' : 'R';
    const sh = mirror(B.shoulder, side), elbow = along(sh, side, B.upperArm);
    trousers.push(
      capsule(`tThigh${s}`, `thigh${s}`, [side * B.hipX, B.hipY, 0], [side * B.hipX, B.kneeY, 0], 0.078, 0.062, { k: 0.05 }),
      capsule(`tShin${s}`, `shin${s}`, [side * B.hipX, B.kneeY, 0], [side * B.hipX, B.ankleY - 0.015, 0], 0.062, 0.056, { k: 0.03 }),
    );
    // Sleeves rolled to mid-forearm.
    shirt.push(
      capsule(`sArm${s}`, `arm${s}`, sh, elbow, 0.058, 0.052, { k: 0.05 }),
      capsule(`sFore${s}`, `fore${s}`, elbow, along(elbow, side, 0.08), 0.052, 0.05, { k: 0.03 }),
    );
  }
  return [
    { name: 'trousers', prims: trousers, color: CHARCOAL, carve: (_x, y) => Math.min(y - 0.09, 0.6 - y) },
    { name: 'shirt', prims: shirt, color: SHIRT, carve: (_x, y) => y - 0.56 },
    {
      name: 'waistcoat', prims: waistcoat, color: OXBLOOD,
      carve: (x, y, z) => Math.min(ball(x, y, z, [0, 0.83, 0.14], [0.05, 0.125, 0.09]), ball(x, y, z, [0, 0.9, 0], [0.088, 0.06, 0.088]), y - 0.535),
    },
  ];
}

/** Flat cap, nose, teeth, whiskers and waistcoat buttons. */
function dress(rig: Rig, mats: Materials): void {
  const head = rig.bone('head'), h = rig.rest('head');
  const tweed = mats.felt(0x6b5a3c);
  const cap = new Group();
  cap.position.set(0, 1.183 - h.y, 0.04 - h.z);
  cap.rotation.set(0.16, 0, 0.06);
  add(cap, new SphereGeometry(1, 24, 14), tweed).scale.set(0.076, 0.036, 0.1);
  add(cap, new SphereGeometry(1, 20, 10), tweed, { y: -0.012, z: 0.085 }).scale.set(0.062, 0.008, 0.05);
  add(cap, new SphereGeometry(0.009, 10, 8), tweed, { y: 0.036 });
  head.add(cap);

  const gloss = new MeshPhysicalMaterial({ color: 0xc97f80, roughness: 0.3, clearcoat: 0.6, envMapIntensity: 4 });
  add(head, new SphereGeometry(0.017, 14, 10), gloss, { y: 1.03 - h.y, z: 0.298 - h.z });
  add(head, rbox(0.026, 0.024, 0.008, 0.003), mats.paper, { y: 0.994 - h.y, z: 0.256 - h.z, rx: 0.15 });
  const hair = new MeshStandardMaterial({ color: 0xe9e1d0, roughness: 0.6 });
  const whisker = new CylinderGeometry(0.0016, 0.0006, 0.11, 5);
  for (const side of [1, -1]) for (let i = 0; i < 3; i++) {
    add(head, whisker, hair, { x: side * 0.078, y: 1.018 - h.y + (i - 1) * 0.012, z: 0.245 - h.z - i * 0.004, rz: side * (-Math.PI / 2 + (i - 1) * 0.22), ry: side * -0.25, cast: false });
  }

  const spine = rig.bone('spine'), sp = rig.rest('spine');
  for (const y of [0.685, 0.635, 0.585]) {
    const t = (y - BELLY.c[1]) / (BELLY.r[1] + 0.024);
    const z = BELLY.c[2] + (BELLY.r[2] + 0.026) * Math.sqrt(Math.max(0, 1 - t * t));
    add(spine, new SphereGeometry(0.009, 10, 8), mats.brass, { y: y - sp.y, z: z - sp.z });
  }
}

export function rat(): CharacterSpec {
  return {
    name: 'Rat',
    bones: bipedBones(B),
    body: body(),
    garments: garments(),
    furMask: (x, y, z) => ball(x, y, z, [0, 1.183, 0.04], [0.08, 0.04, 0.1]),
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
    dress,
  };
}
