import { CanvasTexture, CylinderGeometry, Group, MeshBasicMaterial, NearestFilter, SphereGeometry, SRGBColorSpace } from 'three';
import { add, rbox, turned } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import { PALETTE, type Prop } from '../prop';

export interface TvProp extends Prop {
  /** Redraws the static. `level` 0..1 is the tube's brightness. */
  flicker(level: number): void;
  /** Shows the music programme: bars that bounce with the tune. `pulse` 0..1 is how fresh the beat is. */
  programme(level: number, time: number, pulse: number): void;
}

/** A 1960s wood-cabinet television on splayed legs. Faces +Z. */
export function tv(mats: Materials): TvProp {
  const g = new Group();
  const wood = mats.wood(PALETTE.oak, 0.8);
  const leg = new CylinderGeometry(0.03, 0.016, 0.34, 10);
  for (const x of [-1, 1]) for (const z of [-1, 1]) add(g, leg, mats.wood(PALETTE.walnut), { x: x * 0.48, y: 0.16, z: z * 0.16, rz: x * -0.16, rx: z * 0.16 });
  add(g, rbox(1.2, 0.62, 0.46, 0.04), wood, { y: 0.64 });
  add(g, rbox(0.7, 0.5, 0.03, 0.02), mats.bakelite, { x: -0.2, y: 0.64, z: 0.232 });

  const canvas = document.createElement('canvas');
  canvas.width = 64; canvas.height = 48;
  const ctx = canvas.getContext('2d')!;
  const tex = new CanvasTexture(canvas);
  tex.magFilter = NearestFilter; tex.colorSpace = SRGBColorSpace;
  const tube = new MeshBasicMaterial({ map: tex });
  const glass = new SphereGeometry(0.9, 24, 16, Math.PI / 2 - 0.36, 0.72, Math.PI / 2 - 0.26, 0.52);
  add(g, glass, tube, { x: -0.2, y: 0.64, z: -0.63, cast: false });

  add(g, rbox(0.3, 0.5, 0.02, 0.01), mats.felt(PALETTE.cream), { x: 0.4, y: 0.64, z: 0.236 });
  const knob = turned([[0, 0], [0.04, 0], [0.042, 0.012], [0.03, 0.03], [0, 0.032]], 16);
  for (const y of [0.76, 0.62]) add(g, knob, mats.brass, { x: 0.4, y, z: 0.246, rx: Math.PI / 2 });
  add(g, turned([[0, 0], [0.05, 0], [0.04, 0.02], [0, 0.025]], 14), mats.bakelite, { y: 0.95 });
  for (const s of [-1, 1]) add(g, new CylinderGeometry(0.004, 0.004, 0.5, 6), mats.brass, { x: s * 0.11, y: 1.18, rz: s * -0.42 });

  const image = ctx.createImageData(64, 48);
  return {
    object: g,
    boxes: [{ x: 0, z: 0, w: 1.3, d: 0.6, h: 1.0 }],
    seats: [],
    programme(level: number, time: number, pulse: number) {
      ctx.fillStyle = '#10131c'; ctx.fillRect(0, 0, 64, 48);
      for (let i = 0; i < 9; i++) {
        const h = 6 + (14 + 12 * pulse) * (0.5 + 0.5 * Math.sin(time * (2.1 + i * 0.37) + i * 1.7));
        ctx.fillStyle = i % 3 === 0 ? '#e9b45a' : '#cfc7b2';
        ctx.fillRect(5 + i * 6, 42 - h, 4, h);
      }
      // A little snow over the picture: it is still an old set.
      ctx.fillStyle = 'rgba(255,255,255,.14)';
      for (let i = 0; i < 40; i++) ctx.fillRect(Math.random() * 64, Math.random() * 48, 1, 1);
      tex.needsUpdate = true;
      tube.color.setScalar(0.05 + 1.5 * level);
    },
    flicker(level: number) {
      const d = image.data;
      for (let i = 0; i < d.length; i += 4) {
        const v = Math.random() * 190 + 40;
        d[i] = v; d[i + 1] = v * 0.97; d[i + 2] = v * 0.9; d[i + 3] = 255;
      }
      ctx.putImageData(image, 0, 0);
      tex.needsUpdate = true;
      tube.color.setScalar(0.05 + 1.5 * level);
    },
  };
}
