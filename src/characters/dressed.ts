// The three.js build's guest: the engine-free spec (spec.ts) and the rigid extras it adds with three.
import type { Materials } from '../render/materials/library';
import type { Rig } from './rig';
import type { CharacterSpec } from './spec';

export interface DressedSpec extends CharacterSpec {
  /** Adds the rigid extras: hat, tie, nose. */
  dress?: (rig: Rig, mats: Materials) => void;
}
