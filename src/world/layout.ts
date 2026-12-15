/** Where every piece of furniture stands. Metres; yaw 0 faces +Z, the screen wall is at -Z. */
export interface Placement { prop: string; x: number; z: number; yaw: number }

const toward = (x: number, z: number, tx: number, tz: number): number => Math.atan2(tx - x, tz - z);

// Aisles: a metre down the middle between the futons, and at least 0.7 m between a futon and the chair beside it.
export const LAYOUT: Placement[] = [
  { prop: 'futon', x: -1.6, z: 1.25, yaw: Math.PI },
  { prop: 'futon', x: 1.6, z: 1.25, yaw: Math.PI },
  { prop: 'wingback', x: -3.35, z: -0.75, yaw: toward(-3.35, -0.75, 0, -4) },
  { prop: 'armchair', x: 3.3, z: -0.75, yaw: toward(3.3, -0.75, 0, -4) },
  { prop: 'tv', x: 3.45, z: -3.3, yaw: toward(3.45, -3.3, 0.5, 0.5) },
  { prop: 'lampA', x: -3.9, z: -3.2, yaw: 0 },
  { prop: 'lampB', x: 3.85, z: 1.6, yaw: 0 },
  { prop: 'gramophone', x: -3.85, z: 3.3, yaw: toward(-3.85, 3.3, 0, 0) },
  { prop: 'bookshelf', x: 4.3, z: -1.6, yaw: -Math.PI / 2 },
];

/** How high the cinema's floor is, on the first floor of the house. Metres above the hall's floor. */
export const UP = 3.4;

/**
 * The stairwell in the cinema's floor, in the back corner on the right as you face the screen: the
 * top of the stairs from the hall comes up through it. Railed round, open where the stairs arrive.
 */
export const WELL = { x0: 0.9, x1: 4.5, z0: 2.2, z1: 4.0 };

/** Things fixed to the walls that stick into the room: solid to walkers and to the camera. w runs along X, d along Z. */
export const FIXTURES = [
  // The window on the left wall, with its sill and curtains.
  { x: -4.36, z: -1.3, w: 0.28, d: 2.1, h: 2.9 },
  // The rail round the stairwell: solid to walkers; the stairs themselves arrive through its open end.
  { x: (WELL.x0 + WELL.x1) / 2, z: (WELL.z0 + WELL.z1) / 2, w: WELL.x1 - WELL.x0, d: WELL.z1 - WELL.z0, h: 1.0 },
];

/**
 * Where each guest of the cast stops after coming up the stairs, facing the screen: behind the
 * futons, on the side away from the stairwell.
 */
export const STANDING = [
  { x: 0, z: 2.7 }, { x: -1, z: 2.7 }, { x: -2, z: 2.7 }, { x: -3, z: 2.7 }, { x: 0.3, z: 1.95 },
  { x: -0.4, z: 3.45 }, { x: -1.4, z: 3.45 }, { x: -2.4, z: 3.45 }, { x: -3.4, z: 1.95 },
].map((p) => ({ ...p, yaw: Math.PI }));

/** Where the player walks in. */
export const SPAWN = { x: 0, z: 2.7, yaw: Math.PI };

/**
 * The entrance hall, on the ground floor behind the front door: its floor plan, from the front
 * wall (with the door, on x = 0) back into the house. The cinema is over it.
 */
/** The cinema, upstairs: its walls' inner faces and ceiling, on its floor at UP. */
export const ROOM = { halfWidth: 4.5, halfDepth: 4, height: 3.1, floor: UP };

export const HALL = { x0: -2.6, x1: 4.5, z0: -1.6, z1: 4.0, height: 3.1 };

/**
 * The stairs up from the hall: a flight along the right wall toward the front, a landing in the
 * corner, and a flight back along the front wall that comes up through the stairwell. Each point
 * is on the stairs' middle line, with its height.
 */
export const STAIRS = {
  /** Where the bottom step is, and where a guest stands to go up. */
  foot: { x: 4.0, z: -0.25 },
  /** The first flight: from its bottom step at z0 up to the landing at z1. */
  first: { x0: 3.5, x1: 4.5, z0: 0.2, z1: 3.0 },
  /** The landing, halfway up. */
  landing: { x0: 3.5, x1: 4.5, z0: 3.0, z1: 4.0, y: UP / 2 },
  /** The second flight: from the landing at x0 = 3.5 down x to its top step at x1. */
  second: { x0: 3.5, x1: 0.9, z0: 3.0, z1: 4.0 },
  /** Ten steps in each flight. */
  steps: 10,
};

/** The way up the stairs, from the hall floor at the foot to the cinema floor at the top: points with heights. */
export const STAIR_PATH = [
  { x: STAIRS.foot.x, z: STAIRS.foot.z, y: 0 },
  { x: 4.0, z: STAIRS.first.z0, y: 0 },
  { x: 4.0, z: STAIRS.first.z1, y: UP / 2 },
  { x: 4.0, z: 3.5, y: UP / 2 },
  { x: STAIRS.second.x0, z: 3.5, y: UP / 2 },
  { x: STAIRS.second.x1, z: 3.5, y: UP },
  { x: 0.45, z: 3.2, y: UP },
];

/** The dressing mirror in the hall, on its left wall, and where a guest stands to use it, facing it. */
export const MIRROR = { x: HALL.x0, z: 1.6, yaw: Math.PI / 2, stand: { x: HALL.x0 + 1.05, z: 1.6, yaw: -Math.PI / 2 }, reach: 1.1 };

/** How thick the room's walls are, and the brick front of the house laid against the outside of the door wall. Metres. */
export const WALL = 0.14, FACADE = 0.16;

/** The front door's leaf. */
export const DOOR = { w: 0.98, h: 2.1 };

/**
 * The doorway through the door wall, on x = 0: the leaf's size and a lining board all round,
 * through the wall and the brick front both.
 */
export const DOORWAY = { w: DOOR.w + 0.05, h: DOOR.h + 0.025, depth: WALL + FACADE };

/** Where a guest waits on the step outside, beside the door and clear of it. */
export const PORCH = { x: 0.95, z: 4.85 };
