/** Walking in and out through the front door and up and down the stairs: the way taken, and where along it a walker is. */
export interface Point { x: number; z: number; /** Height of the floor or step there; 0 unless given. */ y?: number }

/** Total length of a path of straight legs. */
export function pathLength(path: readonly Point[]): number {
  let n = 0;
  for (let i = 1; i < path.length; i++) n += Math.hypot(path[i].x - path[i - 1].x, path[i].z - path[i - 1].z);
  return n;
}

/**
 * Where a walker is after covering `distance` metres of `path`, the way the leg they are on
 * runs (yaw 0 faces +Z), and whether they have reached its end.
 */
export function along(path: readonly Point[], distance: number): { x: number; y: number; z: number; yaw: number; done: boolean } {
  let left = Math.max(0, distance);
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i], leg = Math.hypot(b.x - a.x, b.z - a.z);
    const yaw = Math.atan2(b.x - a.x, b.z - a.z);
    if (left <= leg || i === path.length - 1) {
      const t = leg > 0 ? Math.min(1, left / leg) : 1;
      const ya = a.y ?? 0, yb = b.y ?? 0;
      return { x: a.x + (b.x - a.x) * t, y: ya + (yb - ya) * t, z: a.z + (b.z - a.z) * t, yaw, done: i === path.length - 1 && left >= leg };
    }
    left -= leg;
  }
  const end = path[path.length - 1];
  return { x: end.x, y: end.y ?? 0, z: end.z, yaw: 0, done: true };
}

/**
 * The way through the door at `inner` (the room's face of the door wall): straight through the
 * middle of the doorway, square to the wall, from a little way out on the step to far enough in
 * to be past the open leaf before turning off toward `to`.
 */
export function wayIn(from: Point, to: Point, inner: number): Point[] {
  return [from, { x: 0, z: inner + 0.9 }, { x: 0, z: inner - 0.85 }, to];
}

export function wayOut(from: Point, to: Point, inner: number): Point[] {
  return [from, { x: 0, z: inner - 0.6 }, { x: 0, z: inner + 0.9 }, to];
}

/** Whether someone at (x, z) is at the door, inside or out, close enough that it should open for them. */
export function atDoor(x: number, z: number, inner: number): boolean {
  return Math.abs(x) < 0.85 && z > inner - 0.9 && z < inner + 1.2;
}
