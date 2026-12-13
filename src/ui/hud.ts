import { Vector3, type Camera } from 'three';
import type { Action, Bindings } from '../core/bindings';
import type { QualityLevel } from '../core/settings';
import { labelFor, type Layout } from '../core/keyboard-layout';
import { icon, type IconName } from './icons';
import { Menu, type MenuActions } from './menu';
import { People } from './people';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.className = cls;
  parent?.appendChild(e);
  return e;
};
const projected = new Vector3();

/**
 * Everything drawn over the game. Each corner of the room view has one job:
 *   top left      where you are: the room, who is in it, who hosts
 *   top centre    what just happened: short notices that fade
 *   bottom left   talk: the chat
 *   bottom right  what you can press: the key legend, grouped by purpose
 *   bottom centre what to do now: first-steps hints, and the dressing mirror
 * The middle, where the screen and the seats are, is kept clear. A prompt for
 * the thing in front of you (a seat, the mirror) floats over that thing.
 * Key labels follow the player's keyboard layout.
 */
export class Hud {
  private root: HTMLElement;
  private title: HTMLElement;
  private paused: HTMLElement;
  private legend: HTMLElement;
  private section!: HTMLElement;
  private hints: HTMLElement;
  private sitItem: HTMLElement;
  private showItem: HTMLElement;
  private shareItem: HTMLElement;
  private toast: HTMLElement;
  private toastTimer = 0;
  private prompt: HTMLElement;
  private promptText: HTMLElement;
  private readout: HTMLElement;
  private fps: HTMLElement;
  private fpsRate: HTMLElement;
  private fpsWorst: HTMLElement;
  private sitLabel: HTMLElement;
  private soundLabel: HTMLElement;
  private muteButton: HTMLButtonElement;
  private slider: HTMLInputElement;
  private isMuted = false;
  private lockLabel: HTMLElement;
  private lockItem: HTMLElement;
  private chatItem: HTMLElement;
  private micLabel: HTMLElement;
  private micItem: HTMLElement;
  readonly people: People;
  private net: HTMLElement;
  private netCode!: HTMLElement;
  private netDetail!: HTMLElement;
  private dress: HTMLElement;
  private dressName: HTMLElement;
  private dressNote: HTMLElement;
  private dressLabel: HTMLElement;
  private dressConfirm: HTMLElement;
  private dressBack: HTMLElement;
  private dressLeave: HTMLElement;
  private keyEls: { node: HTMLElement; action: Action }[] = [];
  private layout: Layout = 'qwerty';

  readonly menu: Menu;
  private inviteButton: HTMLButtonElement;
  private pictureChoices: HTMLButtonElement[] = [];
  private pictureNote: HTMLElement;

  /** Where the chat mounts. */
  get element(): HTMLElement {
    return this.root;
  }

  constructor(parent: HTMLElement, private bindings: Bindings, actions: MenuActions, onSound: (volume: number, muted: boolean) => void, onVoice: (i: number, volume: number, muted: boolean) => void, onQuality: (level: QualityLevel) => void) {
    this.root = el('div', 'hud', parent);
    this.title = el('div', 'title', this.root);
    el('div', 'title-kicker', this.title).textContent = 'Doors open at midnight';
    el('h1', 'title-name', this.title).textContent = 'Midnight Movie Club';
    this.menu = new Menu(this.title, actions);

    this.paused = el('div', 'paused', this.root);
    this.paused.append(icon('pause'));
    el('span', '', this.paused).textContent = 'Paused';
    el('small', '', this.paused).textContent = 'Click to carry on';
    // In a shared room, the way to bring in a latecomer without leaving.
    this.inviteButton = el('button', 'menu-button paused-invite', this.paused);
    this.inviteButton.type = 'button';
    this.inviteButton.textContent = 'Copy invite link';
    this.inviteButton.addEventListener('click', () => actions.copyLink());
    const leave = el('button', 'menu-button paused-invite paused-leave', this.paused);
    leave.type = 'button';
    leave.textContent = 'Leave';
    // Stops the click from also counting as "click to carry on".
    leave.addEventListener('click', (e) => { e.stopPropagation(); actions.leave(); });
    // Sound is each person's own: set here, kept for next time.
    const sound = el('div', 'sound', this.paused);
    this.muteButton = el('button', 'sound-mute', sound);
    this.muteButton.type = 'button';
    this.slider = el('input', 'sound-slider', sound);
    this.slider.type = 'range'; this.slider.min = '0'; this.slider.max = '100'; this.slider.step = '5';
    this.slider.ariaLabel = 'Volume';
    this.soundLabel = el('span', 'sound-value', sound);
    this.slider.addEventListener('input', () => onSound(Number(this.slider.value) / 100, false));
    this.muteButton.addEventListener('click', () => onSound(Number(this.slider.value) / 100, !this.isMuted));
    el('span', 'sound-what', sound).textContent = 'Film and music';
    // Picture quality is each person's own too: their machine, their choice.
    const picture = el('div', 'sound picture', this.paused);
    el('span', 'sound-what', picture).textContent = 'Picture';
    for (const level of ['low', 'medium', 'high'] as const) {
      const b = el('button', 'picture-choice', picture);
      b.type = 'button';
      b.textContent = level[0].toUpperCase() + level.slice(1);
      b.dataset.level = level;
      b.addEventListener('click', (e) => { e.stopPropagation(); onQuality(level); });
      this.pictureChoices.push(b);
    }
    this.pictureNote = el('div', 'picture-note', this.paused);
    this.people = new People(this.paused, onVoice, (i) => actions.giveHost(i));

    // First steps: how to move and look. Shown until the player has done both, then never again.
    this.hints = el('div', 'hints', this.root);
    const move = el('div', 'legend-item', this.hints);
    move.append(icon('walk'));
    for (const a of ['forward', 'left', 'back', 'right'] as const) this.keycap(a, move);
    el('span', 'legend-label', move).textContent = 'Move';
    const look = el('div', 'legend-item', this.hints);
    look.append(icon('mouse'));
    el('span', 'legend-label', look).textContent = 'Look, scroll to zoom';

    // The key legend, in the order of how often each group is reached for.
    this.legend = el('div', 'legend', this.root);
    this.group('You');
    this.sitLabel = this.item('armchair', 'Stand', 'interact');
    this.sitItem = this.sitLabel.parentElement!;
    this.item('eye', 'Lean in', 'view');
    this.group('Talk');
    this.chatItem = this.item('chat', 'Chat', 'chat').parentElement!;
    this.micLabel = this.item('mic', 'Mic off', 'mic');
    this.micItem = this.micLabel.parentElement!;
    this.group('The show');
    this.showItem = this.item('reel', 'Show', 'show').parentElement!;
    this.showItem.classList.add('host-only');
    this.shareItem = this.item('share', 'Share screen', 'share').parentElement!;
    this.lockLabel = this.item('lock', 'Anyone shares', 'lock');
    this.lockItem = this.lockLabel.parentElement!;
    this.group('Window');
    this.item('fullscreen', 'Fullscreen', 'fullscreen');
    this.item('pause', 'Pause, sound, people', 'pause');

    this.prompt = el('div', 'prompt', this.root);
    this.keycap('interact', this.prompt);
    this.promptText = el('span', 'prompt-text', this.prompt);
    // A chooser at the bottom: at the mirror, who you would be; at the television, its channel.
    // Left and right turn through the choices; the keys below say what confirming and leaving do.
    this.dress = el('div', 'dress', this.root);
    this.dressLabel = el('div', 'dress-label', this.dress);
    const turn = el('div', 'dress-row', this.dress);
    this.keycap('left', turn);
    this.dressName = el('div', 'dress-name', turn);
    this.keycap('right', turn);
    const keys = el('div', 'dress-keys', this.dress);
    this.keycap('interact', keys);
    this.dressConfirm = el('span', 'legend-label', keys);
    this.dressBack = this.keycap('back', keys);
    this.dressLeave = el('span', 'legend-label', keys);
    this.dressNote = el('div', 'dress-note', this.dress);
    this.readout = el('pre', 'readout', this.root);
    this.fps = el('div', 'fps', this.root);
    this.fpsRate = el('span', 'fps-rate', this.fps);
    this.fpsWorst = el('span', 'fps-worst', this.fps);
    this.net = el('div', 'net', this.root);
    this.netCode = el('div', 'net-code', this.net);
    this.netDetail = el('div', 'net-detail', this.net);
    this.toast = el('div', 'toast', this.root);
    this.toast.setAttribute('role', 'status');
    this.setLayout('qwerty');
    this.setSeated(false);
    this.setOnline(false);
    this.setHost(false, false);
  }

  private keycap(action: Action, parent: HTMLElement): HTMLElement {
    const node = el('kbd', 'key', parent);
    this.keyEls.push({ node, action });
    return node;
  }

  /** Starts a group of the legend. A group with nothing showing in it takes no room. */
  private group(title: string): void {
    this.section = el('div', 'legend-group', this.legend);
    this.section.setAttribute('aria-label', title);
  }

  /** One line of the legend: what it does, its icon, its key. Returns the label. */
  private item(name: IconName, label: string, action: Action): HTMLElement {
    const item = el('div', 'legend-item', this.section);
    const text = el('span', 'legend-label', item);
    text.textContent = label;
    item.append(icon(name));
    this.keycap(action, item);
    return text;
  }

  /** Sitting down is offered by the prompt over the seat; once seated, the legend says how to get up. */
  setSeated(seated: boolean): void {
    this.sitItem.classList.toggle('off', !seated);
  }

  /** Hides the first-steps hints once the player has moved and looked around. */
  setTaught(taught: boolean): void {
    this.root.classList.toggle('taught', taught);
  }

  /** Lights the show's key while the show is running, and the share key while this player is sharing. */
  setShow(running: boolean, sharing: boolean): void {
    this.showItem.classList.toggle('lit', running);
    this.shareItem.classList.toggle('lit', sharing);
  }

  /** Redraws every key label for a keyboard layout. */
  setLayout(layout: Layout): void {
    this.layout = layout;
    for (const k of this.keyEls) {
      const text = labelFor(this.bindings.primary(k.action), layout);
      k.node.textContent = text;
      k.node.classList.toggle('key-wide', text.length > 1);
    }
  }

  get currentLayout(): Layout {
    return this.layout;
  }

  setState(state: 'title' | 'room' | 'paused' | 'theatre'): void {
    this.root.dataset.state = state;
  }

  /** While the player is leaning in to watch, the controls get out of the way. */
  setWatching(watching: boolean): void {
    this.root.classList.toggle('watching', watching);
  }

  /** Shows a key prompt at a point in the world, or hides it. */
  setPrompt(text: string | null, at: Vector3 | null, camera: Camera): void {
    if (!text || !at) { this.prompt.classList.remove('on'); return; }
    projected.copy(at).project(camera);
    if (projected.z > 1) { this.prompt.classList.remove('on'); return; }
    this.promptText.textContent = text;
    // Kept inside the clear middle of the view, away from the corners' furniture.
    const x = Math.min(0.8, Math.max(0.2, (projected.x + 1) / 2)), y = Math.min(0.8, Math.max(0.18, (1 - projected.y) / 2));
    this.prompt.style.transform = `translate(${x * innerWidth}px, ${y * innerHeight}px) translate(-50%, -100%)`;
    this.prompt.classList.add('on');
  }

  /** Shows the mirror's choice of guest, or hides it with `null`. */
  setDressing(name: string | null, note = ''): void {
    this.setChooser(name === null ? null : { label: 'At the mirror', name, note, confirm: 'Wear', leave: 'Step away' });
  }

  /**
   * Shows a chooser at the bottom of the screen, or hides it with `null`.
   * `confirm` labels the interact key; `leave`, if given, labels the back key.
   */
  setChooser(c: { label: string; name: string; note?: string; confirm: string; leave?: string } | null): void {
    this.root.classList.toggle('dressing', c !== null);
    if (!c) return;
    this.dressLabel.textContent = c.label;
    this.dressName.textContent = c.name;
    this.dressNote.textContent = c.note ?? '';
    this.dressConfirm.textContent = c.confirm;
    this.dressLeave.textContent = c.leave ?? '';
    this.dressBack.style.display = c.leave ? '' : 'none';
  }

  /** Marks the chosen picture quality; `later` says part of it comes with the next load. */
  setQuality(level: QualityLevel, later: boolean): void {
    for (const b of this.pictureChoices) b.classList.toggle('on', b.dataset.level === level);
    this.pictureNote.textContent = later ? 'Fur and body detail change the next time the page loads' : '';
  }

  setMic(on: boolean): void {
    this.micLabel.textContent = on ? 'Mic on' : 'Mic off';
    this.micItem.classList.toggle('live', on);
  }

  /** The host alone sees the key that decides who may share a screen. */
  setHost(host: boolean, locked: boolean): void {
    this.lockItem.classList.toggle('off', !host);
    this.root.classList.toggle('hosting', host);
    this.lockLabel.textContent = locked ? 'Host shares only' : 'Anyone shares';
  }

  /** Shows how loud the film's sound is set. */
  setSound(volume: number, muted: boolean): void {
    this.isMuted = muted;
    this.slider.value = String(Math.round(volume * 100));
    this.soundLabel.textContent = muted ? 'Muted' : `${Math.round(volume * 100)}%`;
    this.muteButton.replaceChildren(icon(muted ? 'muted' : 'sound'));
    this.muteButton.ariaLabel = muted ? 'Unmute' : 'Mute';
    this.paused.classList.toggle('is-muted', muted);
  }

  /** Where you are: the room's code and who is in it. `null` hides it. */
  setRoom(room: { code: string; detail: string } | null): void {
    this.net.classList.toggle('on', room !== null);
    if (!room) return;
    if (this.netCode.textContent !== room.code) this.netCode.textContent = room.code;
    if (this.netDetail.textContent !== room.detail) this.netDetail.textContent = room.detail;
  }

  /** What just happened, in a line that fades by itself. `stay` keeps it until the next one; '' clears it. */
  say(text: string, stay = false): void {
    clearTimeout(this.toastTimer);
    if (text) this.toast.textContent = text;
    this.toast.classList.toggle('on', text !== '');
    if (text && !stay) this.toastTimer = window.setTimeout(() => this.toast.classList.remove('on'), 5000);
  }

  /** A shared room offers its invite link on the pause screen. */
  setOnline(online: boolean): void {
    this.inviteButton.style.display = online ? '' : 'none';
    this.chatItem.classList.toggle('off', !online);
    this.micItem.classList.toggle('off', !online);
    this.root.classList.toggle('online', online);
  }

  /** The frame counter: frames a second, and the slowest frame lately in milliseconds. */
  setFps(rate: number, worstMs: number): void {
    this.fpsRate.textContent = `${Math.round(rate)} FPS`;
    this.fpsWorst.textContent = `slowest ${Math.round(worstMs)} ms`;
    // Amber when frames are being missed, red when one is long enough to feel.
    this.fps.classList.toggle('slow', rate < 55);
    this.fps.classList.toggle('hitch', worstMs > 34);
  }

  setReadout(text: string | null): void {
    this.readout.textContent = text ?? '';
    this.readout.classList.toggle('on', text !== null);
  }
}
