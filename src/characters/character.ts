import { CylinderGeometry, Group, Mesh, MeshPhysicalMaterial, Vector3, type Object3D } from 'three';
import type { Materials } from '../render/materials/library';
import type { Quality } from '../render/quality';
import { Animator, type Motion } from './animator';
import { damp } from '../core/math';
import { buildCharacter } from './body';
import { bends, garmentMesh } from './clothes';
import { buildFace } from './face';
import { furMeshes } from './fur';
import { Rig } from './rig';
import type { CharacterSpec } from './spec';

/** One button: a small disc with a rounded edge, lying flat along +Y until it is turned to face out. */
const BUTTON = new CylinderGeometry(0.008, 0.0095, 0.005, 14), UP = new Vector3(0, 1, 0);

/** One guest: skeleton, skin, fur, clothes and the animation that drives them. */
export class Character {
  readonly group = new Group();
  readonly rig: Rig;
  readonly name: string;
  /** Milliseconds spent generating the meshes. */
  readonly buildTime: number;
  readonly triangles: number;
  /** How much floor the guest takes up: the radius others keep clear of. */
  readonly radius: number;
  /** Half the width across the shoulders and arms. */
  readonly halfWidth: number;
  /** Pose 12 times a second, like stop motion, instead of every frame. */
  stepped = false;
  private animator: Animator;
  private lift = 0;
  private pending = 0;
  private shells: Object3D[];

  constructor(private spec: CharacterSpec, mats: Materials, quality: Quality) {
    const start = performance.now();
    this.name = spec.name;
    this.rig = new Rig(spec.bones);
    this.group.add(this.rig.root);
    this.halfWidth = this.rig.rest('armL').x * 1.42;
    this.radius = Math.min(0.36, Math.max(0.2, this.halfWidth));
    const built = buildCharacter(spec, this.rig, quality.bodyCell);
    const shells = spec.furLength > 0 ? quality.furShells : 0;
    const coat = furMeshes(built.skin, built.fur, this.rig.skeleton, shells, spec.furLength, spec.scales);
    this.group.add(...coat);
    this.shells = coat.slice(1);
    const creases = bends(this.rig);
    built.garments.forEach((geo, i) => this.group.add(garmentMesh(geo, spec.garments[i], this.rig.skeleton, creases)));
    // Buttons ride on whichever part of the body they sit over.
    for (const b of built.buttons) {
      const bone = ['chest', 'spine', 'hips'].find((n) => b.at[1] >= this.rig.rest(n).y) ?? 'hips', rest = this.rig.rest(bone);
      const button = new Mesh(BUTTON, new MeshPhysicalMaterial({ color: spec.garments[b.garment].buttons!.color, roughness: 0.35, clearcoat: 0.6, clearcoatRoughness: 0.3 }));
      button.position.set(b.at[0] - rest.x, b.at[1] - rest.y, b.at[2] - rest.z);
      button.quaternion.setFromUnitVectors(UP, new Vector3(...b.out));
      button.castShadow = true;
      this.rig.bone(bone).add(button);
    }
    spec.dress?.(this.rig, mats);
    this.animator = new Animator(this.rig, spec, buildFace(spec, this.rig));
    const tris = (g: { index: { count: number } | null }): number => (g.index ? g.index.count / 3 : 0);
    this.triangles = tris(built.skin) + tris(built.fur) * shells + built.garments.reduce((n, g) => n + tris(g), 0);
    this.buildTime = performance.now() - start;
  }

  update(dt: number, motion: Motion): void {
    const lift = motion.seated ? motion.seatHeight + this.spec.seatRise - this.rig.rest('thighL').y : 0;
    this.lift += (lift - this.lift) * damp(7, dt);
    if (!this.stepped) return this.animator.update(dt, motion);
    this.pending += dt;
    if (this.pending >= 1 / 12) { this.animator.update(this.pending, motion); this.pending = 0; }
  }

  /** Far from the camera, every other fur layer is skipped; the coat looks the same and costs half. */
  setDistance(metres: number): void {
    const thin = metres > 3;
    this.shells.forEach((s, i) => (s.visible = !thin || i % 2 === 1));
  }

  place(x: number, z: number, yaw: number): void {
    this.group.position.set(x, 0, z);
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
    return out.set(this.group.position.x, this.rig.rest('head').y + 0.17 + this.lift, this.group.position.z);
  }
}
