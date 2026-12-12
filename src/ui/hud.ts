import { Vector3, type Camera } from 'three';
import type { Action, Bindings } from '../core/bindings';
import { labelFor, type Layout } from '../core/keyboard-layout';
import { icon, type IconName } from './icons';
import { Menu, type MenuActions } from './menu';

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
  private swapItem: HTMLElement;
  private net: HTMLElement;
  private keyEls: { node: HTMLElement; action: Action }[] = [];
  private layout: Layout = 'qwerty';

  readonly menu: Menu;
  private inviteButton: HTMLButtonElement;

  constructor(parent: HTMLElement, private bindings: Bindings, actions: MenuActions) {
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

    this.strip = el('div', 'strip', this.root);
    this.group('walk', 'Move', ['forward', 'left', 'back', 'right']);
    const look = el('div', 'strip-item', this.strip);
    look.append(icon('mouse'));
    el('span', 'strip-label', look).textContent = 'Look, scroll to zoom';
    this.sitLabel = this.group('armchair', 'Sit', ['interact']);
    this.group('reel', 'Show', ['show']);
    this.group('share', 'Share screen', ['share']);
    this.group('eye', 'View', ['view']);
    this.swapItem = this.group('guests', 'Guest', ['guest']).parentElement!;
    this.group('fullscreen', 'Fullscreen', ['fullscreen']);

    this.prompt = el('div', 'prompt', this.root);
    this.keycap('interact', this.prompt);
    this.promptText = el('span', 'prompt-text', this.prompt);
    this.readout = el('pre', 'readout', this.root);
    this.net = el('div', 'net', this.root);
    this.setLayout('qwerty');
    this.setOnline(false);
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

  /** The room's status line: its code, who is here, what went wrong. Empty hides it. */
  setNet(text: string): void {
    this.net.textContent = text;
    this.net.classList.toggle('on', text !== '');
  }

  /** Swapping guests is for playing alone; in a shared room everyone keeps their own. */
  setOnline(online: boolean): void {
    this.swapItem.style.display = online ? 'none' : '';
    this.inviteButton.style.display = online ? '' : 'none';
  }

  setReadout(text: string | null): void {
    this.readout.textContent = text ?? '';
    this.readout.classList.toggle('on', text !== null);
  }
}
