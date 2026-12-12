import { seeded } from '../../core/math';

/** Value noise that repeats exactly, so textures made from it tile without seams. */
export class TileNoise {
  private table: Float32Array;
  private static readonly SIZE = 256;

  constructor(seed: number) {
    const rnd = seeded(seed);
    this.table = new Float32Array(TileNoise.SIZE * TileNoise.SIZE);
    for (let i = 0; i < this.table.length; i++) this.table[i] = rnd();
  }

  private at(ix: number, iy: number, px: number, py: number): number {
    const x = ((ix % px) + px) % px;
    const y = ((iy % py) + py) % py;
    return this.table[((y * 57 + x * 131) & 0xffff) % this.table.length];
  }

  /** Smooth noise in 0..1. `px`, `py` are the repeat periods in lattice cells. */
  value(x: number, y: number, px: number, py: number): number {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = this.at(ix, iy, px, py), b = this.at(ix + 1, iy, px, py);
    const c = this.at(ix, iy + 1, px, py), d = this.at(ix + 1, iy + 1, px, py);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  }

  /** Layered noise in 0..1. `u`, `v` in 0..1 map onto `px` by `py` cells. */
  fbm(u: number, v: number, px: number, py: number, octaves = 4): number {
    let sum = 0, amp = 0.5, norm = 0, fx = px, fy = py;
    for (let o = 0; o < octaves; o++) {
      sum += this.value(u * fx, v * fy, fx, fy) * amp;
      norm += amp;
      amp *= 0.5; fx *= 2; fy *= 2;
    }
    return sum / norm;
  }
}

/** Cheap repeatable hash of two integers, 0..1. */
export function hash2(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
