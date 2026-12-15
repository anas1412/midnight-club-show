// The hall's props: the guest book and the telephone (src/main.ts atProp, startUsing, stopUsing,
// PROP_PROMPTS, propStep, the menu's host/join/turn/confirm/back, and the session's door, assigned
// and closed answers as they touch the props). Step up to one and press the interact key: the guest
// walks to its spot facing it and is held there, its brass plates take the mouse and the keys, and
// the camera can come round to face it (shot()). Signing the book opens a room; the telephone rings
// one by its code. Both need the network (a RoomLink): without one they say so.
import { Vector3, type TransformNode } from '@babylonjs/core';
import type { Hud } from '../ui/hud';
import type { Plates } from '../ui/plates';
import type { MenuActions, MenuStep } from '../../src/ui/menu';
import { validCode } from '../../src/net/protocol';
import { inviteLink } from '../../src/net/session';
import { WALK } from '../../src/player/tuning';
import { PROPS, type PropName } from '../world/hall';
import { CAST, Hold, type PlayerBody } from './body';
import type { Dressing } from './dressing';
import type { RoomLink } from './link';
import type { Zones } from './zones';

export type { PropName } from '../world/hall';

/** What the interact key's prompt says at each prop. */
export const PROP_PROMPTS: Record<PropName, string> = { book: 'Sign the guest book', phone: 'Use the telephone' };
/** What a prop shows while nobody is at it. */
const RESTING: Record<PropName, MenuStep> = {
  book: { step: 'rest', title: 'Guest book', hint: 'Sign it to open a room' },
  phone: { step: 'rest', title: 'Telephone', hint: 'Ring a room by its code' },
};
/** What a prop asks for that only the network can give, offline. */
const OFFLINE = 'Rooms need the network, which the Babylon build does not have yet';
/** How near a prop's spot the guest must stand to use it, metres (src/main.ts atProp). */
const REACH = 0.7;

/** The UI the props drive: the plates on each prop, the HUD's notices, and the UI's own record of the prop in use. */
export interface PropsUI {
  readonly plates: Partial<Record<PropName, Plates>>;
  readonly hud: Pick<Hud, 'say'>;
  /**
   * Takes up a prop (its plates take the mouse and keys, and show `step`) or puts the one in use
   * down (`prop` null; `step` null leaves its plates as they are, as for a call under way).
   * babylon/ui/index.ts use(), with the step added (see the integration notes).
   */
  use(prop: PropName | null, step?: MenuStep | null): void;
}

export interface PropsOptions {
  body: PlayerBody;
  /** Shared with the seats and the mirror: the guest is held at the prop while using it. */
  hold: Hold;
  /** Where each prop is used: a zone (zones.ts) round its spot, as far as REACH, on the hall's floor. */
  zones: Zones;
  ui: PropsUI;
  /** Where each prop's plates hang (babylon/world hall.faces): the prompt floats there and the camera frames it. */
  faces: Record<PropName, TransformNode>;
  /** Changes the player's guest when the room has theirs already. */
  dressing: Dressing;
  /** The shared room, or null offline. */
  link(): RoomLink | null;
  /** A room code the page was opened with (?room=, an invite link): the telephone starts dialled with it. */
  invited?: string;
  /** Starts sound for a shared room, from the click or key that hosts or joins (src/main.ts armVoice). */
  armVoice?(): void;
  /** Out of the house, back to the street (the pause screen's Leave). */
  leave(): void;
}

export class Props {
  /** The prop the player is using, if any. */
  using: PropName | null = null;
  /** The prop that rang a room, while the call is under way: it shows how the call goes. */
  private calling: PropName | null = null;
  /** Why the house chose another guest for you, said once you are in. */
  private cameAs = '';

  /** What the plates and the pause screen ask for. Plates made before this object reach it through the UI (see the integration notes). */
  readonly actions: MenuActions;

  constructor(private o: PropsOptions) {
    for (const name of Object.keys(RESTING) as PropName[]) o.ui.plates[name]?.show(RESTING[name]);
    for (const name of Object.keys(PROPS) as PropName[]) o.zones.circle('prop', name, PROPS[name].stand, 0, REACH);
    this.actions = {
      host: () => this.host(),
      join: (code) => this.join(code),
      turn: (by) => this.turn(by),
      confirm: () => this.confirm(),
      copyLink: () => this.copyLink(),
      giveHost: (i) => { const link = this.o.link(); if (link) link.giveHost(i); else this.tell(OFFLINE); },
      back: () => this.back(),
      leave: () => { this.stop(); this.o.leave(); },
    };
  }

  /** The prop whose spot the player stands at, in the hall, standing free: the one interact would take up. */
  here(): PropName | null {
    if (this.o.hold.active) return null;
    return this.o.zones.inside('prop')[0] ?? null;
  }

  /** Where the prompt for a prop floats: on its face, where the plates hang. */
  promptAt(name: PropName): Vector3 {
    return this.o.faces[name].getAbsolutePosition();
  }

  /** What a prop shows when the player steps up to it, given how things stand with the room. */
  step(name: PropName): MenuStep {
    const link = this.o.link();
    // In a room already: the host's book shows its code to share; otherwise either prop shows the way up.
    if (link?.online && link.me >= 0) return name === 'book' && link.isHost ? { step: 'invite', code: link.code } : { step: 'inside', code: link.code };
    const invited = this.o.invited && validCode(this.o.invited) ? this.o.invited : '';
    return name === 'book' ? { step: 'host' } : { step: 'code', code: invited };
  }

  /** Takes up a prop: the guest walks to its spot facing it and stays there; its plates take the mouse and keys. */
  start(name: PropName): void {
    if (this.using) return;
    if (!this.o.ui.plates[name]) return;
    this.using = name;
    const s = PROPS[name].stand;
    this.o.hold.walkTo({ x: s.x, y: 0, z: s.z, yaw: s.yaw }, WALK);
    this.o.ui.use(name, this.step(name));
  }

  /** Steps away from the prop in use. A prop whose call is under way keeps showing how it goes. */
  stop(): void {
    const was = this.using;
    if (!was) return;
    this.using = null;
    this.o.ui.use(null, this.calling === was ? null : RESTING[was]);
    this.o.hold.release();
  }

  /**
   * Where the camera stands to face the prop in use square on, framing its plates (door-sized,
   * scaled down to the prop) with the prop round them; null when no prop is in use. `fov` is the
   * camera's vertical field of view in radians, `aspect` its width over height.
   */
  shot(fov: number, aspect: number): { from: Vector3; at: Vector3 } | null {
    if (!this.using) return null;
    const face = this.o.faces[this.using];
    face.computeWorldMatrix(true);
    const at = face.getAbsolutePosition().clone();
    const out = face.getDirection(new Vector3(0, 0, 1)).normalize();
    const span = 0.75 * face.scaling.x, half = Math.tan(fov / 2);
    const back = Math.max(0.6, (span * 1.8) / 2 / half, (span * 2.1) / 2 / (half * aspect));
    return { from: at.add(out.scale(back)), at };
  }

  // --- What the plates ask for.

  /** Says a line on the prop in use, or on screen when no prop is. */
  private tell(text: string): void {
    if (this.using) this.o.ui.plates[this.using]?.say(text);
    else this.o.ui.hud.say(text);
  }

  /** Guest book: opens a room with this browser as host. */
  private host(): void {
    const link = this.o.link(), book = this.o.ui.plates.book;
    if (!link) { this.tell(OFFLINE); return; }
    if (link.online || !book) return;
    this.o.armVoice?.();
    book.say('');
    book.show({ step: 'busy', text: 'Opening the room' });
    link.host(this.o.dressing.index).then(
      (code) => {
        if (this.using === 'book') book.show({ step: 'invite', code });
        this.o.ui.hud.say(`Room ${code} is open`);
      },
      () => { book.say('Could not open the room. Check the connection and try again.'); book.show({ step: 'host' }); },
    );
  }

  /** Telephone (or an invite link): rings the room with this code. */
  join(code: string): void {
    const link = this.o.link(), from = this.using ?? 'phone', where = this.o.ui.plates[from];
    if (!link) { this.tell(OFFLINE); return; }
    if (!validCode(code)) { where?.say('A room code is six letters and numbers'); return; }
    if (link.online) { where?.say(`You are in room ${link.code} already`); return; }
    this.calling = from;
    this.o.armVoice?.();
    where?.say('');
    where?.show({ step: 'busy', text: `Ringing room ${code}` });
    link.join(code);
  }

  /** At the door of a room whose guest you wear is taken: turns to the next guest nobody plays. */
  private turn(by: -1 | 1): void {
    const link = this.o.link();
    if (!link) { this.tell(OFFLINE); return; }
    const calling = this.calling;
    if (!calling) return;
    const i = this.free(this.o.dressing.index + by, by);
    if (i < 0) return;
    void this.o.dressing.becomeGuest(i).then((on) => {
      if (on && this.calling === calling) this.o.ui.plates[calling]?.show({ step: 'pick', name: this.o.body.guest.name, go: 'Ask for them' });
    });
  }

  /** At the door: asks the room for the guest worn now. */
  private confirm(): void {
    const link = this.o.link();
    if (!link) { this.tell(OFFLINE); return; }
    const calling = this.calling;
    if (!calling) return;
    this.o.ui.plates[calling]?.show({ step: 'busy', text: `Asking for the ${this.o.body.guest.name}` });
    link.pick(this.o.dressing.index);
  }

  private copyLink(): void {
    const link = this.o.link();
    if (!link) { this.tell(OFFLINE); return; }
    if (!link.code) return;
    void navigator.clipboard.writeText(inviteLink(link.code)).then(() => this.tell('Invite link copied'), () => this.tell('Could not copy the link'));
  }

  /** Steps away from the prop; stepping away from a call that has not got through yet hangs it up. */
  private back(): void {
    const link = this.o.link();
    if (link && this.calling && this.calling === this.using && link.me < 0) this.hangUp('');
    this.stop();
  }

  /** The nearest guest nobody in the room plays, starting at `from` and stepping `by`; -1 if every one is. */
  private free(from: number, by: number): number {
    const n = CAST.length, taken = this.o.link()?.taken;
    for (let k = 0, i = ((from % n) + n) % n; k < n; k++, i = (i + by + n) % n) if (!taken?.has(i)) return i;
    return -1;
  }

  // --- The room's answers, as they touch the props (src/main.ts Session events). babylon/net calls these.

  /**
   * Connected and at the room's door (`refused`: a pick was turned down). Call after the room's
   * `taken` set holds the guests already played there. Asks for the guest worn, or, if it is
   * taken, turns to another: chosen on the prop in hand, or by the house if it rang by itself.
   */
  door(refused: boolean): void {
    const link = this.o.link();
    if (!link) return;
    const where = this.o.ui.plates[this.calling ?? 'phone'], mine = this.o.dressing.index;
    if (!refused && !link.taken.has(mine)) {
      where?.show({ step: 'busy', text: `Asking for the ${this.o.body.guest.name}` });
      link.pick(mine);
      return;
    }
    const other = this.free(mine, 1);
    if (other < 0) { this.hangUp('That room is full'); return; }
    const was = this.o.body.guest.name, calling = this.calling;
    void this.o.dressing.becomeGuest(other).then((on) => {
      if (!on || this.calling !== calling) return;
      const now = this.o.body.guest.name;
      if (this.using !== this.calling) {
        // Rung by the house, with no prop in hand to choose on: ask for the next free guest. The mirror changes it later.
        this.cameAs = `Someone there was already the ${was}, so you came as the ${now}: the mirror in the hall changes that. `;
        where?.show({ step: 'busy', text: `Asking for the ${now}` });
        link.pick(other);
        return;
      }
      where?.say(refused ? 'Someone just took that guest. Choose another.' : `Someone there is the ${was}. Choose another guest.`);
      where?.show({ step: 'pick', name: now, go: 'Ask for them' });
    });
  }

  /** This browser now plays guest `i` in the room: through on the telephone, the prop shows the way up. */
  assigned(i: number): void {
    const link = this.o.link();
    if (i !== this.o.dressing.index) void this.o.dressing.becomeGuest(i);
    const was = this.calling;
    if (!was || !link) return;
    this.calling = null;
    const plates = this.o.ui.plates[was];
    plates?.say('');
    if (this.using === was) plates?.show({ step: 'inside', code: link.code });
    else { plates?.show(RESTING[was]); this.o.ui.hud.say(`You are in room ${link.code}. ${this.cameAs}The others are upstairs: take the stairs in the corner.`); }
    this.cameAs = '';
  }

  /**
   * Ends, from here, the call this browser rang: the link is closed and the props are put back as
   * the room's own closing puts them (closed()). Closing the link tells nobody (src Session.close()
   * fires no closed event), so without this the call would stay under way on its prop.
   */
  private hangUp(reason: string): void {
    this.o.link()?.close();
    this.closed(reason);
  }

  /** The room is gone or could not be reached: the props go back to what they offer offline. `quiet`: on the street, where nothing is said. */
  closed(reason: string, quiet = false): void {
    this.cameAs = '';
    const was = this.calling;
    if (was) {
      this.calling = null;
      if (this.using === was) this.o.ui.plates[was]?.say(reason); else this.o.ui.hud.say(reason, true);
      this.o.ui.plates[was]?.show(this.using === was ? this.step(was) : RESTING[was]);
    } else if (!quiet) this.o.ui.hud.say(reason, true);
    if (this.using === 'book') this.o.ui.plates.book?.show(this.step('book'));
  }

  /** Out of the house: every prop back to rest, nothing in hand. */
  reset(): void {
    this.stop();
    this.calling = null;
    this.cameAs = '';
    for (const name of Object.keys(RESTING) as PropName[]) this.o.ui.plates[name]?.show(RESTING[name]);
  }
}
