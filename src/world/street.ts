// The street in front of the house as plain data, free of any engine: where the house front, the
// step, the garden and the gate are, the wall arithmetic, and the camera's shots of the street.
// Both builds read it (src/world/exterior.ts and src/main.ts, babylon/world/exterior.ts and
// babylon/player/arrival.ts).
import { FACADE, HALL, WALL } from './layout';

/** The room's inside face of the door wall, and the street face of the brick front laid against it. */
export const INNER = HALL.z1, BACK = INNER + WALL, FRONT = BACK + FACADE;
/** The house: its width either side of the door, and the heights of its ground, eaves and ridge. */
export const HALF = 5.3, GROUND = -0.34, EAVES = 6.6, RIDGE = 9.4, DEPTH = 4.3;
/** The garden's front wall, where the pavement starts. */
export const GATE_Z = 11.2;

/** Where the street's things stand, for the camera to frame. */
export const STREET = {
  /** The name plate's middle, on the wall left of the door. */
  plate: { x: -1.12, y: 1.45, z: FRONT },
  front: FRONT,
  ground: GROUND,
  /** The garden gate, out on the pavement. */
  gate: { x: 0, z: GATE_Z },
};

/** A camera position and the point it looks at, as plain numbers. */
export interface ShotData { from: { x: number; y: number; z: number }; at: { x: number; y: number; z: number } }

/**
 * A framing of the house front: `w` by `h` metres of it must fill the view, whatever the window's
 * shape; the camera stands that far back from the front (plus `extra`), at `from` across and up,
 * looking at `at`.
 */
export interface Framing { w: number; h: number; extra: number; from: { x: number; y: number }; at: { x: number; y: number; z: number } }

/** The door and the name plate beside it, with a margin round both (src/main.ts shotAtDoor). */
export const DOOR_SHOT: Framing = { w: 3.6, h: 2.3, extra: 0, from: { x: -0.3, y: 1.3 }, at: { x: -0.36, y: 1.18, z: FRONT } };
/** The name plate, the door and the guest beside it, all in (src/main.ts shotOfGuest). */
export const GUEST_SHOT: Framing = { w: 3.3, h: 2.2, extra: 0.3, from: { x: 0.0, y: 1.3 }, at: { x: 0.05, y: 1.15, z: FRONT + 0.2 } };
/** On arrival: out on the pavement by the gate, looking up at the house. */
export const ARRIVE: ShotData = { from: { x: 0.8, y: 1.75, z: GATE_Z + 4.2 }, at: { x: -0.1, y: 3.0, z: FRONT } };
/** How long the camera takes to come up the path from the gate on arrival, seconds. */
export const ARRIVE_SECONDS = 6.5;

/**
 * How far back from the house front a framing puts the camera: far enough that its `w` by `h`
 * fills a view of vertical field of view `fov` (radians) and width over height `aspect`.
 */
export function backFor(f: Pick<Framing, 'w' | 'h'>, fov: number, aspect: number): number {
  const half = Math.tan(fov / 2);
  return Math.max(f.h / 2 / half, f.w / 2 / (half * aspect));
}

/** Where a guest walking in stops: inside the door, on the hall's runner, clear of the door's swing. */
export const INSIDE_DOOR = { x: 0.3, z: INNER - 1.75 };

export interface Rect { x0: number; x1: number; y0: number; y1: number }

/** The parts of a wall left once `holes` are cut out of it: strips between the holes' edges, each split round the holes in it. */
export function wallPieces(wall: Rect, holes: Rect[]): Rect[] {
  const xs = [...new Set([wall.x0, wall.x1, ...holes.flatMap((h) => [h.x0, h.x1])])].filter((x) => x >= wall.x0 && x <= wall.x1).sort((a, b) => a - b);
  const out: Rect[] = [];
  for (let i = 0; i + 1 < xs.length; i++) {
    const x0 = xs[i], x1 = xs[i + 1], mid = (x0 + x1) / 2;
    const cuts = holes.filter((h) => h.x0 < mid && h.x1 > mid).sort((a, b) => a.y0 - b.y0);
    let y = wall.y0;
    for (const h of cuts) {
      if (h.y0 > y) out.push({ x0, x1, y0: y, y1: h.y0 });
      y = Math.max(y, h.y1);
    }
    if (y < wall.y1) out.push({ x0, x1, y0: y, y1: wall.y1 });
  }
  return out;
}
