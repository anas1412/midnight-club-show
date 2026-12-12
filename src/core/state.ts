/** The game's top-level states and the moves allowed between them. */
export type GameState = 'title' | 'room' | 'paused' | 'theatre';

const ALLOWED: Record<GameState, readonly GameState[]> = {
  title: ['room'],
  room: ['paused', 'theatre', 'title'],
  paused: ['room', 'title'],
  theatre: ['room', 'paused'],
};

export type StateListener = (to: GameState, from: GameState) => void;

export class StateMachine {
  private listeners: StateListener[] = [];
  constructor(public current: GameState = 'title') {}

  can(to: GameState): boolean {
    return ALLOWED[this.current].includes(to);
  }

  /** Moves to `to` if allowed. Returns whether the state changed. */
  go(to: GameState): boolean {
    if (!this.can(to)) return false;
    const from = this.current;
    this.current = to;
    for (const fn of this.listeners) fn(to, from);
    return true;
  }

  on(fn: StateListener): () => void {
    this.listeners.push(fn);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== fn);
    };
  }
}
