import { BufferAttribute, Vector3, type Mesh } from 'three';

// Lightmap coordinates (the second UV set, `uv1`): every face of a room's still meshes given its own
// place in one texture, the atlas, at a fixed number of texels per metre, no two places overlapping.
//
// The house is built of boxes, turned profiles, rods and panes, so the unwrap is a box projection:
// - Each triangle faces mostly along one of the six axis directions (its dominant normal axis).
// - A chart is a set of triangles facing the same way and joined by their edges, grown one triangle
//   at a time and laid flat on that axis's plane, in metres. A triangle whose flat shape would cover
//   a texel already covered in the chart starts a chart of its own: a chart never folds onto itself.
// - The charts are packed in rows (tallest first) into the atlas, each with a margin of PAD texels,
//   which the baker fills by spreading each chart's edge outwards (lightmap.ts), so a bilinear sample
//   at a chart's edge never reads the next one.
// The meshes are the merged still meshes (render/merge.ts): their triangles share no vertices, so
// each corner simply gets its place, and nothing has to be split.
// Deterministic: the same meshes give the same layout, at bake time and at play time.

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
  tris: number[];
  /** Per triangle corner (triangle * 3 + corner): its place on the chart's plane, metres. */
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
 * Lays out lightmap coordinates for `meshes` in one atlas and writes them as each mesh's `uv1`.
 * World positions are used (the meshes' world matrices must be final), so a texel is the same size
 * on every mesh. The meshes must be unindexed (merged still meshes are).
 */
export function unwrap(meshes: Mesh[], texelsPerMetre: number, maxSize = 4096): Atlas {
  const charts: Chart[] = [];
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), ab = new Vector3(), ac = new Vector3();
  meshes.forEach((mesh, mi) => {
    if (mesh.geometry.index) throw new Error('unwrap: the meshes must be unindexed (render/merge.ts)');
    mesh.updateWorldMatrix(true, false);
    const pos = mesh.geometry.getAttribute('position');
    const wp: Vector3[] = [];
    for (let i = 0; i < pos.count; i++) wp.push(new Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld));
    const triCount = pos.count / 3;
    const axis: number[] = [];
    for (let t = 0; t < triCount; t++) {
      a.copy(wp[t * 3]); b.copy(wp[t * 3 + 1]); c.copy(wp[t * 3 + 2]);
      axis.push(dominant(ab.subVectors(b, a).cross(ac.subVectors(c, a))));
    }
    // Triangles joined by an edge, by position (each triangle has its own corners): each position, to
    // a tenth of a millimetre, gets a number, and an edge the pair of its ends' numbers.
    const ids = new Map<string, number>();
    const vid = wp.map((v) => {
      const k = `${Math.round(v.x * 1e4)},${Math.round(v.y * 1e4)},${Math.round(v.z * 1e4)}`;
      let id = ids.get(k);
      if (id === undefined) ids.set(k, (id = ids.size));
      return id;
    });
    const span = ids.size;
    const edgeOf = (t: number, e: number): number => {
      const p = vid[t * 3 + e], q = vid[t * 3 + ((e + 1) % 3)];
      return p < q ? p * span + q : q * span + p;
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
        const k = [v.x, v.y, v.z];
        // Mirrored where the face looks down its axis, so every chart's winding runs one way (the overlap test).
        return [ax % 2 === 0 ? k[pu] : -k[pu], k[pv]];
      };
      const chart: Chart = { mesh: mi, tris: [], flat: new Map(), min: [Infinity, Infinity], max: [-Infinity, -Infinity], at: [0, 0] };
      const covered = new Set<number>();
      const queue = [seed];
      taken[seed] = 1;
      for (let q = 0; q < queue.length; q++) {
        const t = queue[q];
        const corners = [0, 1, 2].map((e) => flatOf(wp[t * 3 + e]));
        const cells = texelsOf(corners[0], corners[1], corners[2], texelsPerMetre);
        if (chart.tris.length > 0 && cells.some((k) => covered.has(k))) { taken[t] = 0; continue; }
        for (const k of cells) covered.add(k);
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
    const sizes = charts.map((k) => [Math.ceil((k.max[0] - k.min[0]) * density) + 1 + 2 * PAD, Math.ceil((k.max[1] - k.min[1]) * density) + 1 + 2 * PAD]);
    const area = sizes.reduce((s, [w, h]) => s + w * h, 0);
    width = Math.max(Math.ceil(Math.sqrt(area * 1.1) / 4) * 4, ...sizes.map(([w]) => Math.ceil(w / 4) * 4));
    const order = charts.map((_, i) => i).sort((p, q) => sizes[q][1] - sizes[p][1] || p - q);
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

  // Each corner's place in the atlas, 0..1, v down the texture's rows.
  const uvs = meshes.map((m) => new Float32Array(m.geometry.getAttribute('position').count * 2));
  for (const k of charts) {
    const out = uvs[k.mesh];
    for (const t of k.tris) {
      for (let e = 0; e < 3; e++) {
        const f = k.flat.get(t * 3 + e)!;
        out[(t * 3 + e) * 2] = (k.at[0] + PAD + 0.5 + (f[0] - k.min[0]) * density) / width;
        out[(t * 3 + e) * 2 + 1] = (k.at[1] + PAD + 0.5 + (f[1] - k.min[1]) * density) / height;
      }
    }
  }
  meshes.forEach((m, i) => m.geometry.setAttribute('uv1', new BufferAttribute(uvs[i], 2)));
  const key = `${width}x${height}@${density.toFixed(3)}:${charts.length}:${meshes.map((m) => m.geometry.getAttribute('position').count).join(',')}`;
  return { width, height, density, key };
}
