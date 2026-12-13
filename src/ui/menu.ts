/** What the home screen, on the front door, can ask the game to do. */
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
  | { step: 'loading'; text: string }
  | { step: 'home'; invitedTo: string }
  | { step: 'code' }
  | { step: 'busy'; text: string }
  | { step: 'pick'; name: string; go: string }
  | { step: 'invite'; code: string; link: string };
