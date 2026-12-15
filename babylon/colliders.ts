// The Babylon build: what walkers collide with, as Havok static bodies. Invisible: everything drawn
// comes from the game's own house (house.ts). The shapes:
// - The floors and the walls of the cinema and the hall, from their bounds (room.ts ROOM, layout HALL).
// - The furniture: the game's own collision boxes (room.boxes, hall.boxes), turned boxes turned.
//   The game's solid box over the whole stairwell and its two boxes over the flights are left out:
//   in the game the stairs are walked by a script; here the controller walks them.
// - The stairs as ramps: one slab per flight whose top runs through the middle of every tread, so
//   the character controller walks a 31 degree slope (under its default maxSlopeCosine of 60
//   degrees) and never meets a riser. The landing is flat, and the space under the flights solid.
// - The banisters (hall.ts stairs(), room.ts stairwell()) as convex hulls, sloped like the rail.
// - The hall's front wall has the front doorway in it. The street (buildStreetColliders()) carries on
//   through it: the threshold, the step, the garden, the house front and what stands in the garden,
//   and the door's leaf, which swings with the door as a Havok animated body.
import {
  Mesh, MeshBuilder, PhysicsAggregate, type PhysicsShape, PhysicsMotionType, PhysicsPrestepType, PhysicsShapeType, Quaternion, Vector3, VertexData, type Scene,
} from '@babylonjs/core';
import type { Box } from '../src/world/colliders';
import { DOOR, DOORWAY, HALL, STAIRS, UP, WALL, WELL } from '../src/world/layout';
import { ROOM } from '../src/world/layout';
import { BACK, DEPTH, EAVES, FRONT, GATE_Z, GROUND, HALF, INNER, wallPieces } from '../src/world/street';
import type { FrontDoor } from './world/fixtures';

/**
 * Havok collision filter groups (PhysicsShape filterMembershipMask / filterCollideMask), set on every
 * shape the Babylon build makes, so a query can ask for one group only:
 * - HOUSE: what walkers collide with (everything in this file);
 * - WALKER: the walker's capsule (player/zones.ts keeps it so as the capsule changes);
 * - the zones (player/zones.ts): triggers in groups of their own, one per kind, that collide with
 *   nothing and are found only by queries that ask for their group.
 * Walls and walkers collide with each other and with nothing else.
 */
export const FILTER = { HOUSE: 1 << 0, WALKER: 1 << 1, MIRROR: 1 << 2, PROP: 1 << 3, TV: 1 << 4, DOOR: 1 << 5, SEAT: 1 << 6 } as const;

/** Puts a collider of the house in the HOUSE group, colliding with the house and walkers. */
function house(shape: PhysicsShape | null | undefined): void {
  if (!shape) return;
  shape.filterMembershipMask = FILTER.HOUSE;
  shape.filterCollideMask = FILTER.HOUSE | FILTER.WALKER;
}

/** A solid box from corner to corner, for Havok: invisible, unpickable, never moving. */
function solidBox(scene: Scene, name: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): void {
  if (x1 - x0 <= 0 || y1 - y0 <= 0 || z1 - z0 <= 0) return;
  const m = MeshBuilder.CreateBox(name, { width: x1 - x0, height: y1 - y0, depth: z1 - z0 }, scene);
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  m.isVisible = false; m.isPickable = false;
  m.computeWorldMatrix(true);
  house(new PhysicsAggregate(m, PhysicsShapeType.BOX, { mass: 0, friction: 0.6 }, scene).shape);
}
/** The front doorway's hole through the front wall, across (x) and up (y). */
const DOORWAY_HOLE = { x0: -DOORWAY.w / 2, x1: DOORWAY.w / 2, y0: -1, y1: DOORWAY.h };

export function buildColliders(scene: Scene, roomBoxes: Box[], hallBoxes: Box[]): void {
  let n = 0;
  const solid = (w: number, h: number, d: number, x: number, y: number, z: number, yaw = 0): void => {
    if (w <= 0 || h <= 0 || d <= 0) return;
    const m = MeshBuilder.CreateBox(`solid${n++}`, { width: w, height: h, depth: d }, scene);
    m.position.set(x, y, z);
    m.rotationQuaternion = Quaternion.FromEulerAngles(0, yaw, 0);
    m.isVisible = false; m.isPickable = false;
    m.computeWorldMatrix(true);
    house(new PhysicsAggregate(m, PhysicsShapeType.BOX, { mass: 0, friction: 0.6 }, scene).shape);
  };

  // Floors: the hall's, and the cinema's round the stairwell.
  solid(HALL.x1 - HALL.x0, 0.1, HALL.z1 - HALL.z0, (HALL.x0 + HALL.x1) / 2, -0.05, (HALL.z0 + HALL.z1) / 2);
  const W = ROOM.halfWidth, D = ROOM.halfDepth;
  solid(2 * W, 0.1, WELL.z0 + D, 0, UP - 0.05, (WELL.z0 - D) / 2);
  solid(WELL.x0 + W, 0.1, D - WELL.z0, (WELL.x0 - W) / 2, UP - 0.05, (WELL.z0 + D) / 2);
  // Walls: the hall's up to the cinema's floor, the cinema's above it. The hall's front wall stands
  // round the front doorway (the street's colliders carry on through it).
  for (const [x0, x1, z0, z1, y0, y1] of [[HALL.x0, HALL.x1, HALL.z0, HALL.z1, 0, UP], [-W, W, -D, D, UP, UP + ROOM.height]]) {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, h = y1 - y0, cy = (y0 + y1) / 2;
    solid(x1 - x0 + 2 * WALL, h, WALL, cx, cy, z0 - WALL / 2);
    if (z1 === INNER && y0 === 0) {
      for (const p of wallPieces({ x0: x0 - WALL, x1: x1 + WALL, y0, y1 }, [DOORWAY_HOLE])) solidBox(scene, `solid${n++}`, p.x0, p.x1, p.y0, p.y1, z1, z1 + WALL);
    } else solid(x1 - x0 + 2 * WALL, h, WALL, cx, cy, z1 + WALL / 2);
    solid(WALL, h, z1 - z0, x0 - WALL / 2, cy, cz);
    solid(WALL, h, z1 - z0, x1 + WALL / 2, cy, cz);
  }

  // The game's furniture boxes, standing on their floor.
  const furniture = (b: Box, floor: number): void => {
    if (b.turn) solid(b.turn.hw * 2, b.height, b.turn.hd * 2, b.turn.x, floor + b.height / 2, b.turn.z, Math.atan2(b.turn.s, b.turn.c));
    else solid(b.maxX - b.minX, b.height, b.maxZ - b.minZ, (b.minX + b.maxX) / 2, floor + b.height / 2, (b.minZ + b.maxZ) / 2);
  };
  const overWell = (b: Box): boolean => b.minX >= WELL.x0 - 0.01 && b.maxX <= WELL.x1 + 0.01 && b.minZ >= WELL.z0 - 0.01 && b.maxZ <= WELL.z1 + 0.01;
  for (const b of roomBoxes) if (!overWell(b)) furniture(b, UP);
  for (const b of hallBoxes) if (b.height < UP - 0.01) furniture(b, 0);

  // The stairs.
  const { first, landing, second, steps } = STAIRS;
  const rise = UP / 2 / steps;
  const goingA = (first.z1 - first.z0) / steps, goingB = (second.x0 - second.x1) / steps;
  const midX = (first.x0 + first.x1) / 2, midZ = (second.z0 + second.z1) / 2;
  /** A slab whose top face runs from a to b (two points on the flight's middle line), `width` across. */
  const ramp = (a: Vector3, b: Vector3, width: number): void => {
    const thick = 0.2, run = b.subtract(a), flat = Math.hypot(run.x, run.z), length = run.length();
    const m = MeshBuilder.CreateBox(`ramp${n++}`, { width, height: thick, depth: length }, scene);
    m.rotation.set(-Math.atan2(run.y, flat), Math.atan2(run.x, run.z), 0);
    m.computeWorldMatrix(true);
    const normal = Vector3.TransformNormal(new Vector3(0, 1, 0), m.getWorldMatrix()).normalize();
    m.position.copyFrom(Vector3.Center(a, b).subtract(normal.scale(thick / 2)));
    m.isVisible = false; m.isPickable = false;
    m.computeWorldMatrix(true);
    house(new PhysicsAggregate(m, PhysicsShapeType.BOX, { mass: 0, friction: 0.6 }, scene).shape);
  };
  // Under each tread, solid to one riser below it: closes the space under the flight, below the ramp.
  for (let i = 0; i < steps; i++) {
    const top = (i + 1) * rise;
    solid(first.x1 - first.x0, top - rise, goingA, midX, (top - rise) / 2, first.z0 + i * goingA + goingA / 2);
    const topB = landing.y + (i + 1) * rise, xb = second.x0 - (i + 1) * goingB;
    solid(goingB, topB - rise, second.z1 - second.z0, xb + goingB / 2, (topB - rise) / 2, midZ);
  }
  // First flight: from the hall floor half a going before the bottom step, through every tread's middle, to the landing's height.
  ramp(new Vector3(midX, 0, first.z0 - goingA / 2), new Vector3(midX, landing.y, first.z0 + (steps - 0.5) * goingA), first.x1 - first.x0);
  // Second flight: from the landing to the last tread's middle, level with the cinema floor.
  ramp(new Vector3(second.x0 + goingB / 2, landing.y, midZ), new Vector3(second.x0 - (steps - 0.5) * goingB, UP, midZ), second.z1 - second.z0);
  // The landing, carried back over the first flight's last half tread; the cinema floor over the second's.
  const landZ0 = first.z0 + (steps - 0.5) * goingA;
  solid(landing.x1 - landing.x0, landing.y, landing.z1 - landZ0, (landing.x0 + landing.x1) / 2, landing.y / 2, (landZ0 + landing.z1) / 2);
  const topX1 = second.x0 - (steps - 0.5) * goingB;
  solid(topX1 - second.x1, 0.1, second.z1 - second.z0, (second.x1 + topX1) / 2, UP - 0.05, midZ);

  // Banisters: a prism from the floor line to the top of the newel posts (0.92 m rail, posts 0.1 above), 0.09 thick.
  const banister = (x0: number, z0: number, x1: number, z1: number, y0: number, y1 = y0): void => {
    const flat = Math.hypot(x1 - x0, z1 - z0), dx = (x1 - x0) / flat, dz = (z1 - z0) / flat;
    const sx = -dz * 0.045, sz = dx * 0.045, h = 1.02;
    const corners: number[] = [];
    for (const [x, y, z] of [[x0, y0, z0], [x1, y1, z1]]) for (const up of [0, h]) for (const side of [-1, 1]) corners.push(x + sx * side, y + up, z + sz * side);
    const hull = new Mesh(`rail${n++}`, scene);
    const data = new VertexData();
    data.positions = corners;
    data.indices = [0, 1, 2, 1, 3, 2, 4, 6, 5, 5, 6, 7, 0, 4, 1, 1, 4, 5, 2, 3, 6, 3, 7, 6, 0, 2, 4, 2, 6, 4, 1, 5, 3, 3, 5, 7];
    data.applyToMesh(hull);
    hull.isVisible = false; hull.isPickable = false;
    house(new PhysicsAggregate(hull, PhysicsShapeType.CONVEX_HULL, { mass: 0 }, scene).shape);
  };
  banister(first.x0 + 0.04, first.z0 + 0.1, first.x0 + 0.04, first.z1, rise, landing.y);
  banister(second.x0, second.z0 + 0.04, second.x1 + 0.1, second.z0 + 0.04, landing.y, UP);
  banister(WELL.x1 - 0.06, WELL.z0, WELL.x0, WELL.z0, UP);
  banister(WELL.x0, WELL.z0, WELL.x0, WELL.z0 + 0.8, UP);
}

/**
 * The street's colliders (world/exterior.ts), and the front door's leaf. Boxes as the street is
 * built: the threshold and the step, the ground of the garden and the pavement, the house front
 * round the doorway with its doorcase, hood and lantern, the house's sides, the garden wall and its
 * gate piers, the hedges, the garden trees' trunks and the gas lamp's post.
 *
 * The leaf is a box on the door's hinge, a Havok animated body: before every physics step it is
 * given the hinge's place (PhysicsPrestepType.ACTION, Babylon's way for a body driven by its node),
 * so it swings with the door and a shut door is shut. Call once the house is built (it is parented
 * to the hinge after the house has listed its meshes).
 */
export function buildStreetColliders(scene: Scene, door: FrontDoor): void {
  let n = 0;
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): void => solidBox(scene, `street${n++}`, x0, x1, y0, y1, z0, z1);
  const dw = DOORWAY.w / 2;
  // Underfoot: the threshold through the wall, the landing, the step down, the garden and the pavement.
  box(-dw, dw, GROUND, 0, INNER, FRONT);
  box(-1.45, 1.45, GROUND, 0, FRONT, FRONT + 0.95);
  box(-1.2, 1.2, GROUND, -0.17, FRONT + 0.95, FRONT + 1.3);
  box(-18, 18, GROUND - 0.1, GROUND, FRONT, GATE_Z + 2.2);
  // The doorway's lining, a board each side through the wall: the leaf's width is left clear between them.
  for (const side of [-1, 1]) box(side > 0 ? DOOR.w / 2 : -dw, side > 0 ? dw : -DOOR.w / 2, 0, DOORWAY.h, INNER, FRONT);
  // The house front round the doorway, the pilasters either side of it, the hood over the step and the lantern.
  for (const p of wallPieces({ x0: -HALF, x1: HALF, y0: GROUND, y1: EAVES }, [{ ...DOORWAY_HOLE, y0: GROUND - 1 }])) box(p.x0, p.x1, p.y0, p.y1, BACK, FRONT);
  for (const side of [-1, 1]) box(side > 0 ? dw : -dw - 0.2, side > 0 ? dw + 0.2 : -dw, 0, 2.3, FRONT, FRONT + 0.05);
  box(-1.02, 1.02, 2.47, 2.63, FRONT, FRONT + 0.48);
  box(1.12 - 0.085, 1.12 + 0.085, 1.81, 2.14, FRONT, FRONT + 0.285);
  // The house's sides, back to the garden behind.
  for (const side of [-1, 1]) box(side > 0 ? HALF - 0.3 : -HALF, side > 0 ? HALF : -HALF + 0.3, GROUND, EAVES, -DEPTH, BACK);
  // The garden wall with its railings, either side of the gate, and the gate's piers.
  for (const side of [-1, 1]) {
    box(Math.min(side * 0.75, side * 18), Math.max(side * 0.75, side * 18), GROUND, 1.15, GATE_Z - 0.03, GATE_Z + 0.33);
    box(side * 0.95 - 0.24, side * 0.95 + 0.24, GROUND, 1.63, GATE_Z - 0.09, GATE_Z + 0.39);
  }
  // The hedges down the garden's sides, the garden trees' trunks (trunk radius 0.2 at its foot, scaled
  // by height / 8: world/exterior.ts tree()), and the gas lamp's post on the pavement.
  for (const side of [-1, 1]) box(side * 10.8 - 0.5, side * 10.8 + 0.5, GROUND, 1.3, FRONT, GATE_Z);
  for (const [x, z, h] of [[-6.2, 8.4, 6.5], [6.6, 7.6, 5.5]]) {
    const r = (0.2 * h) / 8;
    box(x - r, x + r, GROUND, GROUND + h * 0.7, z - r, z + r);
  }
  box(2.4 - 0.12, 2.4 + 0.12, GROUND, GROUND + 3.36, GATE_Z + 1.4 - 0.12, GATE_Z + 1.4 + 0.12);

  // The door's leaf: its slab, laid out from the hinge as world/fixtures.ts frontDoor() lays it
  // (toward -x, 0.045 m thick, behind the hinge's face).
  const T = 0.045;
  const leaf = MeshBuilder.CreateBox('doorLeaf', { width: DOOR.w - 0.004, height: DOOR.h - 0.004, depth: T }, scene);
  leaf.parent = door.hinge;
  leaf.position.set(-DOOR.w / 2, DOOR.h / 2, -T / 2);
  leaf.isVisible = false; leaf.isPickable = false;
  door.hinge.computeWorldMatrix(true);
  leaf.computeWorldMatrix(true);
  const leafAggregate = new PhysicsAggregate(leaf, PhysicsShapeType.BOX, { mass: 0, friction: 0.6 }, scene);
  house(leafAggregate.shape);
  const body = leafAggregate.body;
  body.setMotionType(PhysicsMotionType.ANIMATED);
  body.setPrestepType(PhysicsPrestepType.ACTION);
  body.disablePreStep = false;
  // The prestep reads the leaf's world place: brought up to date with the hinge before every step.
  scene.onBeforePhysicsObservable.add(() => { door.hinge.computeWorldMatrix(true); leaf.computeWorldMatrix(true); });
}
