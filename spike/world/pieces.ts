// src/world/exterior.ts wallPieces(), which cannot be imported here: that module builds the street
// with three.js at load. Plain arithmetic, copied as it is (not a three helper).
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
