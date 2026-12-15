// What the seats, the mirror and the props need of a shared room. The Babylon build's network
// (babylon/net) provides it. The game's own Session (src/net/session.ts) has every member but
// `taken`, which src/main.ts keeps beside it from the session's door and roster events, and
// `wearing`, which is new. Without a link (null) the house is offline: the props say so.
import type { Outfit } from '../characters';

export interface RoomLink {
  /** Connected to the broker: in a room, or ringing one. */
  readonly online: boolean;
  /** The room's code, once there is one. */
  readonly code: string;
  readonly isHost: boolean;
  /** The guest this browser plays in the room (an index into CAST), or -1 before one is granted. */
  readonly me: number;
  /** Every guest played in the room right now, this browser's included. Empty offline. */
  readonly taken: ReadonlySet<number>;
  /** Opens a room with this browser as host, playing guest `me`. Resolves with the room's code. */
  host(me: number): Promise<string>;
  /** Rings the room with this code. The answer comes back as door(), assigned() or closed() on the props. */
  join(code: string): void;
  /** At the door: asks for guest `i`. */
  pick(i: number): void;
  /** In the room: asks to play guest `to` from now on. The answer comes back as Dressing.swapped(). */
  change(to: number): void;
  /** Hands the room to guest `i` (host only). */
  giveHost(i: number): void;
  /** Leaves the room, or hangs up a call that has not got through. */
  close(): void;
  /** Tells the room what this browser's guest now wears. Not in the game's Session yet: protocol work for babylon/net. */
  wearing?(outfit: Outfit): void;
}
