import { BufferAttribute, BufferGeometry, Color } from 'three';
import { meshField, type SurfaceMesh } from './mesher';
import type { Rig } from './rig';
import { fieldAt, hung, type Field, type Prim, type V3 } from './sdf';
import type { CharacterSpec, GarmentSpec } from './spec';
import { collar, frontOf, lapel, neckLine, type NeckLine } from './tailor';

export interface BuiltCharacter {
  /** Skin without fur: everything not hidden under clothes. */
  skin: BufferGeometry;
  /** The furred part of the skin, drawn again for each fur shell. */
  fur: BufferGeometry;
  garments: BufferGeometry[];
  /** Collars and lapels, in the rest pose, each for the garment it belongs to. `mirror` wants a second copy flipped left to right. */
  trims: { garment: number; bone: string; geometry: BufferGeometry; at: V3; mirror: boolean; collar: boolean }[];
  /** Where each button sits and which way it faces, in the rest pose. */
  buttons: { garment: number; at: [number, number, number]; out: [number, number, number] }[];
}

/** Bones a sleeve or a trouser leg hangs on. */
const LIMB = /^(arm|fore|thigh|shin)/, SLEEVE = /^(arm|fore)/;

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

/**
 * A garment's cuts, with its sleeves cut open at the cuff. A sleeve is made as a
 * closed shape; left like that it ends in a rounded cap that swallows the wrist.
 * Cut square across where it stops, it becomes a tube the hand comes out of.
 */
function cuffed(g: GarmentSpec): ((x: number, y: number, z: number) => number) | undefined {
  const cuts: { at: V3; dir: V3 }[] = [];
  for (const s of ['L', 'R']) {
    // The piece furthest down the arm is the one that ends in the cuff.
    const end = g.prims.find((p) => p.bone === `fore${s}` && p.ends) ?? g.prims.find((p) => p.bone === `arm${s}` && p.ends);
    if (end?.ends) cuts.push({ at: end.ends[1], dir: end.axis });
  }
  if (!cuts.length) return g.carve;
  return (x, y, z) => {
    let d = g.carve ? g.carve(x, y, z) : 1;
    for (const c of cuts) d = Math.min(d, (c.at[0] - x) * c.dir[0] + (c.at[1] - y) * c.dir[1] + (c.at[2] - z) * c.dir[2]);
    return d;
  };
}

/** Generates every mesh of a character from its description. */
export function buildCharacter(spec: CharacterSpec, rig: Rig, cell: number): BuiltCharacter {
  const bodyField: Field = { prims: spec.body };
  // Cloth hangs: a trouser leg falls straight from the knee, and a draped garment from the chest and belly.
  // Sleeves are left alone; an arm is not upright, so nothing hangs along it.
  const garmentFields: Field[] = spec.garments.map((g) => ({
    prims: g.prims.map((p) => (/^shin/.test(p.bone) ? hung(p, 0.3) : g.drape && !LIMB.test(p.bone) ? hung(p, g.drape, 0.05) : p)),
    carve: cuffed(g),
  }));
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
    // Where the tailor would sew: `x` crosses zero on the line where a sleeve or trouser leg
    // meets the body of the garment, and `y` is the distance from a cut edge, for the hem.
    const sew = new Float32Array(n * 2), cut = garmentFields[gi].carve;
    // Only the armhole is a seam worth showing; where a trouser leg meets the seat there is none.
    const onLimb = garment.prims.filter((p) => SLEEVE.test(p.bone)), onTrunk = garment.prims.filter((p) => !SLEEVE.test(p.bone));
    for (let i = 0; i < n; i++) {
      const x = gm.positions[i * 3], y = gm.positions[i * 3 + 1], z = gm.positions[i * 3 + 2];
      let a = 1, b = 1;
      for (const p of onLimb) a = Math.min(a, p.dist(x, y, z));
      for (const p of onTrunk) b = Math.min(b, p.dist(x, y, z));
      sew[i * 2] = onLimb.length && onTrunk.length ? Math.max(-0.1, Math.min(0.1, a - b)) : 1;
      sew[i * 2 + 1] = cut ? Math.min(1, cut(x, y, z)) : 1;
    }
    geo.setAttribute('sew', new BufferAttribute(sew, 2));
    return geo;
  });

  // Buttons go down the centre front: the closed part of the front is found on the garment
  // itself, from the hem up to the bottom of the opening, and the buttons are spread along it.
  const buttons: BuiltCharacter['buttons'] = [], closes: number[] = [];
  spec.garments.forEach((garment, gi) => {
    if (!garment.buttons && !garment.lapels) return;
    const f = garmentFields[gi];
    const front = (y: number): number => frontOf(f, 0, y);
    // The longest unbroken stretch of cloth on the centre line is the closed front.
    let low = 0, high = 0, start = 0;
    for (let y = 0.3; y < 1.7; y += 0.005) {
      if (front(y)) { start ||= y; if (y - start > high - low) { low = start; high = y; } } else start = 0;
    }
    if (!low) return;
    closes[gi] = high;
    if (!garment.buttons) return;
    const n = garment.buttons.count, from = high - 0.035, to = low + 0.04;
    for (let i = 0; i < n; i++) {
      const y = n === 1 ? from : from + ((to - from) * i) / (n - 1), z = front(y), e = 0.004;
      const gy = fieldAt(f, 0, y + e, z) - fieldAt(f, 0, y - e, z), gz = fieldAt(f, 0, y, z + e) - fieldAt(f, 0, y, z - e);
      const l = Math.hypot(gy, gz) || 1;
      buttons.push({ garment: gi, at: [0, y, z], out: [0, gy / l, gz / l] });
    }
  });

  // Collars stand on the neck; lapels lie on the chest.
  const trims: BuiltCharacter['trims'] = [];
  const neckAt = rig.rest('neck'), headAt = rig.rest('head'), chestAt = rig.rest('chest');
  spec.garments.forEach((garment, gi) => {
    if (!garment.collar && !garment.lapels) return;
    const line: NeckLine | null = neckLine(garmentFields[gi], neckAt.z, headAt.y + 0.08, chestAt.y, neckAt.y + 0.035);
    if (!line) return;
    // The collar rides on the chest, like the shirt it is sewn to: the neck turns inside it when the head looks round.
    if (garment.collar) trims.push({ garment: gi, bone: 'chest', collar: true, geometry: collar(garmentFields[gi], bodyField, line, garmentFields.filter((_, k) => k > gi)), at: [0, line.y, line.z], mirror: false });
    if (garment.lapels && closes[gi]) {
      const geometry = lapel(garmentFields[gi], closes[gi] - 0.01, line.y);
      if (geometry) trims.push({ garment: gi, bone: 'chest', collar: false, geometry, at: [0, 0, 0], mirror: true });
    }
  });

  return { skin, fur: furGeo, garments, buttons, trims };
}
