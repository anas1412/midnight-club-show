/**
 * Collision boxes on the floor plan, with a height. `min`/`max` bound the box square to the room;
 * a box turned at an angle also carries its own footprint in `turn`, and that is what stops you,
 * so the corners of its bounds are not solid.
 */
export interface Box {
  minX: number; maxX: number;
  minZ: number; maxZ: number;
  /** Top of the box above the floor. */
  height: number;
  /** For a box turned off square: its centre, half sizes, and the cosine and sine of its turn. */
  turn?: Turn;
}
export interface Turn { x: number; z: number; hw: number; hd: number; c: number; s: number }

/** A point in a turned box's own space, where it is square: `out.x` across, `out.z` along. */
function local(t: Turn, x: number, z: number, out: { x: number; z: number }): void {
  const dx = x - t.x, dz = z - t.z;
  out.x = dx * t.c - dz * t.s; out.z = dx * t.s + dz * t.c;
}
const inBox = { x: 0, z: 0 }, dirIn = { x: 0, z: 0 };

/**
 * The walls of one floor: a room `halfWidth` by `halfDepth` either side of its middle (`x`, `z`,
 * the origin unless given), `height` high from its floor at `floor` (0 unless given). Boxes on a
 * floor have their heights from that floor.
 */
export interface Bounds { halfWidth: number; halfDepth: number; height: number; x?: number; z?: number; floor?: number }

/** A box given by centre and size, turned by `yaw` (as a prop is: its +x goes to (cos, -sin)). */
export function boxAt(x: number, z: number, w: number, d: number, height: number, yaw = 0): Box {
  const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw));
  const hw = (w * c + d * s) / 2, hd = (w * s + d * c) / 2;
  const box: Box = { minX: x - hw, maxX: x + hw, minZ: z - hd, maxZ: z + hd, height };
  // Square to the room, or a quarter turn from it: the bounds are the box.
  if (Math.min(c, s) > 1e-3) box.turn = { x, z, hw: w / 2, hd: d / 2, c: Math.cos(yaw), s: Math.sin(yaw) };
  return box;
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
    const t = b.turn;
    if (t) {
      // Out along the nearest side, in the box's own square space, and back.
      local(t, p.x, p.z, inBox);
      const ax = t.hw + r, az = t.hd + r;
      if (Math.abs(inBox.x) >= ax || Math.abs(inBox.z) >= az) continue;
      if (ax - Math.abs(inBox.x) < az - Math.abs(inBox.z)) inBox.x = Math.sign(inBox.x || 1) * ax;
      else inBox.z = Math.sign(inBox.z || 1) * az;
      p.x = t.x + inBox.x * t.c + inBox.z * t.s;
      p.z = t.z - inBox.x * t.s + inBox.z * t.c;
      continue;
    }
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
    if (b.turn) {
      const t = b.turn;
      local(t, origin.x, origin.z, inBox);
      dirIn.x = dir.x * t.c - dir.z * t.s; dirIn.z = dir.x * t.s + dir.z * t.c;
      slab(inBox.x, dirIn.x, -t.hw - margin, t.hw + margin);
      if (hit) slab(inBox.z, dirIn.z, -t.hd - margin, t.hd + margin);
    } else {
      slab(origin.x, dir.x, b.minX - margin, b.maxX + margin);
      if (hit) slab(origin.z, dir.z, b.minZ - margin, b.maxZ + margin);
    }
    if (hit) slab(origin.y, dir.y, floor - 1, floor + b.height + margin);
    if (hit && tMin > 0) reach = Math.min(reach, tMin);
  }
  return Math.max(0, reach);
}
