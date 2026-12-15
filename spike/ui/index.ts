// The game's UI for the Babylon spike, in Babylon GUI: the HUD (key legend, first-steps hints,
// prompt, chooser, toast, frame counter), the pause screen with its Sound and picture card, the
// marks over talkers' heads, and the lettering on the hall's props.
//
// Fast snapshot rendering (WebGPU, SnapshotRenderingHelper), from the Babylon 9.40.0 sources:
// - The fullscreen GUI is a Layer (CreateFullscreenUI). Its one draw is recorded with the rest of the
//   frame. The GUI redraws its canvas only when something changed (AdvancedDynamicTexture._checkUpdate,
//   on scene.onBeforeCameraRenderObservable, which still runs in fast mode) and uploads it into the
//   same GPU texture (WebGPUEngine.updateDynamicTexture): the recorded draw shows the new picture with
//   nothing recorded again.
// - A resize gives the GUI a new texture (DynamicTexture.scaleTo releases the old one). The helper
//   records again on every engine resize by itself (its onResizeObservable observer).
// - The GPU texture is made by the first upload. A recording made before the GUI first drew would
//   bind a texture that is not there yet, so `rerecord` is asked for once after the first frame drawn
//   with the UI, if snapshot rendering is on by then.
// - A Layer is drawn before post-processing unless told otherwise (Layer.applyPostProcess defaults
//   to true): the spike's DefaultRenderingPipeline would tone-map, bloom and grade the HUD. The DOM
//   HUD is not graded, so the layer is drawn after the post-processes.
// - The plates' plane never changes after it is made; a new step redraws its texture in place.
import { PointerEventTypes, type Engine, type KeyboardInfo, type Observer, type PointerInfo, type Scene, type WebGPUEngine } from '@babylonjs/core';
import { KeyboardEventTypes, TransformNode } from '@babylonjs/core';
import { AdvancedDynamicTexture } from '@babylonjs/gui';
import { Bindings, type Action } from '../../src/core/bindings';
import { detectLayout, inferLayout, labelFor } from '../../src/core/keyboard-layout';
import type { QualityLevel } from '../../src/core/settings';
import { StateMachine } from '../../src/core/state';
import type { MenuActions, MenuStep } from '../../src/ui/menu';
import { Hud } from './hud';
import { Plates, type PlateStyle } from './plates';
import { fontsReady, Metrics } from './style';
import { Talkers, type Voiced } from './talkers';

export type { Voiced } from './talkers';

export type PropName = 'book' | 'phone';
const STYLE: Record<PropName, PlateStyle> = { book: 'book', phone: 'card' };
const RESTING: Record<PropName, MenuStep> = {
  book: { step: 'rest', title: 'Guest book', hint: 'Sign it to open a room' },
  phone: { step: 'rest', title: 'Telephone', hint: 'Ring a room by its code' },
};
/** What the props offer once taken up, offline (src/main.ts propStep). */
const TAKEN: Record<PropName, MenuStep> = { book: { step: 'host' }, phone: { step: 'code', code: '' } };

/** Keys of the game the spike has nothing behind: they say so, and their legend lines are dimmed. */
const MISSING: Partial<Record<Action, string>> = {
  view: 'Leaning in to watch is not in the spike yet',
  share: 'Screen sharing is not in the spike yet',
  music: 'Music is not in the spike yet',
};
const NETWORK = 'Rooms need the network, which the spike does not have yet';

export interface UIOptions {
  /**
   * Records the snapshot again (spike/main.ts: snapshot.disableSnapshotRendering(reason) then
   * enableSnapshotRendering(reason), when engine.snapshotRendering is on). Null without snapshot rendering.
   */
  rerecord: ((reason: string) => void) | null;
  /** The faces of the hall's props, for their lettering: nodes in the place and scale of src's hall.faces. */
  faces?: Partial<Record<PropName, TransformNode>>;
  /** The quality the spike was built at, marked on the pause screen. */
  quality: QualityLevel;
  /** Chooses another picture quality. */
  onQuality: (level: QualityLevel) => void;
  /** Where the player stands, for the first-steps hints: they go once the player has walked 2.5 m. */
  position?: () => { x: number; z: number };
  /** Whether the camera in use follows the mouse: the pointer is locked to the canvas, and the look hint offered, only then. */
  looking?: () => boolean;
}

export interface SpikeUI {
  readonly adt: AdvancedDynamicTexture;
  readonly hud: Hud;
  readonly talkers: Talkers;
  readonly plates: Partial<Record<PropName, Plates>>;
  readonly state: StateMachine;
  /** The game's key bindings, the walking keys' too: what the legend shows is what moves the guest. */
  readonly bindings: Bindings;
  /** True while the pause screen is up: the walker should not take the walking keys. */
  readonly paused: boolean;
  /** Takes up a prop (its plates take the mouse and keys) or puts it down with null. */
  use(prop: PropName | null): void;
  /** Once a frame. `voices`: who is talking (none in the spike, which has no voice chat). */
  update(dt: number, voices?: Voiced[]): void;
  dispose(): void;
}

export async function mountUI(scene: Scene, engine: Engine | WebGPUEngine, options: UIOptions): Promise<SpikeUI> {
  // The fonts are resolved before the GUI first measures or draws a letter.
  await fontsReady();
  const bindings = new Bindings();
  const metrics = new Metrics(engine);
  const adt = AdvancedDynamicTexture.CreateFullscreenUI('ui', true, scene);
  adt.layer!.applyPostProcess = false;
  const sound = { volume: 0.7, muted: false };
  const hud = new Hud(adt, metrics, bindings, {
    onSound: (volume, muted) => { sound.volume = volume; sound.muted = muted; hud.setSound(volume, muted); },
    onQuality: options.onQuality,
    soundNote: 'The spike plays no sound yet',
    qualityNote: 'The house is built again at the new level',
  });
  hud.setSound(sound.volume, sound.muted);
  hud.setQuality(options.quality, false);
  for (const action of Object.keys(MISSING) as Action[]) hud.setAvailable(action, false);
  // As the game does: the Keyboard Map API where the browser offers it (Brave may not), and otherwise
  // the layout is read from the first keys pressed, which say what character each key position gives.
  let layoutKnown = false;
  void detectLayout().then((l) => { if (l && !layoutKnown) { layoutKnown = true; hud.setLayout(l); } });
  scene.onKeyboardObservable.add(({ type, event }) => {
    if (layoutKnown || type !== KeyboardEventTypes.KEYDOWN) return;
    const l = inferLayout(event.code, event.key);
    if (l) { layoutKnown = true; if (l !== hud.currentLayout) hud.setLayout(l); }
  });
  const talkers = new Talkers(hud, adt);

  const state = new StateMachine('title');
  state.on((to) => hud.setState(to));
  state.go('room');
  hud.setState('room');
  // The spike shares no screen, so there is no show and its key is not offered (as in the game with nothing shared).
  hud.setShow(false, false, false);
  // The mouse looks about while the pointer is locked to the canvas, as in the game (src/main.ts):
  // a click in the room takes the lock, the pause screen gives it back, carrying on takes it again,
  // and losing it any other way (the browser's own Escape) pauses. Babylon's engine owns the lock.
  const looking = options.looking ?? ((): boolean => false);
  const lockPointer = (): void => { if (looking() && !engine.isPointerLock) engine.enterPointerlock(); };
  state.on((to) => { if (to === 'paused' && engine.isPointerLock) engine.exitPointerlock(); });
  hud.onCarryOn = () => { state.go('room'); lockPointer(); };
  let wasLocked = false;

  // --- The props' lettering. Offline, every choice on them asks for the network the spike lacks.
  const plates: Partial<Record<PropName, Plates>> = {};
  let using: PropName | null = null;
  const tell = (text: string): void => { if (using) plates[using]?.say(text); else hud.say(text); };
  const actions: MenuActions = {
    host: () => tell(NETWORK), join: () => tell(NETWORK), copyLink: () => tell(NETWORK), giveHost: () => tell(NETWORK),
    turn: () => tell(NETWORK), confirm: () => tell(NETWORK),
    back: () => use(null),
    leave: () => hud.say('The street is not in the spike yet'),
  };
  for (const name of Object.keys(STYLE) as PropName[]) {
    const face = options.faces?.[name];
    if (!face) continue;
    const p = new Plates(face, STYLE[name], scene, bindings, actions);
    p.show(RESTING[name]);
    plates[name] = p;
  }
  const use = (prop: PropName | null): void => {
    if (using) {
      const p = plates[using]!;
      p.active = false;
      p.say('');
      p.show(RESTING[using]);
    }
    using = prop && plates[prop] ? prop : null;
    hud.setUsing(using !== null);
    if (using) {
      const p = plates[using]!;
      p.active = true;
      p.say('');
      p.show(TAKEN[using]);
    }
  };

  const clicks: Observer<PointerInfo> = scene.onPointerObservable.add(() => {
    if (state.current === 'room' && !using) lockPointer();
  }, PointerEventTypes.POINTERDOWN);

  // --- Keys, through the scene's own keyboard observable (the canvas has the focus once clicked).
  const keys: Observer<KeyboardInfo> = scene.onKeyboardObservable.add((info) => {
    const e = info.event as KeyboardEvent;
    // At a prop its plates take the keys, Escape included; a key held down repeats nothing here.
    if (using || e.repeat || e.target instanceof HTMLInputElement) return;
    const action = bindings.actionFor(e.code);
    if (!action) return;
    if (action === 'fullscreen') { engine.switchFullscreen(false); return; }
    if (action === 'pause') {
      hud.setChooser(null);
      if (state.current === 'room') state.go('paused');
      else if (state.current === 'paused') { state.go('room'); lockPointer(); }
      e.preventDefault();
      return;
    }
    if (state.current !== 'room') return;
    if (action === 'show') { hud.say(`Share a screen first: ${labelFor(bindings.primary('share'), hud.currentLayout)}`); return; }
    const missing = MISSING[action];
    if (missing) hud.say(missing);
  }, KeyboardEventTypes.KEYDOWN);

  // --- The window's size: the GUI sizes its texture itself; the CSS lengths are worked out again.
  const resized = engine.onResizeObservable.add(() => hud.relayout());

  // --- Snapshot rendering: recorded again once the GUI's textures exist (see the top of this file).
  if (options.rerecord) {
    const rerecord = options.rerecord;
    scene.onAfterRenderObservable.addOnce(() => { if (engine.snapshotRendering) rerecord('ui mounted'); });
  }

  // --- The frame counter, as src/main.ts counts it: over half a second, with the slowest frame in that time.
  const counted = { frames: 0, since: performance.now(), last: performance.now(), worst: 0 };
  const walked = { distance: 0, at: options.position?.() ?? null };
  let time = 0;

  return {
    adt, hud, talkers, plates, state, bindings,
    get paused() { return state.current === 'paused'; },
    use,
    update(dt: number, voices: Voiced[] = []): void {
      time += dt;
      const now = performance.now();
      counted.worst = Math.max(counted.worst, now - counted.last);
      counted.last = now;
      counted.frames++;
      if (now - counted.since >= 500) {
        hud.setFps((counted.frames * 1000) / (now - counted.since), counted.worst);
        counted.frames = 0; counted.worst = 0; counted.since = now;
      }
      if (options.position && walked.distance < 2.5) {
        const p = options.position();
        if (walked.at) walked.distance += Math.hypot(p.x - walked.at.x, p.z - walked.at.z);
        walked.at = { x: p.x, z: p.z };
        if (walked.distance >= 2.5) hud.setTaught(true);
      }
      hud.setLookHint(looking());
      if (wasLocked && !engine.isPointerLock && state.current === 'room' && !using) state.go('paused');
      wasLocked = engine.isPointerLock;
      hud.update(dt);
      talkers.update(voices, now, dt);
      for (const p of Object.values(plates)) p.update(dt, time);
    },
    dispose(): void {
      scene.onKeyboardObservable.remove(keys);
      scene.onPointerObservable.remove(clicks);
      engine.onResizeObservable.remove(resized);
      for (const p of Object.values(plates)) p.dispose();
      adt.dispose();
    },
  };
}
