/** Axis-aligned collision boxes on the floor plan, with a height. */
export interface Box {
  minX: number; maxX: number;
  minZ: number; maxZ: number;
  /** Top of the box above the floor. */
  height: number;
}

/**
 * The walls of one floor: a room `halfWidth` by `halfDepth` either side of its middle (`x`, `z`,
 * the origin unless given), `height` high from its floor at `floor` (0 unless given). Boxes on a
 * floor have their heights from that floor.
 */
export interface Bounds { halfWidth: number; halfDepth: number; height: number; x?: number; z?: number; floor?: number }

/** A box given by centre and size, rotated by `yaw` and grown to stay axis-aligned. */
export function boxAt(x: number, z: number, w: number, d: number, height: number, yaw = 0): Box {
  const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
  const hw = (w * c + d * s) / 2, hd = (w * s + d * c) / 2;
  return { minX: x - hw, maxX: x + hw, minZ: z - hd, maxZ: z + hd, height };
}

/** Pairs of boxes that stand inside one another, by index. A sound layout has none. */
export function overlaps(boxes: readonly Box[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    if (a.minX < b.maxX && b.minX < a.maxX && a.minZ < b.maxZ && b.minZ < a.maxZ) out.push([i, j]);
  }
  return out;
}

/** Moves a circle out of other circles (other guests), each `{x, z, r}`. */
export function pushApart(p: { x: number; z: number }, r: number, others: readonly { x: number; z: number; r: number }[]): void {
  for (const o of others) {
    const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz), min = r + o.r;
    if (d >= min) continue;
    if (d < 1e-5) { p.x = o.x + min; continue; }
    p.x = o.x + (dx / d) * min; p.z = o.z + (dz / d) * min;
  }
}

/** How far the panelling, dado rail and skirting stand out from a wall's face: walkers keep clear of them. */
export const PANELLING = 0.06;

/** Moves a circle of radius `r` out of every box and back inside the room, clear of the panelling. */
export function pushOut(p: { x: number; z: number }, r: number, boxes: readonly Box[], bounds: Bounds): void {
  const cx = bounds.x ?? 0, cz = bounds.z ?? 0, w = r + PANELLING;
  p.x = Math.max(cx - bounds.halfWidth + w, Math.min(cx + bounds.halfWidth - w, p.x));
  p.z = Math.max(cz - bounds.halfDepth + w, Math.min(cz + bounds.halfDepth - w, p.z));
  for (const b of boxes) {
    if (p.x <= b.minX - r || p.x >= b.maxX + r || p.z <= b.minZ - r || p.z >= b.maxZ + r) continue;
    const left = p.x - (b.minX - r), right = b.maxX + r - p.x;
    const near = p.z - (b.minZ - r), far = b.maxZ + r - p.z;
    const m = Math.min(left, right, near, far);
    if (m === left) p.x = b.minX - r;
    else if (m === right) p.x = b.maxX + r;
    else if (m === near) p.z = b.minZ - r;
    else p.z = b.maxZ + r;
  }
}

/**
 * How far a camera arm can reach from `origin` along `dir` (unit length)
 * before it hits a box, a wall, the floor or the ceiling. `margin` keeps the
 * camera that far off the surface.
 */
export function castArm(
  origin: { x: number; y: number; z: number },
  dir: { x: number; y: number; z: number },
  maxDist: number,
  boxes: readonly Box[],
  bounds: Bounds,
  margin = 0.2,
): number {
  let reach = maxDist;
  const limit = (o: number, d: number, lo: number, hi: number): void => {
    if (d > 1e-6) reach = Math.min(reach, (hi - o) / d);
    else if (d < -1e-6) reach = Math.min(reach, (lo - o) / d);
  };
  const cx = bounds.x ?? 0, cz = bounds.z ?? 0, floor = bounds.floor ?? 0;
  limit(origin.x, dir.x, cx - bounds.halfWidth + margin, cx + bounds.halfWidth - margin);
  limit(origin.z, dir.z, cz - bounds.halfDepth + margin, cz + bounds.halfDepth - margin);
  limit(origin.y, dir.y, floor + margin, floor + bounds.height - margin);

  for (const b of boxes) {
    let tMin = 0, tMax = reach, hit = true;
    const slab = (o: number, d: number, lo: number, hi: number): void => {
      if (Math.abs(d) < 1e-6) { if (o < lo || o > hi) hit = false; return; }
      let t1 = (lo - o) / d, t2 = (hi - o) / d;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tMin = Math.max(tMin, t1); tMax = Math.min(tMax, t2);
      if (tMin > tMax) hit = false;
    };
    slab(origin.x, dir.x, b.minX - margin, b.maxX + margin);
    if (hit) slab(origin.z, dir.z, b.minZ - margin, b.maxZ + margin);
    if (hit) slab(origin.y, dir.y, floor - 1, floor + b.height + margin);
    if (hit && tMin > 0) reach = Math.min(reach, tMin);
  }
  return Math.max(0, reach);
}
