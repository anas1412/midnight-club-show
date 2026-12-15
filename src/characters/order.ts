// The order of the cast, free of any engine. A guest's number in a shared room (src/net/protocol.ts
// GuestState.i, the room's roster, who plays whom) is its place in this list, so both builds must
// read the same list: the game's CAST (cast/index.ts) is made from it, and the Babylon build's
// network (babylon/net) numbers its guests by it.
import type { SpeciesId } from './anatomy/types';

/** Every guest, in the order the player cycles through them. */
export const CAST_ORDER: readonly SpeciesId[] = ['fox', 'bear', 'rabbit', 'raccoon', 'cat', 'rat', 'crow', 'owl', 'dragon'];
