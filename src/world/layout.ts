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
  { prop: 'gramophone', x: 3.8, z: 3.3, yaw: toward(3.8, 3.3, 0, 0) },
  { prop: 'bookshelf', x: 4.3, z: -1.6, yaw: -Math.PI / 2 },
  { prop: 'phone', x: -3.9, z: 3.35, yaw: 0 },
];

/** Things fixed to the walls that stick into the room: solid to walkers and to the camera. w runs along X, d along Z. */
export const FIXTURES = [
  // The window on the left wall, with its sill and curtains.
  { x: -4.36, z: -1.3, w: 0.28, d: 2.1, h: 2.9 },
  // The dressing mirror's plinth, beside the door.
  { x: -1.6, z: 3.9, w: 1.0, d: 0.2, h: 2.3 },
];

/** The dressing mirror on the door wall, left of the door as you walk in, and where a guest stands to use it. */
export const MIRROR = { x: -1.6, z: 4, standZ: 2.95, reach: 1.25 };

/**
 * Where each guest of the cast stops after walking in: two rows inside the door, facing the screen.
 * The second row keeps clear of the front door's leaf where it stands open, on the mirror's side.
 */
export const STANDING = [
  { x: 0, z: 2.7 }, { x: -1.2, z: 2.7 }, { x: 1.2, z: 2.7 }, { x: -2.4, z: 2.7 }, { x: 2.4, z: 2.7 },
  { x: -0.6, z: 3.4 }, { x: 0.6, z: 3.4 }, { x: -1.8, z: 3.4 }, { x: 1.8, z: 3.4 },
].map((p) => ({ ...p, yaw: Math.PI }));

/** Where the player walks in. */
export const SPAWN = { x: 0, z: 2.7, yaw: Math.PI };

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
