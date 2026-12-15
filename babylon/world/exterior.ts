// The street (src/world/exterior.ts), built natively in Babylon: the house from the street at night,
// its brick front with the door in it, windows lit behind drawn curtains, the porch over the step,
// the name plate by the door, the front garden with its path, wall and gate, trees and a gas lamp on
// the pavement, under the night sky. Built round the hall's doorway, so walking out of the front
// door is walking out onto the step.
//
// Its light, by the house's rules (lights.ts):
// - The moon, a DirectionalLight from where the moon is painted on the sky (render/canvases.ts MOON,
//   placed by the dome's own mapping below). The moon hangs over the roof, so the house front is in
//   its shadow side and lit by the porch lamp; the garden, the roof and the trees catch the moon.
// - The sky's own light is its picture: the street's bounce (bounce.ts) is captured with the dome in
//   view, so the night sky lights the street from all round, faintly, in its own blue.
// - The porch lamp: a frosted globe hanging under a small iron shade beneath the hood. The shade
//   stops the light going up; it leaves downward and out to the sides, one spot as wide as the
//   shade's rim leaves open (shade.ts).
// - The gas lamp on the pavement: a mantle in a glazed lantern under an iron cap. The cap stops the
//   light going up; it leaves through the glass, downward and out.
// - Both lamps are in the street's ClusteredLightContainer, on one switch (lamps.setLevel()).
// - The lantern on its bracket by the door and the windows glow but throw no light (as in the game):
//   the lantern's glass band, between its cap and its base plate, is no shape one Babylon light has.
//
// Nothing here depends on the camera. Which of the street is drawn is the atmosphere's (show()).
import {
  DirectionalLight, DynamicTexture, Mesh, MeshBuilder, SpotLight, Texture, Vector3, VertexBuffer, type Light, type TransformNode,
} from '@babylonjs/core';
import { seeded } from '../../src/core/math';
import { DOORWAY } from '../../src/world/layout';
import { BACK, DEPTH, EAVES, FRONT, GATE_Z, GROUND, HALF, RIDGE, STREET, wallPieces, type Rect } from '../../src/world/street';
import { drawLitWindow, drawNamePlate } from '../../src/world/street-paint';
import { MOON, paintSky } from '../render/canvases';
import { worldUV } from '../render/geometry';
import { lin, pbr } from '../render/materials';
import { mergeStatic } from '../render/merge';
import type { HouseLights } from './lights';
import { PALETTE, type Kit } from './kit';
import { block } from './room';
import { opening } from './shade';

export { STREET } from '../../src/world/street';

export interface Exterior {
  group: TransformNode;
  /** The moon's light over the street. */
  moon: DirectionalLight;
  /** The street's lamps, the porch lamp and the gas lamp, on one switch: 0 (off) to 1 (full). */
  lamps: { readonly level: number; setLevel(level: number): void };
  /** Shows or hides the street. Its lights are not in it, so hiding it changes no shader. */
  show(shown: boolean): void;
}

/**
 * The porch lamp at full, candela: a 25 W frosted globe, about 210 lm all round, 17 cd. Its shade
 * lets it out downward and sideways at the full candela (shade.ts).
 */
const PORCH = 17;
/** The gas lamp at full, candela: one upright mantle of about 60 candlepower, nine tenths of it through the glass. */
const GAS = 60 * 0.9;
/** How far the lamps' light reaches before the clustered system leaves it out, metres. */
const REACH = { porch: 9, gas: 14 };
/**
 * The moon's light on a surface square to it, lux: a full moon, high in a clear sky (about 0.25 lx).
 * Babylon's DirectionalLight intensity is the illuminance it gives (PBR, physical falloff).
 */
const MOONLIGHT = 0.25;
/** Moonlight's colour, as the game has it (src/world/lights.ts): blue to the night-adapted eye. */
const MOON_COLOUR = 0x9fb4ff;

/** The sky dome (src: SphereGeometry(48, 48, 16, 0.355, 2π, 0, π/2)): its radius, where its middle stands, and where round it the picture starts. */
const SKY = { radius: 48, y: GROUND - 0.12, z: 4, phiStart: 0.355, segments: 16 };
/** How many times the picture's height the dome's rise is: the picture fills the lower part, its top row carried on above (src: texture repeat 1.675, clamped). */
const SKY_RISE = 1.675;

/**
 * Which way the painted moon is from the dome's middle, as the dome lays the picture: across, the
 * picture runs round from phiStart (u = x / width); up, from the horizon (its bottom row) through
 * 1 / SKY_RISE of the way to the top. In three.js's SphereGeometry terms, which the dome copies.
 */
function towardMoon(): Vector3 {
  const u = MOON.x / 1024, v = 1 - MOON.y / 512;
  const phi = SKY.phiStart + u * Math.PI * 2;
  const rise = (v / SKY_RISE) * (Math.PI / 2);
  return new Vector3(-Math.cos(phi) * Math.cos(rise), Math.sin(rise), Math.sin(phi) * Math.cos(rise)).normalize();
}

/** A canvas as a texture, its top row at v = 1 (as render/canvases.ts uploads them). */
function upload(k: Kit, name: string, canvas: HTMLCanvasElement): DynamicTexture {
  const t = new DynamicTexture(name, canvas, k.scene, true, Texture.TRILINEAR_SAMPLINGMODE);
  t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE;
  t.anisotropicFilteringLevel = 8;
  t.update(true);
  return t;
}

/** A lamp's light in the street's cluster: warm, off until the lamps' switch is set. */
function lampLight(lights: HouseLights, parent: TransformNode, l: SpotLight, colour: number, reach: number): SpotLight {
  l.parent = parent;
  l.diffuse = lin(colour);
  l.specular = lin(colour);
  l.range = reach;
  l.intensity = 0;
  lights.clusters.street.addLight(l);
  return l;
}

export function buildExterior(k: Kit, lights: HouseLights): Exterior {
  const { s, mats, scene } = k;
  const group = s.group(null, {}, 'street');
  const brick = mats.brick, stone = mats.stone, iron = mats.iron;
  const slate = pbr(scene, 'slate', { color: lin(0x272b33), roughness: 0.55, metalness: 0.1 });
  const darkGlass = pbr(scene, 'darkGlass', { color: lin(0x05070c), roughness: 0.12, metalness: 0.1 });
  const sash = mats.wood(PALETTE.cream, 0.3);
  const leaves = pbr(scene, 'leaves', { color: lin(0x14200f), roughness: 0.95 });
  const bark = mats.wood(0x2a1e16, 0.1);
  const grass = pbr(scene, 'grass', { color: lin(0x18230f), roughness: 1 });
  const road = pbr(scene, 'road', { color: lin(0x18191c), roughness: 0.85, metalness: 0.05 });
  /** A box from corner to corner in the street's space, its brick courses laid by position so they run on across pieces. */
  const box = (mat: typeof brick, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, cast = true): void => {
    block(k, group, mat, x0, x1, y0, y1, z0, z1, 1, { cast });
  };

  // The brick front, with holes for the door and the windows.
  const ground = [-2.9, 2.9].map((x) => ({ x, y0: 0.8, w: 1.3, h: 1.75, lit: true }));
  const upper = [-2.9, 0, 2.9].map((x, i) => ({ x, y0: 4.3, w: 1.1, h: 1.5, lit: i === 2 }));
  const windows = [...ground, ...upper];
  const holes: Rect[] = [
    { x0: -DOORWAY.w / 2, x1: DOORWAY.w / 2, y0: GROUND, y1: DOORWAY.h },
    ...windows.map((w) => ({ x0: w.x - w.w / 2, x1: w.x + w.w / 2, y0: w.y0, y1: w.y0 + w.h })),
  ];
  for (const p of wallPieces({ x0: -HALF, x1: HALF, y0: GROUND, y1: EAVES }, holes)) box(brick, p.x0, p.x1, p.y0, p.y1, BACK, FRONT);
  // The sides of the house, back to the garden behind, each with its gable under the roof.
  for (const side of [-1, 1]) {
    box(brick, side > 0 ? HALF - 0.3 : -HALF, side > 0 ? HALF : -HALF + 0.3, GROUND, EAVES, -DEPTH, BACK);
    const x0 = side > 0 ? HALF - 0.3 : -HALF;
    s.add(group, worldUV(gable(k, x0, x0 + 0.3, -DEPTH - 0.3, FRONT + 0.3, RIDGE - EAVES)), brick, { y: EAVES });
  }
  // Dressed stone: the plinth, the band between the floors, the cornice, and the corners.
  for (const [x0, x1] of [[-HALF - 0.04, -DOORWAY.w / 2 - 0.2], [DOORWAY.w / 2 + 0.2, HALF + 0.04]]) box(stone, x0, x1, GROUND, 0.02, BACK, FRONT + 0.04);
  box(stone, -HALF - 0.04, HALF + 0.04, 3.35, 3.5, BACK, FRONT + 0.05);
  box(stone, -HALF - 0.08, HALF + 0.08, EAVES - 0.05, EAVES + 0.12, BACK, FRONT + 0.1);
  box(stone, -HALF - 0.16, HALF + 0.16, EAVES + 0.12, EAVES + 0.26, BACK, FRONT + 0.24);
  for (const side of [-1, 1]) for (let y = 0.02, i = 0; y < EAVES - 0.1; y += 0.32, i++) {
    const w = i % 2 ? 0.28 : 0.44;
    box(stone, side > 0 ? HALF - w : -HALF - 0.02, side > 0 ? HALF + 0.02 : -HALF + w, y + 0.01, y + 0.31, BACK, FRONT + 0.025, false);
  }

  // The roof: slate on both slopes up to the ridge, and two chimney stacks with their pots.
  const slope = Math.atan2(RIDGE - EAVES - 0.26, FRONT + 0.3), run = Math.hypot(RIDGE - EAVES - 0.26, FRONT + 0.3);
  for (const side of [1, -1]) {
    s.add(group, s.box(HALF * 2 + 0.5, 0.12, run + 0.1), slate, { y: EAVES + 0.26 + (RIDGE - EAVES - 0.26) / 2, z: (side * (FRONT + 0.3)) / 2, rx: side * slope });
  }
  const pot = s.turned([[0.1, 0], [0.11, 0.3], [0.09, 0.38], [0.11, 0.42], [0.08, 0.42]], 12), clay = mats.wood(0x7a3a22, 0.2);
  for (const x of [-3.6, 3.6]) {
    box(brick, x - 0.45, x + 0.45, RIDGE - 1, RIDGE + 1.3, -0.35, 0.35);
    box(stone, x - 0.52, x + 0.52, RIDGE + 1.3, RIDGE + 1.42, -0.42, 0.42);
    for (const dx of [-0.2, 0.2]) s.add(group, pot, clay, { x: x + dx, y: RIDGE + 1.42 });
  }

  // Windows: sash frames, stone sills and lintels with a keystone. Three lit from inside, the rest dark glass.
  windows.forEach((w, i) => {
    const glass = w.lit ? pbr(scene, `litWindow${i}`, { basic: true, map: upload(k, `litWindow${i}`, drawLitWindow(11 + i)), color: lin(0xffffff).scale(1.25) }) : darkGlass;
    s.add(group, s.plane(w.w, w.h), glass, { x: w.x, y: w.y0 + w.h / 2, z: BACK + 0.03, cast: false });
    const z = BACK + 0.06, t = 0.06;
    for (const side of [-1, 1]) {
      s.add(group, s.rbox(t, w.h, 0.05, 0.006), sash, { x: w.x + side * (w.w / 2 - t / 2), y: w.y0 + w.h / 2, z, cast: false });
      s.add(group, s.rbox(w.w, t, 0.05, 0.006), sash, { x: w.x, y: w.y0 + (side > 0 ? w.h - t / 2 : t / 2), z, cast: false });
    }
    s.add(group, s.rbox(w.w, 0.05, 0.06, 0.006), sash, { x: w.x, y: w.y0 + w.h / 2, z: z + 0.01, cast: false });
    for (const f of [1 / 3, 2 / 3]) s.add(group, s.rbox(0.022, w.h, 0.03, 0.004), sash, { x: w.x - w.w / 2 + w.w * f, y: w.y0 + w.h / 2, z, cast: false });
    for (const f of [0.25, 0.75]) s.add(group, s.rbox(w.w, 0.022, 0.03, 0.004), sash, { x: w.x, y: w.y0 + w.h * f, z, cast: false });
    box(stone, w.x - w.w / 2 - 0.11, w.x + w.w / 2 + 0.11, w.y0 - 0.08, w.y0, BACK, FRONT + 0.07);
    box(stone, w.x - w.w / 2 - 0.15, w.x + w.w / 2 + 0.15, w.y0 + w.h, w.y0 + w.h + 0.24, BACK, FRONT + 0.03);
    box(stone, w.x - 0.08, w.x + 0.08, w.y0 + w.h - 0.04, w.y0 + w.h + 0.27, BACK, FRONT + 0.055);
  });

  // The doorcase: pilasters either side, a frieze, and a hood on two brackets over the step, with the porch lamp under it.
  const dw = DOORWAY.w / 2;
  for (const side of [-1, 1]) {
    box(stone, side > 0 ? dw : -dw - 0.2, side > 0 ? dw + 0.2 : -dw, 0, 2.3, BACK, FRONT + 0.05);
    box(stone, side > 0 ? dw - 0.02 : -dw - 0.24, side > 0 ? dw + 0.24 : -dw + 0.02, 2.22, 2.32, BACK, FRONT + 0.08);
    box(stone, side * 0.83 - 0.06, side * 0.83 + 0.06, 2.12, 2.47, FRONT, FRONT + 0.3);
    box(stone, side * 0.83 - 0.05, side * 0.83 + 0.05, 1.98, 2.14, FRONT, FRONT + 0.12);
  }
  box(stone, -dw - 0.26, dw + 0.26, 2.32, 2.47, BACK, FRONT + 0.08);
  box(stone, -0.98, 0.98, 2.47, 2.58, BACK, FRONT + 0.44);
  box(stone, -1.02, 1.02, 2.58, 2.63, BACK, FRONT + 0.48);
  // The porch lamp: a frosted globe on a short rod from the hood, under a small iron shade.
  const porch = s.group(group, { x: 0, y: 2.33, z: FRONT + 0.26 }, 'porchLamp');
  const porchGlow = mats.glow(0xffc27a, 0);
  s.add(porch, s.sphere(0.075, 16, 12), porchGlow, { cast: false });
  s.add(porch, s.cylinder(0.006, 0.006, 0.08, 6), iron, { y: 0.1, cast: false });
  s.add(porch, s.cylinder(0.035, 0.08, 0.05, 16, true), iron, { y: 0.06, cast: false });
  // The shade's lower rim is 0.08 m out and 0.035 m above the globe's middle: the light leaves below it.
  const porchLight = lampLight(lights, porch, new SpotLight('porchLamp', Vector3.Zero(), new Vector3(0, -1, 0), opening(0.08, -0.035), 1, scene), 0xffc27a, REACH.porch);

  // A lantern on a bracket, right of the door.
  const lantern = s.group(group, { x: 1.12, y: 1.92, z: FRONT }, 'lantern');
  s.add(lantern, s.rbox(0.04, 0.04, 0.2, 0.006), iron, { z: 0.1, y: 0.12 });
  const lanternGlow = mats.glow(0xffb868, 0);
  s.add(lantern, s.box(0.14, 0.2, 0.14), lanternGlow, { z: 0.2, cast: false });
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) s.add(lantern, s.box(0.014, 0.22, 0.014), iron, { x: x * 0.075, z: 0.2 + z * 0.075 });
  s.add(lantern, s.cylinder(0, 0.12, 0.1, 4), iron, { y: 0.15, z: 0.2, ry: Math.PI / 4 });
  s.add(lantern, s.box(0.17, 0.02, 0.17), iron, { y: -0.11, z: 0.2 });

  // The name plate, screwed to the brick left of the door.
  const plateMap = upload(k, 'namePlate', drawNamePlate());
  const plateMat = pbr(scene, 'namePlate', { map: plateMap, roughness: 0.32, metalness: 0.15, emissive: lin(0xffffff), emissiveIntensity: 0.05, emissiveMap: plateMap });
  s.add(group, s.rbox(0.57, 0.38, 0.012, 0.004), mats.brass, { x: STREET.plate.x, y: STREET.plate.y, z: FRONT + 0.006 });
  s.add(group, s.plane(0.56, 0.373), plateMat, { x: STREET.plate.x, y: STREET.plate.y, z: FRONT + 0.0125, cast: false });

  // The step: a landing level with the floor inside, one step down, the mat, and the threshold under the door.
  box(stone, -dw, dw, GROUND, 0, BACK - 0.01, FRONT);
  box(stone, -1.45, 1.45, GROUND, 0, FRONT, FRONT + 0.95);
  box(stone, -1.2, 1.2, GROUND, -0.17, FRONT + 0.95, FRONT + 1.3);
  s.add(group, s.rbox(0.9, 0.014, 0.52, 0.005), mats.straw, { y: 0.007, z: FRONT + 0.34, cast: false });

  // The front garden: lawn, the flagged path to the gate, and the low wall with railings along the pavement.
  s.add(group, s.plane(36, GATE_Z - FRONT), grass, { y: GROUND, z: (GATE_Z + FRONT) / 2, rx: -Math.PI / 2, cast: false });
  const r = seeded(19);
  for (let z = FRONT + 1.34, row = 0; z < GATE_Z - 0.05; z += 0.52, row++) {
    const split = row % 2 ? 0.45 : -0.15;
    box(stone, -0.62, split - 0.012, GROUND - 0.05, GROUND + 0.012 + r() * 0.008, z, z + 0.5, false);
    box(stone, split + 0.012, 0.62, GROUND - 0.05, GROUND + 0.012 + r() * 0.008, z, z + 0.5, false);
  }
  const bar = s.box(0.022, 0.9, 0.022), tip = s.cylinder(0, 0.022, 0.08, 4), ball = s.sphere(0.13, 16, 12);
  const upright = s.box(0.02, 1.0, 0.02), rail = s.box(0.62, 0.025, 0.025);
  for (const side of [-1, 1]) {
    const x0 = side * 0.75, x1 = side * 18;
    box(brick, Math.min(x0, x1), Math.max(x0, x1), GROUND, 0.12, GATE_Z, GATE_Z + 0.3);
    box(stone, Math.min(x0, x1), Math.max(x0, x1), 0.12, 0.17, GATE_Z - 0.03, GATE_Z + 0.33);
    for (let x = side * 1.2; Math.abs(x) < 18; x += side * 0.14) {
      s.add(group, bar, iron, { x, y: 0.62, z: GATE_Z + 0.15, cast: false });
      s.add(group, tip, iron, { x, y: 1.11, z: GATE_Z + 0.15, cast: false });
    }
    for (const y of [0.3, 0.98]) box(iron, Math.min(side * 1.1, x1), Math.max(side * 1.1, x1), y, y + 0.02, GATE_Z + 0.135, GATE_Z + 0.165, false);
    // Gate piers, and the gate's two leaves standing open toward the house.
    box(brick, side * 0.95 - 0.2, side * 0.95 + 0.2, GROUND, 1.3, GATE_Z - 0.05, GATE_Z + 0.35);
    box(stone, side * 0.95 - 0.24, side * 0.95 + 0.24, 1.3, 1.38, GATE_Z - 0.09, GATE_Z + 0.39);
    s.add(group, ball, stone, { x: side * 0.95, y: 1.5, z: GATE_Z + 0.15 });
    const leaf = s.group(group, { x: side * 0.74, z: GATE_Z + 0.15, ry: side * 1.15 }, 'gateLeaf');
    for (let i = 0; i < 5; i++) s.add(leaf, upright, iron, { x: -side * (0.06 + i * 0.13), y: 0.36 });
    for (const y of [-0.08, 0.8]) s.add(leaf, rail, iron, { x: -side * 0.32, y });
  }
  // The pavement and the road beyond, and dark ground out to the sky all round.
  box(stone, -18, 18, GROUND - 0.1, GROUND + 0.02, GATE_Z + 0.3, GATE_Z + 2.2, false);
  s.add(group, s.plane(60, 8), road, { y: GROUND - 0.1, z: GATE_Z + 6.2, rx: -Math.PI / 2, cast: false });
  s.add(group, s.circle(50, 32), mats.glow(0x040506, 1), { y: GROUND - 0.12, z: 4, rx: -Math.PI / 2, cast: false, receive: false });

  // A gas lamp on the pavement.
  const post = s.group(group, { x: 2.4, y: GROUND, z: GATE_Z + 1.4 }, 'gasLamp');
  s.add(post, s.turned([[0.12, 0], [0.12, 0.3], [0.06, 0.4], [0.045, 0.5], [0.04, 3.3], [0.06, 3.35], [0, 3.36]], 12), iron);
  s.add(post, s.box(0.5, 0.03, 0.03), iron, { y: 3.1 });
  const gasGlow = mats.glow(0xffd39a, 0);
  s.add(post, s.cylinder(0.12, 0.08, 0.32, 4), gasGlow, { y: 3.55, ry: Math.PI / 4, cast: false });
  s.add(post, s.cylinder(0, 0.2, 0.18, 4), iron, { y: 3.8, ry: Math.PI / 4 });
  // The cap's rim is 0.14 m out (its sides' middles; 0.2 at its corners) and 0.16 m above the mantle: the light leaves below it.
  const gasLight = lampLight(lights, post, new SpotLight('gasLamp', new Vector3(0, 3.55, 0), new Vector3(0, -1, 0), opening(0.2 * Math.SQRT1_2, -0.16), 1, scene), 0xffd39a, REACH.gas);

  // Trees: a pair in the garden and two tall ones behind the house, dark against the sky.
  const crown = MeshBuilder.CreateIcoSphere('crown', { radius: 1, subdivisions: 2, flat: true }, scene), trunk = s.cylinder(0.1, 0.2, 1, 8);
  const tree = (x: number, z: number, h: number, spread: number): void => {
    s.add(group, trunk, bark, { x, y: GROUND + h * 0.35, z }).scaling.set(h / 8, h * 0.7, h / 8);
    for (let i = 0; i < 9; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * spread, size = spread * (0.45 + r() * 0.35);
      s.add(group, crown, leaves, { x: x + Math.cos(a) * d, y: GROUND + h * (0.62 + r() * 0.3), z: z + Math.sin(a) * d * 0.8 }).scaling.set(size, size * 0.85, size);
    }
  };
  tree(-6.2, 8.4, 6.5, 1.9);
  tree(6.6, 7.6, 5.5, 1.6);
  tree(-8.6, -1.5, 11, 2.8);
  tree(8.4, 0.8, 9.5, 2.4);
  // Hedges down the sides of the garden.
  for (const side of [-1, 1]) box(leaves, side * 10.8 - 0.5, side * 10.8 + 0.5, GROUND, 1.3, FRONT, GATE_Z);

  // The sky: the window's painted night (render/canvases.ts), on a dome, the moon over the roof to the right.
  const night = upload(k, 'streetSky', paintSky());
  night.wrapU = Texture.WRAP_ADDRESSMODE;
  s.add(group, skyDome(k), pbr(scene, 'sky', { basic: true, map: night }), { y: SKY.y, z: SKY.z, cast: false, receive: false });

  // The moon's light, from where it hangs in that sky. Kept to the street by excludeRoom() (world/index.ts).
  const moon = new DirectionalLight('moon', towardMoon().scale(-1), scene);
  moon.diffuse = lin(MOON_COLOUR);
  moon.specular = lin(MOON_COLOUR);
  moon.intensity = MOONLIGHT;
  lights.shadowless.street.push(moon);

  mergeStatic(group);

  /** Each lamp's light at full. */
  const strength = new Map<Light, number>([[porchLight, PORCH], [gasLight, GAS]]);
  let level = Number.NaN;
  return {
    group,
    moon,
    lamps: {
      get level() { return level; },
      setLevel(v) {
        if (v === level) return;
        level = v;
        for (const [l, full] of strength) l.intensity = full * v;
        porchGlow.albedoColor = lin(0xffc27a).scale(2.4 * v);
        lanternGlow.albedoColor = lin(0xffb868).scale(2.2 * v);
        gasGlow.albedoColor = lin(0xffd39a).scale(2.6 * v);
        k.changed();
      },
    },
    show: (shown) => group.setEnabled(shown),
  };
}

/**
 * A gable: the triangle of wall under the roof's two slopes, `x0` to `x1` thick, from `zBack` to
 * `zFront` along its foot, `rise` high at z = 0 (src: an ExtrudeGeometry of that triangle). Babylon's
 * polyhedron builder with a custom solid of five faces, each with its own flat normal; faces listed
 * counter-clockwise seen from outside, as Babylon's own polyhedron data lists them.
 */
function gable(k: Kit, x0: number, x1: number, zBack: number, zFront: number, rise: number): Mesh {
  const vertex = [
    [x0, 0, zBack], [x0, 0, zFront], [x0, rise, 0],
    [x1, 0, zBack], [x1, 0, zFront], [x1, rise, 0],
  ];
  const face = [[0, 1, 2], [3, 5, 4], [0, 3, 4, 1], [1, 4, 5, 2], [0, 2, 5, 3]];
  return MeshBuilder.CreatePolyhedron('gable', { custom: { vertex, face }, flat: true }, k.scene);
}

/**
 * The sky's dome: the top half of a sphere (src: SphereGeometry(48, 48, 16, phiStart 0.355, 2π, 0, π/2)),
 * seen from inside. Babylon's sphere starts its ring a half turn less phiStart round from three's
 * and runs its v down from the top, so its picture coordinates are set as three's lay the painted
 * night: u round from phiStart, v up from the horizon, SKY_RISE times the picture's height to the top.
 */
function skyDome(k: Kit): Mesh {
  const dome = MeshBuilder.CreateSphere('sky', { diameter: SKY.radius * 2, segments: SKY.segments, slice: 0.5, sideOrientation: Mesh.BACKSIDE }, k.scene);
  const pos = dome.getVerticesData(VertexBuffer.PositionKind)!, uv = dome.getVerticesData(VertexBuffer.UVKind)!;
  // Babylon's ring runs from +X, a point at its u = a / 2π lying at (cos a, -sin a) across: three's
  // angle phi for that point is a + π, and three's u is (phi - phiStart) / 2π.
  const turn = (Math.PI - SKY.phiStart) / (Math.PI * 2);
  const out = new Float32Array(uv.length);
  for (let i = 0; i < pos.length / 3; i++) {
    const y = pos[i * 3 + 1] / SKY.radius;
    out[i * 2] = uv[i * 2] + turn;
    out[i * 2 + 1] = (Math.asin(Math.min(1, Math.max(-1, y))) / (Math.PI / 2)) * SKY_RISE;
  }
  dome.setVerticesData(VertexBuffer.UVKind, out);
  return dome;
}
