// The cinema's television, as the game runs it (src/main.ts): it plays its channel while the big
// screen is dark, and goes dark as the film comes up. Anyone may turn it: stand before the set and
// use the knobs, top forward and bottom back. Its channels are show/channels.json (src/show/channels.ts).
//
// The game's "music" is this set: settings.music switches it on and off (the 'music' key), and its
// channels are the music, YouTube streams heard from the set. There is no other music in the game.
import { Vector3, type Camera } from '@babylonjs/core';
import { damp, lerp } from '../../src/core/math';
import { CHANNELS } from '../../src/show/channels';
import { LAYOUT, UP } from '../../src/world/layout';
import type { Action } from '../../src/core/bindings';
import type { TvProp } from '../world/tv';
import { loudnessAt, Tube } from './tube';
import type { Sound } from './sound';

/** What the set needs from the HUD (babylon/ui/hud.ts Hud). */
export interface TvHud {
  setChooser(c: { label: string; name: string; note?: string; confirm: string; leave?: string } | null): void;
  say(text: string): void;
}

export interface TelevisionOptions {
  /** The set in the house (house.room.tv). */
  tv: TvProp;
  hud: TvHud;
  /** The game's canvas: the player's layer goes behind it, in its parent. */
  canvas: HTMLCanvasElement;
  /** Stands the player's guest at (x, z) turned to `yaw`, to work the knobs (src: player.standAt). */
  standAt?: (x: number, z: number, yaw: number) => void;
  /** Told when this guest turns the set, for the room to follow (src: session.setChannel). */
  onTurn?: (channel: number) => void;
  /**
   * Whether this guest's word moves the whole room when a channel is found off the air: alone, or
   * hosting (src: `!session.online || session.isHost`). Alone when not given.
   */
  leads?: () => boolean;
}

/** What the room is like this frame, for the set. */
export interface TvMoment {
  dt: number;
  time: number;
  /** The guest is in the house, past the click that let sound play: the set may be on. */
  inRoom: boolean;
  /** 0 no show, 1 the show fully up (the cinema's showLevel). */
  showLevel: number;
  /** Where the guest stands, not where the camera floats: the set is heard from there. */
  listener: { x: number; z: number };
  /** The camera the frame is drawn with, after it has its pose: the player is laid over the set as it sees it. */
  camera: Camera;
  /** The picture alone is shown (lean.ts bare): nothing of the room is drawn, the player is not laid. */
  bare: boolean;
}

// Where to stand to turn the knobs: in front of the set and off to the knobs' side, so the picture is not hidden behind you.
const TV_SIDE = 0.75, TV_FRONT = 0.85, REACH = 0.9;

export class Television {
  readonly tube: Tube;
  /** The set's place in the room (src/world/layout.ts LAYOUT). */
  readonly at = LAYOUT.find((p) => p.prop === 'tv')!;
  /** Where a guest stands to work the knobs, and how near counts. */
  readonly stand: { x: number; z: number; reach: number };
  private channel = 0;
  /** Channels found off the air in a row; once every one has been, the set stops looking. */
  private offAir = 0;
  private turning = false;
  /** 0 when the set is off, 1 when its picture is fully up. */
  private power = 0;
  private corners: Vector3[];
  private prompt: Vector3;

  constructor(private o: TelevisionOptions, private sound: Sound) {
    const { x, z, yaw } = this.at;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    this.stand = { x: x + c * TV_SIDE + s * TV_FRONT, z: z - s * TV_SIDE + c * TV_FRONT, reach: REACH };
    this.prompt = new Vector3(x + c * 0.4 + s * 0.25, UP + 0.8, z - s * 0.4 + c * 0.25);
    this.tube = new Tube(o.canvas.parentElement ?? document.body, o.canvas, CHANNELS[0]?.id ?? '');
    // The set never moves once the house is built.
    this.corners = o.tv.corners();
    this.tube.onDead = () => {
      if (++this.offAir >= CHANNELS.length) { o.hud.say('None of the television\'s channels is on the air'); return; }
      o.hud.say(`${CHANNELS[this.channel].name} is off the air`);
      // The host moves the whole room on; a guest moves on alone, and the host's word follows if it differs.
      this.tuneTo(this.channel + 1, o.leads?.() ?? true);
    };
  }

  /** The channel showing, an index into CHANNELS. */
  get current(): number { return this.channel; }
  /** True while the guest is at the knobs. */
  get tuning(): boolean { return this.turning; }

  /** Whether a guest standing at (x, z) can reach the knobs. The caller adds the rest: in the cinema, not seated. */
  reachable(x: number, z: number): boolean {
    return CHANNELS.length > 0 && Math.hypot(x - this.stand.x, z - this.stand.z) < this.stand.reach;
  }

  /** Where the "Change channel" prompt stands, beside the knobs. */
  promptAt(): Vector3 { return this.prompt; }

  /** Tunes to channel `i` (wrapping round). `tell`: the room hears of it (onTurn). Also how the room's word arrives, with `tell` false. */
  tuneTo(i: number, tell: boolean): void {
    if (!CHANNELS.length) return;
    this.channel = ((i % CHANNELS.length) + CHANNELS.length) % CHANNELS.length;
    this.tube.tune(CHANNELS[this.channel].id);
    if (tell) this.o.onTurn?.(this.channel);
    if (this.turning) this.showChooser();
  }

  /** Steps up to the knobs. */
  start(): void {
    this.turning = true;
    this.o.standAt?.(this.stand.x, this.stand.z, this.at.yaw + Math.PI);
    this.showChooser();
  }

  /** Steps away from the knobs. */
  stop(): void {
    if (!this.turning) return;
    this.turning = false;
    this.o.hud.setChooser(null);
  }

  /** Turns one stop: +1 the top knob, forward; -1 the bottom one, back. */
  turn(by: -1 | 1): void {
    this.offAir = 0;
    this.o.tv.turnKnob(by > 0 ? 0 : 1);
    this.tuneTo(this.channel + by, true);
  }

  /** The keys while at the knobs, as the game takes them. Returns whether the key was the set's. */
  handle(action: Action): boolean {
    if (!this.turning) return false;
    if (action === 'left') this.turn(-1);
    else if (action === 'right') this.turn(1);
    else if (action === 'interact' || action === 'back') this.stop();
    return true;
  }

  /** Once a frame, after the camera has its pose. */
  update(m: TvMoment): void {
    // The set plays its channel while the big screen is dark, and goes dark once the film starts.
    // It is switched on only inside the room, after a click or key: browsers keep a page silent until then.
    const on = this.sound.music && m.inRoom;
    const live = on && m.showLevel < 0.5;
    this.tube.setOn(on);
    this.power = lerp(this.power, live ? 1 : 0, damp(live ? 3.2 : 6, m.dt));
    this.o.tv.setPower(this.power, m.time);
    // Heard from where the guest stands, not from where the camera floats behind them.
    const near = loudnessAt(Math.hypot(m.listener.x - this.at.x, m.listener.z - this.at.z));
    this.tube.setVolume(live && !this.sound.muted ? (1 - m.showLevel * 2) * this.sound.volume * near : 0);
    // While the picture alone is shown the room is not drawn, and the set with it.
    if (this.power > 0.01 && !m.bare) this.tube.place(this.corners, m.camera);
  }

  private showChooser(): void {
    this.o.hud.setChooser({ label: `Channel ${this.channel + 1} of ${CHANNELS.length}`, name: CHANNELS[this.channel].name, confirm: 'Done' });
  }
}
