// The things fixed to the house's walls (src/world/props/fixtures.ts): the front door, the
// cinema's window onto the night, the paintings, and the projector on its shelf.
import { Animation, Color3, Quaternion, Texture, Vector3, type Mesh, type TransformNode } from '@babylonjs/core';
import { DOOR, DOORWAY } from '../../src/world/layout';
import { data, euler } from '../render/geometry';
import { pbr } from '../render/materials';
import { mergeStatic } from '../render/merge';
import { nightCanvases } from '../render/canvases';
import { nightViewMaterial } from '../render/shaders';
import { PALETTE, type Kit } from './kit';

/** The front door, which opens into the room. */
export interface FrontDoor {
  /** The frame, the lining through the wall, the sill and the leaf. Origin on the floor at the room's face of the wall, facing into the room (+Z). */
  object: TransformNode;
  /** The leaf, turning on its hinge edge (kept out of the merge of the frame: it swings). */
  hinge: TransformNode;
  /**
   * The leaf's outer face, for fixing things to: as seen from the street, x runs right, y up,
   * and z out toward the street. Origin at the foot of the leaf, in the middle. It swings with the leaf.
   */
  outside: TransformNode;
  /** How far the leaf is open, 0 shut to 1 wide: settable, and animatable by a Babylon Animation on `open`. */
  open: number;
  /** Swings the leaf: 0 shut, 1 open wide into the room. */
  setOpen(t: number): void;
  /** Swings the leaf to `to` over `seconds` with a Babylon Animation. */
  swing(to: number, seconds: number): void;
}

/** How far the leaf swings, open wide: most of the way back to the wall, clear of the mirror beside it. */
const SWING = 2.6;

/** A panelled front door on hinges, in its frame. The handle is on the left as you come in. */
export function frontDoor(k: Kit): FrontDoor {
  const { s, mats, scene } = k;
  const g = s.group(null, {}, 'frontDoor');
  const frame = mats.wood(PALETTE.walnut), leaf = mats.wood(PALETTE.mahogany, 0.8);
  const W = DOOR.w, H = DOOR.h, T = 0.045, depth = DOORWAY.depth;
  // The architrave round the doorway on the room's side.
  for (const side of [-1, 1]) s.add(g, s.rbox(0.13, H + 0.1, 0.07, 0.015), frame, { x: side * (W / 2 + 0.065), y: (H + 0.1) / 2, z: 0.035 });
  s.add(g, s.rbox(W + 0.34, 0.15, 0.085, 0.015), frame, { y: H + 0.075, z: 0.0425 });
  s.add(g, s.rbox(W + 0.44, 0.04, 0.11, 0.012), frame, { y: H + 0.17, z: 0.055 });
  // The lining through the wall, the stop the leaf shuts against, and an oak sill underfoot.
  const lining = W + 0.05;
  for (const side of [-1, 1]) {
    s.add(g, s.rbox(0.025, H + 0.025, depth, 0.004), frame, { x: side * (W / 2 + 0.0125), y: (H + 0.025) / 2, z: -depth / 2 });
    s.add(g, s.rbox(0.014, H, 0.016, 0.003), frame, { x: side * (W / 2 - 0.007), y: H / 2, z: -0.0125 - T - 0.008 });
  }
  s.add(g, s.rbox(lining, 0.025, depth, 0.004), frame, { y: H + 0.0125, z: -depth / 2 });
  s.add(g, s.rbox(W, 0.014, 0.016, 0.003), frame, { y: H - 0.007, z: -0.0125 - T - 0.008 });
  s.add(g, s.rbox(lining, 0.02, depth + 0.03, 0.006), frame, { y: 0.01, z: -depth / 2 + 0.015 });

  // The leaf turns on its hinge edge, at the room's face of the leaf, so it swings into the room.
  // Its parts are laid out from the hinge, toward -x.
  const hinge = s.group(g, { x: W / 2, y: 0, z: -0.0125 }, 'hinge');
  data(hinge).dynamic = true;
  s.add(hinge, s.rbox(W - 0.004, H - 0.004, T, 0.008), leaf, { x: -W / 2, y: H / 2, z: -T / 2 });
  // Four raised panels on the room's side; on the street side, one smooth sunk board for the plates.
  for (const [y, h] of [[1.5, 0.86], [0.56, 0.72]] as const) for (const side of [-1, 1]) {
    s.add(hinge, s.rbox(0.34, h, 0.02, 0.01), leaf, { x: -W / 2 + side * 0.22, y, z: 0.0055 });
    s.add(hinge, s.rbox(0.24, h - 0.1, 0.014, 0.008), leaf, { x: -W / 2 + side * 0.22, y, z: 0.0175 });
  }
  for (const side of [-1, 1]) {
    s.add(hinge, s.rbox(0.03, 1.86, 0.016, 0.006), leaf, { x: -W / 2 + side * 0.385, y: 1.05, z: -T - 0.006 });
    s.add(hinge, s.rbox(0.8, 0.03, 0.016, 0.006), leaf, { x: -W / 2, y: 1.05 + side * 0.915, z: -T - 0.006 });
  }
  // A knob each side, on the edge away from the hinges.
  for (const side of [1, -1]) {
    const z = side > 0 ? 0 : -T;
    s.add(hinge, s.rbox(0.05, 0.2, 0.008, 0.003), mats.brass, { x: -W + 0.09, y: 1.02, z: z + side * 0.0045 });
    s.add(hinge, s.turned([[0, 0], [0.014, 0], [0.012, 0.03], [0.03, 0.045], [0.032, 0.065], [0, 0.075]], 16), mats.brass, { x: -W + 0.09, y: 1.04, z: z + side * 0.0075, rx: side * Math.PI / 2 });
  }
  for (const y of [0.25, H - 0.25]) s.add(hinge, s.rbox(0.012, 0.1, 0.03, 0.002), mats.brass, { x: -0.004, y, z: -T / 2 });

  const outside = s.group(hinge, { x: -W / 2, y: 0, z: -T - 0.012, ry: Math.PI }, 'doorOutside');
  data(outside).dynamic = true;
  // The leaf's parts move together: merged among themselves, under the hinge.
  mergeStatic(hinge);
  mergeStatic(g);
  let open = 0;
  const door: FrontDoor = {
    object: g,
    hinge,
    outside,
    get open() { return open; },
    set open(t: number) { door.setOpen(t); },
    setOpen(t) {
      open = Math.min(1, Math.max(0, t));
      hinge.rotationQuaternion = euler(0, SWING * open, 0);
    },
    swing(to, seconds) {
      scene.stopAnimation(door, 'doorSwing');
      Animation.CreateAndStartAnimation('doorSwing', door, 'open', 60, Math.max(1, Math.round(seconds * 60)), open, to, Animation.ANIMATIONLOOPMODE_CONSTANT, undefined, undefined, scene);
    },
  };
  return door;
}

/**
 * A sash window at night with drawn-back curtains, looking out on the street. `yaw` is the way it
 * will face once placed. Origin at the window's centre on the wall face.
 */
export function nightWindow(k: Kit, yaw: number): TransformNode {
  const { s, mats, scene } = k;
  const g = s.group(null, {}, 'nightWindow');
  const frame = mats.wood(PALETTE.cream, 0.3);
  const W = 1.3, H = 1.7;
  const { sky, street } = nightCanvases(scene);
  const view = nightViewMaterial(scene, sky, street, W, H, yaw);
  k.still(view);
  s.add(g, s.plane(W, H), view, { z: 0.004, cast: false, receive: false });
  for (const side of [-1, 1]) {
    s.add(g, s.rbox(0.09, H + 0.18, 0.08, 0.012), frame, { x: side * (W / 2 + 0.045), z: 0.04 });
    s.add(g, s.rbox(W + 0.18, 0.09, 0.08, 0.012), frame, { y: side * (H / 2 + 0.045), z: 0.04 });
  }
  s.add(g, s.rbox(W, 0.05, 0.05, 0.008), frame, { z: 0.045 });
  for (const x of [-W / 6, W / 6]) s.add(g, s.rbox(0.03, H, 0.035, 0.006), frame, { x, z: 0.04 });
  for (const y of [-H / 4, H / 4]) s.add(g, s.rbox(W, 0.03, 0.035, 0.006), frame, { y, z: 0.04 });
  s.add(g, s.rbox(W + 0.34, 0.05, 0.2, 0.012), frame, { y: -H / 2 - 0.11, z: 0.09 });

  // The sill stands out to SILL_FRONT; the rod holds the curtains clear in front of it, as a rod's
  // brackets do, so the cloth falls past the sill's ends instead of through them.
  const SILL_FRONT = 0.09 + 0.2 / 2, FOLDS = 0.05, HANG = SILL_FRONT + FOLDS / 2 + 0.03;
  const cloth = mats.velvet(PALETTE.green);
  s.add(g, s.cylinder(0.016, 0.016, W + 0.9, 10), mats.brass, { y: H / 2 + 0.24, z: HANG, rz: Math.PI / 2 });
  for (const side of [-1, 1]) s.add(g, s.rbox(0.02, 0.02, HANG, 0.004), mats.brass, { x: side * (W / 2 + 0.4), y: H / 2 + 0.24, z: HANG / 2 });
  const curtain = s.drape(0.5, H + 0.75, 5, FOLDS);
  const finial = s.turned([[0, 0], [0.03, 0.01], [0.036, 0.04], [0.02, 0.07], [0, 0.075]], 12);
  for (const side of [-1, 1]) {
    s.add(g, curtain, cloth, { x: side * (W / 2 + 0.14), y: H / 2 + 0.23, z: HANG });
    s.add(g, finial, mats.brass, { x: side * (W / 2 + 0.47), y: H / 2 + 0.24, z: HANG, rz: side * -Math.PI / 2 });
  }
  return g;
}

/**
 * The paintings on the house's walls: famous old masters, every one public domain (each checked on
 * Wikimedia Commons, 2026-12-17, licence "Public domain"), so the walls hold pictures a guest knows.
 * Each is a JPEG in babylon/public/paintings/, 1280 px on its long side (sharp from a step away),
 * loaded with mipmaps. `aspect` is the image's width over its height: the frame takes the painting's
 * own shape, about 0.3 m² of canvas whatever its shape.
 */
export const PAINTINGS = {
  starrynight: { aspect: 1.2636 }, nightwatch: { aspect: 1.2296 }, wave: { aspect: 1.4866 },
  pearl: { aspect: 0.8445 }, scream: { aspect: 0.8055 }, kiss: { aspect: 0.9961 },
  monalisa: { aspect: 0.6711 }, venus: { aspect: 1.592 }, gothic: { aspect: 0.8289 },
} as const;
export type Painting = keyof typeof PAINTINGS;
/** The canvas's area, m², and the moulding's width, m. */
const CANVAS = 0.3, MOULD = 0.055;

/** A painting's canvas size, metres. */
export function canvasSize(which: Painting): { w: number; h: number } {
  const a = PAINTINGS[which].aspect;
  return { w: Math.sqrt(CANVAS * a), h: Math.sqrt(CANVAS / a) };
}

/** A painting's frame, outside the moulding, metres. */
export function framed(which: Painting): { w: number; h: number } {
  const { w, h } = canvasSize(which);
  return { w: w + 2 * MOULD, h: h + 2 * MOULD };
}

/** A framed painting, its face at +Z, its middle at the origin. */
export function painting(k: Kit, which: Painting, gilt: boolean): TransformNode {
  const { s, mats, scene } = k;
  const g = s.group(null, {}, 'painting');
  const { w: W, h: H } = canvasSize(which), t = MOULD;
  const mould = gilt ? mats.brass : mats.wood(PALETTE.walnut, 0.9);
  for (const side of [-1, 1]) {
    s.add(g, s.rbox(t, H + t * 2, 0.04, 0.012), mould, { x: side * (W / 2 + t / 2), z: 0.02 });
    s.add(g, s.rbox(W, t, 0.04, 0.012), mould, { y: side * (H / 2 + t / 2), z: 0.02 });
  }
  const picture = new Texture(`${import.meta.env.BASE_URL}paintings/${which}.jpg`, scene, { noMipmap: false, samplingMode: Texture.TRILINEAR_SAMPLINGMODE });
  picture.wrapU = picture.wrapV = Texture.CLAMP_ADDRESSMODE;
  picture.anisotropicFilteringLevel = 8;
  // Varnished oil: a soft sheen, not a matt print.
  const paint = pbr(scene, `painting ${which}`, { map: picture, roughness: 0.45 });
  s.add(g, s.plane(W, H), paint, { z: 0.012, cast: false });
  return g;
}

export interface ProjectorProp {
  object: TransformNode;
  /** Where the light leaves the lens, in the prop's own space. */
  lens: [number, number, number];
  /** The two reels, kept out of the merge: they turn. */
  reels: Mesh[];
  /** Sets how bright the lens glows and how fast the reels turn, 0..1. */
  run(level: number, dt: number): void;
}

/** A film projector on a bracketed shelf. Origin at the shelf's wall edge; faces +Z. */
export function projector(k: Kit): ProjectorProp {
  const { s, mats } = k;
  const g = s.group(null, {}, 'projector');
  const wood = mats.wood(PALETTE.walnut);
  s.add(g, s.rbox(0.9, 0.04, 0.46, 0.012), wood, { z: 0.23 });
  for (const side of [-1, 1]) s.add(g, s.rbox(0.04, 0.26, 0.3, 0.012), wood, { x: side * 0.36, y: -0.14, z: 0.16 });
  s.add(g, s.rbox(0.3, 0.26, 0.36, 0.03), mats.iron, { y: 0.17, z: 0.22 });
  s.add(g, s.rbox(0.2, 0.1, 0.2, 0.02), mats.iron, { y: 0.35, z: 0.16 });
  s.add(g, s.turned([[0.05, 0], [0.058, 0.02], [0.05, 0.1], [0.062, 0.12], [0.062, 0.15]], 20), mats.brass, { y: 0.17, z: 0.4, rx: Math.PI / 2 });
  const lensMat = mats.glow(0xfff1d6, 0);
  s.add(g, s.circle(0.048, 20), lensMat, { y: 0.17, z: 0.552, cast: false, receive: false });
  const reels: Mesh[] = [];
  const spoke = s.rbox(0.29, 0.02, 0.008, 0.003);
  for (const z of [0.08, 0.36]) {
    const reel = s.add(g, s.torus(0.15, 0.012, 8, 32), mats.iron, { x: 0.165, y: 0.45, z, ry: Math.PI / 2 });
    data(reel).dynamic = true;
    s.add(reel, s.cylinder(0.035, 0.035, 0.03, 14), mats.iron, { rx: Math.PI / 2 });
    for (let i = 0; i < 3; i++) s.add(reel, spoke, mats.iron, { rz: (i * Math.PI) / 3 });
    s.add(reel, s.cylinder(0.11, 0.11, 0.018, 24), mats.bakelite, { rx: Math.PI / 2 });
    // A reel turns as one: its parts merged under it.
    mergeStatic(reel);
    reels.push(reel);
  }
  const turn = new Vector3(1, 0, 0);
  let lensLevel = -1;
  return {
    object: g,
    lens: [0, 0.17, 0.56],
    reels,
    run(level, dt) {
      // A material change is a new snapshot recording (Kit.changed()), so only when the level moves.
      if (level !== lensLevel) { lensLevel = level; lensMat.albedoColor = new Color3(1, 0.94, 0.82).scale(8 * level); k.changed(); }
      // three's rotation.x += …: a turn about the parent's X, before the reel's own turn. Turning
      // reels are moving meshes (House.moving, pushed by SnapshotRenderingHelper.updateMesh), not a new recording.
      if (level > 0) reels.forEach((r, i) => { r.rotationQuaternion = Quaternion.RotationAxis(turn, dt * level * (i ? 5 : -5)).multiply(r.rotationQuaternion!); });
    },
  };
}
