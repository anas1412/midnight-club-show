// The cinema's and the hall's furniture, as src/world/props/{bookshelf,chairs,futon,gramophone,phone}.ts
// build it: the same parts, sizes, places and materials.
import { Mesh, PBRMaterial } from '@babylonjs/core';
import { seeded } from '../../src/core/math';
import { data, worldUV } from '../render/geometry';
import { lin, pbr } from '../render/materials';
import { PALETTE, type Kit, type Prop } from './kit';

/** A tall bookcase. Its books are generated from a fixed seed, so they never change. Faces +Z. */
export function bookshelf(k: Kit): Prop {
  const { s, mats } = k;
  const g = s.group(null, {}, 'bookshelf');
  const wood = mats.wood(PALETTE.walnut);
  const W = 1.7, H = 2.15, D = 0.36;
  s.add(g, s.rbox(W, H, 0.02, 0.006), mats.wood(PALETTE.soot, 0.1), { y: H / 2, z: -D / 2 + 0.01 });
  for (const side of [-1, 1]) s.add(g, s.rbox(0.045, H, D, 0.01), wood, { x: side * (W / 2 - 0.022), y: H / 2 });
  s.add(g, s.rbox(W + 0.08, 0.06, D + 0.05, 0.02), wood, { y: H + 0.03 });
  s.add(g, s.rbox(W, 0.1, D, 0.01), wood, { y: 0.05 });

  const rnd = seeded(1925);
  const cloths = [PALETTE.oxblood, PALETTE.green, PALETTE.mustard, PALETTE.navy, PALETTE.cream, 0x5a4a3a, 0x3a2a22];
  const shelves = 5, gap = (H - 0.1) / shelves;
  for (let r = 0; r < shelves; r++) {
    const base = 0.1 + r * gap;
    if (r > 0) s.add(g, s.rbox(W - 0.09, 0.03, D - 0.03, 0.008), wood, { y: base - 0.015 });
    let x = -W / 2 + 0.06;
    while (x < W / 2 - 0.12) {
      const roll = rnd();
      if (roll < 0.08) { x += 0.1 + rnd() * 0.12; continue; }
      if (roll < 0.12 && r > 0) {
        s.add(g, s.turned([[0, 0], [0.04, 0], [0.05, 0.03], [0.02, 0.08], [0.045, 0.15], [0.03, 0.2], [0, 0.21]], 14), mats.brass, { x: x + 0.06, y: base });
        x += 0.14;
        continue;
      }
      const w = 0.028 + rnd() * 0.04, h = gap * (0.55 + rnd() * 0.33), d = 0.2 + rnd() * 0.07;
      const lean = rnd() < 0.1 ? (rnd() - 0.5) * 0.3 : 0;
      const cover = mats.felt(cloths[Math.floor(rnd() * cloths.length)]);
      const book = s.add(g, s.rbox(w, h, d, 0.005), cover, { x: x + w / 2, y: base + h / 2 + Math.abs(lean) * 0.01, z: -0.02 + (rnd() - 0.5) * 0.03, rz: lean });
      if (rnd() < 0.45) s.add(book, s.rbox(w + 0.002, 0.012, 0.004, 0.001), mats.brass, { y: h * 0.28, z: d / 2, cast: false });
      x += w + 0.004 + Math.abs(lean) * 0.08;
    }
  }
  return { object: g, boxes: [{ x: 0, z: 0, w: W + 0.1, d: D + 0.1, h: H }], seats: [] };
}

function legs(k: Kit, g: Prop['object'], hx: number, hz: number): void {
  const leg = k.s.turned([[0.018, 0], [0.03, 0.02], [0.022, 0.09], [0.035, 0.13], [0.04, 0.16]], 14);
  for (const x of [-hx, hx]) for (const z of [-hz, hz]) k.s.add(g, leg, k.mats.wood(PALETTE.mahogany), { x, z });
}

/** A tall wingback armchair in bottle-green velvet. Faces +Z. */
export function wingback(k: Kit): Prop {
  const { s, mats } = k;
  const g = s.group(null, {}, 'wingback');
  const cover = mats.velvet(PALETTE.green);
  legs(k, g, 0.33, 0.3);
  s.add(g, s.rbox(0.8, 0.26, 0.76, 0.05), cover, { y: 0.29 });
  s.add(g, s.rbox(0.62, 0.14, 0.6, 0.06), mats.velvet(PALETTE.cream), { y: 0.46, z: 0.06 });
  s.add(g, s.rbox(0.76, 1.0, 0.17, 0.08), cover, { y: 0.92, z: -0.33, rx: -0.12 });
  const arm = worldUV(s.capsule(0.095, 0.46, 6, 16));
  for (const side of [-1, 1]) {
    s.add(g, s.rbox(0.14, 0.3, 0.66, 0.05), cover, { x: side * 0.4, y: 0.5, z: 0.0 });
    s.add(g, arm, cover, { x: side * 0.4, y: 0.66, z: 0.02, rx: Math.PI / 2 });
    s.add(g, s.rbox(0.11, 0.62, 0.3, 0.05), cover, { x: side * 0.385, y: 1.1, z: -0.2, ry: side * -0.32, rx: -0.1 });
  }
  return { object: g, boxes: [{ x: 0, z: 0, w: 0.96, d: 0.92, h: 1.45 }], seats: [{ x: 0, y: 0.53, z: -0.08, tail: 2, width: 0.3 }] };
}

/** A low club armchair in mustard velvet. Faces +Z. */
export function armchair(k: Kit): Prop {
  const { s, mats } = k;
  const g = s.group(null, {}, 'armchair');
  const cover = mats.velvet(PALETTE.mustard);
  legs(k, g, 0.35, 0.32);
  s.add(g, s.rbox(0.86, 0.26, 0.8, 0.06), cover, { y: 0.29 });
  s.add(g, s.rbox(0.6, 0.15, 0.62, 0.065), cover, { y: 0.47, z: 0.06 });
  s.add(g, s.rbox(0.84, 0.62, 0.2, 0.09), cover, { y: 0.7, z: -0.33, rx: -0.16 });
  const arm = worldUV(s.capsule(0.11, 0.5, 6, 16));
  for (const side of [-1, 1]) {
    s.add(g, s.rbox(0.18, 0.3, 0.72, 0.06), cover, { x: side * 0.41, y: 0.5 });
    s.add(g, arm, cover, { x: side * 0.41, y: 0.68, z: 0.0, rx: Math.PI / 2 });
  }
  return { object: g, boxes: [{ x: 0, z: 0, w: 1.02, d: 0.96, h: 1.0 }], seats: [{ x: 0, y: 0.545, z: -0.08, tail: -2, width: 0.29 }] };
}

/** A low two-seat futon sofa on a slatted wooden frame. Faces +Z. */
export function futon(k: Kit): Prop {
  const { s, mats } = k;
  const g = s.group(null, {}, 'futon');
  const frame = mats.wood(PALETTE.walnut), cover = mats.velvet(PALETTE.oxblood);
  const leg = s.turned([[0.02, 0], [0.032, 0.03], [0.026, 0.1], [0.04, 0.14]], 14);
  for (const x of [-0.95, 0.95]) for (const z of [-0.38, 0.38]) s.add(g, leg, frame, { x, z });
  s.add(g, s.rbox(2.06, 0.07, 0.94, 0.02), frame, { y: 0.175 });
  for (let i = 0; i < 9; i++) s.add(g, s.rbox(0.14, 0.02, 0.9, 0.008), frame, { x: -0.92 + i * 0.23, y: 0.22 });
  s.add(g, s.rbox(2.06, 0.5, 0.06, 0.02), frame, { y: 0.47, z: -0.45, rx: -0.1 });
  // Seat and back cushions: two of each, so the seam reads as two places.
  for (const x of [-0.5, 0.5]) {
    s.add(g, s.rbox(0.99, 0.2, 0.84, 0.075), cover, { x, y: 0.33, z: 0.03 });
    s.add(g, s.rbox(0.97, 0.46, 0.2, 0.09), cover, { x, y: 0.66, z: -0.32, rx: -0.2 });
  }
  const bolster = worldUV(s.capsule(0.1, 0.62, 6, 16));
  for (const x of [-0.96, 0.96]) s.add(g, bolster, cover, { x, y: 0.5, z: 0.02, rx: Math.PI / 2 });
  // One throw pillow in the middle, clear of both sitters and their tails.
  s.add(g, s.rbox(0.36, 0.34, 0.13, 0.06), mats.velvet(PALETTE.mustard), { x: 0, y: 0.6, z: -0.15, rx: -0.42, rz: 0.1 });
  return {
    object: g,
    boxes: [{ x: 0, z: 0, w: 2.16, d: 1.0, h: 0.9 }],
    seats: [{ x: -0.5, y: 0.43, z: -0.02, tail: 1, width: 0.45 }, { x: 0.5, y: 0.43, z: -0.02, tail: -1, width: 0.45 }],
  };
}

export interface GramophoneProp extends Prop {
  /** The record on the turntable: it turns, so it is kept out of the merge. */
  record: Mesh;
}

/** A horn gramophone on its cabinet. Faces +Z. */
export function gramophone(k: Kit): GramophoneProp {
  const { s, mats, scene } = k;
  const g = s.group(null, {}, 'gramophone');
  const cab = mats.wood(PALETTE.walnut), box = mats.wood(PALETTE.mahogany, 0.9);
  const leg = s.turned([[0.02, 0], [0.03, 0.03], [0.024, 0.2], [0.036, 0.26]], 12);
  for (const x of [-0.27, 0.27]) for (const z of [-0.27, 0.27]) s.add(g, leg, cab, { x, z });
  s.add(g, s.rbox(0.66, 0.46, 0.66, 0.02), cab, { y: 0.49 });
  s.add(g, s.rbox(0.7, 0.035, 0.7, 0.012), cab, { y: 0.735 });
  for (const side of [-1, 1]) s.add(g, s.rbox(0.24, 0.3, 0.012, 0.005), mats.wood(PALETTE.mahogany), { x: side * 0.15, y: 0.49, z: 0.332 });
  s.add(g, s.turned([[0, 0], [0.012, 0], [0.016, 0.012], [0, 0.02]], 10), mats.brass, { x: -0.03, y: 0.5, z: 0.345, rx: Math.PI / 2 });

  s.add(g, s.rbox(0.46, 0.15, 0.46, 0.02), box, { y: 0.83 });
  s.add(g, s.cylinder(0.19, 0.19, 0.012, 32), mats.velvet(PALETTE.green), { y: 0.911 });
  const vinyl = pbr(scene, 'vinyl', { color: lin(0x0c0a09), roughness: 0.32, metalness: 0.2 });
  const record = s.add(g, s.cylinder(0.175, 0.175, 0.006, 40), vinyl, { y: 0.921 });
  data(record).dynamic = true;
  s.add(record, s.cylinder(0.055, 0.055, 0.007, 24), mats.felt(PALETTE.oxblood), { y: 0.001, cast: false });
  s.add(g, s.cylinder(0.006, 0.006, 0.03, 8), mats.brass, { y: 0.93 });

  // Tone arm and horn.
  s.add(g, s.turned([[0.03, 0], [0.03, 0.03], [0.014, 0.05], [0.014, 0.12]], 12), mats.brass, { x: -0.17, y: 0.905, z: -0.16 });
  s.add(g, s.cylinder(0.009, 0.012, 0.25, 8), mats.brass, { x: -0.08, y: 0.99, z: -0.09, rz: Math.PI / 2, ry: -0.6 });
  s.add(g, s.rbox(0.04, 0.03, 0.05, 0.008), mats.iron, { x: 0.02, y: 0.975, z: -0.02 });
  const flare: [number, number][] = [];
  for (let i = 0; i <= 14; i++) { const t = i / 14; flare.push([0.022 + 0.33 * Math.pow(t, 2.3), t * 0.6]); }
  // The brass, seen from inside the horn too (src: a double-sided clone of the library's brass).
  const hornMat = mats.brass.clone('horn') as PBRMaterial;
  hornMat.backFaceCulling = false; hornMat.twoSidedLighting = true;
  s.add(g, s.turned(flare, 32), hornMat, { x: -0.17, y: 1.02, z: -0.16, rx: 0.95, rz: -0.38 });
  s.add(g, s.cylinder(0.006, 0.006, 0.12, 6), mats.brass, { x: 0.25, y: 0.83, z: 0.05, rz: Math.PI / 2 });
  s.add(g, s.turned([[0, 0], [0.014, 0.004], [0.014, 0.03], [0, 0.034]], 8), box, { x: 0.31, y: 0.8, z: 0.05 });

  return { object: g, boxes: [{ x: 0, z: 0, w: 0.76, d: 0.76, h: 1.5 }], seats: [], record };
}

/** A pedestal table with a rotary telephone. */
export function phoneTable(k: Kit): Prop {
  const { s, mats } = k;
  const g = s.group(null, {}, 'phoneTable');
  const wood = mats.wood(PALETTE.mahogany, 0.9);
  s.add(g, s.turned([[0, 0], [0.2, 0], [0.21, 0.02], [0.1, 0.05], [0.035, 0.09], [0.05, 0.2], [0.028, 0.34], [0.045, 0.52], [0.03, 0.64], [0.06, 0.69], [0, 0.69]], 20), wood);
  s.add(g, s.turned([[0, 0], [0.3, 0], [0.31, 0.012], [0.3, 0.028], [0, 0.028]], 32), wood, { y: 0.69 });
  s.add(g, s.cylinder(0.2, 0.2, 0.004, 28), mats.felt(PALETTE.cream), { y: 0.72, cast: false });

  const phone = s.group(g, { x: 0.02, y: 0.722, z: 0, ry: 0.5 }, 'phone');
  s.add(phone, s.rbox(0.2, 0.07, 0.16, 0.03), mats.bakelite, { y: 0.035 });
  s.add(phone, s.rbox(0.14, 0.05, 0.12, 0.025), mats.bakelite, { y: 0.085, z: -0.01 });
  s.add(phone, s.cylinder(0.052, 0.052, 0.012, 24), mats.paper, { y: 0.05, z: 0.06, rx: 1.0 });
  for (let i = 0; i < 10; i++) {
    const a = 0.6 + (i / 10) * 5.1;
    s.add(phone, s.cylinder(0.007, 0.007, 0.014, 8), mats.bakelite, { x: Math.cos(a) * 0.036, y: 0.05 + Math.sin(a) * 0.02, z: 0.062 + Math.sin(a) * 0.03, rx: 1.0, cast: false });
  }
  for (const side of [-1, 1]) s.add(phone, s.rbox(0.02, 0.04, 0.05, 0.008), mats.bakelite, { x: side * 0.06, y: 0.125, z: -0.01 });
  s.add(phone, s.capsule(0.016, 0.16, 4, 10), mats.bakelite, { y: 0.158, z: -0.01, rz: Math.PI / 2 });
  for (const side of [-1, 1]) s.add(phone, s.sphere(0.03, 14, 10), mats.bakelite, { x: side * 0.1, y: 0.15, z: -0.01 });
  return { object: g, boxes: [{ x: 0, z: 0, w: 0.62, d: 0.62, h: 0.9 }], seats: [] };
}
