import type { Materials } from '../render/materials/library';
import type { Rig } from './rig';
import type { Prim, V3 } from './sdf';

export interface BoneSpec { name: string; parent: string | null; pos: V3 }

export interface GarmentSpec {
  name: string;
  prims: Prim[];
  carve?: (x: number, y: number, z: number) => number;
  color: number;
  /**
   * How far the body of the garment hangs free below the chest and belly, in metres:
   * a jacket or a jumper falls from its widest point instead of clinging underneath it.
   */
  drape?: number;
  /** A turned-down collar at the neck. */
  collar?: boolean;
  /** Lapels along the front opening. */
  lapels?: boolean;
  /** Buttons down the front, spaced evenly from the bottom of the opening to the hem. */
  buttons?: { count: number; color: number };
  /** Colour of the pinstripe, if the cloth has one. */
  stripe?: number;
}

export interface EyeSpec { pos: V3; radius: number; iris: number; yaw: number }

/** Everything that defines one guest. */
export interface CharacterSpec {
  name: string;
  bones: BoneSpec[];
  body: Prim[];
  /** Worn from the inside out: each garment goes on over the ones before it. */
  garments: GarmentSpec[];
  /** Regions where fur is pressed flat, such as under a hat. Negative inside. */
  furMask?: (x: number, y: number, z: number) => number;
  /** Longest fur, in metres. */
  furLength: number;
  eyes: EyeSpec[];
  /** Colour of the eyelids. */
  lid: number;
  legs: { thigh: number; shin: number; ankle: number; hipWidth: number };
  /** Height of the hip joint above the seat cushion when sitting. */
  seatRise: number;
  tailBones: number;
  /** How far the tail lifts at its base when seated, so it lies on the cushion. Radians. */
  tailSeat?: number;
  /** Size of the scales on a guest with bare hide instead of fur: scales per metre. */
  scales?: number;
  /** Adds the rigid extras: hat, tie, nose. */
  dress?: (rig: Rig, mats: Materials) => void;
}
