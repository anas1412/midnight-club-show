/** What the home screen can ask the game to do. */
export interface MenuActions {
  solo(): void;
  host(): void;
  join(code: string): void;
  /** Step to the previous (-1) or next (1) guest nobody else plays. */
  turn(by: -1 | 1): void;
  /** The guest is chosen. */
  confirm(): void;
  copyLink(): void;
  enter(): void;
  back(): void;
  /** Walk out of the room, back to the home screen. */
  leave(): void;
  /** Host only: hand the room to guest `i`. */
  giveHost(i: number): void;
}

export type MenuStep =
  | { step: 'home'; invitedTo: string }
  | { step: 'code' }
  | { step: 'busy'; text: string }
  | { step: 'pick'; name: string; go: string }
  | { step: 'invite'; code: string; link: string };

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement, text = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  parent.appendChild(e);
  return e;
};

/**
 * The home screen's choices, set under the title: play alone, host a room or
 * join one, then choose a guest. It only draws and reports clicks; the game decides.
 */
export class Menu {
  private body: HTMLElement;
  private note: HTMLElement;
  private current: MenuStep = { step: 'home', invitedTo: '' };
  /** What Enter does on the step showing. */
  private primary: (() => void) | null = null;

  constructor(parent: HTMLElement, private act: MenuActions) {
    const root = el('div', 'menu', parent);
    this.body = el('div', 'menu-body', root);
    this.note = el('div', 'menu-note', root);
    addEventListener('keydown', (e) => {
      if (!root.offsetParent || getComputedStyle(parent).opacity === '0') return;
      if (e.code === 'Enter' || e.code === 'NumpadEnter') { this.primary?.(); e.preventDefault(); }
      else if (e.code === 'Escape' && this.current.step !== 'home') this.act.back();
      else if (this.current.step === 'pick' && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) this.act.turn(e.code === 'ArrowLeft' ? -1 : 1);
    });
    this.show(this.current);
  }

  /** A line under the choices: what went wrong, or what just happened. Empty clears it. */
  say(text: string): void {
    this.note.textContent = text;
  }

  private button(label: string, run: () => void, cls = ''): HTMLButtonElement {
    const b = el('button', `menu-button ${cls}`, this.body, label);
    b.type = 'button';
    b.addEventListener('click', run);
    return b;
  }

  show(next: MenuStep): void {
    this.current = next;
    this.body.replaceChildren();
    this.primary = null;
    const back = (): void => { this.button('Back', () => this.act.back(), 'menu-quiet'); };
    if (next.step === 'home') {
      if (next.invitedTo) {
        const go = (): void => this.act.join(next.invitedTo);
        this.button(`Join room ${next.invitedTo}`, go, 'menu-main');
        this.primary = go;
      }
      this.button('Play alone', () => this.act.solo());
      this.button('Host a room', () => this.act.host());
      this.button('Join a room', () => this.show({ step: 'code' }));
    } else if (next.step === 'code') {
      el('div', 'menu-label', this.body, 'Room code');
      const field = el('input', 'menu-code', this.body);
      field.maxLength = 6; field.spellcheck = false; field.autocomplete = 'off'; field.placeholder = '······';
      field.addEventListener('input', () => { field.value = field.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
      const go = (): void => this.act.join(field.value);
      this.button('Join', go, 'menu-main');
      this.primary = go;
      back();
      field.focus();
    } else if (next.step === 'busy') {
      el('div', 'menu-label menu-wait', this.body, next.text);
      back();
    } else if (next.step === 'pick') {
      el('div', 'menu-label', this.body, 'Choose your guest');
      const row = el('div', 'menu-row', this.body);
      const prev = el('button', 'menu-arrow', row, '‹'); prev.type = 'button'; prev.ariaLabel = 'Previous guest';
      el('div', 'menu-name', row, next.name);
      const nxt = el('button', 'menu-arrow', row, '›'); nxt.type = 'button'; nxt.ariaLabel = 'Next guest';
      prev.addEventListener('click', () => this.act.turn(-1));
      nxt.addEventListener('click', () => this.act.turn(1));
      const go = (): void => this.act.confirm();
      this.button(next.go, go, 'menu-main');
      this.primary = go;
      back();
    } else {
      el('div', 'menu-label', this.body, 'Your room is open');
      el('div', 'menu-name menu-roomcode', this.body, next.code);
      el('div', 'menu-link', this.body, next.link);
      this.button('Copy invite link', () => this.act.copyLink());
      const go = (): void => this.act.enter();
      this.button('Step inside', go, 'menu-main');
      this.primary = go;
    }
  }
}
