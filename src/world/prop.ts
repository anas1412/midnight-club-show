import type { Group } from 'three';

import type { LocalBox, LocalSeat } from './furnishing';

export type { LocalBox, LocalSeat } from './furnishing';
export { PALETTE } from './furnishing';

/** A piece of furniture: what to draw, what to bump into, where to sit. */
export interface Prop {
  object: Group;
  boxes: LocalBox[];
  seats: LocalSeat[];
}

