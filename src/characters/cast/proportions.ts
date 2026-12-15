// A guest's proportions, free of any engine: the joints that size its skeleton. Both builds read it
// (src/characters/cast/build.ts, babylon/characters).
import type { V3 } from '../sdf';

/** Arms are modelled held out, this far below level, and lowered by the animator. */
export const ARM_DROP = (20 * Math.PI) / 180;

/** A point `d` metres along an arm from `from`, on the given side. */
export const along = (from: V3, side: number, d: number): V3 => [from[0] + side * Math.cos(ARM_DROP) * d, from[1] - Math.sin(ARM_DROP) * d, from[2]];
export const mirror = (p: V3, side: number): V3 => [p[0] * side, p[1], p[2]];

/** The joint positions that define a guest's proportions. */
export interface Build {
  hips: number; spine: number; chest: number; neck: number; head: V3;
  shoulder: V3; upperArm: number; foreArm: number;
  hipX: number; hipY: number; kneeY: number; ankleY: number;
  /** Base of the left ear, for guests that have ears. */
  ear?: V3;
  /** Tail joints from the base to the tip. */
  tail: V3[];
}
