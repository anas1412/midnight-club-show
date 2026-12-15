import { Box3, Color, CylinderGeometry, DoubleSide, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, Vector3 } from 'three';
import type { Materials } from '../render/materials/library';
import type { Quality } from '../render/quality';
import { Animator, type Motion } from './animator';
import { damp } from '../core/math';
import { buildCharacter, type BuiltCharacter } from './body';
import { bends, garmentMeshes, type Bend } from './clothes';
import { buildFace } from './face';
import { furMeshes, type Coat } from './fur';
import { mergeRigid } from './merge';
import { Rig } from './rig';
import type { CharacterSpec } from './spec';
import { VIEW } from '../player/tuning';

/** One button: a small disc with a rounded edge, lying flat along +Y until it is turned to face out. */
const BUTTON = new CylinderGeometry(0.0105, 0.0125, 0.006, 16), UP = new Vector3(0, 1, 0);

/** One guest: skeleton, skin, fur, clothes and the animation that drives them. */
export class Character {
  readonly group = new Group();
  readonly rig: Rig;
  readonly name: string;
  /** Milliseconds spent building the guest on this thread (the meshing may have been done in a worker). */
  readonly buildTime: number;
  readonly triangles: number;
  /** How much floor the guest takes up: the radius others keep clear of. */
  readonly radius: number;
  /** Half the width across the shoulders and arms. */
  readonly halfWidth: number;
  /** How far the guest reaches out behind (a tail, a coat's tails), from their middle. */
  readonly tailReach: number;
  /** How far the guest reaches out in front (a snout, a beak), from their middle. */
  readonly noseReach: number;
  /** How far the top of the guest, hat and horns included, is above their head bone. */
  readonly crown: number;
  /** Pose 12 times a second, like stop motion, instead of every frame. */
  stepped = false;
  private animator: Animator;
  private lift = 0;
  private pending = 0;
  private coat: Coat;
  private creases: Bend[];
  /** How far each joint is bent, 0 to 1, for the creases in the cloth over it. */
  private flex: { value: number[] };

  /** `built` is the body and clothes already meshed elsewhere (the loading worker); without it they are meshed here. */
  constructor(private spec: CharacterSpec, mats: Materials, quality: Quality, built?: BuiltCharacter) {
    const start = performance.now();
    this.name = spec.name;
    this.rig = new Rig(spec.bones);
    this.group.add(this.rig.root);
    this.halfWidth = this.rig.rest('armL').x * 1.42;
    this.radius = Math.min(0.36, Math.max(0.2, this.halfWidth));
    built ??= buildCharacter(spec, this.rig, quality.bodyCell);
    // What the guest is really made of, measured on the built body and clothes: they face +z, so
    // a tail reaches toward -z and a snout or beak toward +z. Fur stands a little further out.
    let back = 0, front = 0;
    for (const geo of [built.skin, built.fur, ...built.garments]) {
      const pos = geo.getAttribute('position');
      for (let i = 0; i < pos.count; i++) { const z = pos.getZ(i); if (z < -back) back = -z; if (z > front) front = z; }
    }
    this.tailReach = back + spec.furLength;
    this.noseReach = front + spec.furLength;
    const shells = spec.furLength > 0 ? quality.furShells : 0;
    const coat = furMeshes(built.skin, built.fur, this.rig.skeleton, shells, spec.furLength, spec.scales);
    this.group.add(...coat.meshes);
    this.coat = coat;
    this.creases = bends(this.rig);
    this.flex = { value: this.creases.map(() => 0) };
    built.garments.forEach((geo, i) => this.group.add(...garmentMeshes(geo, spec.garments[i], this.rig.skeleton, this.creases, this.flex)));
    // Collars and lapels ride on the chest. A lapel is a shade darker, as cloth turned back on itself.
    for (const t of built.trims) {
      const rest = this.rig.rest(t.bone), color = new Color(spec.garments[t.garment].color).multiplyScalar(t.collar ? 1 : 0.86);
      const cloth = new MeshStandardMaterial({ color, roughness: 0.85, side: DoubleSide });
      for (const flip of t.mirror ? [1, -1] : [1]) {
        const piece = new Mesh(t.geometry, cloth);
        piece.position.set(t.at[0] - rest.x, t.at[1] - rest.y, t.at[2] - rest.z);
        piece.scale.x = flip;
        piece.castShadow = piece.receiveShadow = true;
        this.rig.bone(t.bone).add(piece);
      }
    }
    // Buttons ride on whichever part of the body they sit over.
    const buttonLook: MeshPhysicalMaterial[] = [];
    for (const b of built.buttons) {
      const bone = ['chest', 'spine', 'hips'].find((n) => b.at[1] >= this.rig.rest(n).y) ?? 'hips', rest = this.rig.rest(bone);
      const button = new Mesh(BUTTON, (buttonLook[b.garment] ??= new MeshPhysicalMaterial({ color: spec.garments[b.garment].buttons!.color, roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.3 })));
      button.position.set(b.at[0] - rest.x, b.at[1] - rest.y, b.at[2] - rest.z);
      button.quaternion.setFromUnitVectors(UP, new Vector3(...b.out));
      button.castShadow = true;
      this.rig.bone(bone).add(button);
    }
    spec.dress?.(this.rig, mats);
    mergeRigid(this.rig.skeleton.bones);
    // Measured now, in the pose the guest was built in, before anything has moved them.
    this.group.updateMatrixWorld(true);
    this.crown = new Box3().setFromObject(this.group).max.y - this.group.position.y - this.rig.rest('head').y;
    this.animator = new Animator(this.rig, spec, buildFace(spec, this.rig));
    const tris = (g: { index: { count: number } | null }): number => (g.index ? g.index.count / 3 : 0);
    this.triangles = tris(built.skin) + tris(built.fur) * shells + built.garments.reduce((n, g) => n + tris(g), 0);
    this.buildTime = performance.now() - start;
  }

  update(dt: number, motion: Motion): void {
    const lift = motion.seated ? motion.seatHeight + this.spec.seatRise - this.rig.rest('thighL').y : 0;
    this.lift += (lift - this.lift) * damp(7, dt);
    if (!this.stepped) this.animator.update(dt, motion);
    else {
      this.pending += dt;
      if (this.pending >= 1 / 12) { this.animator.update(this.pending, motion); this.pending = 0; }
    }
    this.creases.forEach((c, i) => {
      const bent = 2 * Math.acos(Math.min(1, Math.abs(this.rig.bone(c.bone).quaternion.w)));
      this.flex.value[i] = Math.min(1, bent / 1.3);
    });
  }

  /** Far from the camera, every other fur layer is skipped; the coat looks the same and costs half. */
  setDistance(metres: number): void {
    const thin = metres > 3;
    this.coat.thin(thin);
  }

  /** Stands the guest at (x, z) on a floor `y` high, turned to `yaw`. */
  place(x: number, z: number, yaw: number, y = 0): void {
    this.group.position.set(x, y, z);
    this.group.rotation.y = yaw;
  }

  /** World position of the eyes. */
  eyes(out: Vector3): Vector3 {
    this.group.updateWorldMatrix(true, false);
    const head = this.rig.bone('head');
    head.updateWorldMatrix(true, false);
    return out.set(0, 0.17, 0.04).applyMatrix4(head.matrixWorld);
  }

  /**
   * Where the camera orbits: eye height over the guest's feet, eased down when they sit.
   * It is worked out from where the guest stands and not from the head bone, so no glance,
   * breath or step of the puppet can move the camera.
   */
  anchor(out: Vector3): Vector3 {
    return out.set(this.group.position.x, this.group.position.y + this.rig.rest('head').y + VIEW.overHead + this.lift, this.group.position.z);
  }
}
