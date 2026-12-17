import { Bindings, type Action } from './bindings';
import { inferLayout, type Layout } from './keyboard-layout';

type ActionListener = (action: Action) => void;

/** Largest mouse step, in pixels, accepted from a single event. */
export const SPIKE = 250;

/** Keyboard and mouse state, read by physical key position. */
export class Input {
  readonly bindings = new Bindings();
  private held = new Set<Action>();
  private listeners: ActionListener[] = [];
  private layoutListeners: ((layout: Layout) => void)[] = [];
  private dx = 0;
  private dy = 0;
  private wheel = 0;
  private dragging = false;
  /** When false, held keys and mouse look are ignored (menus, pause). */
  enabled = true;

  constructor(private target: HTMLElement) {
    addEventListener('keydown', this.onKeyDown);
    addEventListener('keyup', this.onKeyUp);
    addEventListener('blur', () => this.held.clear());
    addEventListener('mousemove', this.onMouseMove);
    addEventListener('mouseup', () => (this.dragging = false));
    target.addEventListener('mousedown', () => (this.dragging = true));
    addEventListener('wheel', (e) => (this.wheel += Math.sign(e.deltaY)), { passive: true });
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    // Keys typed into a text field are words, not commands.
    if (e.target instanceof HTMLInputElement) return;
    const hint = inferLayout(e.code, e.key);
    if (hint) for (const fn of this.layoutListeners) fn(hint);
    const action = this.bindings.actionFor(e.code);
    if (!action) return;
    if (e.code === 'Tab' || e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    if (e.repeat) return;
    this.held.add(action);
    for (const fn of this.listeners) fn(action);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    const action = this.bindings.actionFor(e.code);
    if (action) this.held.delete(action);
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.enabled) return;
    if (!(this.locked || this.dragging)) return;
    // Some browsers report one enormous bogus step now and then while the pointer is locked,
    // which would throw the view sideways. No hand moves this far between two events.
    if (Math.abs(e.movementX) > SPIKE || Math.abs(e.movementY) > SPIKE) return;
    this.dx += e.movementX;
    this.dy += e.movementY;
  };

  get locked(): boolean {
    return document.pointerLockElement === this.target;
  }

  /** Must be called from a click or key handler. */
  lock(): void {
    try {
      // Raw mouse movement where the browser offers it: no pointer acceleration, and none of
      // the jumps it causes. Browsers that refuse the option get the plain lock.
      const raw = (this.target.requestPointerLock as (o?: { unadjustedMovement: boolean }) => Promise<void> | undefined).call(this.target, { unadjustedMovement: true });
      raw?.catch?.(() => { (this.target.requestPointerLock() as unknown as Promise<void> | undefined)?.catch?.(() => {}); });
    } catch {
      /* The browser refused; dragging with the mouse still looks around. */
    }
  }

  unlock(): void {
    if (this.locked) document.exitPointerLock();
  }

  isHeld(action: Action): boolean {
    return this.enabled && this.held.has(action);
  }

  /** Movement on the ground plane: x is right, z is forward, each -1..1. */
  axis(): { x: number; z: number } {
    if (!this.enabled) return { x: 0, z: 0 };
    return {
      x: (this.held.has('right') ? 1 : 0) - (this.held.has('left') ? 1 : 0),
      z: (this.held.has('forward') ? 1 : 0) - (this.held.has('back') ? 1 : 0),
    };
  }

  /** Mouse movement and wheel steps since the last call. */
  consumeLook(): { dx: number; dy: number; wheel: number } {
    const out = { dx: this.dx, dy: this.dy, wheel: this.wheel };
    this.dx = this.dy = this.wheel = 0;
    return out;
  }

  onAction(fn: ActionListener): void {
    this.listeners.push(fn);
  }

  onLayoutHint(fn: (layout: Layout) => void): void {
    this.layoutListeners.push(fn);
  }
}
