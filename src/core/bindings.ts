/** Game actions and the physical keys bound to them. */
export type Action =
  | 'forward' | 'back' | 'left' | 'right' | 'run'
  | 'interact' | 'show' | 'share' | 'lock' | 'chat' | 'mic' | 'view' | 'fullscreen' | 'pause' | 'music';

export const DEFAULT_BINDINGS: Record<Action, string[]> = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  run: ['ShiftLeft', 'ShiftRight'],
  interact: ['KeyE'],
  show: ['KeyH'],
  share: ['KeyT'],
  lock: ['KeyO'],
  chat: ['Enter'],
  mic: ['KeyB'],
  view: ['KeyV'],
  fullscreen: ['KeyF'],
  pause: ['Escape', 'KeyP'],
  music: ['KeyN'],
};

export class Bindings {
  private map: Record<Action, string[]>;
  private byCode = new Map<string, Action>();

  constructor(initial: Record<Action, string[]> = DEFAULT_BINDINGS) {
    this.map = structuredClone(initial);
    this.reindex();
  }

  private reindex(): void {
    this.byCode.clear();
    for (const action of Object.keys(this.map) as Action[]) {
      for (const code of this.map[action]) this.byCode.set(code, action);
    }
  }

  actionFor(code: string): Action | undefined {
    return this.byCode.get(code);
  }

  codesFor(action: Action): readonly string[] {
    return this.map[action];
  }

  /** The key shown in prompts for an action: its first binding. */
  primary(action: Action): string {
    return this.map[action][0];
  }

  /** Binds `code` to `action` as its primary key, taking it from any other action. */
  rebind(action: Action, code: string): void {
    for (const other of Object.keys(this.map) as Action[]) {
      this.map[other] = this.map[other].filter((c) => c !== code);
    }
    this.map[action] = [code, ...this.map[action].slice(1)];
    this.reindex();
  }
}
