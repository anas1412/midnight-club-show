import { BufferAttribute, BufferGeometry, Color } from 'three';
import { meshField, type SurfaceMesh } from './mesher';
import type { Rig } from './rig';
import { fieldAt, type Field, type Prim } from './sdf';
import type { CharacterSpec } from './spec';

export interface BuiltCharacter {
  /** Skin without fur: everything not hidden under clothes. */
  skin: BufferGeometry;
  /** The furred part of the skin, drawn again for each fur shell. */
  fur: BufferGeometry;
  garments: BufferGeometry[];
}

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Skin weights for a point: each bone pulls in proportion to how close the
 * point is to that bone's shapes. Shapes on the far side of the body are
 * ignored so one leg never drags the other.
 */
function weigh(body: Prim[], rig: Rig, x: number, y: number, z: number, skinIndex: Uint16Array, skinWeight: Float32Array, at: number, scratch: Float32Array): void {
  scratch.fill(0);
  for (const p of body) {
    if (p.paint) continue;
    const d = Math.max(p.dist(x, y, z), 0);
    let w = 1 / ((d + 0.02) * (d + 0.02));
    if (p.side !== 0) w *= Math.max(0, Math.min(1, 0.5 + (p.side * x) / 0.05));
    const b = rig.indexOf(p.bone);
    if (w > scratch[b]) scratch[b] = w;
  }
  let total = 0;
  for (let s = 0; s < 4; s++) {
    let best = 0;
    for (let b = 1; b < scratch.length; b++) if (scratch[b] > scratch[best]) best = b;
    skinIndex[at * 4 + s] = best;
    skinWeight[at * 4 + s] = scratch[best];
    total += scratch[best];
    scratch[best] = 0;
  }
  for (let s = 0; s < 4; s++) skinWeight[at * 4 + s] /= total || 1;
}

function toGeometry(m: SurfaceMesh, indices: Uint32Array, body: Prim[], rig: Rig): BufferGeometry {
  const count = m.positions.length / 3;
  const skinIndex = new Uint16Array(count * 4), skinWeight = new Float32Array(count * 4);
  const scratch = new Float32Array(rig.skeleton.bones.length);
  for (let i = 0; i < count; i++) weigh(body, rig, m.positions[i * 3], m.positions[i * 3 + 1], m.positions[i * 3 + 2], skinIndex, skinWeight, i, scratch);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(m.positions, 3));
  g.setAttribute('normal', new BufferAttribute(m.normals, 3));
  g.setAttribute('skinIndex', new BufferAttribute(skinIndex, 4));
  g.setAttribute('skinWeight', new BufferAttribute(skinWeight, 4));
  g.setIndex(new BufferAttribute(indices, 1));
  return g;
}

/** Generates every mesh of a character from its description. */
export function buildCharacter(spec: CharacterSpec, rig: Rig, cell: number): BuiltCharacter {
  const bodyField: Field = { prims: spec.body };
  const garmentFields: Field[] = spec.garments.map((g) => ({ prims: g.prims, carve: g.carve }));
  const clothAt = (x: number, y: number, z: number): number => {
    let d = 1e3;
    for (const f of garmentFields) d = Math.min(d, fieldAt(f, x, y, z));
    return d;
  };

  const m = meshField(bodyField, cell);
  const count = m.positions.length / 3;
  const colors = new Float32Array(count * 3), fur = new Float32Array(count), covered = new Uint8Array(count);
  const tint = spec.body.map((p) => new Color(p.color));
  for (let i = 0; i < count; i++) {
    const x = m.positions[i * 3], y = m.positions[i * 3 + 1], z = m.positions[i * 3 + 2];
    let r = 0, g = 0, b = 0, f = 0, total = 0;
    spec.body.forEach((p, j) => {
      const d = Math.max(p.dist(x, y, z), 0) + 0.008;
      const w = (p.paint ? 6 : 1) / (d * d * d * d);
      r += tint[j].r * w; g += tint[j].g * w; b += tint[j].b * w; f += p.fur * w; total += w;
    });
    colors[i * 3] = r / total; colors[i * 3 + 1] = g / total; colors[i * 3 + 2] = b / total;
    const cloth = clothAt(x, y, z);
    covered[i] = cloth < -0.006 ? 1 : 0;
    const hat = spec.furMask ? spec.furMask(x, y, z) : 1;
    fur[i] = (f / total) * smooth(0.0, 0.02, cloth) * smooth(0.0, 0.015, hat);
  }

  // Drop skin that is fully under clothing, so it can never poke through.
  const skinIdx: number[] = [], furIdx: number[] = [];
  for (let t = 0; t < m.indices.length; t += 3) {
    const a = m.indices[t], b = m.indices[t + 1], c = m.indices[t + 2];
    if (covered[a] && covered[b] && covered[c]) continue;
    skinIdx.push(a, b, c);
    if (fur[a] + fur[b] + fur[c] > 0.02) furIdx.push(a, b, c);
  }

  const skin = toGeometry(m, new Uint32Array(skinIdx), spec.body, rig);
  skin.setAttribute('color', new BufferAttribute(colors, 3));
  skin.setAttribute('fur', new BufferAttribute(fur, 1));
  const furGeo = skin.clone();
  furGeo.setIndex(new BufferAttribute(new Uint32Array(furIdx), 1));

  const garments = spec.garments.map((garment, gi) => {
    const gm = meshField(garmentFields[gi], cell * 0.85);
    const geo = toGeometry(gm, gm.indices, spec.body, rig);
    // The limb each point wraps, so stripes can run along it.
    const n = gm.positions.length / 3, axis = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const x = gm.positions[i * 3], y = gm.positions[i * 3 + 1], z = gm.positions[i * 3 + 2];
      let ax = 0, ay = 0, az = 0;
      for (const p of garment.prims) {
        const d = Math.max(p.dist(x, y, z), 0) + 0.01, w = 1 / (d * d * d);
        const flip = p.axis[1] > 0 ? 1 : -1;
        ax += p.axis[0] * w * flip; ay += p.axis[1] * w * flip; az += p.axis[2] * w * flip;
      }
      const l = Math.hypot(ax, ay, az) || 1;
      axis[i * 3] = ax / l; axis[i * 3 + 1] = ay / l; axis[i * 3 + 2] = az / l;
    }
    geo.setAttribute('limb', new BufferAttribute(axis, 3));
    return geo;
  });

  return { skin, fur: furGeo, garments };
}
