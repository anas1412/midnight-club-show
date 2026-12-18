import {
  BackSide, BoxGeometry, CanvasTexture, CircleGeometry, ClampToEdgeWrapping, ConeGeometry, CylinderGeometry, ExtrudeGeometry, Group,
  IcosahedronGeometry, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, RepeatWrapping, Shape, SphereGeometry, SRGBColorSpace, Vector2,
  type Material,
  type PointLight,
} from 'three';
import { skipOcclusion } from '../render/layers';
import { seeded } from '../core/math';
import { add, rbox, turned, worldUV } from '../render/geometry';
import type { Materials } from '../render/materials/library';
import { mergeStatic } from '../render/merge';
import { DOORWAY, FACADE, WALL } from './layout';
import { PALETTE } from './prop';
import { paintSky } from './props/outside';

/** The room's inside face of the door wall, and the street face of the brick front laid against it. */
const INNER = 4, BACK = INNER + WALL, FRONT = BACK + FACADE;
/** The house: its width either side of the door, and the heights of its ground, eaves and ridge. */
const HALF = 5.3, GROUND = -0.34, EAVES = 6.6, RIDGE = 9.4, DEPTH = 4.3;
/** The garden's front wall, where the pavement starts. */
const GATE_Z = 11.2;

/** Where the street's things stand, for the camera to frame. */
export const STREET = {
  /** The name plate's middle, on the wall left of the door. */
  plate: { x: -1.12, y: 1.45, z: FRONT },
  front: FRONT,
  ground: GROUND,
  /** The garden gate, out on the pavement. */
  gate: { x: 0, z: GATE_Z },
};

export interface Exterior {
  group: Group;
  show(shown: boolean): void;
}

interface Rect { x0: number; x1: number; y0: number; y1: number }

/** The parts of a wall left once `holes` are cut out of it: strips between the holes' edges, each split round the holes in it. */
export function wallPieces(wall: Rect, holes: Rect[]): Rect[] {
  const xs = [...new Set([wall.x0, wall.x1, ...holes.flatMap((h) => [h.x0, h.x1])])].filter((x) => x >= wall.x0 && x <= wall.x1).sort((a, b) => a - b);
  const out: Rect[] = [];
  for (let i = 0; i + 1 < xs.length; i++) {
    const x0 = xs[i], x1 = xs[i + 1], mid = (x0 + x1) / 2;
    const cuts = holes.filter((h) => h.x0 < mid && h.x1 > mid).sort((a, b) => a.y0 - b.y0);
    let y = wall.y0;
    for (const h of cuts) {
      if (h.y0 > y) out.push({ x0, x1, y0: y, y1: h.y0 });
      y = Math.max(y, h.y1);
    }
    if (y < wall.y1) out.push({ x0, x1, y0: y, y1: wall.y1 });
  }
  return out;
}

/** A box from corner to corner in world space, its texture laid by world position so brick courses run on across pieces. */
function block(parent: Group, mat: Material, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, cast = true): Mesh {
  const geo = new BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return add(parent, worldUV(geo), mat, { cast });
}

/** A window lit from inside with its curtains drawn: warm light through cloth, the sash bars dark against it. */
function paintLitWindow(seed: number): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 192;
  const g = c.getContext('2d')!, r = seeded(seed);
  const light = g.createRadialGradient(64, 70, 10, 64, 90, 140);
  light.addColorStop(0, '#ffd9a0'); light.addColorStop(0.5, '#f0a55a'); light.addColorStop(1, '#8a4a22');
  g.fillStyle = light; g.fillRect(0, 0, 128, 192);
  // Two curtains drawn nearly shut, folds catching the lamp behind them; a brighter gap between.
  for (const side of [0, 1]) {
    const x0 = side ? 68 : 0, w = 60;
    for (let i = 0; i < 9; i++) {
      const x = x0 + (i / 9) * w, shade = 0.55 + r() * 0.3;
      g.fillStyle = `rgba(90,30,18,${shade * 0.55})`;
      g.fillRect(x, 0, w / 18, 192);
    }
  }
  g.fillStyle = 'rgba(255,236,190,.55)'; g.fillRect(60, 0, 8, 192);
  return finish(c);
}

/** The house name on enamel: what the club is called, and when to come. */
function paintNamePlate(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 768; c.height = 512;
  const g = c.getContext('2d')!;
  const enamel = g.createLinearGradient(0, 0, 0, 512);
  enamel.addColorStop(0, '#173a2c'); enamel.addColorStop(1, '#0c2219');
  g.fillStyle = '#b8923f'; g.fillRect(0, 0, 768, 512);
  g.fillStyle = enamel; g.fillRect(14, 14, 740, 484);
  g.strokeStyle = '#d9b25a'; g.lineWidth = 4; g.strokeRect(34, 34, 700, 444);
  g.lineWidth = 1.5; g.strokeRect(46, 46, 676, 420);
  for (const [x, y] of [[30, 30], [738, 30], [30, 482], [738, 482]]) {
    g.fillStyle = '#e6c878'; g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill();
    g.strokeStyle = '#6b5220'; g.lineWidth = 2; g.beginPath(); g.moveTo(x - 6, y - 6); g.lineTo(x + 6, y + 6); g.stroke();
  }
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  const letters = (text: string, y: number, font: string, spacing: string): void => {
    g.font = font;
    (g as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = spacing;
    g.fillStyle = '#05100b'; g.fillText(text, 384 + 2, y + 3);
    g.fillStyle = '#e2bd62'; g.fillText(text, 384, y);
  };
  letters('MIDNIGHT', 190, '700 100px Georgia, serif', '8px');
  letters('MOVIE CLUB', 306, '700 80px Georgia, serif', '6px');
  g.strokeStyle = '#d9b25a'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(200, 352); g.lineTo(568, 352); g.stroke();
  g.fillStyle = '#d9b25a'; g.beginPath(); g.moveTo(384, 344); g.lineTo(392, 352); g.lineTo(384, 360); g.lineTo(376, 352); g.fill();
  letters('Doors open at midnight', 416, 'italic 400 40px Georgia, serif', '1px');
  return finish(c);
}

function finish(c: HTMLCanvasElement): CanvasTexture {
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * The house from the street at night: its brick front with the door in it, windows lit behind
 * drawn curtains, the porch over the step, the name plate by the door, the front garden with its
 * path, wall and gate, trees and a street lamp, under the moon. Built round the room's doorway,
 * so walking out of the door is walking out onto the step.
 */
export function buildExterior(mats: Materials, porch: PointLight): Exterior {
  const group = new Group();
  const brick = mats.brick, stone = mats.stone, iron = mats.iron;
  const slate = new MeshStandardMaterial({ color: 0x272b33, roughness: 0.55, metalness: 0.1, envMapIntensity: 0.6 });
  const darkGlass = new MeshStandardMaterial({ color: 0x05070c, roughness: 0.12, metalness: 0.1, envMapIntensity: 0.35 });
  const sash = mats.wood(PALETTE.cream, 0.3);
  const leaves = new MeshStandardMaterial({ color: 0x14200f, roughness: 0.95, flatShading: true });
  const bark = mats.wood(0x2a1e16, 0.1);
  const grass = new MeshStandardMaterial({ color: 0x18230f, roughness: 1 });
  const road = new MeshStandardMaterial({ color: 0x18191c, roughness: 0.85, metalness: 0.05 });

  // The brick front, with holes for the door and the windows.
  const ground = [-2.9, 2.9].map((x) => ({ x, y0: 0.8, w: 1.3, h: 1.75, lit: true }));
  const upper = [-2.9, 0, 2.9].map((x, i) => ({ x, y0: 4.3, w: 1.1, h: 1.5, lit: i === 2 }));
  const windows = [...ground, ...upper];
  const holes: Rect[] = [
    { x0: -DOORWAY.w / 2, x1: DOORWAY.w / 2, y0: GROUND, y1: DOORWAY.h },
    ...windows.map((w) => ({ x0: w.x - w.w / 2, x1: w.x + w.w / 2, y0: w.y0, y1: w.y0 + w.h })),
  ];
  for (const p of wallPieces({ x0: -HALF, x1: HALF, y0: GROUND, y1: EAVES }, holes)) block(group, brick, p.x0, p.x1, p.y0, p.y1, BACK, FRONT);
  // The sides of the house, back to the garden behind, each with its gable under the roof.
  for (const s of [-1, 1]) {
    block(group, brick, s > 0 ? HALF - 0.3 : -HALF, s > 0 ? HALF : -HALF + 0.3, GROUND, EAVES, -DEPTH, BACK);
    const gable = new Shape([new Vector2(-DEPTH - 0.3, 0), new Vector2(FRONT + 0.3, 0), new Vector2(0, RIDGE - EAVES)]);
    const geo = new ExtrudeGeometry(gable, { depth: 0.3, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(s > 0 ? HALF : -HALF + 0.3, EAVES, 0);
    add(group, worldUV(geo), brick);
  }
  // Dressed stone: the plinth, the band between the floors, the cornice, and the corners.
  for (const [x0, x1] of [[-HALF - 0.04, -DOORWAY.w / 2 - 0.2], [DOORWAY.w / 2 + 0.2, HALF + 0.04]]) block(group, stone, x0, x1, GROUND, 0.02, BACK, FRONT + 0.04);
  block(group, stone, -HALF - 0.04, HALF + 0.04, 3.35, 3.5, BACK, FRONT + 0.05);
  block(group, stone, -HALF - 0.08, HALF + 0.08, EAVES - 0.05, EAVES + 0.12, BACK, FRONT + 0.1);
  block(group, stone, -HALF - 0.16, HALF + 0.16, EAVES + 0.12, EAVES + 0.26, BACK, FRONT + 0.24);
  for (const s of [-1, 1]) for (let y = 0.02, i = 0; y < EAVES - 0.1; y += 0.32, i++) {
    const w = i % 2 ? 0.28 : 0.44;
    block(group, stone, s > 0 ? HALF - w : -HALF - 0.02, s > 0 ? HALF + 0.02 : -HALF + w, y + 0.01, y + 0.31, BACK, FRONT + 0.025, false);
  }

  // The roof: slate on both slopes up to the ridge, and two chimney stacks with their pots.
  const slope = Math.atan2(RIDGE - EAVES - 0.26, FRONT + 0.3), run = Math.hypot(RIDGE - EAVES - 0.26, FRONT + 0.3);
  for (const s of [1, -1]) {
    add(group, new BoxGeometry(HALF * 2 + 0.5, 0.12, run + 0.1), slate, { y: EAVES + 0.26 + (RIDGE - EAVES - 0.26) / 2, z: (s * (FRONT + 0.3)) / 2, rx: s * slope });
  }
  for (const x of [-3.6, 3.6]) {
    block(group, brick, x - 0.45, x + 0.45, RIDGE - 1, RIDGE + 1.3, -0.35, 0.35);
    block(group, stone, x - 0.52, x + 0.52, RIDGE + 1.3, RIDGE + 1.42, -0.42, 0.42);
    for (const dx of [-0.2, 0.2]) add(group, turned([[0.1, 0], [0.11, 0.3], [0.09, 0.38], [0.11, 0.42], [0.08, 0.42]], 12), mats.wood(0x7a3a22, 0.2), { x: x + dx, y: RIDGE + 1.42 });
  }

  // Windows: sash frames, stone sills and lintels with a keystone. Three lit, the rest dark glass.
  windows.forEach((w, i) => {
    const glass = w.lit ? new MeshBasicMaterial({ map: paintLitWindow(11 + i), color: 0xffffff }) : darkGlass;
    if (w.lit) (glass as MeshBasicMaterial).color.multiplyScalar(1.25);
    add(group, new PlaneGeometry(w.w, w.h), glass, { x: w.x, y: w.y0 + w.h / 2, z: BACK + 0.03, cast: false });
    const z = BACK + 0.06, t = 0.06;
    for (const s of [-1, 1]) {
      add(group, rbox(t, w.h, 0.05, 0.006), sash, { x: w.x + s * (w.w / 2 - t / 2), y: w.y0 + w.h / 2, z, cast: false });
      add(group, rbox(w.w, t, 0.05, 0.006), sash, { x: w.x, y: w.y0 + (s > 0 ? w.h - t / 2 : t / 2), z, cast: false });
    }
    add(group, rbox(w.w, 0.05, 0.06, 0.006), sash, { x: w.x, y: w.y0 + w.h / 2, z: z + 0.01, cast: false });
    for (const f of [1 / 3, 2 / 3]) add(group, rbox(0.022, w.h, 0.03, 0.004), sash, { x: w.x - w.w / 2 + w.w * f, y: w.y0 + w.h / 2, z, cast: false });
    for (const f of [0.25, 0.75]) add(group, rbox(w.w, 0.022, 0.03, 0.004), sash, { x: w.x, y: w.y0 + w.h * f, z, cast: false });
    block(group, stone, w.x - w.w / 2 - 0.11, w.x + w.w / 2 + 0.11, w.y0 - 0.08, w.y0, BACK, FRONT + 0.07);
    block(group, stone, w.x - w.w / 2 - 0.15, w.x + w.w / 2 + 0.15, w.y0 + w.h, w.y0 + w.h + 0.24, BACK, FRONT + 0.03);
    block(group, stone, w.x - 0.08, w.x + 0.08, w.y0 + w.h - 0.04, w.y0 + w.h + 0.27, BACK, FRONT + 0.055);
  });

  // The doorcase: pilasters either side, a frieze, and a hood on two brackets over the step, with the porch lamp under it.
  const dw = DOORWAY.w / 2;
  for (const s of [-1, 1]) {
    block(group, stone, s > 0 ? dw : -dw - 0.2, s > 0 ? dw + 0.2 : -dw, 0, 2.3, BACK, FRONT + 0.05);
    block(group, stone, s > 0 ? dw - 0.02 : -dw - 0.24, s > 0 ? dw + 0.24 : -dw + 0.02, 2.22, 2.32, BACK, FRONT + 0.08);
    block(group, stone, s * 0.83 - 0.06, s * 0.83 + 0.06, 2.12, 2.47, FRONT, FRONT + 0.3);
    block(group, stone, s * 0.83 - 0.05, s * 0.83 + 0.05, 1.98, 2.14, FRONT, FRONT + 0.12);
  }
  block(group, stone, -dw - 0.26, dw + 0.26, 2.32, 2.47, BACK, FRONT + 0.08);
  block(group, stone, -0.98, 0.98, 2.47, 2.58, BACK, FRONT + 0.44);
  block(group, stone, -1.02, 1.02, 2.58, 2.63, BACK, FRONT + 0.48);
  add(group, new SphereGeometry(0.075, 16, 12), mats.glow(0xffc27a, 2.4), { y: 2.33, z: FRONT + 0.26, cast: false });
  add(group, new CylinderGeometry(0.006, 0.006, 0.08, 6), iron, { y: 2.43, z: FRONT + 0.26, cast: false });
  add(group, new CylinderGeometry(0.035, 0.08, 0.05, 16, 1, true), iron, { y: 2.39, z: FRONT + 0.26, cast: false });

  // A lantern on a bracket, right of the door.
  const lantern = new Group();
  lantern.position.set(1.12, 1.92, FRONT);
  add(lantern, rbox(0.04, 0.04, 0.2, 0.006), iron, { z: 0.1, y: 0.12 });
  add(lantern, new BoxGeometry(0.14, 0.2, 0.14), mats.glow(0xffb868, 2.2), { z: 0.2, cast: false });
  // The porch light shines from inside the glass (the group stands at the world's origin).
  porch.position.set(1.12, 1.92, FRONT + 0.2);
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) add(lantern, new BoxGeometry(0.014, 0.22, 0.014), iron, { x: x * 0.075, z: 0.2 + z * 0.075 });
  add(lantern, new ConeGeometry(0.12, 0.1, 4, 1).rotateY(Math.PI / 4), iron, { y: 0.15, z: 0.2 });
  add(lantern, new BoxGeometry(0.17, 0.02, 0.17), iron, { y: -0.11, z: 0.2 });
  group.add(lantern);

  // The name plate, screwed to the brick left of the door.
  const plateMat = new MeshStandardMaterial({ map: paintNamePlate(), roughness: 0.32, metalness: 0.15, emissive: 0xffffff, emissiveIntensity: 0.05 });
  plateMat.emissiveMap = plateMat.map;
  add(group, rbox(0.57, 0.38, 0.012, 0.004), mats.brass, { x: STREET.plate.x, y: STREET.plate.y, z: FRONT + 0.006 });
  add(group, new PlaneGeometry(0.56, 0.373), plateMat, { x: STREET.plate.x, y: STREET.plate.y, z: FRONT + 0.0125, cast: false });

  // The step: a landing level with the floor inside, one step down, the mat, and the threshold under the door.
  block(group, stone, -dw, dw, GROUND, 0, BACK - 0.01, FRONT);
  block(group, stone, -1.45, 1.45, GROUND, 0, FRONT, FRONT + 0.95);
  block(group, stone, -1.2, 1.2, GROUND, -0.17, FRONT + 0.95, FRONT + 1.3);
  add(group, rbox(0.9, 0.014, 0.52, 0.005), mats.straw, { y: 0.007, z: FRONT + 0.34, cast: false });

  // The front garden: lawn, the flagged path to the gate, and the low wall with railings along the pavement.
  add(group, new PlaneGeometry(36, GATE_Z - FRONT).rotateX(-Math.PI / 2), grass, { y: GROUND, z: (GATE_Z + FRONT) / 2, cast: false });
  const r = seeded(19);
  for (let z = FRONT + 1.34, row = 0; z < GATE_Z - 0.05; z += 0.52, row++) {
    const split = row % 2 ? 0.45 : -0.15;
    block(group, stone, -0.62, split - 0.012, GROUND - 0.05, GROUND + 0.012 + r() * 0.008, z, z + 0.5, false);
    block(group, stone, split + 0.012, 0.62, GROUND - 0.05, GROUND + 0.012 + r() * 0.008, z, z + 0.5, false);
  }
  const bars = new BoxGeometry(0.022, 0.9, 0.022), tip = new ConeGeometry(0.022, 0.08, 4);
  for (const s of [-1, 1]) {
    const x0 = s * 0.75, x1 = s * 18;
    block(group, brick, Math.min(x0, x1), Math.max(x0, x1), GROUND, 0.12, GATE_Z, GATE_Z + 0.3);
    block(group, stone, Math.min(x0, x1), Math.max(x0, x1), 0.12, 0.17, GATE_Z - 0.03, GATE_Z + 0.33);
    for (let x = s * 1.2; Math.abs(x) < 18; x += s * 0.14) {
      add(group, bars, iron, { x, y: 0.62, z: GATE_Z + 0.15, cast: false });
      add(group, tip, iron, { x, y: 1.11, z: GATE_Z + 0.15, cast: false });
    }
    for (const y of [0.3, 0.98]) block(group, iron, Math.min(s * 1.1, x1), Math.max(s * 1.1, x1), y, y + 0.02, GATE_Z + 0.135, GATE_Z + 0.165, false);
    // Gate piers, and the gate's two leaves standing open toward the house.
    block(group, brick, s * 0.95 - 0.2, s * 0.95 + 0.2, GROUND, 1.3, GATE_Z - 0.05, GATE_Z + 0.35);
    block(group, stone, s * 0.95 - 0.24, s * 0.95 + 0.24, 1.3, 1.38, GATE_Z - 0.09, GATE_Z + 0.39);
    add(group, new SphereGeometry(0.13, 16, 12), stone, { x: s * 0.95, y: 1.5, z: GATE_Z + 0.15 });
    const leaf = new Group();
    leaf.position.set(s * 0.74, 0, GATE_Z + 0.15);
    leaf.rotation.y = s * 1.15;
    for (let i = 0; i < 5; i++) add(leaf, new BoxGeometry(0.02, 1.0, 0.02), iron, { x: -s * (0.06 + i * 0.13), y: 0.36 });
    for (const y of [-0.08, 0.8]) add(leaf, new BoxGeometry(0.62, 0.025, 0.025), iron, { x: -s * 0.32, y });
    group.add(leaf);
  }
  // The pavement and the road beyond, and dark ground out to the sky all round.
  block(group, stone, -18, 18, GROUND - 0.1, GROUND + 0.02, GATE_Z + 0.3, GATE_Z + 2.2, false);
  add(group, new PlaneGeometry(60, 8).rotateX(-Math.PI / 2), road, { y: GROUND - 0.1, z: GATE_Z + 6.2, cast: false });
  add(group, new CircleGeometry(50, 32).rotateX(-Math.PI / 2), new MeshBasicMaterial({ color: 0x040506 }), { y: GROUND - 0.12, z: 4, cast: false, receive: false });

  // A gas lamp on the pavement.
  const post = new Group();
  post.position.set(2.4, GROUND, GATE_Z + 1.4);
  add(post, turned([[0.12, 0], [0.12, 0.3], [0.06, 0.4], [0.045, 0.5], [0.04, 3.3], [0.06, 3.35], [0, 3.36]], 12), iron);
  add(post, new BoxGeometry(0.5, 0.03, 0.03), iron, { y: 3.1 });
  add(post, new CylinderGeometry(0.12, 0.08, 0.32, 4, 1).rotateY(Math.PI / 4), mats.glow(0xffd39a, 2.6), { y: 3.55, cast: false });
  add(post, new ConeGeometry(0.2, 0.18, 4).rotateY(Math.PI / 4), iron, { y: 3.8 });
  group.add(post);

  // Trees: a pair in the garden and two tall ones behind the house, dark against the sky.
  const crown = new IcosahedronGeometry(1, 1), trunk = new CylinderGeometry(0.1, 0.2, 1, 8);
  const tree = (x: number, z: number, h: number, spread: number): void => {
    add(group, trunk, bark, { x, y: GROUND + h * 0.35, z }).scale.set(h / 8, h * 0.7, h / 8);
    for (let i = 0; i < 9; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * spread, s = spread * (0.45 + r() * 0.35);
      add(group, crown, leaves, { x: x + Math.cos(a) * d, y: GROUND + h * (0.62 + r() * 0.3), z: z + Math.sin(a) * d * 0.8 }).scale.set(s, s * 0.85, s);
    }
  };
  tree(-6.2, 8.4, 6.5, 1.9);
  tree(6.6, 7.6, 5.5, 1.6);
  tree(-8.6, -1.5, 11, 2.8);
  tree(8.4, 0.8, 9.5, 2.4);
  // Hedges down the sides of the garden.
  for (const s of [-1, 1]) block(group, leaves, s * 10.8 - 0.5, s * 10.8 + 0.5, GROUND, 1.3, FRONT, GATE_Z);

  // The sky: the window's painted night, on a dome, with the moon over the roof to the right.
  const night = paintSky();
  night.wrapS = RepeatWrapping; night.wrapT = ClampToEdgeWrapping;
  night.repeat.set(1, 1.675);
  const sky = add(group, new SphereGeometry(48, 48, 16, 0.355, Math.PI * 2, 0, Math.PI / 2), new MeshBasicMaterial({ map: night, side: BackSide, depthWrite: false }), { y: GROUND - 0.12, z: 4, cast: false, receive: false });
  skipOcclusion(sky);
  sky.renderOrder = -1;

  mergeStatic(group);
  return { group, show: (shown) => { group.visible = shown; } };
}
