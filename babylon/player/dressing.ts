// The dressing mirror in the hall (src/main.ts atMirror, startDressing, turnDressing,
// confirmDressing, cancelDressing, stopDressing), with the wardrobe (docs/BABYLON_PLAN.md 3c): a
// guest is a body and what it wears, so the mirror changes both, one after the other.
//   1. Guest: step up and turn through the guests nobody else in the room plays. Each is built
//      the first time it is turned to (babylon/characters buildGuest) and kept, hidden, after.
//      Choosing one asks the room first, so two people never end up as one guest.
//   2. Clothes: turn through the wardrobe, every guest's outfit (any body wears any of them),
//      tailored onto the chosen body as it stands there (Guest.wear).
// Stepping away from the guest turn puts back who you were; from the clothes turn, what you wore.
import type { Guest, Outfit, SpeciesId } from '../characters';
import { SPECIES } from '../characters';
import type { Hud } from '../ui/hud';
import { MIRROR } from '../../src/world/layout';
import { WALK } from '../../src/player/tuning';
import { CAST, Hold, type PlayerBody } from './body';
import type { RoomLink } from './link';
import type { Zones } from './zones';

export interface DressingOptions {
  body: PlayerBody;
  /** Shared with the seats and the props: the guest is held before the mirror while dressing. */
  hold: Hold;
  /** Where the mirror is used: a zone (zones.ts) round its spot, as far as MIRROR.reach, on the hall's floor. */
  zones: Zones;
  hud: Pick<Hud, 'setChooser'>;
  /** Builds a guest of `species` in its own clothes, hidden (its root disabled) until worn. */
  build(species: SpeciesId): Promise<Guest>;
  /**
   * Makes `guest` the player's guest in place of the one now: shown, carried by the controller (its
   * capsule sized from the guest), lit by the room it stands in, casting shadows, posed each frame.
   * The guest left is hidden, not disposed: the mirror may come back to it.
   */
  become(guest: Guest): void;
  /** The player has finished at the mirror as this guest in these clothes: who waits at the door next time (settings.guest, settings.outfit). */
  remember(guest: Guest, outfit: Outfit): void;
  /** The shared room, or null offline. */
  link(): RoomLink | null;
}

/** The wardrobe: each guest's own outfit, named after them. */
interface Look { owner: string; outfit: Outfit }

/** Two outfits are the same when they hold the same garments and accessories, in any order. */
const same = (a: Outfit, b: Outfit): boolean => {
  const key = (o: Outfit): string => `${[...o.garments].sort().join(',')}|${[...o.accessories].sort().join(',')}`;
  return key(a) === key(b);
};

const copy = (o: Outfit): Outfit => ({ garments: [...o.garments], accessories: [...o.accessories] });

export class Dressing {
  /** Every guest built so far, by species: the player's, and those turned to at the mirror. */
  private cast = new Map<SpeciesId, Promise<Guest>>();
  private readonly looks: Look[] = CAST.map((s) => { const a = SPECIES[s](); return { owner: a.name, outfit: a.outfit }; });
  private stage: 'guest' | 'clothes' | null = null;
  /** Who the player was on stepping up (an index into CAST), and what they wore then. */
  private from = -1;
  private fromOutfit: Outfit = { garments: [], accessories: [] };
  /** The guest turned to (an index into CAST); it may still be on its way. */
  private aim = -1;
  /** The look turned to, in the clothes turn; -1: what the guest had on, which is none of them. */
  private look = -1;
  /** Waiting for the room to say yes or no to the guest chosen. */
  private asked = false;
  /** Something is being built or tailored: confirming waits for it. */
  private pending = 0;
  /** Each turn takes a ticket; a guest that arrives after a later turn is not put on. */
  private ticket = 0;
  private note = '';

  constructor(private o: DressingOptions) {
    this.cast.set(o.body.guest.species, Promise.resolve(o.body.guest));
    o.zones.circle('mirror', null, MIRROR.stand, 0, MIRROR.reach);
  }

  /** True at the mirror. */
  get active(): boolean { return this.stage !== null; }

  /**
   * True while a guest is only being tried on: the room still knows this browser as who it was, so
   * nothing about this guest is sent (src/main.ts sends no state while dressing).
   */
  get trying(): boolean { return this.stage === 'guest'; }

  /** Whether the player stands where the mirror is used: before it, in the hall, on its floor. */
  here(): boolean {
    return !this.o.hold.active && this.o.zones.in('mirror');
  }

  /** Steps up to the mirror: the guest walks to its spot facing the glass, and the guest turn begins. */
  start(): void {
    if (this.stage) return;
    const g = this.o.body.guest;
    this.from = this.aim = CAST.indexOf(g.species);
    this.fromOutfit = copy(g.outfit);
    this.asked = false;
    this.note = '';
    this.stage = 'guest';
    this.o.hold.walkTo({ x: MIRROR.stand.x, y: 0, z: MIRROR.stand.z, yaw: MIRROR.stand.yaw }, WALK);
    this.show();
  }

  /** The mirror's keys while at it: left and right turn, interact chooses, back steps away. */
  key(action: 'left' | 'right' | 'interact' | 'back'): void {
    if (action === 'left' || action === 'right') this.turn(action === 'left' ? -1 : 1);
    else if (action === 'interact') this.confirm();
    else this.cancel();
  }

  /** Turns to the previous (-1) or next (1) guest nobody else plays, or to another guest's clothes. */
  turn(by: -1 | 1): void {
    if (this.stage === 'clothes') {
      const n = this.looks.length;
      this.look = this.look < 0 ? (by > 0 ? 0 : n - 1) : (this.look + by + n) % n;
      this.show();
      void this.wear(this.looks[this.look].outfit);
      return;
    }
    if (this.stage !== 'guest' || this.asked) return;
    const n = CAST.length, taken = this.o.link()?.taken;
    for (let k = 1, i = this.aim; k <= n; k++) {
      i = (i + by + n) % n;
      if (i === this.from || !taken?.has(i)) { this.aim = i; break; }
    }
    this.show();
    void this.become(this.aim);
  }

  /** Chooses what the mirror shows: the guest (asking the room first), then the clothes. */
  confirm(): void {
    if (this.pending) return;
    if (this.stage === 'clothes') { this.finish(copy(this.o.body.guest.outfit)); return; }
    if (this.stage !== 'guest' || this.asked) return;
    const link = this.o.link(), to = this.aim;
    if (to === this.from || !link?.online || link.me < 0) { this.clothes(); return; }
    // In a shared room the host says yes or no: the answer comes back as swapped().
    this.asked = true;
    this.note = 'One moment';
    this.show();
    link.change(to);
  }

  /**
   * Steps away. From the guest turn: back to who you were, as you were dressed. From the clothes
   * turn: the guest chosen stays, in what they had on.
   */
  cancel(): void {
    if (!this.stage) return;
    if (this.stage === 'guest') { void this.become(this.from); this.finish(null); return; }
    const outfit = copy(this.fromOutfit);
    void this.wear(outfit);
    this.finish(outfit);
  }

  /**
   * The room's answer: whoever played guest `from` plays `to` now; equal numbers mean this browser
   * asked and was refused. Call after the room's `taken` set has been brought up to date.
   */
  swapped(from: number, to: number): void {
    if (!this.stage) return;
    if (this.asked && from === this.from) {
      this.asked = false;
      if (to === from) {
        this.aim = from;
        this.note = 'Someone just took that guest';
        this.show();
        void this.become(from);
      } else {
        this.from = to;
        this.clothes();
      }
      return;
    }
    // Someone else just became the guest being tried on here: step on to the next free one.
    if (this.stage === 'guest' && !this.asked && to === this.aim && to !== this.from) this.turn(1);
  }

  /**
   * Becomes guest `i` (an index into CAST) at once, wherever the player stands: the props use it
   * when the room has the guest worn already taken. Resolves false if a later change came first.
   */
  async becomeGuest(i: number): Promise<boolean> {
    return this.become(i);
  }

  /** The guest the player is, as an index into CAST. */
  get index(): number { return CAST.indexOf(this.o.body.guest.species); }

  /** From the guest turn to the clothes turn, on the guest chosen. */
  private clothes(): void {
    const g = this.o.body.guest;
    this.stage = 'clothes';
    this.fromOutfit = copy(g.outfit);
    this.look = this.looks.findIndex((l) => same(l.outfit, g.outfit));
    this.note = '';
    this.show();
  }

  /**
   * Done at the mirror: the guest is let go where it stands. `outfit`: what the guest chosen now
   * wears (or is being put back into), remembered and told to the room; null when nothing changed.
   */
  private finish(outfit: Outfit | null): void {
    this.stage = null;
    this.asked = false;
    this.o.hud.setChooser(null);
    this.o.hold.release();
    if (!outfit) return;
    this.o.remember(this.o.body.guest, outfit);
    this.o.link()?.wearing?.(outfit);
  }

  private show(): void {
    if (!this.stage) return;
    const note = this.pending && !this.note ? 'Getting ready' : this.note;
    if (this.stage === 'guest') {
      this.o.hud.setChooser({ label: 'At the mirror', name: this.looks[this.aim].owner, note, confirm: 'Wear', leave: 'Step away' });
    } else {
      const name = this.look < 0 ? 'Your own' : this.looks[this.look].owner;
      this.o.hud.setChooser({ label: 'In the clothes of', name, note, confirm: 'Wear', leave: 'Keep yours' });
    }
  }

  /** Puts the player in guest `i`, building it the first time. */
  private async become(i: number): Promise<boolean> {
    const species = CAST[i], ticket = ++this.ticket;
    if (this.o.body.guest.species === species) return true;
    let made = this.cast.get(species);
    if (!made) { made = this.o.build(species); this.cast.set(species, made); }
    this.pending++;
    this.show();
    try {
      const guest = await made;
      if (ticket !== this.ticket) return false;
      this.o.become(guest);
      return true;
    } catch (e) {
      // Not kept: the next turn to this guest tries again.
      this.cast.delete(species);
      console.error(`The mirror could not build the ${species}:`, e);
      if (ticket === this.ticket) { this.note = `The ${this.looks[i].owner} cannot be dressed yet`; this.aim = this.index; }
      return false;
    } finally {
      this.pending--;
      this.show();
    }
  }

  /** Tailors `outfit` onto the player's guest as it stands. */
  private async wear(outfit: Outfit): Promise<void> {
    const guest = this.o.body.guest;
    this.pending++;
    this.note = '';
    this.show();
    try {
      await guest.wear(copy(outfit));
    } catch (e) {
      console.error(`The mirror could not dress the ${guest.name}:`, e);
      this.note = 'Those do not fit yet';
    } finally {
      this.pending--;
      this.show();
    }
  }
}
