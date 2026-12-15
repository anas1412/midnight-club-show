// Sitting down and standing up (src/player/controller.ts interact, sitOn, seatInReach and the rise).
// The player's guest takes the nearest free seat in reach, eases onto it and stays held there; asked
// again, it rises and steps out to the floor in front of the seat, and the walk takes over. The
// controller is out of the walk the whole time (Hold), so the seat's own collider never pushes it.
import type { Motion } from '../characters';
import { SEAT_REACH, standPoint, type Seat } from '../../src/player/seats';
import { Hold, type PlayerBody } from './body';
import type { Zones } from './zones';

/** Seconds to ease onto a seat: the game's glide onto it, damp(9), is 95% there in a third of a second. */
const SIT = 1 / 3;
/** Seconds to rise and step clear of a seat (controller.ts: rising = 0.45). */
const RISE = 0.45;
/** The animator's ground speed while rising, for the step out (controller.ts). */
const RISE_PACE = 0.5;

export class Seating {
  /** The seat held, or null. */
  seat: Seat | null = null;
  /** Getting up: stepping clear of the seat just left. */
  private rising = false;

  /**
   * `seats`: the cinema's (babylon/world room.seats), each `y` its cushion's height over `floor`.
   * `hold` is shared with the mirror and the props: one thing holds the guest at a time. Each seat
   * is a zone (zones.ts) as far round it as a guest reaches to sit (SEAT_REACH), open while free.
   */
  constructor(private body: PlayerBody, private hold: Hold, private seats: Seat[], private floor: number, private zones: Zones) {
    for (const seat of seats) zones.circle('seat', seat, seat, floor, SEAT_REACH, () => !seat.occupant);
  }

  /** Whether the guest is on a seat or still getting onto or off it. */
  get busy(): boolean { return this.seat !== null || this.rising; }

  /** The index of the seat held in the room's list, for the network's GuestState; -1 standing. */
  get index(): number { return this.seat ? this.seats.indexOf(this.seat) : -1; }

  /** The seat the player could take right now: the nearest free one whose zone the feet are in, while standing free. */
  inReach(): Seat | null {
    if (this.seat || this.hold.active) return null;
    return this.zones.inside('seat')[0] ?? null;
  }

  /** Sits on the nearest seat in reach, or gets up. Returns whether anything happened. */
  interact(): boolean {
    if (this.seat) { this.stand(); return true; }
    const seat = this.inReach();
    if (!seat) return false;
    seat.occupant = this.body.guest.name;
    this.seat = seat;
    this.rising = false;
    this.hold.glide({ x: seat.x, y: this.floor, z: seat.z, yaw: seat.yaw }, SIT, true, 0);
    return true;
  }

  /** Rises from the seat and steps out in front of it (standPoint), facing the way the seat does. */
  stand(): void {
    const seat = this.seat;
    if (!seat) return;
    seat.occupant = null;
    this.seat = null;
    this.rising = true;
    const to = standPoint(seat);
    this.hold.glide({ x: to.x, y: this.floor, z: to.z, yaw: seat.yaw }, RISE, false, RISE_PACE);
  }

  /** Off the seat at once, with no rise (leaving the room): the guest is let go where it is. */
  leave(): void {
    if (!this.seat) return;
    this.seat.occupant = null;
    this.seat = null;
    this.rising = false;
    this.hold.release();
  }

  /** The guest changed (at the mirror) while seated: the seat is held under the new name. */
  rename(): void {
    if (this.seat) this.seat.occupant = this.body.guest.name;
  }

  /** Once a frame, after the Hold's update: the rise is over once the guest has stepped clear. */
  update(_dt: number): void {
    if (this.rising && !this.hold.moving) this.rising = false;
  }

  /** What the seat adds to the animator's motion this frame (controller.ts update()). */
  pose(m: Motion): Motion {
    m.seated = this.seat !== null;
    if (this.seat) { m.seatHeight = this.seat.y; m.tailCurl = this.seat.tail; m.seatWidth = this.seat.width; m.speed = 0; }
    else if (this.rising) m.speed = this.hold.speed;
    return m;
  }
}
