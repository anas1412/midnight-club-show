import { fieldAt, sample, type Field } from './sdf';

export interface SurfaceMesh {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
}

const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];

/**
 * Turns a field into a triangle mesh with the surface-nets method: one vertex
 * per grid cell that the surface crosses, then each vertex is slid onto the
 * true surface and given the field's own gradient as its normal.
 */
export function meshField(f: Field, cell: number): SurfaceMesh {
  const g = sample(f, cell);
  const { nx, ny, nz, data } = g;
  const cx = nx - 1, cy = ny - 1, cz = nz - 1;
  const vid = new Int32Array(cx * cy * cz).fill(-1);
  const pos: number[] = [], idx: number[] = [];
  const corner = new Float32Array(8);

  for (let z = 0; z < cz; z++) for (let y = 0; y < cy; y++) for (let x = 0; x < cx; x++) {
    let mask = 0;
    for (let i = 0; i < 8; i++) {
      const v = data[((z + ((i >> 2) & 1)) * ny + y + ((i >> 1) & 1)) * nx + x + (i & 1)];
      corner[i] = v;
      if (v < 0) mask |= 1 << i;
    }
    if (mask === 0 || mask === 255) continue;
    let px = 0, py = 0, pz = 0, n = 0;
    for (const [a, b] of EDGES) {
      if (((mask >> a) & 1) === ((mask >> b) & 1)) continue;
      const t = corner[a] / (corner[a] - corner[b]);
      px += (a & 1) + ((b & 1) - (a & 1)) * t;
      py += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
      pz += ((a >> 2) & 1) + (((b >> 2) & 1) - ((a >> 2) & 1)) * t;
      n++;
    }
    vid[(z * cy + y) * cx + x] = pos.length / 3;
    pos.push(g.ox + (x + px / n) * g.cell, g.oy + (y + py / n) * g.cell, g.oz + (z + pz / n) * g.cell);
  }

  const step = [1, cx, cx * cy];
  for (let z = 0; z < cz; z++) for (let y = 0; y < cy; y++) for (let x = 0; x < cx; x++) {
    const c = (z * cy + y) * cx + x;
    if (vid[c] < 0) continue;
    const p = [x, y, z];
    const v0 = data[(z * ny + y) * nx + x];
    for (let a = 0; a < 3; a++) {
      const b = (a + 1) % 3, d = (a + 2) % 3;
      if (p[b] === 0 || p[d] === 0) continue;
      const v1 = data[((z + (a === 2 ? 1 : 0)) * ny + y + (a === 1 ? 1 : 0)) * nx + x + (a === 0 ? 1 : 0)];
      if (v0 < 0 === v1 < 0) continue;
      const i0 = vid[c], i1 = vid[c - step[b]], i2 = vid[c - step[b] - step[d]], i3 = vid[c - step[d]];
      if (v0 < 0) idx.push(i0, i1, i2, i0, i2, i3);
      else idx.push(i0, i3, i2, i0, i2, i1);
    }
  }

  const positions = new Float32Array(pos), normals = new Float32Array(pos.length);
  const h = g.cell * 0.4;
  const grad = (x: number, y: number, z: number, out: number[]): void => {
    out[0] = fieldAt(f, x + h, y, z) - fieldAt(f, x - h, y, z);
    out[1] = fieldAt(f, x, y + h, z) - fieldAt(f, x, y - h, z);
    out[2] = fieldAt(f, x, y, z + h) - fieldAt(f, x, y, z - h);
    const l = Math.hypot(out[0], out[1], out[2]) || 1;
    out[0] /= l; out[1] /= l; out[2] /= l;
  };
  const n = [0, 0, 0];
  for (let i = 0; i < positions.length; i += 3) {
    let x = positions[i], y = positions[i + 1], z = positions[i + 2];
    for (let it = 0; it < 2; it++) {
      const d = Math.max(-g.cell, Math.min(g.cell, fieldAt(f, x, y, z)));
      grad(x, y, z, n);
      x -= n[0] * d; y -= n[1] * d; z -= n[2] * d;
    }
    grad(x, y, z, n);
    positions[i] = x; positions[i + 1] = y; positions[i + 2] = z;
    normals[i] = n[0]; normals[i + 1] = n[1]; normals[i + 2] = n[2];
  }

  // Make the triangles face outward, whatever order the grid walk produced.
  const indices = new Uint32Array(idx);
  if (indices.length >= 3) {
    let vote = 0;
    for (let t = 0; t < indices.length; t += 3) {
      const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
      const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
      const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
      vote += (uy * vz - uz * vy) * normals[a] + (uz * vx - ux * vz) * normals[a + 1] + (ux * vy - uy * vx) * normals[a + 2] > 0 ? 1 : -1;
    }
    if (vote < 0) for (let t = 0; t < indices.length; t += 3) { const s = indices[t + 1]; indices[t + 1] = indices[t + 2]; indices[t + 2] = s; }
  }
  return { positions, normals, indices };
}
