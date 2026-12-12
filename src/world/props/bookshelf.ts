import { Group } from 'three';
import { seeded } from '../../core/math';
import { add, rbox, turned } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import { PALETTE, type Prop } from '../prop';

/** A tall bookcase. Its books are generated from a fixed seed, so they never change. Faces +Z. */
export function bookshelf(mats: Materials): Prop {
  const g = new Group();
  const wood = mats.wood(PALETTE.walnut);
  const W = 1.7, H = 2.15, D = 0.36;
  add(g, rbox(W, H, 0.02, 0.006), mats.wood(PALETTE.soot, 0.1), { y: H / 2, z: -D / 2 + 0.01 });
  for (const s of [-1, 1]) add(g, rbox(0.045, H, D, 0.01), wood, { x: s * (W / 2 - 0.022), y: H / 2 });
  add(g, rbox(W + 0.08, 0.06, D + 0.05, 0.02), wood, { y: H + 0.03 });
  add(g, rbox(W, 0.1, D, 0.01), wood, { y: 0.05 });

  const rnd = seeded(1925);
  const cloths = [PALETTE.oxblood, PALETTE.green, PALETTE.mustard, PALETTE.navy, PALETTE.cream, 0x5a4a3a, 0x3a2a22];
  const shelves = 5, gap = (H - 0.1) / shelves;
  for (let r = 0; r < shelves; r++) {
    const base = 0.1 + r * gap;
    if (r > 0) add(g, rbox(W - 0.09, 0.03, D - 0.03, 0.008), wood, { y: base - 0.015 });
    let x = -W / 2 + 0.06;
    while (x < W / 2 - 0.12) {
      const roll = rnd();
      if (roll < 0.08) { x += 0.1 + rnd() * 0.12; continue; }
      if (roll < 0.12 && r > 0) {
        add(g, turned([[0, 0], [0.04, 0], [0.05, 0.03], [0.02, 0.08], [0.045, 0.15], [0.03, 0.2], [0, 0.21]], 14), mats.brass, { x: x + 0.06, y: base });
        x += 0.14;
        continue;
      }
      const w = 0.028 + rnd() * 0.04, h = gap * (0.55 + rnd() * 0.33), d = 0.2 + rnd() * 0.07;
      const lean = rnd() < 0.1 ? (rnd() - 0.5) * 0.3 : 0;
      const cover = mats.felt(cloths[Math.floor(rnd() * cloths.length)]);
      const book = add(g, rbox(w, h, d, 0.005), cover, { x: x + w / 2, y: base + h / 2 + Math.abs(lean) * 0.01, z: -0.02 + (rnd() - 0.5) * 0.03, rz: lean });
      if (rnd() < 0.45) add(book, rbox(w + 0.002, 0.012, 0.004, 0.001), mats.brass, { y: h * 0.28, z: d / 2, cast: false });
      x += w + 0.004 + Math.abs(lean) * 0.08;
    }
  }
  return { object: g, boxes: [{ x: 0, z: 0, w: W + 0.1, d: D + 0.1, h: H }], seats: [] };
}
