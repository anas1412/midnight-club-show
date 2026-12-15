// What a species is made of, as plain data: bones, the shapes of its body, its eyes, and the
// measurements clothes and accessories are fitted to. No three.js and no Babylon scene objects:
// this runs in the tailoring worker as well as on the page.
import type { Build } from '../../src/characters/cast/proportions';
import type { Prim, V3 } from '../../src/characters/sdf';
import type { BoneSpec, EyeSpec } from '../../src/characters/spec';

export type { Build };
export type SpeciesId = 'fox' | 'rat';

/** What a guest wears: garments from the garment catalogue, rigid items from the accessory catalogue, by name. */
export interface Outfit { garments: string[]; accessories: string[] }

/** A rounded mass of the body: centre and radii, as the ellipsoid it is drawn with. */
export interface Part { c: V3; r: V3 }

/**
 * The measurements a body publishes for whatever is fitted to it. Garments are cut from these
 * and accessories are placed by them, so anything in the wardrobe can go on any species.
 */
export interface Fit {
  build: Build;
  hips: Part; belly: Part; chest: Part;
  /** The skull: hats are perched relative to it. */
  skull: Part;
  /** Arm radii at the shoulder, elbow and wrist. */
  arm: [number, number, number];
  /** Leg radii at the hip, knee and ankle. */
  leg: [number, number, number];
  /** The neck, as the capsule it is drawn with: from `a` to `b`, radii at each end. */
  neck: { a: V3; b: V3; r: [number, number] };
}

/** One species' body: everything but its clothes and accessories. */
export interface Anatomy {
  id: SpeciesId;
  name: string;
  fit: Fit;
  bones: BoneSpec[];
  body: Prim[];
  /** Longest fur, in metres. */
  furLength: number;
  /** Scales per metre on bare hide; none when furred. */
  scales?: number;
  eyes: EyeSpec[];
  lid: number;
  legs: { thigh: number; shin: number; ankle: number; hipWidth: number };
  seatRise: number;
  tailBones: number;
  tailSeat?: number;
  /** What the species wears when nothing else is asked for. */
  outfit: Outfit;
}

/** Arms are modelled held out, this far below level, and lowered by the animator (cast/build.ts ARM_DROP). */
export const ARM_DROP = (20 * Math.PI) / 180;

/** A point `d` metres along an arm from `from`, on the given side (cast/build.ts along()). */
export const along = (from: V3, side: number, d: number): V3 => [from[0] + side * Math.cos(ARM_DROP) * d, from[1] - Math.sin(ARM_DROP) * d, from[2]];
/** `p` on the given side: +1 is the guest's left (+X). */
export const mirror = (p: V3, side: number): V3 => [p[0] * side, p[1], p[2]];
export const SIDES = [['L', 1], ['R', -1]] as const;

/** The standard two-legged skeleton, sized by `b` (cast/build.ts bipedBones()). */
export function bipedBones(b: Build): BoneSpec[] {
  const list: BoneSpec[] = [
    { name: 'root', parent: null, pos: [0, 0, 0] },
    { name: 'hips', parent: 'root', pos: [0, b.hips, 0] },
    { name: 'spine', parent: 'hips', pos: [0, b.spine, 0] },
    { name: 'chest', parent: 'spine', pos: [0, b.chest, 0] },
    { name: 'neck', parent: 'chest', pos: [0, b.neck, 0] },
    { name: 'head', parent: 'neck', pos: b.head },
  ];
  for (const [s, side] of SIDES) {
    const sh = mirror(b.shoulder, side), elbow = along(sh, side, b.upperArm), wrist = along(elbow, side, b.foreArm);
    if (b.ear) list.push({ name: `ear${s}`, parent: 'head', pos: mirror(b.ear, side) });
    list.push(
      { name: `arm${s}`, parent: 'chest', pos: sh },
      { name: `fore${s}`, parent: `arm${s}`, pos: elbow },
      { name: `hand${s}`, parent: `fore${s}`, pos: wrist },
      { name: `thigh${s}`, parent: 'hips', pos: [side * b.hipX, b.hipY, 0] },
      { name: `shin${s}`, parent: `thigh${s}`, pos: [side * b.hipX, b.kneeY, 0] },
      { name: `foot${s}`, parent: `shin${s}`, pos: [side * b.hipX, b.ankleY, 0] },
    );
  }
  for (let i = 0; i < b.tail.length - 1; i++) list.push({ name: `tail${i}`, parent: i ? `tail${i - 1}` : 'hips', pos: b.tail[i] });
  return list;
}

/** Distance to an unrotated ellipsoid, for cutting openings in clothes. Negative inside (cast/build.ts ball()). */
export function ball(x: number, y: number, z: number, c: V3, r: V3): number {
  const qx = (x - c[0]) / r[0], qy = (y - c[1]) / r[1], qz = (z - c[2]) / r[2];
  return (Math.sqrt(qx * qx + qy * qy + qz * qz) - 1) * Math.min(r[0], r[1], r[2]);
}

/** `r` grown by `pad` on each axis. */
export const grow = (r: V3, pad: V3): V3 => [r[0] + pad[0], r[1] + pad[1], r[2] + pad[2]];
