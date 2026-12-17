// Lightmap coordinates (the second UV set, uv2): every face of a set of meshes given its own place
// in one texture, the atlas, at a fixed number of texels per metre, no two places overlapping.
//
// The house is built of boxes, turned profiles, rods and panes, so the unwrap is a box projection:
// - Each triangle faces mostly along one of the six axis directions (its dominant normal axis).
// - A chart is a set of triangles facing the same way and joined by their edges, grown one triangle
//   at a time and laid flat on that axis's plane, in metres. A triangle whose flat shape would cover
//   a texel already covered in the chart starts a chart of its own: a chart never folds onto itself.
// - The charts are packed in rows (tallest first) into the atlas, each with a margin of PAD texels,
//   which the baker fills by spreading each chart's edge outwards (lightmap.ts), so a bilinear sample
//   at a chart's edge never reads the next one.
// - Vertices shared by triangles of different charts are split: each mesh's vertex data is rewritten,
//   every attribute kept.
// Deterministic: the same meshes give the same layout, at build time and at bake time.
import { Mesh, Vector3, VertexBuffer } from '@babylonjs/core';

/** Empty texels round each chart: two between neighbours, enough for a bilinear sample at either's edge. */
export const PAD = 1;

export interface Atlas {
  width: number;
  height: number;
  /** Texels per metre, after any shrinking to fit `maxSize`. */
  density: number;
  /** A fingerprint of the layout: a baked file made for another layout is refused (lightmap.ts). */
  key: string;
}

interface Chart {
  mesh: number;
  axis: number;
  tris: number[];
  /** Per triangle corner: the corner's place on the chart's plane, metres. */
  flat: Map<number, [number, number]>;
  min: [number, number];
  max: [number, number];
  /** Where the chart's texel (0, 0) is in the atlas. */
  at: [number, number];
}

/** The plane axes for each dominant direction: +X -X +Y -Y +Z -Z. */
const PLANES: [number, number][] = [[2, 1], [2, 1], [0, 2], [0, 2], [0, 1], [0, 1]];

function dominant(n: Vector3): number {
  const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
  if (ay >= ax && ay >= az) return n.y >= 0 ? 2 : 3;
  if (ax >= az) return n.x >= 0 ? 0 : 1;
  return n.z >= 0 ? 4 : 5;
}

/** The texel centres a flat triangle covers strictly inside, at `density` texels per metre. */
function texelsOf(a: [number, number], b: [number, number], c: [number, number], density: number): number[] {
  const p = [a, b, c].map(([u, v]) => [u * density, v * density]);
  const area = (p[1][0] - p[0][0]) * (p[2][1] - p[0][1]) - (p[2][0] - p[0][0]) * (p[1][1] - p[0][1]);
  if (Math.abs(area) < 1e-9) return [];
  const x0 = Math.floor(Math.min(p[0][0], p[1][0], p[2][0])), x1 = Math.ceil(Math.max(p[0][0], p[1][0], p[2][0]));
  const y0 = Math.floor(Math.min(p[0][1], p[1][1], p[2][1])), y1 = Math.ceil(Math.max(p[0][1], p[1][1], p[2][1]));
  const out: number[] = [];
  const edge = (i: number, j: number, x: number, y: number): number => (p[j][0] - p[i][0]) * (y - p[i][1]) - (p[j][1] - p[i][1]) * (x - p[i][0]);
  const s = Math.sign(area);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const cx = x + 0.5, cy = y + 0.5;
      if (s * edge(0, 1, cx, cy) > 0 && s * edge(1, 2, cx, cy) > 0 && s * edge(2, 0, cx, cy) > 0) out.push((x + 0x8000) * 0x10000 + (y + 0x8000));
    }
  }
  return out;
}

/**
 * Lays out lightmap coordinates for `meshes` in one atlas and writes them as each mesh's uv2.
 * World positions are used (the meshes' world matrices must be final), so a texel is the same size
 * on every mesh.
 */
export function unwrap(meshes: Mesh[], texelsPerMetre: number, maxSize = 4096): Atlas {
  const charts: Chart[] = [];
  meshes.forEach((mesh, mi) => {
    const world = mesh.computeWorldMatrix(true);
    const pos = mesh.getVerticesData(VertexBuffer.PositionKind)!;
    const idx = mesh.getIndices()!;
    const wp: Vector3[] = [];
    for (let i = 0; i < pos.length / 3; i++) wp.push(Vector3.TransformCoordinates(new Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]), world));
    const triCount = idx.length / 3;
    const axis: number[] = [];
    for (let t = 0; t < triCount; t++) {
      const a = wp[idx[t * 3]], b = wp[idx[t * 3 + 1]], c = wp[idx[t * 3 + 2]];
      axis.push(dominant(Vector3.Cross(b.subtract(a), c.subtract(a))));
    }
    // Triangles joined by an edge (by position: a merged mesh repeats vertices at hard edges). Each
    // position, to a tenth of a millimetre, gets a number, and an edge the pair of its ends' numbers:
    // the same joins as by text keys, without a string for every vertex and edge (a second of loading).
    const ids = new Map<string, number>();
    const vid = wp.map((v) => {
      const k = `${Math.round(v.x * 1e4)},${Math.round(v.y * 1e4)},${Math.round(v.z * 1e4)}`;
      let id = ids.get(k);
      if (id === undefined) ids.set(k, (id = ids.size));
      return id;
    });
    const span = ids.size;
    const edgeOf = (t: number, e: number): number => {
      const a = vid[idx[t * 3 + e]], b = vid[idx[t * 3 + ((e + 1) % 3)]];
      return a < b ? a * span + b : b * span + a;
    };
    const byEdge = new Map<number, number[]>();
    for (let t = 0; t < triCount; t++) {
      for (let e = 0; e < 3; e++) {
        const k = edgeOf(t, e);
        let list = byEdge.get(k);
        if (!list) byEdge.set(k, (list = []));
        list.push(t);
      }
    }
    const neighbours = (t: number): number[] => {
      const out: number[] = [];
      for (let e = 0; e < 3; e++) for (const n of byEdge.get(edgeOf(t, e))!) if (n !== t) out.push(n);
      return out;
    };
    const taken = new Uint8Array(triCount);
    for (let seed = 0; seed < triCount; seed++) {
      if (taken[seed]) continue;
      const ax = axis[seed], [pu, pv] = PLANES[ax];
      const flatOf = (v: Vector3): [number, number] => {
        const c = [v.x, v.y, v.z];
        // Mirrored where the face looks down its axis, so the chart is not seen from behind (no meaning
        // for a lightmap, but it keeps each chart's winding one way for the overlap test).
        return [ax % 2 === 0 ? c[pu] : -c[pu], c[pv]];
      };
      const chart: Chart = { mesh: mi, axis: ax, tris: [], flat: new Map(), min: [Infinity, Infinity], max: [-Infinity, -Infinity], at: [0, 0] };
      const covered = new Set<number>();
      const queue = [seed];
      taken[seed] = 1;
      for (let q = 0; q < queue.length; q++) {
        const t = queue[q];
        const corners = [0, 1, 2].map((e) => flatOf(wp[idx[t * 3 + e]]));
        const cells = texelsOf(corners[0], corners[1], corners[2], texelsPerMetre);
        if (chart.tris.length > 0 && cells.some((c) => covered.has(c))) { taken[t] = 0; continue; }
        for (const c of cells) covered.add(c);
        chart.tris.push(t);
        corners.forEach((f, e) => {
          chart.flat.set(t * 3 + e, f);
          chart.min[0] = Math.min(chart.min[0], f[0]); chart.min[1] = Math.min(chart.min[1], f[1]);
          chart.max[0] = Math.max(chart.max[0], f[0]); chart.max[1] = Math.max(chart.max[1], f[1]);
        });
        for (const n of neighbours(t)) if (!taken[n] && axis[n] === ax) { taken[n] = 1; queue.push(n); }
      }
      charts.push(chart);
    }
  });

  // Packing, in rows; the density shrinks until the atlas fits.
  let density = texelsPerMetre, width = 0, height = 0;
  for (;;) {
    const sizes = charts.map((c) => [Math.ceil((c.max[0] - c.min[0]) * density) + 1 + 2 * PAD, Math.ceil((c.max[1] - c.min[1]) * density) + 1 + 2 * PAD]);
    const area = sizes.reduce((s, [w, h]) => s + w * h, 0);
    width = Math.max(Math.ceil(Math.sqrt(area * 1.1) / 4) * 4, ...sizes.map(([w]) => Math.ceil(w / 4) * 4));
    const order = charts.map((_, i) => i).sort((a, b) => sizes[b][1] - sizes[a][1] || a - b);
    let x = 0, y = 0, row = 0;
    for (const i of order) {
      const [w, h] = sizes[i];
      if (x + w > width) { x = 0; y += row; row = 0; }
      charts[i].at = [x, y];
      x += w;
      row = Math.max(row, h);
    }
    height = Math.ceil((y + row) / 4) * 4;
    if (Math.max(width, height) <= maxSize) break;
    density *= 0.9 * maxSize / Math.max(width, height);
  }

  // The new vertex data: each corner placed in its chart, vertices split between charts.
  const perMesh = meshes.map(() => [] as number[]);
  charts.forEach((c, i) => perMesh[c.mesh].push(i));
  meshes.forEach((mesh, mi) => {
    const kinds = mesh.getVerticesDataKinds().filter((k) => k !== VertexBuffer.UV2Kind);
    const src = new Map(kinds.map((k) => [k, { data: mesh.getVerticesData(k)!, size: mesh.getVertexBuffer(k)!.getSize() }]));
    const idx = mesh.getIndices()!;
    const out = new Map(kinds.map((k) => [k, [] as number[]]));
    const uv2: number[] = [];
    const indices: number[] = new Array(idx.length);
    // A vertex of the mesh, once in each chart that uses it (numbered as vertex * charts + chart).
    const made = new Map<number, number>();
    let count = 0;
    for (const ci of perMesh[mi]) {
      const c = charts[ci];
      for (const t of c.tris) {
        for (let e = 0; e < 3; e++) {
          const v = idx[t * 3 + e];
          const k = v * charts.length + ci;
          let n = made.get(k);
          if (n === undefined) {
            n = count++;
            made.set(k, n);
            for (const kind of kinds) { const { data, size } = src.get(kind)!; const o = out.get(kind)!; for (let j = 0; j < size; j++) o.push(data[v * size + j]); }
            const f = c.flat.get(t * 3 + e)!;
            uv2.push((c.at[0] + PAD + 0.5 + (f[0] - c.min[0]) * density) / width, (c.at[1] + PAD + 0.5 + (f[1] - c.min[1]) * density) / height);
          }
          indices[t * 3 + e] = n;
        }
      }
    }
    for (const kind of kinds) mesh.setVerticesData(kind, out.get(kind)!, false, src.get(kind)!.size);
    mesh.setVerticesData(VertexBuffer.UV2Kind, uv2, false, 2);
    mesh.setIndices(indices, count);
  });
  const key = `${width}x${height}@${density.toFixed(3)}:${charts.length}:${meshes.map((m) => m.getTotalVertices()).join(',')}`;
  return { width, height, density, key };
}
