import { CircleGeometry, CylinderGeometry, Group, ImageBitmapLoader, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, Texture, TorusGeometry, type Mesh } from 'three';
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

  // The sill stands out to SILL_FRONT; the rod holds the curtains clear in front of it, as a rod's
  // brackets do, so the cloth falls past the sill's ends instead of through them.
  const SILL_FRONT = 0.09 + 0.2 / 2, FOLDS = 0.05, HANG = SILL_FRONT + FOLDS / 2 + 0.03;
  const cloth = mats.velvet(PALETTE.green);
  add(g, new CylinderGeometry(0.016, 0.016, W + 0.9, 10), mats.brass, { y: H / 2 + 0.24, z: HANG, rz: Math.PI / 2 });
  for (const s of [-1, 1]) {
    add(g, rbox(0.02, 0.02, HANG, 0.004), mats.brass, { x: s * (W / 2 + 0.4), y: H / 2 + 0.24, z: HANG / 2 });
    add(g, drape(0.5, H + 0.75, 5, FOLDS), cloth, { x: s * (W / 2 + 0.14), y: H / 2 + 0.23, z: HANG });
    add(g, turned([[0, 0], [0.03, 0.01], [0.036, 0.04], [0.02, 0.07], [0, 0.075]], 12), mats.brass, { x: s * (W / 2 + 0.47), y: H / 2 + 0.24, z: HANG, rz: s * -Math.PI / 2 });
  }
  return g;
}

/**
 * The paintings on the house's walls: famous old masters, every one public domain (each checked on
 * Wikimedia Commons, 2026-12-17, licence "Public domain"), so the walls hold pictures a guest knows.
 * Each is a JPEG in public/paintings/, 1280 px on its long side (sharp from a step away). `aspect`
 * is the image's width over its height: the frame takes the painting's own shape, about 0.3 m² of
 * canvas whatever its shape.
 */
export const PAINTINGS = {
  starrynight: { aspect: 1.2636 }, nightwatch: { aspect: 1.2296 }, wave: { aspect: 1.4866 },
  pearl: { aspect: 0.8445 }, scream: { aspect: 0.8055 }, kiss: { aspect: 0.9961 },
  monalisa: { aspect: 0.6711 }, venus: { aspect: 1.592 }, gothic: { aspect: 0.8289 },
} as const;
export type Painting = keyof typeof PAINTINGS;
/** Every painting's picture, loaded before the rooms are built (loadPaintings). */
export type PaintingImages = Record<Painting, Texture>;
/** The canvas's area, m², and the moulding's width, m. */
const CANVAS = 0.3, MOULD = 0.055;

/**
 * Fetches and decodes every painting, the decoding off this thread (ImageBitmapLoader), flipped
 * there as three's textures expect, so both backends show it the right way up.
 */
export async function loadPaintings(base: string): Promise<PaintingImages> {
  const loader = new ImageBitmapLoader().setOptions({ imageOrientation: 'flipY' });
  const names = Object.keys(PAINTINGS) as Painting[];
  const images = await Promise.all(names.map((name) => loader.loadAsync(`${base}paintings/${name}.jpg`)));
  const out = {} as PaintingImages;
  names.forEach((name, i) => {
    const tex = new Texture(images[i]);
    tex.flipY = false;
    tex.colorSpace = SRGBColorSpace;
    // Seen at a slant along the walls: filtered across the slant, not smeared.
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    out[name] = tex;
  });
  return out;
}

/** A painting's canvas size, metres. */
function canvasSize(which: Painting): { w: number; h: number } {
  const a = PAINTINGS[which].aspect;
  return { w: Math.sqrt(CANVAS * a), h: Math.sqrt(CANVAS / a) };
}

/** A painting's frame, outside the moulding, metres: what its picture lamp is sized to. */
export function framed(which: Painting): { w: number; h: number } {
  const { w, h } = canvasSize(which);
  return { w: w + 2 * MOULD, h: h + 2 * MOULD };
}

/** A framed painting, its face at +Z, its middle at the origin. */
export function painting(mats: Materials, images: PaintingImages, which: Painting, gilt: boolean): Group {
  const g = new Group();
  const { w: W, h: H } = canvasSize(which), t = MOULD;
  const mould = gilt ? mats.brass : mats.wood(PALETTE.walnut, 0.9);
  for (const s of [-1, 1]) {
    add(g, rbox(t, H + t * 2, 0.04, 0.012), mould, { x: s * (W / 2 + t / 2), z: 0.02 });
    add(g, rbox(W, t, 0.04, 0.012), mould, { y: s * (H / 2 + t / 2), z: 0.02 });
  }
  // Varnished oil: a soft sheen, not a matt print.
  add(g, new PlaneGeometry(W, H), new MeshStandardMaterial({ map: images[which], roughness: 0.45 }), { z: 0.012, cast: false });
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
