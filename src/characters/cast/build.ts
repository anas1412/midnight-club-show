import { CapsuleGeometry, ConeGeometry, CylinderGeometry, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Quaternion, SphereGeometry, Vector3, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { add } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import type { Rig } from '../rig';
import type { V3 } from '../sdf';

// The engine-free half of building a guest lives with the anatomy; it is re-exported here for the cast.
export { ARM_DROP, along, ball, bipedBones, mirror, SIDES, type Build, type Part } from '../anatomy/types';
export { limbs, sleeves, trouserLegs, type LimbLook } from '../anatomy/limbs';
import { ARM_DROP, along, mirror, SIDES, type Build, type Gloss, type Part } from '../anatomy/types';

export const grow = (p: Part, pad: number): V3 => [p.r[0] + pad, p.r[1] + pad, p.r[2] + pad];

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
export function nose(rig: Rig, at: V3, radius: number, gloss: Gloss, squash: V3): void {
  const h = rig.rest('head');
  const mat = new MeshPhysicalMaterial({ color: gloss.color, roughness: gloss.roughness, clearcoat: gloss.clearcoat, clearcoatRoughness: gloss.clearcoatRoughness ?? 0 });
  const m = add(rig.bone('head'), new SphereGeometry(radius, 16, 12), mat, { x: at[0], y: at[1] - h.y, z: at[2] - h.z });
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
