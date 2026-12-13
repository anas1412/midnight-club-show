import { Vector3, type Camera } from 'three';
import type { Action, Bindings } from '../core/bindings';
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
 * Everything drawn over the game: the title card, key prompts, the controls
 * strip and the test readout. Key labels follow the player's keyboard layout.
 */
export class Hud {
  private root: HTMLElement;
  private title: HTMLElement;
  private paused: HTMLElement;
  private strip: HTMLElement;
  private prompt: HTMLElement;
  private promptText: HTMLElement;
  private readout: HTMLElement;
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
  private dress: HTMLElement;
  private dressName: HTMLElement;
  private dressNote: HTMLElement;
  private keyEls: { node: HTMLElement; action: Action }[] = [];
  private layout: Layout = 'qwerty';

  readonly menu: Menu;
  private inviteButton: HTMLButtonElement;

  /** Where the chat mounts. */
  get element(): HTMLElement {
    return this.root;
  }

  constructor(parent: HTMLElement, private bindings: Bindings, actions: MenuActions, onSound: (volume: number, muted: boolean) => void, onVoice: (i: number, volume: number, muted: boolean) => void) {
    this.root = el('div', 'hud', parent);
    this.title = el('div', 'title', this.root);
    el('div', 'title-kicker', this.title).textContent = 'Doors open at midnight';
    el('h1', 'title-name', this.title).textContent = 'Midnight Club Show';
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
    this.people = new People(this.paused, onVoice, (i) => actions.giveHost(i));

    this.strip = el('div', 'strip', this.root);
    this.group('walk', 'Move', ['forward', 'left', 'back', 'right']);
    const look = el('div', 'strip-item', this.strip);
    look.append(icon('mouse'));
    el('span', 'strip-label', look).textContent = 'Look, scroll to zoom';
    this.sitLabel = this.group('armchair', 'Sit', ['interact']);
    this.group('reel', 'Show', ['show']).parentElement!.classList.add('host-only');
    this.group('share', 'Share screen', ['share']);
    this.lockLabel = this.group('lock', 'Anyone shares', ['lock']);
    this.lockItem = this.lockLabel.parentElement!;
    this.group('eye', 'View', ['view']);
    this.chatItem = this.group('chat', 'Chat', ['chat']).parentElement!;
    this.micLabel = this.group('mic', 'Mic off', ['mic']);
    this.micItem = this.micLabel.parentElement!;
    this.group('fullscreen', 'Fullscreen', ['fullscreen']);

    this.prompt = el('div', 'prompt', this.root);
    this.keycap('interact', this.prompt);
    this.promptText = el('span', 'prompt-text', this.prompt);
    // At the dressing mirror: who you would be, and the keys that turn through the guests.
    this.dress = el('div', 'dress', this.root);
    el('div', 'dress-label', this.dress).textContent = 'At the mirror';
    const turn = el('div', 'dress-row', this.dress);
    this.keycap('left', turn);
    this.dressName = el('div', 'dress-name', turn);
    this.keycap('right', turn);
    const keys = el('div', 'dress-keys', this.dress);
    this.keycap('interact', keys);
    el('span', 'strip-label', keys).textContent = 'Wear';
    this.keycap('back', keys);
    el('span', 'strip-label', keys).textContent = 'Step away';
    this.dressNote = el('div', 'dress-note', this.dress);
    this.readout = el('pre', 'readout', this.root);
    this.net = el('div', 'net', this.root);
    this.setLayout('qwerty');
    this.setOnline(false);
    this.setHost(false, false);
  }

  private keycap(action: Action, parent: HTMLElement): HTMLElement {
    const node = el('kbd', 'key', parent);
    this.keyEls.push({ node, action });
    return node;
  }

  private group(name: IconName, label: string, actions: Action[]): HTMLElement {
    const item = el('div', 'strip-item', this.strip);
    item.append(icon(name));
    for (const a of actions) this.keycap(a, item);
    const text = el('span', 'strip-label', item);
    text.textContent = label;
    return text;
  }

  /** The sit key stands you up again once you are seated. */
  setSeated(seated: boolean): void {
    const text = seated ? 'Stand' : 'Sit';
    if (this.sitLabel.textContent !== text) this.sitLabel.textContent = text;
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
    this.prompt.style.transform = `translate(${((projected.x + 1) / 2) * innerWidth}px, ${((1 - projected.y) / 2) * innerHeight}px) translate(-50%, -100%)`;
    this.prompt.classList.add('on');
  }

  /** Shows the mirror's choice of guest, or hides it with `null`. */
  setDressing(name: string | null, note = ''): void {
    this.root.classList.toggle('dressing', name !== null);
    if (name !== null) { this.dressName.textContent = name; this.dressNote.textContent = note; }
  }

  setMic(on: boolean): void {
    this.micLabel.textContent = on ? 'Mic on' : 'Mic off';
    this.micItem.classList.toggle('live', on);
  }

  /** The host alone sees the key that decides who may share a screen. */
  setHost(host: boolean, locked: boolean): void {
    this.lockItem.style.display = host ? '' : 'none';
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

  /** The room's status line: its code, who is here, what went wrong. Empty hides it. */
  setNet(text: string): void {
    this.net.textContent = text;
    this.net.classList.toggle('on', text !== '');
  }

  /** A shared room offers its invite link on the pause screen. */
  setOnline(online: boolean): void {
    this.inviteButton.style.display = online ? '' : 'none';
    this.chatItem.style.display = online ? '' : 'none';
    this.micItem.style.display = online ? '' : 'none';
    this.root.classList.toggle('online', online);
  }

  setReadout(text: string | null): void {
    this.readout.textContent = text ?? '';
    this.readout.classList.toggle('on', text !== null);
  }
}
