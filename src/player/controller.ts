import { Vector3 } from 'three';
import type { Character } from '../characters/character';
import type { Motion } from '../characters/animator';
import type { Input } from '../core/input';
import { angleDelta, clamp, damp, lerp } from '../core/math';
import { pushApart, pushOut, type Bounds, type Box } from '../world/colliders';
import type { FollowCamera } from './camera';
import { nearestFreeSeat, standPoint, type Seat } from './seats';

const WALK = 1.15, RUN = 2.1;

/** One floor of the house as a walker knows it. */
export interface Level { boxes: readonly Box[]; bounds: Bounds; seats: Seat[] }
const eye = new Vector3();
const REST = { x: 0, z: 0 };

/**
 * One guest in the room: where they stand or sit. The guest the player is
 * controlling reads the keyboard; the others stay put and watch.
 */
export class Player {
  x: number; z: number; yaw: number;
  seat: Seat | null = null;
  /** Whether somebody is playing this guest. A guest nobody plays is not in the room at all. */
  present = false;
  private spawn: { x: number; z: number; yaw: number };
  /** Everyone else in the room. */
  others: Player[] = [];
  /** Set while someone in another browser plays this guest: where they last said they were. */
  remote: { x: number; z: number; yaw: number; speed: number; gazeYaw: number; gazePitch: number } | null = null;
  /** How loudly this guest is speaking, 0..1. */
  talking = 0;
  /** Set while the player is watching the film full-window: the guest stays exactly where they are. */
  still = false;
  /** Whether this is the guest the player is controlling. */
  active = false;
  private speed = 0;
  /** Seconds left of walking clear of a seat, when furniture is ignored. */
  private rising = 0;
  private riseTo = { x: 0, z: 0 };
  private motion: Motion = { speed: 0, turn: 0, seated: false, seatHeight: 0, tailCurl: 1, gazeYaw: 0, gazePitch: 0, talking: 0 };

  constructor(
    readonly character: Character, private input: Input, private view: FollowCamera,
    private boxes: readonly Box[], private bounds: Bounds, private seats: Seat[],
    spawn: { x: number; z: number; yaw: number },
  ) {
    this.spawn = spawn;
    this.x = spawn.x; this.z = spawn.z; this.yaw = spawn.yaw;
  }

  /** Brings the guest into the room, or takes them out of it: off their seat and back to the door. */
  setPresent(present: boolean): void {
    if (this.present === present) return;
    this.present = present;
    this.character.group.visible = present;
    if (present) return;
    this.setSeat(null);
    this.remote = null;
    this.speed = 0; this.rising = 0;
    this.x = this.spawn.x; this.z = this.spawn.z; this.yaw = this.spawn.yaw;
  }

  /** Puts the guest on this spot at once, standing. */
  standAt(x: number, z: number, yaw: number): void {
    this.setSeat(null);
    this.remote = null;
    this.speed = 0; this.rising = 0;
    this.x = x; this.z = z; this.yaw = yaw;
  }

  /** How high the floor this guest is on stands: the hall's, or the cinema's upstairs. */
  floor = 0;

  /** Moves the guest to another floor: its walls, furniture and seats, and its height. */
  setLevel(level: Level): void {
    this.boxes = level.boxes; this.bounds = level.bounds; this.seats = level.seats;
    this.floor = level.bounds.floor ?? 0;
  }

  /** Hands the keyboard and camera to this guest. */
  takeControl(): void {
    this.active = true;
    this.view.yaw = this.yaw + Math.PI;
    this.view.snap();
  }

  /** Takes a seat, or leaves the one held, without any walking. */
  setSeat(seat: Seat | null): void {
    if (this.seat === seat) return;
    if (this.seat) this.seat.occupant = null;
    if (seat) seat.occupant = this.character.name;
    this.seat = seat;
  }

  /** Where the head is turned, for telling other browsers. */
  get gaze(): { yaw: number; pitch: number } {
    return { yaw: this.motion.gazeYaw, pitch: this.motion.gazePitch };
  }

  get pace(): number {
    return this.speed;
  }

  /** Puts the guest straight onto a seat. */
  sitOn(seat: Seat): void {
    this.setSeat(seat);
    this.x = seat.x; this.z = seat.z; this.yaw = seat.yaw;
  }

  /** The seat the player could take right now. */
  seatInReach(): Seat | null {
    return this.seat ? null : nearestFreeSeat(this.seats, this.x, this.z);
  }

  /** Sit down on the nearest seat, or stand up. */
  interact(): void {
    if (this.seat) {
      this.riseTo = standPoint(this.seat);
      this.rising = 0.45;
      this.seat.occupant = null;
      this.seat = null;
      return;
    }
    const seat = this.seatInReach();
    if (seat) { seat.occupant = this.character.name; this.seat = seat; this.rising = 0; }
  }

  /** `watch` is what a guest who is not being controlled looks at. */
  update(dt: number, watch?: Vector3): void {
    if (!this.present) return;
    const before = this.yaw;
    const far = this.remote;
    if (far && !this.seat) {
      // Glide to where the other browser last put them.
      const k = damp(12, dt);
      this.x = lerp(this.x, far.x, k);
      this.z = lerp(this.z, far.z, k);
      this.yaw += angleDelta(this.yaw, far.yaw) * k;
      this.speed = lerp(this.speed, far.speed, damp(10, dt));
    } else if (this.seat) {
      const k = damp(9, dt);
      this.x = lerp(this.x, this.seat.x, k);
      this.z = lerp(this.z, this.seat.z, k);
      this.yaw += angleDelta(this.yaw, this.seat.yaw) * k;
      this.speed = 0;
    } else if (this.rising > 0) {
      this.rising -= dt;
      const k = damp(8, dt);
      this.x = lerp(this.x, this.riseTo.x, k);
      this.z = lerp(this.z, this.riseTo.z, k);
      this.speed = 0.5;
    } else {
      const a = this.active && !this.still ? this.input.axis() : REST, len = Math.hypot(a.x, a.z);
      let goal = 0;
      if (len > 0) {
        const sy = Math.sin(this.view.yaw), cy = Math.cos(this.view.yaw);
        const wx = (-sy * a.z + cy * a.x) / len, wz = (-cy * a.z - sy * a.x) / len;
        this.yaw += angleDelta(this.yaw, Math.atan2(wx, wz)) * damp(11, dt);
        goal = this.input.isHeld('run') ? RUN : WALK;
        this.speed = lerp(this.speed, goal, damp(8, dt));
        const p = { x: this.x + wx * this.speed * dt, z: this.z + wz * this.speed * dt };
        const r = this.character.radius;
        // Other guests on their feet are solid too; furniture has the last word.
        pushApart(p, r, this.others.filter((o) => o.present && !o.seat).map((o) => ({ x: o.x, z: o.z, r: o.character.radius })));
        pushOut(p, r, this.boxes, this.bounds);
        // Speed is what was actually covered, so walking into a wall does not moonwalk.
        const moved = Math.hypot(p.x - this.x, p.z - this.z) / Math.max(dt, 1e-4);
        this.speed = Math.min(this.speed, moved + 0.15);
        this.x = p.x; this.z = p.z;
      } else this.speed = lerp(this.speed, 0, damp(10, dt));
    }

    const m = this.motion;
    m.speed = this.speed;
    m.turn = clamp(angleDelta(before, this.yaw) / Math.max(dt, 1e-4), -6, 6);
    m.seated = this.seat !== null;
    m.talking = this.talking;
    if (this.seat) { m.seatHeight = this.seat.y; m.tailCurl = this.seat.tail; m.seatWidth = this.seat.width; }
    if (far) {
      m.gazeYaw = far.gazeYaw;
      m.gazePitch = far.gazePitch;
    } else if (this.active) {
      // Look where the camera looks, as far as the neck allows.
      // Past the shoulder the head cannot follow. It eases back to face front there, where
      // it used to whip from one shoulder to the other as the camera crossed in front.
      const turn = angleDelta(this.yaw, this.view.yaw + Math.PI);
      const reach = 1 - clamp((Math.abs(turn) - 1.3) / 0.9, 0, 1);
      m.gazeYaw = turn * reach;
      m.gazePitch = this.view.pitch * 0.6 * reach;
    } else if (watch) {
      const dx = watch.x - this.x, dz = watch.z - this.z;
      m.gazeYaw = angleDelta(this.yaw, Math.atan2(dx, dz));
      m.gazePitch = 0;
    }
    this.character.place(this.x, this.z, this.yaw, this.floor);
    this.character.update(dt, m);
    if (!this.active) { this.character.group.visible = true; return; }
    this.view.update(dt, this.character.anchor(eye));
    this.character.group.visible = !this.view.inside;
  }

  /** World position of this guest's eyes. */
  eyes(out: Vector3): Vector3 {
    return this.character.eyes(out);
  }
}
