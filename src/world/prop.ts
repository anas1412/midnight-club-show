import type { Group } from 'three';

/** A collision footprint in the prop's own space. */
export interface LocalBox { x: number; z: number; w: number; d: number; h: number }
/** A seat in the prop's own space. The sitter faces the prop's +Z. */
export interface LocalSeat {
  x: number; y: number; z: number;
  /** Which way a sitter's tail curls: positive to their right, negative to their left. Larger curls tighter. */
  tail: number;
  /** Half the clear width a sitter has between armrests, wings or a neighbour. */
  width: number;
}

/** A piece of furniture: what to draw, what to bump into, where to sit. */
export interface Prop {
  object: Group;
  boxes: LocalBox[];
  seats: LocalSeat[];
}

export const PALETTE = {
  soot: 0x1b1410, walnut: 0x4a2f1e, oak: 0x7a5236, mahogany: 0x5a2416,
  oxblood: 0x6e1423, green: 0x1f4d35, mustard: 0xb98a2e, cream: 0xe6d8b8, navy: 0x1c2236,
} as const;
