import { Vector3 } from 'three';
import type { Character } from '../characters/character';
import type { Motion } from '../characters/animator';
import type { Input } from '../core/input';
import { angleDelta, clamp, damp, lerp } from '../core/math';
import { pushApart, pushOut, type Bounds, type Box } from '../world/colliders';
import type { FollowCamera } from './camera';
import { nearestFreeSeat, standPoint, type Seat } from './seats';
import { RUN, WALK } from './tuning';

/** How thick a tail's end or a snout is, as far as walls and furniture are concerned. */
const TIP = 0.06;

/** One floor of the house as a walker knows it. */
export interface Level {
  boxes: readonly Box[]; bounds: Bounds; seats: Seat[];
  /** How high the ground stands at a spot, where it is not one flat floor: on the stairs. */
  height?: (x: number, z: number) => number;
  /** What a tail or snout runs into, where that is not what the body does: tails lie over low steps. */
  tailBoxes?: readonly Box[];
  /** What the camera keeps inside and out of, where that is not what the walker does. */
  view?: { boxes: readonly Box[]; bounds: Bounds };
}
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
  remote: { x: number; z: number; yaw: number; speed: number; gazeYaw: number; gazePitch: number; y: number } | null = null;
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
    this.tailBoxes = boxes;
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
    this.height = level.height ?? null;
    this.tailBoxes = level.tailBoxes ?? level.boxes;
    this.floor = this.height ? this.height(this.x, this.z) : level.bounds.floor ?? 0;
  }
  private height: ((x: number, z: number) => number) | null = null;
  private tailBoxes: readonly Box[] = [];
  /**
   * Called with each step the player's guest is about to take, before walls and furniture have
   * their say: where a step crosses onto the stairs or off them, the floor underfoot changes here.
   */
  crossing: ((from: { x: number; z: number }, to: { x: number; z: number }) => void) | null = null;
  /** How far to lift the tail over the ground behind, standing here: the house knows where its stairs are. */
  tailOver: ((x: number, z: number, yaw: number, floor: number) => number) | null = null;
  private tailLift = 0;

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
    // Played elsewhere: at the height the other browser gives, stepping with them up the stairs
    // and straight there when they appear on another floor.
    if (far) this.floor = Math.abs(far.y - this.floor) > 1 ? far.y : lerp(this.floor, far.y, damp(12, dt));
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
        pushApart(p, r, this.others.filter((o) => o.present && !o.seat && Math.abs(o.floor - this.floor) < 1).map((o) => ({ x: o.x, z: o.z, r: o.character.radius })));
        this.crossing?.({ x: this.x, z: this.z }, p);
        pushOut(p, r, this.boxes, this.bounds);
        // What sticks out past the body is solid too, a tail behind and a snout or beak in front:
        // wherever its middle or end would go into a wall or furniture, the whole guest is moved
        // off by as much, then the body is put clear again.
        const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
        // A sharp turn sweeps a long tail round fast; the guest is shouldered aside no faster than a
        // walk, so a turn against a wall is a shuffle over a few frames, never a jump.
        const reaches = [-this.character.tailReach, this.character.noseReach].filter((d) => Math.abs(d) > r + TIP);
        if (reaches.length) {
          const sx = p.x, sz = p.z;
          for (let pass = 0; pass < 2; pass++) {
            for (const d of reaches) for (const f of [0.6, 1]) {
              const at = d * f - Math.sign(d) * TIP, t = { x: p.x + fx * at, z: p.z + fz * at }, tx = t.x, tz = t.z;
              pushOut(t, TIP, this.tailBoxes, this.bounds);
              p.x += t.x - tx; p.z += t.z - tz;
            }
          }
          const shove = Math.hypot(p.x - sx, p.z - sz), most = WALK * dt;
          if (shove > most) { p.x = sx + (p.x - sx) * (most / shove); p.z = sz + (p.z - sz) * (most / shove); }
          pushOut(p, r, this.boxes, this.bounds);
        }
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
    // The tail stays off the steps: lifted by the rise of the ground under it, behind the guest.
    const lift = this.tailOver && !this.seat ? this.tailOver(this.x, this.z, this.yaw, this.floor) : 0;
    this.tailLift = lerp(this.tailLift, lift, damp(10, dt));
    m.tailLift = this.tailLift;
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
    if (this.height && !far) this.floor = this.height(this.x, this.z);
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
