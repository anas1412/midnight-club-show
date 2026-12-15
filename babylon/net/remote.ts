// The other guests in a shared room, each played in another browser: built when they come in, eased
// toward where their browser last said they were (src/player/controller.ts Player.update with
// `remote` set), and taken away when they go. Only the room decides who is here; nothing here guesses.
import { Quaternion } from '@babylonjs/core';
import { angleDelta, clamp, damp, lerp } from '../../src/core/math';
import { CAST_ORDER } from '../../src/characters/order';
import type { GuestState } from '../../src/net/protocol';
import type { Seat } from '../../src/player/seats';
import { STAIRS, UP } from '../../src/world/layout';
import { idle, SPECIES, type Guest, type Motion, type SpeciesId } from '../characters';

/**
 * Whether someone standing at (x, y, z) is in the hall: on its floor, short of the first flight's
 * bottom step. On the stairs or upstairs they are not (src/main.ts: the hall level, which the
 * player leaves onto the stairs past FLIGHT1.z0 between its sides, and which is under UP / 2).
 */
export function inHall(x: number, y: number, z: number): boolean {
  const f = STAIRS.first;
  return y < UP / 2 && !(x > f.x0 && x < f.x1 && z > f.z0);
}

/** Where the other browser last said its guest was (src/player/controller.ts Player.remote). */
interface Far { x: number; z: number; yaw: number; speed: number; gazeYaw: number; gazePitch: number; y: number }

interface Remote {
  i: number;
  species: SpeciesId;
  /** The guest's name ("Fox"), as a seat's occupant is named. */
  name: string;
  guest: Guest | null;
  /** Gone from the room while still being built: let go of as soon as it is. */
  dropped: boolean;
  far: Far | null;
  seat: Seat | null;
  x: number; z: number; yaw: number; floor: number; speed: number;
  /** Placed yet: the first word puts the guest straight there. */
  placed: boolean;
  shown: boolean;
  motion: Motion;
}

export interface RemoteHooks {
  /** Builds a guest of this species in the scene, lit and casting shadows: the main build's job. Its draws are recorded again here, once it is hidden. */
  spawn(species: SpeciesId): Promise<Guest>;
  /** Takes a guest built by spawn() out of the scene and disposes of it, recording the snapshot's draws again around that. */
  despawn(guest: Guest): void;
  /** The cinema's seats, numbered as GuestState.seat numbers them (house.room.seats). */
  seats: Seat[];
  /** Recorded draws must be recorded again: a guest was shown or hidden. */
  rerecord(why: string): void;
}

const turned = new Quaternion();

export class Remotes {
  private by = new Map<number, Remote>();
  /** Where a guest who just changed into another one stood: the new one stands there (src/main.ts swapped). */
  private handed = new Map<number, { x: number; z: number; yaw: number; floor: number }>();

  constructor(private hooks: RemoteHooks) {}

  /** The guests built and in the room now. */
  get guests(): Guest[] {
    const out: Guest[] = [];
    for (const r of this.by.values()) if (r.guest && !r.dropped) out.push(r.guest);
    return out;
  }

  /** The guest that guest number `i` is, once built. */
  guest(i: number): Guest | null {
    return this.by.get(i)?.guest ?? null;
  }

  /** Whether guest `i` is seen from here this frame. */
  shown(i: number): boolean {
    return this.by.get(i)?.shown ?? false;
  }

  /** Everyone in the room (`present`) but this browser's own guest (`me`): the rest are built, the gone let go of. */
  sync(present: Iterable<number>, me: number): void {
    const want = new Set([...present].filter((i) => i !== me && i >= 0 && i < CAST_ORDER.length));
    for (const [i, r] of this.by) if (!want.has(i)) this.drop(i, r);
    for (const i of want) if (!this.by.has(i)) this.add(i);
  }

  /** What another browser said about its guest. */
  state(s: GuestState): void {
    const r = this.by.get(s.i);
    if (!r) return;
    r.far = { x: s.x, z: s.z, yaw: s.yaw, speed: s.speed, gazeYaw: s.gy, gazePitch: s.gp, y: s.y };
    this.setSeat(r, s.seat >= 0 ? this.hooks.seats[s.seat] ?? null : null);
    if (!r.placed) { r.x = s.x; r.z = s.z; r.yaw = s.yaw; r.floor = s.y; r.placed = true; }
  }

  /** Whoever played `from` plays `to` now: the new guest stands where the old one stood. */
  move(from: number, to: number): void {
    const r = this.by.get(from);
    if (r?.placed) this.handed.set(to, { x: r.x, z: r.z, yaw: r.yaw, floor: r.floor });
  }

  /**
   * Once a frame. `sees`: whether this browser's player is out of the hall (each player's hall is
   * their own, so from it nobody is seen, src/main.ts seen()). `talking`: how loudly guest `i` speaks.
   */
  update(dt: number, sees: boolean, talking: (i: number) => number): void {
    for (const r of this.by.values()) {
      const g = r.guest;
      if (!g || r.dropped) continue;
      // Seen from the stairs or the cinema, once their browser has said they are on the top half of the stairs or up.
      const shown = sees && !!r.far && r.far.y > UP / 2;
      if (shown !== r.shown) {
        r.shown = shown;
        g.root.setEnabled(shown);
        this.hooks.rerecord(`${g.name} ${shown ? 'shown' : 'hidden'}`);
      }
      this.step(r, g, dt, talking(r.i));
    }
  }

  /** Lets every guest go: the room is left. */
  clear(): void {
    for (const [i, r] of this.by) this.drop(i, r);
    this.handed.clear();
  }

  private add(i: number): void {
    const species = CAST_ORDER[i];
    const r: Remote = { i, species, name: SPECIES[species]().name, guest: null, dropped: false, far: null, seat: null, x: 0, z: 0, yaw: 0, floor: 0, speed: 0, placed: false, shown: false, motion: idle() };
    const handed = this.handed.get(i);
    if (handed) { Object.assign(r, handed); r.placed = true; this.handed.delete(i); }
    this.by.set(i, r);
    void this.hooks.spawn(species).then((g) => {
      if (r.dropped) { this.hooks.despawn(g); return; }
      r.guest = g;
      // Hidden until the room says where they are and they are seen from here.
      g.root.setEnabled(false);
      g.root.rotationQuaternion ??= Quaternion.Identity();
      this.hooks.rerecord(`${g.name} arrived`);
    }, (e: unknown) => { console.error(`[net] could not build guest ${i} (${species})`, e); if (this.by.get(i) === r) this.by.delete(i); });
  }

  private drop(i: number, r: Remote): void {
    r.dropped = true;
    this.setSeat(r, null);
    this.by.delete(i);
    if (r.guest) {
      const g = r.guest;
      r.guest = null;
      this.hooks.despawn(g);
    }
  }

  private setSeat(r: Remote, seat: Seat | null): void {
    if (r.seat === seat) return;
    if (r.seat) r.seat.occupant = null;
    if (seat) seat.occupant = r.name;
    r.seat = seat;
  }

  /** src/player/controller.ts Player.update for a guest played elsewhere, the same rates. */
  private step(r: Remote, g: Guest, dt: number, talking: number): void {
    const far = r.far;
    const before = r.yaw;
    if (far) {
      // At the height the other browser gives, stepping with them up the stairs, and straight there on another floor.
      r.floor = Math.abs(far.y - r.floor) > 1 ? far.y : lerp(r.floor, far.y, damp(12, dt));
      if (!r.seat) {
        // Glide to where the other browser last put them.
        const k = damp(12, dt);
        r.x = lerp(r.x, far.x, k);
        r.z = lerp(r.z, far.z, k);
        r.yaw += angleDelta(r.yaw, far.yaw) * k;
        r.speed = lerp(r.speed, far.speed, damp(10, dt));
      }
    }
    if (r.seat) {
      const k = damp(9, dt);
      r.x = lerp(r.x, r.seat.x, k);
      r.z = lerp(r.z, r.seat.z, k);
      r.yaw += angleDelta(r.yaw, r.seat.yaw) * k;
      r.speed = 0;
    }
    const m = r.motion;
    m.speed = r.speed;
    m.turn = clamp(angleDelta(before, r.yaw) / Math.max(dt, 1e-4), -6, 6);
    m.seated = r.seat !== null;
    m.talking = talking;
    if (r.seat) { m.seatHeight = r.seat.y; m.tailCurl = r.seat.tail; m.seatWidth = r.seat.width; }
    m.gazeYaw = far?.gazeYaw ?? 0;
    m.gazePitch = far?.gazePitch ?? 0;
    // Placed even while hidden: their voice comes from their head (babylon/net/index.ts). Posed only when seen.
    g.root.position.set(r.x, r.floor, r.z);
    Quaternion.RotationYawPitchRollToRef(r.yaw, 0, 0, turned);
    g.root.rotationQuaternion!.copyFrom(turned);
    g.root.computeWorldMatrix(true);
    if (!r.shown) return;
    g.update(dt, m);
  }
}
