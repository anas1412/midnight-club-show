// The player's guest as the seats, the mirror and the props see it: Havok's character controller
// (babylon/main.ts drives it) and the guest it carries. One shared mechanism moves the guest when
// the player is not walking: a Hold. It takes the controller out of the walk, eases the guest to a
// place (a seat, the spot before the mirror or a prop, the floor in front of a seat), and moves the
// controller with it by teleporting it each frame (PhysicsCharacterController.setPosition, Babylon's
// documented teleport), so the camera, the UI and the colliders always find the guest where it is seen.
import { EasingFunction, Scalar, SineEase, Vector3, type PhysicsCharacterController } from '@babylonjs/core';
import { angleDelta } from '../../src/core/math';
import type { Guest, SpeciesId } from '../characters';
import { SPECIES } from '../characters';
import { STAIRS, UP } from '../../src/world/layout';

/** The player's guest, as babylon/main.ts drives it. */
export interface PlayerBody {
  readonly controller: PhysicsCharacterController;
  /** The guest the player is now: it changes at the mirror. */
  readonly guest: Guest;
  /** Which way the guest faces, radians about +Y, 0 facing +Z: main's `yaw`, which places the guest and turns the walk. */
  yaw: number;
}

/** A place for the guest's feet, and which way they face. */
export interface Pose { x: number; y: number; z: number; yaw: number }

/**
 * The cast in the order the game numbers its guests (src/characters/cast CAST, the network's guest
 * index): the shared anatomy lists the species in that same order.
 */
export const CAST: readonly SpeciesId[] = Object.keys(SPECIES) as SpeciesId[];

/** How far one step of the stairs rises: feet within half of it of a floor stand on that floor, not on the stairs. */
const STEP = UP / 2 / STAIRS.steps;

/** Where the guest's feet are: the controller's centre less its foot offset (half the capsule, as Babylon keeps it). */
export function feet(body: PlayerBody): Pose {
  const p = body.controller.getPosition();
  return { x: p.x, y: p.y - body.controller.footOffset, z: p.z, yaw: body.yaw };
}

/** Whether the guest stands on the floor at height `floor` (0 the hall, UP the cinema), not on the stairs. */
export function onFloor(body: PlayerBody, floor: number): boolean {
  return Math.abs(feet(body).y - floor) < STEP / 2;
}

/** Puts the controller's feet at `p`, still. */
function teleport(body: PlayerBody, p: Pose): void {
  const c = body.controller;
  c.setPosition(new Vector3(p.x, p.y + c.footOffset, p.z));
  c.setVelocity(Vector3.Zero());
  body.yaw = p.yaw;
}

/** How a glide eases in and out: Babylon's sine easing, slow at both ends. */
const EASE = new SineEase();
EASE.setEasingMode(EasingFunction.EASINGMODE_EASEINOUT);

/**
 * Holds the player's guest out of the walk and places it. While `active`, babylon/main.ts must not
 * integrate the controller (no walking, no gravity): the Hold has put it where the guest is.
 */
export class Hold {
  private from: Pose = { x: 0, y: 0, z: 0, yaw: 0 };
  private to: Pose = { x: 0, y: 0, z: 0, yaw: 0 };
  private time = 0;
  private length = 0;
  private stay = false;
  private held = false;
  private pace = 0;

  constructor(private body: PlayerBody) {}

  /** True while the guest is held: gliding somewhere, or kept still (seated, at the mirror, at a prop). */
  get active(): boolean { return this.held; }

  /** True while the guest is still on the way to where it was sent. */
  get moving(): boolean { return this.held && this.time < this.length; }

  /** Where the guest is sent, or is kept. */
  get target(): Readonly<Pose> { return this.to; }

  /** The ground speed the animator is given for the glide this frame, metres a second. */
  get speed(): number { return this.moving ? this.pace : 0; }

  /**
   * Eases the guest to `to` over `seconds`, from where it is seen now. `stay`: keep it held there on
   * arrival (seated, at the mirror, at a prop); otherwise the walk takes over on arrival. `pace`: the
   * ground speed the animator is given on the way (0: the feet stay put, as when sitting down).
   */
  glide(to: Pose, seconds: number, stay: boolean, pace: number): void {
    this.from = this.held ? this.now() : feet(this.body);
    this.to = { ...to };
    this.time = 0;
    this.length = Math.max(1e-3, seconds);
    this.stay = stay;
    this.pace = pace;
    this.held = true;
    this.body.controller.setVelocity(Vector3.Zero());
  }

  /** Walks the guest to `to` at `pace` (metres a second), turning on the way, and keeps it there. */
  walkTo(to: Pose, pace: number): void {
    const p = feet(this.body);
    const distance = Math.hypot(to.x - p.x, to.z - p.z);
    // A turn on the spot still takes a moment: a quarter of a second for a half turn.
    const turning = Math.abs(angleDelta(this.body.yaw, to.yaw)) / Math.PI / 4;
    const seconds = Math.max(distance / pace, turning);
    this.glide(to, seconds, true, distance > 0.05 ? distance / seconds : 0);
  }

  /** Lets go of the guest where it now is: the walk takes over from there. */
  release(): void {
    if (!this.held) return;
    this.held = false;
    teleport(this.body, this.now());
  }

  /** Once a frame, before the guest is placed from the controller. */
  update(dt: number): void {
    if (!this.held) return;
    this.time = Math.min(this.length, this.time + dt);
    const at = this.now();
    teleport(this.body, at);
    if (this.time >= this.length && !this.stay) this.held = false;
  }

  /** Where the glide has got to. */
  private now(): Pose {
    const k = EASE.ease(Math.min(1, this.time / this.length));
    const { from, to } = this;
    return { x: Scalar.Lerp(from.x, to.x, k), y: Scalar.Lerp(from.y, to.y, k), z: Scalar.Lerp(from.z, to.z, k), yaw: from.yaw + angleDelta(from.yaw, to.yaw) * k };
  }
}
