import { CapsuleGeometry, ConeGeometry, CylinderGeometry, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Quaternion, SphereGeometry, Vector3, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { add } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import type { Rig } from '../rig';
import { capsule, type Prim, type V3 } from '../sdf';
import type { BoneSpec } from '../spec';

/** Arms are modelled held out, this far below level, and lowered by the animator. */
export const ARM_DROP = (20 * Math.PI) / 180;

/** A point `d` metres along an arm from `from`, on the given side. */
export const along = (from: V3, side: number, d: number): V3 => [from[0] + side * Math.cos(ARM_DROP) * d, from[1] - Math.sin(ARM_DROP) * d, from[2]];
export const mirror = (p: V3, side: number): V3 => [p[0] * side, p[1], p[2]];

/** The joint positions that define a guest's proportions. */
export interface Build {
  hips: number; spine: number; chest: number; neck: number; head: V3;
  shoulder: V3; upperArm: number; foreArm: number;
  hipX: number; hipY: number; kneeY: number; ankleY: number;
  /** Base of the left ear, for guests that have ears. */
  ear?: V3;
  /** Tail joints from the base to the tip. */
  tail: V3[];
}

/** The standard two-legged skeleton, sized by `b`. */
export function bipedBones(b: Build): BoneSpec[] {
  const list: BoneSpec[] = [
    { name: 'root', parent: null, pos: [0, 0, 0] },
    { name: 'hips', parent: 'root', pos: [0, b.hips, 0] },
    { name: 'spine', parent: 'hips', pos: [0, b.spine, 0] },
    { name: 'chest', parent: 'spine', pos: [0, b.chest, 0] },
    { name: 'neck', parent: 'chest', pos: [0, b.neck, 0] },
    { name: 'head', parent: 'neck', pos: b.head },
  ];
  for (const [s, side] of [['L', 1], ['R', -1]] as const) {
    const sh = mirror(b.shoulder, side), elbow = along(sh, side, b.upperArm), wrist = along(elbow, side, b.foreArm);
    if (b.ear) list.push({ name: `ear${s}`, parent: 'head', pos: mirror(b.ear, side) });
    list.push(
      { name: `arm${s}`, parent: 'chest', pos: sh },
      { name: `fore${s}`, parent: `arm${s}`, pos: elbow },
      { name: `hand${s}`, parent: `fore${s}`, pos: wrist },
      { name: `thigh${s}`, parent: 'hips', pos: [side * b.hipX, b.hipY, 0] },
      { name: `shin${s}`, parent: `thigh${s}`, pos: [side * b.hipX, b.kneeY, 0] },
      { name: `foot${s}`, parent: `shin${s}`, pos: [side * b.hipX, b.ankleY, 0] },
    );
  }
  for (let i = 0; i < b.tail.length - 1; i++) list.push({ name: `tail${i}`, parent: i ? `tail${i - 1}` : 'hips', pos: b.tail[i] });
  return list;
}

/** Distance to an unrotated ellipsoid, for cutting openings in clothes. Negative inside. */
export function ball(x: number, y: number, z: number, c: V3, r: V3): number {
  const qx = (x - c[0]) / r[0], qy = (y - c[1]) / r[1], qz = (z - c[2]) / r[2];
  return (Math.sqrt(qx * qx + qy * qy + qz * qz) - 1) * Math.min(r[0], r[1], r[2]);
}

/** A rounded mass of the torso or head: centre and radii. */
export interface Part { c: V3; r: V3 }
export const grow = (p: Part, pad: number): V3 => [p.r[0] + pad, p.r[1] + pad, p.r[2] + pad];

/** How a guest's arms and legs are shaped and coloured. */
export interface LimbLook {
  color: number; hand: number; foot: number;
  /** Radii at the shoulder, elbow and wrist. */
  arm: [number, number, number];
  /** Radii at the hip, knee and ankle. */
  leg: [number, number, number];
  handR: number; footR: number; footLen: number;
  fur: number; pawFur: number;
}

const SIDES = [['L', 1], ['R', -1]] as const;

/** Arms, hands, legs and feet. */
export function limbs(b: Build, l: LimbLook): Prim[] {
  const p: Prim[] = [];
  for (const [s, side] of SIDES) {
    const sh = mirror(b.shoulder, side), elbow = along(sh, side, b.upperArm), wrist = along(elbow, side, b.foreArm);
    const x = side * b.hipX;
    p.push(
      capsule(`arm${s}`, `arm${s}`, sh, elbow, l.arm[0], l.arm[1], { color: l.color, fur: l.fur, k: 0.05 }),
      capsule(`fore${s}`, `fore${s}`, elbow, wrist, l.arm[1], l.arm[2], { color: l.color, fur: l.fur * 0.9, k: 0.03 }),
      capsule(`hand${s}`, `hand${s}`, along(wrist, side, 0.01), along(wrist, side, l.handR * 1.9), l.handR * 0.95, l.handR, { color: l.hand, fur: l.pawFur, k: 0.03 }),
      capsule(`thigh${s}`, `thigh${s}`, [x, b.hipY, 0], [x, b.kneeY, 0], l.leg[0], l.leg[1], { color: l.color, fur: l.fur, k: 0.05 }),
      capsule(`shin${s}`, `shin${s}`, [x, b.kneeY, 0], [x, b.ankleY, 0], l.leg[1], l.leg[2], { color: l.color, fur: l.fur * 0.85, k: 0.03 }),
      capsule(`foot${s}`, `foot${s}`, [x, l.footR + 0.002, -0.01], [x, l.footR * 0.88 + 0.002, l.footLen], l.footR, l.footR * 0.86, { color: l.foot, fur: l.pawFur, k: 0.03 }),
    );
  }
  return p;
}

/** Sleeves `pad` thick that cover `cover` of the forearm (0 stops at the elbow, 1 reaches the wrist). */
export function sleeves(b: Build, l: LimbLook, pad: number, cover: number, tag = 's'): Prim[] {
  const p: Prim[] = [];
  for (const [s, side] of SIDES) {
    const sh = mirror(b.shoulder, side), elbow = along(sh, side, b.upperArm);
    p.push(capsule(`${tag}Arm${s}`, `arm${s}`, sh, elbow, l.arm[0] + pad, l.arm[1] + pad, { k: 0.05 }));
    if (cover > 0) p.push(capsule(`${tag}Fore${s}`, `fore${s}`, elbow, along(elbow, side, b.foreArm * cover), l.arm[1] + pad, l.arm[1] + (l.arm[2] - l.arm[1]) * cover + pad, { k: 0.03 }));
  }
  return p;
}

/** Trouser legs `pad` thick, down to a hem at height `hem`. */
export function trouserLegs(b: Build, l: LimbLook, pad: number, hem: number): Prim[] {
  const p: Prim[] = [];
  for (const [s, side] of SIDES) {
    const x = side * b.hipX;
    p.push(
      capsule(`tThigh${s}`, `thigh${s}`, [x, b.hipY, 0], [x, b.kneeY, 0], l.leg[0] + pad, l.leg[1] + pad, { k: 0.05 }),
      capsule(`tShin${s}`, `shin${s}`, [x, b.kneeY, 0], [x, hem, 0], l.leg[1] + pad, l.leg[2] + pad + 0.008, { k: 0.03 }),
    );
  }
  return p;
}

const UP = new Vector3(0, 1, 0);

/** Three stubby fingers and a thumb on each hand, so paws read as hands and not mittens. */
export function fingers(rig: Rig, b: Pick<Build, 'shoulder' | 'upperArm' | 'foreArm'>, palm: number, color: number, digits = 3): void {
  const mat = new MeshStandardMaterial({ color, roughness: 0.85 });
  const size = palm * 0.3;
  for (const [s, side] of SIDES) {
    const hand = rig.bone(`hand${s}`), at = rig.rest(`hand${s}`);
    const wrist = along(mirror(b.shoulder, side), side, b.upperArm + b.foreArm);
    const parts: BufferGeometry[] = [];
    const digit = (from: V3, dir: Vector3, len: number): void => {
      const g = new CapsuleGeometry(size, len, 3, 8);
      g.translate(0, len / 2, 0);
      g.applyQuaternion(new Quaternion().setFromUnitVectors(UP, dir.normalize()));
      g.translate(from[0] - at.x, from[1] - at.y, from[2] - at.z);
      parts.push(g);
    };
    const reach = along(wrist, side, palm * 2.35), d = new Vector3(side * Math.cos(ARM_DROP), -Math.sin(ARM_DROP), 0);
    for (let i = 0; i < digits; i++) {
      const t = digits === 1 ? 0 : (i / (digits - 1)) * 2 - 1;
      digit([reach[0], reach[1], reach[2] + t * palm * 0.62], d.clone().add(new Vector3(0, 0, t * 0.22)), size * (t === 0 ? 2.1 : 1.6));
    }
    const base = along(wrist, side, palm * 1.2);
    digit([base[0], base[1], base[2] + palm * 0.7], d.clone().multiplyScalar(0.7).add(new Vector3(0, 0, 0.9)), size * 1.5);
    const mesh = new Mesh(mergeGeometries(parts), mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    hand.add(mesh);
  }
}

/** A glossy nose on the head. */
export function nose(rig: Rig, at: V3, radius: number, color: number, squash: V3 = [1.15, 0.85, 0.9]): void {
  const h = rig.rest('head');
  const m = add(rig.bone('head'), new SphereGeometry(radius, 16, 12), new MeshPhysicalMaterial({ color, roughness: 0.25, clearcoat: 0.8, envMapIntensity: 5 }), { x: at[0], y: at[1] - h.y, z: at[2] - h.z });
  m.scale.set(...squash);
}

/** Three whiskers a side, fanned out from `at` (given for the left side). */
export function whiskers(rig: Rig, at: V3, length: number, color = 0xe9e1d0): void {
  const h = rig.rest('head'), hair = new MeshStandardMaterial({ color, roughness: 0.6 });
  const geo = new CylinderGeometry(0.0016, 0.0006, length, 5);
  for (const side of [1, -1]) for (let i = 0; i < 3; i++) {
    add(rig.bone('head'), geo, hair, { x: side * (at[0] + length * 0.45), y: at[1] - h.y + (i - 1) * 0.012, z: at[2] - h.z - i * 0.004, rz: side * (-Math.PI / 2 + (i - 1) * 0.22), ry: side * -0.25, cast: false });
  }
}

/** A bow tie on the chest. */
export function bowTie(rig: Rig, mats: Materials, at: V3, color: number, scale = 1): void {
  const c = rig.rest('chest'), tie = new Group(), silk = mats.velvet(color);
  tie.position.set(at[0], at[1] - c.y, at[2] - c.z);
  tie.scale.setScalar(scale);
  for (const side of [1, -1]) {
    const wing = add(tie, new SphereGeometry(1, 16, 12), silk, { x: side * 0.04 });
    wing.scale.set(0.042, 0.027, 0.013);
    wing.rotation.z = side * 0.12;
  }
  add(tie, new SphereGeometry(1, 12, 10), silk, { z: 0.006 }).scale.set(0.014, 0.017, 0.014);
  rig.bone('chest').add(tie);
}

/** Three forward claws and one back claw on each foot, for the birds. */
export function talons(rig: Rig, b: Pick<Build, 'hipX' | 'ankleY'>, reach: number, color: number, size = 0.012): void {
  const mat = new MeshPhysicalMaterial({ color, roughness: 0.35, clearcoat: 0.5 });
  for (const [s, side] of SIDES) {
    const foot = rig.bone(`foot${s}`), x = side * b.hipX, parts: BufferGeometry[] = [];
    const claw = (dx: number, z: number, yaw: number, len: number): void => {
      const g = new ConeGeometry(size, len, 6);
      g.translate(0, len / 2, 0);
      g.applyQuaternion(new Quaternion().setFromUnitVectors(UP, new Vector3(Math.sin(yaw), -0.18, Math.cos(yaw)).normalize()));
      g.translate(dx, size * 1.6 - b.ankleY, z);
      parts.push(g);
    };
    for (const t of [-1, 0, 1]) claw(t * size * 2.4, reach - Math.abs(t) * 0.012, t * 0.3, size * 4.5);
    claw(0, -0.03, Math.PI, size * 3.5);
    const mesh = new Mesh(mergeGeometries(parts), mat);
    mesh.position.x = x - rig.rest(`foot${s}`).x;
    mesh.castShadow = true;
    foot.add(mesh);
  }
}
