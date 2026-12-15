// Phase 0 spike: what walkers collide with, as Havok static bodies. Invisible: everything drawn
// comes from the game's own house (house.ts). The shapes:
// - The floors and the walls of the cinema and the hall, from their bounds (room.ts ROOM, layout HALL).
// - The furniture: the game's own collision boxes (room.boxes, hall.boxes), turned boxes turned.
//   The game's solid box over the whole stairwell and its two boxes over the flights are left out:
//   in the game the stairs are walked by a script; here the controller walks them.
// - The stairs as ramps: one slab per flight whose top runs through the middle of every tread, so
//   the character controller walks a 31 degree slope (under its default maxSlopeCosine of 60
//   degrees) and never meets a riser. The landing is flat, and the space under the flights solid.
// - The banisters (hall.ts stairs(), room.ts stairwell()) as convex hulls, sloped like the rail.
import { Mesh, MeshBuilder, PhysicsAggregate, PhysicsShapeType, Quaternion, Vector3, VertexData, type Scene } from '@babylonjs/core';
import type { Box } from '../src/world/colliders';
import { HALL, STAIRS, UP, WALL, WELL } from '../src/world/layout';
import { ROOM } from '../src/world/layout';

export function buildColliders(scene: Scene, roomBoxes: Box[], hallBoxes: Box[]): void {
  let n = 0;
  const solid = (w: number, h: number, d: number, x: number, y: number, z: number, yaw = 0): void => {
    if (w <= 0 || h <= 0 || d <= 0) return;
    const m = MeshBuilder.CreateBox(`solid${n++}`, { width: w, height: h, depth: d }, scene);
    m.position.set(x, y, z);
    m.rotationQuaternion = Quaternion.FromEulerAngles(0, yaw, 0);
    m.isVisible = false; m.isPickable = false;
    m.computeWorldMatrix(true);
    new PhysicsAggregate(m, PhysicsShapeType.BOX, { mass: 0, friction: 0.6 }, scene);
  };

  // Floors: the hall's, and the cinema's round the stairwell.
  solid(HALL.x1 - HALL.x0, 0.1, HALL.z1 - HALL.z0, (HALL.x0 + HALL.x1) / 2, -0.05, (HALL.z0 + HALL.z1) / 2);
  const W = ROOM.halfWidth, D = ROOM.halfDepth;
  solid(2 * W, 0.1, WELL.z0 + D, 0, UP - 0.05, (WELL.z0 - D) / 2);
  solid(WELL.x0 + W, 0.1, D - WELL.z0, (WELL.x0 - W) / 2, UP - 0.05, (WELL.z0 + D) / 2);
  // Walls: the hall's up to the cinema's floor, the cinema's above it.
  for (const [x0, x1, z0, z1, y0, y1] of [[HALL.x0, HALL.x1, HALL.z0, HALL.z1, 0, UP], [-W, W, -D, D, UP, UP + ROOM.height]]) {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, h = y1 - y0, cy = (y0 + y1) / 2;
    solid(x1 - x0 + 2 * WALL, h, WALL, cx, cy, z0 - WALL / 2);
    solid(x1 - x0 + 2 * WALL, h, WALL, cx, cy, z1 + WALL / 2);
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
    new PhysicsAggregate(m, PhysicsShapeType.BOX, { mass: 0, friction: 0.6 }, scene);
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
    new PhysicsAggregate(hull, PhysicsShapeType.CONVEX_HULL, { mass: 0 }, scene);
  };
  banister(first.x0 + 0.04, first.z0 + 0.1, first.x0 + 0.04, first.z1, rise, landing.y);
  banister(second.x0, second.z0 + 0.04, second.x1 + 0.1, second.z0 + 0.04, landing.y, UP);
  banister(WELL.x1 - 0.06, WELL.z0, WELL.x0, WELL.z0, UP);
  banister(WELL.x0, WELL.z0, WELL.x0, WELL.z0 + 0.8, UP);
}
