// What the interact key does where the player stands (src/main.ts input.onAction, `action ===
// 'interact'`, and the frame's prompt): take up a prop, step up to the mirror, leave by the front
// door, turn the television, or sit down and get up. While a chooser holds the keys (the mirror, the
// television) left and right turn it, interact chooses and back steps away. A prompt floats over
// whatever interact would use. The door and the television are other parts' (the street, the TV):
// they come in as Spots.
import { KeyboardEventTypes, Vector3, type KeyboardInfo, type Observer, type Scene } from '@babylonjs/core';
import type { Bindings } from '../../src/core/bindings';
import type { StateMachine } from '../../src/core/state';
import { MIRROR } from '../../src/world/layout';
import type { Hud } from '../ui/hud';
import type { Dressing } from './dressing';
import { PROP_PROMPTS, type Props } from './props';
import type { Seating } from './seats';

/** Something in the house the interact key uses, where the player stands. */
export interface Spot {
  /** Whether the player stands where this is used. */
  here(): boolean;
  /** The prompt over it: what interact does, and the point in the world it floats over. */
  prompt(): { text: string; at: Vector3 };
  use(): void;
}

/** A chooser that holds the keys while it is up (the television's channels). */
export interface Chooser {
  readonly active: boolean;
  key(action: ChooserKey): void;
  /** Put away without choosing: the pause screen came up. */
  cancel(): void;
}
export type ChooserKey = 'left' | 'right' | 'interact' | 'back';
const CHOOSER_KEYS: readonly string[] = ['left', 'right', 'interact', 'back'] satisfies ChooserKey[];

export interface InteractOptions {
  scene: Scene;
  ui: { readonly bindings: Bindings; readonly state: StateMachine; readonly hud: Pick<Hud, 'setPrompt' | 'setSeated'> };
  props: Props;
  dressing: Dressing;
  seating: Seating;
  /** The front door from inside: leave (the street's part). */
  door?: Spot;
  /** The television: turn its channels (the TV's part). Its chooser holds the keys while tuning. */
  tv?: Spot & { readonly chooser: Chooser };
  /** True while the player leans in to watch the screen: interact does nothing then. */
  leaning?(): boolean;
  /** How high the cinema's floor is: the seats' cushions are measured from it. */
  floor: number;
}

/** Where the mirror's prompt floats: on the glass, at head height (src/main.ts). */
const MIRROR_PROMPT = new Vector3(MIRROR.x + 0.15, 1.25, MIRROR.z);

export class Interact {
  private keys: Observer<KeyboardInfo>;
  private unwatch: () => void;
  private seatAt = new Vector3();

  constructor(private o: InteractOptions) {
    this.keys = o.scene.onKeyboardObservable.add((info) => this.onKey(info), KeyboardEventTypes.KEYDOWN);
    // The pause screen puts any chooser away, as the game's pause key and lost pointer do.
    this.unwatch = o.ui.state.on((to) => { if (to === 'paused') { o.dressing.cancel(); o.tv?.chooser.cancel(); } });
  }

  private onKey(info: KeyboardInfo): void {
    const e = info.event as KeyboardEvent;
    // At a prop its plates take the keys; typing in a text field is not a command; a held key repeats nothing.
    if (e.repeat || this.o.props.using || e.target instanceof HTMLInputElement) return;
    if (this.o.ui.state.current !== 'room') return;
    const action = this.o.ui.bindings.actionFor(e.code);
    if (!action) return;
    this.act(action);
  }

  /** Does what `action` does here. Returns whether it was taken. */
  act(action: string): boolean {
    const { o } = this;
    const tv = o.tv?.chooser;
    if (tv?.active) {
      if (!CHOOSER_KEYS.includes(action)) return false;
      tv.key(action as ChooserKey);
      return true;
    }
    if (o.dressing.active) {
      if (!CHOOSER_KEYS.includes(action)) return false;
      o.dressing.key(action as ChooserKey);
      return true;
    }
    if (action !== 'interact' || o.leaning?.()) return false;
    // Seated, interact gets up, whatever else is in reach.
    if (o.seating.seat) return o.seating.interact();
    const prop = o.props.here();
    if (prop) o.props.start(prop);
    else if (o.dressing.here()) o.dressing.start();
    else if (o.door?.here()) o.door.use();
    else if (o.tv?.here()) o.tv.use();
    else return o.seating.interact();
    return true;
  }

  /**
   * Once a frame, after the Hold and the seats have moved the guest: the prompt over whatever the
   * interact key would use now, and the legend's line for getting up.
   */
  update(): void {
    const { o } = this;
    o.ui.hud.setSeated(o.seating.seat !== null);
    const idle = o.ui.state.current === 'room' && !o.leaning?.() && !o.dressing.active && !o.tv?.chooser.active && !o.props.using;
    if (!idle) { o.ui.hud.setPrompt(null, null); return; }
    const prop = o.props.here();
    if (prop) { o.ui.hud.setPrompt(PROP_PROMPTS[prop], o.props.promptAt(prop)); return; }
    if (o.door?.here()) { const p = o.door.prompt(); o.ui.hud.setPrompt(p.text, p.at); return; }
    if (o.dressing.here()) { o.ui.hud.setPrompt('Change guest', MIRROR_PROMPT); return; }
    if (o.tv?.here()) { const p = o.tv.prompt(); o.ui.hud.setPrompt(p.text, p.at); return; }
    const seat = o.seating.inReach();
    if (seat) { o.ui.hud.setPrompt('Sit', this.seatAt.set(seat.x, o.floor + seat.y + 0.55, seat.z)); return; }
    o.ui.hud.setPrompt(null, null);
  }

  dispose(): void {
    this.o.scene.onKeyboardObservable.remove(this.keys);
    this.unwatch();
  }
}
