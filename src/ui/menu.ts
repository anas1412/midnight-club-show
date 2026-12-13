/** What the hall's props and the pause screen can ask the game to do. */
export interface MenuActions {
  /** Guest book: open a room, which friends join with its code or invite link. */
  host(): void;
  /** Telephone: ask to join the room with this code. */
  join(code: string): void;
  /** Step to the previous (-1) or next (1) guest nobody else plays. */
  turn(by: -1 | 1): void;
  /** The guest is chosen: ask the room for them. */
  confirm(): void;
  copyLink(): void;
  /** Leave the prop and climb the stairs to the cinema, where the room is. */
  upstairs(): void;
  /** Step away from the prop, calling off whatever was under way there. */
  back(): void;
  /** Walk out of the house, back to the street. */
  leave(): void;
  /** Host only: hand the room to guest `i`. */
  giveHost(i: number): void;
}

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
  | { step: 'invite'; code: string }
  /** In a room someone else opened: the way up to it. */
  | { step: 'inside'; code: string };
