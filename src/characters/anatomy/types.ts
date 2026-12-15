// What a species is made of, as plain data: bones, the shapes of its body, its eyes, the rigid
// parts of the body itself (noses, beaks, horns), and the measurements clothes and accessories are
// fitted to. No engine: the game builds it with three.js (cast/*.ts), the Babylon build with its own
// meshes (babylon/characters), and the tailoring worker reads it too.
import type { Build } from '../cast/proportions';
import { along, mirror } from '../cast/proportions';
import type { Prim, V3 } from '../sdf';
import type { BoneSpec, CharacterSpec, EyeSpec } from '../spec';

export { ARM_DROP, along, mirror, type Build } from '../cast/proportions';

export type SpeciesId = 'fox' | 'bear' | 'rabbit' | 'raccoon' | 'cat' | 'rat' | 'crow' | 'owl' | 'dragon';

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

/** A glossy finish: three's MeshPhysicalMaterial roughness and clear coat. */
export interface Gloss { color: number; roughness: number; clearcoat: number; clearcoatRoughness?: number }

/** One cone of a beak, in the body's rest-pose space: its base centred at `at`, turned by `rx` about X, then squashed by `scale`. */
export interface Cone { at: V3; radius: number; length: number; segments: number; rx: number; scale: V3 }

/**
 * A path drawn on a flat plane, as three's Shape draws one: a start, then straight lines and
 * quadratic curves (control point, end point).
 */
export type Outline = ({ to: [number, number] } | { via: [number, number]; to: [number, number] })[];

/**
 * The rigid parts of a body: pieces of the species itself, not of its wardrobe, that are not part
 * of the smooth skin (a glossy nose, a horn beak, whiskers, claws). Every position is in the
 * body's rest-pose space; each engine builds them its own way and hangs them on their bones.
 * Where a part is given for the left side, it is mirrored to the right.
 */
export type BodyPart =
  /** A nose on the head: a sphere of `radius`, squashed by `squash`. */
  | { kind: 'nose'; at: V3; radius: number; squash: V3; gloss: Gloss }
  /** Three whiskers a side, fanned out from `at` (the left side's). */
  | { kind: 'whiskers'; at: V3; length: number; color: number }
  /** Front teeth on the head: a block with rounded edges, tipped by `rx`. */
  | { kind: 'teeth'; at: V3; size: V3; round: number; rx: number }
  /** Stubby fingers and a thumb on each hand, so paws read as hands and not mittens. */
  | { kind: 'fingers'; palm: number; color: number; digits: number }
  /** Three forward claws and one back claw on each foot, reaching `reach` forward. */
  | { kind: 'talons'; reach: number; color: number; size: number }
  /** A beak on the head, of one or more cones. */
  | { kind: 'beak'; cones: Cone[]; gloss: Gloss }
  /** A pair of horns on the head: tubes that taper to a point along a curve through `path` (the left one's). */
  | { kind: 'horns'; path: V3[]; radius: number; gloss: Gloss }
  /** A pair of small round dots on the head, at `at` (the left one's). */
  | { kind: 'studs'; at: V3; radius: number; color: number; roughness: number }
  /**
   * Small wings folded against the back, rooted on the chest at `root` (the left one's), turned
   * out by `yaw` and `roll`, a membrane of `outline` (drawn for the left wing) held by struts from
   * `hub` to each point of `fingers`.
   */
  | { kind: 'wings'; root: V3; yaw: number; roll: number; scale: number; outline: Outline; hub: [number, number]; fingers: [number, number][]; membrane: number; strut: number }
  /**
   * Spines in a row down the back of the neck (`neck`: the first one's height and depth, the step
   * between them), two on each stretch of the tail, and a spade at its tip.
   */
  | { kind: 'spines'; color: number; neck: { count: number; y: number; z: number; step: number }; tail: { joints: V3[]; radii: number[] }; spade: { radius: number; length: number } };

/** One species' body: everything but its clothes and accessories. */
export interface Anatomy {
  id: SpeciesId;
  name: string;
  fit: Fit;
  bones: BoneSpec[];
  body: Prim[];
  /** The rigid parts of the body, built by each engine. */
  parts: BodyPart[];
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

export const SIDES = [['L', 1], ['R', -1]] as const;

/** The standard two-legged skeleton, sized by `b`. */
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

/** The legs as the walk and the seat read them, from the joints of the build. */
export const legsOf = (b: Build): Anatomy['legs'] => ({ thigh: b.hipY - b.kneeY, shin: b.kneeY - b.ankleY, ankle: b.ankleY, hipWidth: b.hipX });

/** Distance to an unrotated ellipsoid, for cutting openings in clothes. Negative inside. */
export function ball(x: number, y: number, z: number, c: V3, r: V3): number {
  const qx = (x - c[0]) / r[0], qy = (y - c[1]) / r[1], qz = (z - c[2]) / r[2];
  return (Math.sqrt(qx * qx + qy * qy + qz * qz) - 1) * Math.min(r[0], r[1], r[2]);
}

/** The body half of a guest's spec: what the anatomy says, before clothes and accessories. */
export function bodySpec(a: Anatomy): Omit<CharacterSpec, 'garments' | 'furMask'> {
  const spec: Omit<CharacterSpec, 'garments' | 'furMask'> = {
    name: a.name, bones: a.bones, body: a.body, furLength: a.furLength, eyes: a.eyes, lid: a.lid, legs: a.legs, seatRise: a.seatRise, tailBones: a.tailBones,
  };
  if (a.tailSeat !== undefined) spec.tailSeat = a.tailSeat;
  if (a.scales !== undefined) spec.scales = a.scales;
  return spec;
}
