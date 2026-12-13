/** What the hall's props and the pause screen can ask the game to do. */
export interface MenuActions {
  /** Guest book: open a room, listed on the notice board for anyone (`listed`) or by invitation only. */
  hostAs(listed: boolean): void;
  /** Telephone or notice board: ask to join the room with this code. */
  join(code: string): void;
  /** Step to the previous (-1) or next (1) guest nobody else plays. */
  turn(by: -1 | 1): void;
  /** The guest is chosen: ask the room for them. */
  confirm(): void;
  copyLink(): void;
  /** Step away from the prop, calling off whatever was under way there. */
  back(): void;
  /** Walk out of the house, back to the street. */
  leave(): void;
  /** Host only: hand the room to guest `i`. */
  giveHost(i: number): void;
}

/** One public room on the notice board. */
export interface Listing { code: string; guest: string; people: number; full: boolean }

/** What a prop's plates show. */
export type MenuStep =
  /** Nothing under way: the prop's own name, and a line on what it is for. */
  | { step: 'rest'; title: string; hint: string }
  /** The guest book, open: two lines to sign. */
  | { step: 'host' }
  /** The telephone's dial: a room code, typed or pasted. */
  | { step: 'code'; code?: string }
  | { step: 'busy'; text: string }
  | { step: 'pick'; name: string; go: string }
  | { step: 'invite'; code: string; link: string }
  /** The notice board: the open rooms; `invited` is lit first when the page was opened from an invite link. */
  | { step: 'rooms'; rooms: Listing[]; invited: string };
