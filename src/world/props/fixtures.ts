import { CanvasTexture, CircleGeometry, CylinderGeometry, Group, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, TorusGeometry, type Mesh } from 'three';
import { add, drape, rbox, turned } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import { mergeStatic } from '../../render/merge';
import { DOOR, DOORWAY } from '../layout';
import { PALETTE } from '../prop';
import { nightView } from './outside';

/** The front door, which opens into the room. */
export interface FrontDoor {
  /** The frame, the lining through the wall, the sill and the leaf. Origin on the floor at the room's face of the wall, facing into the room (+Z). */
  object: Group;
  /**
   * The leaf's outer face, for fixing things to: as seen from the street, x runs right, y up,
   * and z out toward the street. Origin at the foot of the leaf, in the middle. It swings with the leaf.
   */
  outside: Group;
  /** Swings the leaf: 0 shut, 1 open wide into the room. */
  setOpen(t: number): void;
}

/**
 * How far the leaf swings, open wide: most of the way back to the wall, where it is out of the
 * way of anyone coming in or standing by the door, and clear of the mirror beside it.
 */
const SWING = 2.6;

/**
 * A panelled front door on hinges, in its frame. It hangs on the side of the mirror and swings
 * back toward it, out of the way; the handle is on the left as you come in.
 */
export function frontDoor(mats: Materials): FrontDoor {
  const g = new Group();
  const frame = mats.wood(PALETTE.walnut), leaf = mats.wood(PALETTE.mahogany, 0.8);
  const W = DOOR.w, H = DOOR.h, T = 0.045, depth = DOORWAY.depth;
  // The architrave round the doorway on the room's side.
  for (const s of [-1, 1]) add(g, rbox(0.13, H + 0.1, 0.07, 0.015), frame, { x: s * (W / 2 + 0.065), y: (H + 0.1) / 2, z: 0.035 });
  add(g, rbox(W + 0.34, 0.15, 0.085, 0.015), frame, { y: H + 0.075, z: 0.0425 });
  add(g, rbox(W + 0.44, 0.04, 0.11, 0.012), frame, { y: H + 0.17, z: 0.055 });
  // The lining: boards round the opening right through the wall, the stop the leaf shuts against
  // on the street side, and an oak sill underfoot.
  const lining = W + 0.05;
  for (const s of [-1, 1]) {
    add(g, rbox(0.025, H + 0.025, depth, 0.004), frame, { x: s * (W / 2 + 0.0125), y: (H + 0.025) / 2, z: -depth / 2 });
    add(g, rbox(0.014, H, 0.016, 0.003), frame, { x: s * (W / 2 - 0.007), y: H / 2, z: -0.0125 - T - 0.008 });
  }
  add(g, rbox(lining, 0.025, depth, 0.004), frame, { y: H + 0.0125, z: -depth / 2 });
  add(g, rbox(W, 0.014, 0.016, 0.003), frame, { y: H - 0.007, z: -0.0125 - T - 0.008 });
  add(g, rbox(lining, 0.02, depth + 0.03, 0.006), frame, { y: 0.01, z: -depth / 2 + 0.015 });

  // The leaf turns on its hinge edge, at the room's face of the leaf, so it swings into the room.
  // Its parts are laid out from the hinge, toward -x.
  const hinge = new Group();
  hinge.position.set(W / 2, 0, -0.0125);
  hinge.userData.dynamic = true;
  g.add(hinge);
  add(hinge, rbox(W - 0.004, H - 0.004, T, 0.008), leaf, { x: -W / 2, y: H / 2, z: -T / 2 });
  // Four raised panels on the room's side; on the street side, one smooth sunk board for the plates.
  for (const [y, h] of [[1.5, 0.86], [0.56, 0.72]] as const) for (const s of [-1, 1]) {
    add(hinge, rbox(0.34, h, 0.02, 0.01), leaf, { x: -W / 2 + s * 0.22, y, z: 0.0055 });
    add(hinge, rbox(0.24, h - 0.1, 0.014, 0.008), leaf, { x: -W / 2 + s * 0.22, y, z: 0.0175 });
  }
  for (const s of [-1, 1]) {
    add(hinge, rbox(0.03, 1.86, 0.016, 0.006), leaf, { x: -W / 2 + s * 0.385, y: 1.05, z: -T - 0.006 });
    add(hinge, rbox(0.8, 0.03, 0.016, 0.006), leaf, { x: -W / 2, y: 1.05 + s * 0.915, z: -T - 0.006 });
  }
  // A knob each side, on the edge away from the hinges.
  for (const side of [1, -1]) {
    const z = side > 0 ? 0 : -T;
    add(hinge, rbox(0.05, 0.2, 0.008, 0.003), mats.brass, { x: -W + 0.09, y: 1.02, z: z + side * 0.0045 });
    add(hinge, turned([[0, 0], [0.014, 0], [0.012, 0.03], [0.03, 0.045], [0.032, 0.065], [0, 0.075]], 16), mats.brass, { x: -W + 0.09, y: 1.04, z: z + side * 0.0075, rx: side * Math.PI / 2 });
  }
  for (const y of [0.25, H - 0.25]) add(hinge, rbox(0.012, 0.1, 0.03, 0.002), mats.brass, { x: -0.004, y, z: -T / 2 });

  const outside = new Group();
  outside.position.set(-W / 2, 0, -T - 0.012);
  outside.rotation.y = Math.PI;
  hinge.add(outside);
  mergeStatic(g);
  return {
    object: g,
    outside,
    setOpen(t) {
      hinge.rotation.y = SWING * Math.min(1, Math.max(0, t));
    },
  };
}

/** A sash window at night with drawn-back curtains, looking out on the street. `yaw` is the way it will face once placed. Origin at the window's centre on the wall face. */
export function nightWindow(mats: Materials, yaw: number): Group {
  const g = new Group();
  const frame = mats.wood(PALETTE.cream, 0.3);
  const W = 1.3, H = 1.7;
  add(g, new PlaneGeometry(W, H), nightView(W, H, yaw), { z: 0.004, cast: false, receive: false });
  for (const s of [-1, 1]) {
    add(g, rbox(0.09, H + 0.18, 0.08, 0.012), frame, { x: s * (W / 2 + 0.045), z: 0.04 });
    add(g, rbox(W + 0.18, 0.09, 0.08, 0.012), frame, { y: s * (H / 2 + 0.045), z: 0.04 });
  }
  add(g, rbox(W, 0.05, 0.05, 0.008), frame, { z: 0.045 });
  for (const x of [-W / 6, W / 6]) add(g, rbox(0.03, H, 0.035, 0.006), frame, { x, z: 0.04 });
  for (const y of [-H / 4, H / 4]) add(g, rbox(W, 0.03, 0.035, 0.006), frame, { y, z: 0.04 });
  add(g, rbox(W + 0.34, 0.05, 0.2, 0.012), frame, { y: -H / 2 - 0.11, z: 0.09 });

  const cloth = mats.velvet(PALETTE.green);
  add(g, new CylinderGeometry(0.016, 0.016, W + 0.9, 10), mats.brass, { y: H / 2 + 0.24, z: 0.13, rz: Math.PI / 2 });
  for (const s of [-1, 1]) {
    add(g, drape(0.5, H + 0.75, 5, 0.05), cloth, { x: s * (W / 2 + 0.14), y: H / 2 + 0.23, z: 0.13 });
    add(g, turned([[0, 0], [0.03, 0.01], [0.036, 0.04], [0.02, 0.07], [0, 0.075]], 12), mats.brass, { x: s * (W / 2 + 0.47), y: H / 2 + 0.24, z: 0.13, rz: s * -Math.PI / 2 });
  }
  return g;
}

/** A framed oval portrait painted in sepia. `seed` picks the sitter. */
export function portrait(mats: Materials, seed: number, gilt: boolean): Group {
  const g = new Group();
  const W = 0.46, H = 0.58, t = 0.055;
  const mould = gilt ? mats.brass : mats.wood(PALETTE.walnut, 0.9);
  for (const s of [-1, 1]) {
    add(g, rbox(t, H + t * 2, 0.04, 0.012), mould, { x: s * (W / 2 + t / 2), z: 0.02 });
    add(g, rbox(W, t, 0.04, 0.012), mould, { y: s * (H / 2 + t / 2), z: 0.02 });
  }
  const c = document.createElement('canvas');
  c.width = 184; c.height = 232;
  const x = c.getContext('2d')!;
  x.fillStyle = '#cbb991'; x.fillRect(0, 0, c.width, c.height);
  const bg = x.createRadialGradient(92, 112, 20, 92, 116, 130);
  bg.addColorStop(0, '#8b7355'); bg.addColorStop(1, '#3a2c20');
  x.fillStyle = bg; x.beginPath(); x.ellipse(92, 116, 74, 98, 0, 0, Math.PI * 2); x.fill();
  const ears: [number, number, number][] = [[22, 26, 0], [14, 46, 0], [18, 34, 0.5], [20, 22, 0], [16, 30, 0.45], [13, 14, 0]];
  const [ew, eh, tilt] = ears[seed % ears.length];
  x.fillStyle = '#1f1711';
  for (const s of [-1, 1]) { x.save(); x.translate(92 + s * 30, 84); x.rotate(s * tilt); x.beginPath(); x.ellipse(0, -eh / 2, ew / 2, eh / 2 + 6, 0, 0, Math.PI * 2); x.fill(); x.restore(); }
  x.beginPath(); x.ellipse(92, 116, 40, 38, 0, 0, Math.PI * 2); x.fill();
  x.beginPath(); x.ellipse(92, 214, 62, 62, 0, 0, Math.PI * 2); x.fill();
  x.fillStyle = 'rgba(230,214,170,.5)';
  for (const s of [-1, 1]) { x.beginPath(); x.arc(92 + s * 14, 110, 3.2, 0, Math.PI * 2); x.fill(); }
  const tex = new CanvasTexture(c); tex.colorSpace = SRGBColorSpace;
  add(g, new PlaneGeometry(W, H), new MeshStandardMaterial({ map: tex, roughness: 0.7 }), { z: 0.012, cast: false });
  return g;
}

export interface ProjectorProp {
  object: Group;
  /** Where the light leaves the lens, in the prop's own space. */
  lens: [number, number, number];
  /** Sets how bright the lens glows and how fast the reels turn, 0..1. */
  run(level: number, dt: number): void;
}

/** A film projector on a bracketed shelf. Origin at the shelf's wall edge; faces +Z. */
export function projector(mats: Materials): ProjectorProp {
  const g = new Group();
  const wood = mats.wood(PALETTE.walnut);
  add(g, rbox(0.9, 0.04, 0.46, 0.012), wood, { z: 0.23 });
  for (const s of [-1, 1]) add(g, rbox(0.04, 0.26, 0.3, 0.012), wood, { x: s * 0.36, y: -0.14, z: 0.16 });
  add(g, rbox(0.3, 0.26, 0.36, 0.03), mats.iron, { y: 0.17, z: 0.22 });
  add(g, rbox(0.2, 0.1, 0.2, 0.02), mats.iron, { y: 0.35, z: 0.16 });
  add(g, turned([[0.05, 0], [0.058, 0.02], [0.05, 0.1], [0.062, 0.12], [0.062, 0.15]], 20), mats.brass, { y: 0.17, z: 0.4, rx: Math.PI / 2 });
  const lensMat = mats.glow(0xfff1d6, 0);
  add(g, new CircleGeometry(0.048, 20), lensMat, { y: 0.17, z: 0.552, cast: false, receive: false });
  const reels: Mesh[] = [];
  for (const z of [0.08, 0.36]) {
    const reel = add(g, new TorusGeometry(0.15, 0.012, 8, 32), mats.iron, { x: 0.165, y: 0.45, z, ry: Math.PI / 2 });
    reel.userData.dynamic = true;
    add(reel, new CylinderGeometry(0.035, 0.035, 0.03, 14), mats.iron, { rx: Math.PI / 2 });
    for (let i = 0; i < 3; i++) add(reel, rbox(0.29, 0.02, 0.008, 0.003), mats.iron, { rz: (i * Math.PI) / 3 });
    add(reel, new CylinderGeometry(0.11, 0.11, 0.018, 24), mats.bakelite, { rx: Math.PI / 2 });
    reels.push(reel);
  }
  return {
    object: g,
    lens: [0, 0.17, 0.56],
    run(level, dt) {
      lensMat.color.setRGB(1, 0.94, 0.82).multiplyScalar(8 * level);
      reels.forEach((r, i) => (r.rotation.x += dt * level * (i ? 5 : -5)));
    },
  };
}
