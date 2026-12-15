// Meshes a guest from its shapes: the body, and each garment of an outfit tailored onto it, with
// the collars, lapels and buttons the garments call for. The arithmetic is the game's own
// (src/characters/body.ts buildCharacter(), src/characters/tailor.ts), written out to plain typed
// arrays instead of three.js BufferGeometry, so the result goes straight into Babylon vertex
// buffers. Runs in the tailoring worker (tailor.worker.ts); no three.js, no Babylon scene objects.
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { meshField, type SurfaceMesh } from '../../src/characters/mesher';
import { fieldAt, hung, type Field, type Prim, type V3 } from '../../src/characters/sdf';
import type { GarmentSpec } from '../../src/characters/spec';
import type { Anatomy, Outfit, SpeciesId } from './anatomy';
import { cutGarments } from './garments';
import { SPECIES } from './species';

/** Skin weights: four bone indices (as floats, as Babylon's matricesIndices takes them) and four weights a vertex. */
interface Skinned { positions: Float32Array; normals: Float32Array; indices: Uint32Array; matricesIndices: Float32Array; matricesWeights: Float32Array }

export interface TailoredSkin extends Skinned {
  /** Linear RGBA, four floats a vertex. */
  colors: Float32Array;
  /** Fur length a vertex as a fraction of the longest, under clothes already pressed flat; hats press it on the page (accessories). */
  fur: Float32Array;
}

export interface TailoredGarment extends Skinned {
  name: string;
  /** The limb each point wraps (3 floats), for stripes that run along it. */
  limb: Float32Array;
  /** Where the tailor would sew (2 floats): x crosses zero on an armhole seam, y is the distance from a cut edge. */
  sew: Float32Array;
}

/** A collar or a lapel: a strip of cloth in the rest pose, without normals (the page works them out). */
export interface TailoredTrim { garment: number; bone: string; positions: Float32Array; indices: Uint32Array; at: V3; mirror: boolean; collar: boolean }

/** Everything the tailor made, as plain arrays that can cross from a worker. */
export interface Tailored {
  species: SpeciesId;
  /** The garments, by catalogue name, in the order they were put on (inside out). */
  garments: string[];
  cell: number;
  skin: TailoredSkin;
  clothes: TailoredGarment[];
  trims: TailoredTrim[];
  buttons: { garment: number; at: V3; out: V3 }[];
}

/** A tailoring job: who, wearing which garments, meshed how finely. */
export interface TailorJob { species: SpeciesId; garments: Outfit['garments']; cell: number }

/** Bones a sleeve or a trouser leg hangs on. */
const LIMB = /^(arm|fore|thigh|shin)/, SLEEVE = /^(arm|fore)/;

/** smoothstep(a, b, v), as GLSL has it. */
const smooth = (a: number, b: number, v: number): number => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Bone indices by name, in the order the skeleton is built (rig.ts makes its bones in the same order). */
function boneIndex(a: Anatomy): Map<string, number> {
  return new Map(a.bones.map((b, i) => [b.name, i]));
}

/**
 * Skin weights for a point: each bone pulls in proportion to how close the point is to that
 * bone's shapes. Shapes on the far side of the body are ignored so one leg never drags the other.
 */
function weigh(body: Prim[], index: Map<string, number>, x: number, y: number, z: number, mi: Float32Array, mw: Float32Array, at: number, scratch: Float32Array): void {
  scratch.fill(0);
  for (const p of body) {
    if (p.paint) continue;
    const d = Math.max(p.dist(x, y, z), 0);
    let w = 1 / ((d + 0.02) * (d + 0.02));
    if (p.side !== 0) w *= Math.max(0, Math.min(1, 0.5 + (p.side * x) / 0.05));
    const b = index.get(p.bone) ?? 0;
    if (w > scratch[b]) scratch[b] = w;
  }
  let total = 0;
  for (let s = 0; s < 4; s++) {
    let best = 0;
    for (let b = 1; b < scratch.length; b++) if (scratch[b] > scratch[best]) best = b;
    mi[at * 4 + s] = best;
    mw[at * 4 + s] = scratch[best];
    total += scratch[best];
    scratch[best] = 0;
  }
  for (let s = 0; s < 4; s++) mw[at * 4 + s] /= total || 1;
}

function skinned(m: SurfaceMesh, indices: Uint32Array, a: Anatomy, index: Map<string, number>): Skinned {
  const count = m.positions.length / 3;
  const matricesIndices = new Float32Array(count * 4), matricesWeights = new Float32Array(count * 4);
  const scratch = new Float32Array(a.bones.length);
  for (let i = 0; i < count; i++) weigh(a.body, index, m.positions[i * 3], m.positions[i * 3 + 1], m.positions[i * 3 + 2], matricesIndices, matricesWeights, i, scratch);
  return { positions: m.positions.slice(), normals: m.normals.slice(), indices, matricesIndices, matricesWeights };
}

/** A sleeve is made as a closed shape; cut square across at the cuff it becomes a tube the hand comes out of (body.ts cuffed()). */
function cuffed(g: GarmentSpec): ((x: number, y: number, z: number) => number) | undefined {
  const cuts: { at: V3; dir: V3 }[] = [];
  for (const s of ['L', 'R']) {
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

// --- The tailor's finishing (src/characters/tailor.ts), as plain arrays.

/** A strip of cloth through rows of points, each row running across the strip. */
function strip(rows: number[][][]): { positions: Float32Array; indices: Uint32Array } {
  const across = rows[0].length, pos: number[] = [], idx: number[] = [];
  for (const row of rows) for (const p of row) pos.push(p[0], p[1], p[2]);
  for (let r = 0; r < rows.length - 1; r++) for (let c = 0; c < across - 1; c++) {
    const a = r * across + c, b = a + 1, d = a + across, e = d + 1;
    idx.push(a, d, b, b, d, e);
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}

/** The front surface of a garment at `x`, `y`: how far forward the cloth is, or 0 where it has been cut away. */
function frontOf(f: Field, x: number, y: number): number {
  const whole: Field = { prims: f.prims };
  for (let z = 0.5; z > 0.02; z -= 0.003) {
    if (fieldAt(whole, x, y, z) > 0) continue;
    return fieldAt(f, x, y, z - 0.004) <= 0 && fieldAt(f, x, y, z) <= 0.004 ? z : 0;
  }
  return 0;
}

interface NeckLine { y: number; z: number }

/** Where a garment ends round the neck, searching from `from` down to `to`, never higher than `cap`. */
function neckLine(f: Field, z: number, from: number, to: number, cap: number): NeckLine | null {
  for (let y = from; y > to; y -= 0.004) {
    if (fieldAt(f, 0, y, z) > 0) continue;
    return { y: Math.min(y, cap), z };
  }
  return null;
}

/** How far out from (0, y, z) the solid `f` reaches, in the direction (dx, dz). */
function reach(f: Field, y: number, z: number, dx: number, dz: number, limit = 0.25): number {
  let r = 0;
  while (r < limit && fieldAt(f, dx * (r + 0.002), y, z + dz * (r + 0.002)) <= 0) r += 0.002;
  return r;
}

/** The height of the top of the solid `f` at (x, z), searching down from `top` to `bottom`. */
function surfaceUnder(f: Field, x: number, z: number, top: number, bottom: number): number {
  for (let y = top; y > bottom; y -= 0.0015) if (fieldAt(f, x, y, z) <= 0) return y;
  return bottom;
}

/** A turned-down collar round the neck line, tucked in where an outer garment covers it (tailor.ts collar()). */
function collar(f: Field, body: Field, n: NeckLine, over: Field[]): { positions: Float32Array; indices: Uint32Array } {
  const covered = (x: number, y: number, z: number): boolean => over.some((o) => fieldAt(o, x, y, z) < 0.012);
  const gap = 0.42, steps = 40, rows: number[][][] = [];
  for (let i = 0; i <= steps; i++) {
    const a = gap + ((Math.PI * 2 - gap * 2) * i) / steps;
    const point = Math.max(0, 1 - Math.min(a - gap, Math.PI * 2 - gap - a) / 0.8);
    const dx = Math.sin(a), dz = Math.cos(a);
    const neck = reach(body, n.y - 0.01, n.z, dx, dz);
    const band = Math.min(Math.max(reach(f, n.y - 0.012, n.z, dx, dz), neck + 0.004), neck + 0.022);
    const at = (r: number, y: number): number[] => [dx * r, y, dz * r];
    const row = [at(band - 0.002, -0.014), at(band + 0.002, 0.008), at(band + 0.009, 0.005)];
    const width = 0.022 + 0.014 * point;
    let y = 0.002;
    for (const t of [0.4, 0.75, 1]) {
      const r = band + 0.009 + width * t;
      const surface = surfaceUnder(f, dx * r, n.z + dz * r, n.y + 0.01, n.y - 0.07) - n.y;
      y = Math.min(y - 0.002, surface + 0.003);
      if (covered(dx * r, n.y + y, n.z + dz * r)) {
        for (let k = row.length; k < 6; k++) { y -= 0.006; row.push(at(band + 0.004, y)); }
        break;
      }
      row.push(at(r, y));
    }
    rows.push(row);
  }
  return strip(rows);
}

/** One lapel, for the wearer's left, up the front opening from where the garment closes (tailor.ts lapel()). */
function lapel(f: Field, closes: number, neck: number): { positions: Float32Array; indices: Uint32Array } | null {
  const front = (x: number, y: number): number => frontOf(f, x, y);
  const rows: number[][][] = [];
  const top = neck - 0.012, steps = 16;
  let last = 0;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, y = closes + (top - closes) * t;
    let edge = -1;
    for (let x = 0; x < 0.17; x += 0.003) if (front(x, y)) { edge = x; break; }
    if (edge < 0) break;
    edge = Math.max(edge, last - 0.004);
    last = edge;
    const width = t < 0.7 ? 0.008 + 0.036 * Math.sin((t / 0.7) * Math.PI / 2) : t < 0.76 ? 0.026 : 0.034;
    const row: number[][] = [];
    for (let c = 0; c <= 3; c++) {
      const x = edge - 0.003 + (width * c) / 3;
      let z = front(x, y);
      if (!z) z = row.length ? row[row.length - 1][2] - 0.004 : 0;
      row.push([x, y, z + 0.004 + 0.004 * Math.sin((c / 3) * Math.PI)]);
    }
    rows.push(row);
  }
  return rows.length > 3 ? strip(rows) : null;
}

/** The body's own mesh and weights depend only on the species and the cell size: kept, so changing clothes does not mesh the body again. */
const bodies = new Map<string, { mesh: SurfaceMesh; skin: Skinned }>();

/** Tailors `job`: meshes the body (or reuses it) and every garment of the outfit on it. */
export function tailor(job: TailorJob): Tailored {
  const a = SPECIES[job.species]();
  const index = boneIndex(a);
  const specs = cutGarments(job.garments, a.fit);
  const cell = job.cell;
  const bodyField: Field = { prims: a.body };
  // Cloth hangs: a trouser leg falls straight from the knee, a draped garment from the chest and belly. Sleeves are left alone.
  const garmentFields: Field[] = specs.map((g) => ({
    prims: g.prims.map((p) => (/^shin/.test(p.bone) ? hung(p, 0.3) : g.drape && !LIMB.test(p.bone) ? hung(p, g.drape, 0.05) : p)),
    carve: cuffed(g),
  }));
  const clothAt = (x: number, y: number, z: number): number => {
    let d = 1e3;
    for (const f of garmentFields) d = Math.min(d, fieldAt(f, x, y, z));
    return d;
  };

  const key = `${job.species}:${cell}`;
  let body = bodies.get(key);
  if (!body) {
    const mesh = meshField(bodyField, cell);
    body = { mesh, skin: skinned(mesh, mesh.indices, a, index) };
    bodies.set(key, body);
  }
  const m = body.mesh;
  const count = m.positions.length / 3;
  const colors = new Float32Array(count * 4), fur = new Float32Array(count), covered = new Uint8Array(count);
  // three.js read these sRGB hex colours into linear values; so does this, with the exact sRGB curve.
  const tint = a.body.map((p) => Color3.FromHexString(`#${p.color.toString(16).padStart(6, '0')}`).toLinearSpace(true));
  for (let i = 0; i < count; i++) {
    const x = m.positions[i * 3], y = m.positions[i * 3 + 1], z = m.positions[i * 3 + 2];
    let r = 0, g = 0, b = 0, f = 0, total = 0;
    a.body.forEach((p, j) => {
      const d = Math.max(p.dist(x, y, z), 0) + 0.008;
      const w = (p.paint ? 6 : 1) / (d * d * d * d);
      r += tint[j].r * w; g += tint[j].g * w; b += tint[j].b * w; f += p.fur * w; total += w;
    });
    colors[i * 4] = r / total; colors[i * 4 + 1] = g / total; colors[i * 4 + 2] = b / total; colors[i * 4 + 3] = 1;
    const cloth = clothAt(x, y, z);
    covered[i] = cloth < -0.006 ? 1 : 0;
    fur[i] = (f / total) * smooth(0.0, 0.02, cloth);
  }
  // Drop skin that is fully under clothing, so it can never poke through.
  const skinIdx: number[] = [];
  for (let t = 0; t < m.indices.length; t += 3) {
    const i0 = m.indices[t], i1 = m.indices[t + 1], i2 = m.indices[t + 2];
    if (covered[i0] && covered[i1] && covered[i2]) continue;
    skinIdx.push(i0, i1, i2);
  }
  const s = body.skin;
  const skin: TailoredSkin = {
    positions: s.positions.slice(), normals: s.normals.slice(), indices: new Uint32Array(skinIdx),
    matricesIndices: s.matricesIndices.slice(), matricesWeights: s.matricesWeights.slice(), colors, fur,
  };

  const clothes = specs.map((garment, gi): TailoredGarment => {
    const gm = meshField(garmentFields[gi], cell * 0.85);
    const sk = skinned(gm, gm.indices.slice(), a, index);
    const n = gm.positions.length / 3, limb = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const x = gm.positions[i * 3], y = gm.positions[i * 3 + 1], z = gm.positions[i * 3 + 2];
      let ax = 0, ay = 0, az = 0;
      for (const p of garment.prims) {
        const d = Math.max(p.dist(x, y, z), 0) + 0.01, w = 1 / (d * d * d);
        const flip = p.axis[1] > 0 ? 1 : -1;
        ax += p.axis[0] * w * flip; ay += p.axis[1] * w * flip; az += p.axis[2] * w * flip;
      }
      const l = Math.hypot(ax, ay, az) || 1;
      limb[i * 3] = ax / l; limb[i * 3 + 1] = ay / l; limb[i * 3 + 2] = az / l;
    }
    const sew = new Float32Array(n * 2), cut = garmentFields[gi].carve;
    const onLimb = garment.prims.filter((p) => SLEEVE.test(p.bone)), onTrunk = garment.prims.filter((p) => !SLEEVE.test(p.bone));
    for (let i = 0; i < n; i++) {
      const x = gm.positions[i * 3], y = gm.positions[i * 3 + 1], z = gm.positions[i * 3 + 2];
      let da = 1, db = 1;
      for (const p of onLimb) da = Math.min(da, p.dist(x, y, z));
      for (const p of onTrunk) db = Math.min(db, p.dist(x, y, z));
      sew[i * 2] = onLimb.length && onTrunk.length ? Math.max(-0.1, Math.min(0.1, da - db)) : 1;
      sew[i * 2 + 1] = cut ? Math.min(1, cut(x, y, z)) : 1;
    }
    return { name: garment.name, ...sk, limb, sew };
  });

  // Buttons go down the centre front, spread along the closed part of it.
  const buttons: Tailored['buttons'] = [], closes: number[] = [];
  specs.forEach((garment, gi) => {
    if (!garment.buttons && !garment.lapels) return;
    const f = garmentFields[gi];
    const front = (y: number): number => frontOf(f, 0, y);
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
  const trims: TailoredTrim[] = [];
  const rest = (name: string): V3 => a.bones.find((b) => b.name === name)!.pos;
  const neckAt = rest('neck'), headAt = rest('head'), chestAt = rest('chest');
  specs.forEach((garment, gi) => {
    if (!garment.collar && !garment.lapels) return;
    const line = neckLine(garmentFields[gi], neckAt[2], headAt[1] + 0.08, chestAt[1], neckAt[1] + 0.035);
    if (!line) return;
    if (garment.collar) trims.push({ garment: gi, bone: 'chest', collar: true, ...collar(garmentFields[gi], bodyField, line, garmentFields.filter((_, k) => k > gi)), at: [0, line.y, line.z], mirror: false });
    if (garment.lapels && closes[gi]) {
      const piece = lapel(garmentFields[gi], closes[gi] - 0.01, line.y);
      if (piece) trims.push({ garment: gi, bone: 'chest', collar: false, ...piece, at: [0, 0, 0], mirror: true });
    }
  });

  return { species: job.species, garments: specs.map((g) => g.name), cell, skin, clothes, trims, buttons };
}

/** Every buffer in a Tailored, to hand over from the worker rather than copy. */
export function buffersOf(t: Tailored): ArrayBuffer[] {
  const out = new Set<ArrayBuffer>();
  const add = (o: object): void => { for (const v of Object.values(o)) if (ArrayBuffer.isView(v)) out.add(v.buffer as ArrayBuffer); };
  add(t.skin);
  for (const c of t.clothes) add(c);
  for (const tr of t.trims) add(tr);
  return [...out];
}
