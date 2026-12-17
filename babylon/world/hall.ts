// The entrance hall (src/world/hall.ts): panelled and papered like the cinema over it, lit by a
// lantern hanging from the ceiling. The dressing mirror is on its left wall, the telephone in the
// far corner, and the stairs go up the right wall and back along the front, to the cinema.
import { PointLight, Vector3, type Mesh, type TransformNode } from '@babylonjs/core';
import { lin } from '../render/materials';
import { AMBER, type HouseLights } from './lights';
import { fittings } from './sconce';
import { boxAt, overlaps, type Bounds, type Box } from '../../src/world/colliders';
import { DOORWAY, HALL, MIRROR, STAIRS, UP, WELL } from '../../src/world/layout';
import { data, euler } from '../render/geometry';
import { mergeStatic } from '../render/merge';
import { RUNNER } from '../render/textures';
import { framed, painting, type Painting } from './fixtures';
import { phoneTable } from './furniture';
import { PALETTE, type Kit } from './kit';
import { pierGlass, type MirrorProp } from './mirror';
import { banister, block, wall } from './room';

/** The hall's walls, as a walker and the camera know them. */
export const HALL_BOUNDS: Bounds = {
  halfWidth: (HALL.x1 - HALL.x0) / 2, halfDepth: (HALL.z1 - HALL.z0) / 2, height: HALL.height,
  x: (HALL.x0 + HALL.x1) / 2, z: (HALL.z0 + HALL.z1) / 2, floor: 0,
};

/** Where the telephone stands, in the back corner on the left. */
export const PHONE = { x: HALL.x0 + 0.45, z: HALL.z0 + 0.5, yaw: Math.PI / 4 };

/** The things in the hall a guest uses (src hall.ts PROPS). Each has a face where its brass plates hang. */
export const PROPS = {
  book: { x: 0.55, z: HALL.z0 + 0.45, stand: { x: 0.55, z: HALL.z0 + 1.35, yaw: Math.PI } },
  phone: { x: HALL.x0 + 0.75, z: HALL.z0, stand: { x: HALL.x0 + 0.95, z: HALL.z0 + 1.2, yaw: Math.PI } },
} as const;
export type PropName = keyof typeof PROPS;

export interface Hall {
  group: TransformNode;
  boxes: Box[];
  mirror: MirrorProp;
  /** Where each prop's plates hang: local +z out of its face, +y up it. */
  faces: Record<PropName, TransformNode>;
  /** The meshes a guest can point at to use a prop (isPickable; for scene.pick): the book's pages, the phone's card. */
  pickable: Record<PropName, Mesh>;
  /** The hall's lights, the paper lantern and the sconces, on one switch: 0 (off) to 1 (full). */
  lantern: { readonly level: number; setLevel(level: number): void };
  /** Shows or hides the hall. */
  show(shown: boolean): void;
}

/**
 * The lantern's bulb at full, candela: a 40 W bulb, about 400 lm all round, 32 cd. Its paper lets
 * about two thirds through, all round (a point light: paper glows on every side).
 */
const LANTERN = 32 * 0.65;

export function buildHall(k: Kit, lights: HouseLights, mirrorPixels: number): Hall {
  const { s, mats } = k;
  const group = s.group(null, {}, 'hall');
  const { x0, x1, z0, z1, height: H } = HALL;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, width = x1 - x0, depth = z1 - z0;

  block(k, group, mats.floor, cx - (width + 0.3) / 2, cx + (width + 0.3) / 2, -0.1, 0, cz - (depth + 0.3) / 2, cz + (depth + 0.3) / 2, 2, { cast: false });
  // The ceiling, round the stairwell that opens up into the cinema.
  for (const [a, b, c, d] of [[x0 - 0.15, WELL.x0, z0 - 0.15, z1 + 0.15], [WELL.x0, x1 + 0.15, z0 - 0.15, WELL.z0]]) {
    block(k, group, mats.plaster, a, b, H, H + 0.1, c, d, 2, { cast: false });
  }
  // The front wall has the front door in it, on x = 0; the wall is laid out from its own middle.
  for (const [length, x, z, yaw, door] of [[width, cx, z1, Math.PI, true], [width, cx, z0, 0, false], [depth, x0, cz, Math.PI / 2, false], [depth, x1, cz, -Math.PI / 2, false]] as const) {
    wall(k, group, { x, z, ry: yaw }, length, door ? { x: cx, w: DOORWAY.w, h: DOORWAY.h } : undefined, H);
  }
  // A runner from the door down the hall.
  s.add(group, s.box(RUNNER.w, 0.016, RUNNER.l), mats.runner, { x: 0.2, y: 0.008, z: 1.85, cast: false });

  const boxes: Box[] = [];
  stairs(k, group, boxes);

  const mirror = pierGlass(k, mirrorPixels);
  mirror.object.parent = group;
  mirror.object.position.set(MIRROR.x, 0, MIRROR.z);
  mirror.object.rotationQuaternion = euler(0, MIRROR.yaw, 0);
  boxes.push(boxAt(MIRROR.x + 0.1, MIRROR.z, 0.2, 1.0, 2.3));

  const phone = phoneTable(k);
  phone.object.parent = group;
  phone.object.position.set(PHONE.x, 0, PHONE.z);
  phone.object.rotationQuaternion = euler(0, PHONE.yaw, 0);
  for (const b of phone.boxes) boxes.push(boxAt(PHONE.x + b.x, PHONE.z + b.z, b.w, b.d, b.h, PHONE.yaw));

  const book = lectern(k, group, boxes), card = phoneCard(k, group);

  // The paper lantern over the middle of the hall, its bulb the hall's light.
  const brass = mats.brass;
  const hang = s.group(group, { x: cx - 0.4, y: H, z: 1.1 }, 'lantern');
  s.add(hang, s.cylinder(0.006, 0.006, 0.5, 6), brass, { y: -0.25, cast: false });
  s.add(hang, s.turned([[0, 0], [0.12, 0], [0.1, -0.05], [0.03, -0.07], [0, -0.07]], 16), brass, { y: -0.5, cast: false });
  s.add(hang, s.cylinder(0.1, 0.08, 0.26, 8, true), mats.paper, { y: -0.7, cast: false });
  s.add(hang, s.turned([[0, 0], [0.09, 0], [0.08, -0.04], [0, -0.05]], 16), brass, { y: -0.83, cast: false });
  const glow = mats.glow(AMBER, 0);
  s.add(hang, s.sphere(0.035, 10, 8), glow, { y: -0.7, cast: false });
  const bulb = new PointLight('hallLantern', new Vector3(0, -0.7, 0), k.scene);
  bulb.parent = hang;
  bulb.diffuse = lin(0xffc98a);
  bulb.specular = lin(0xffc98a);
  bulb.range = 9;
  bulb.intensity = 0;
  lights.clusters.hall.addLight(bulb);
  // A pair of sconces on the back wall, facing the door: the hall's wall light, as the cinema's.
  // Paintings on the left wall either side of the mirror, and one on the back wall, each under its picture lamp.
  const hangs: [Painting, number, number, number, number][] = [['monalisa', x0, 1.75, 0.2, Math.PI / 2], ['venus', x0, 1.7, 3.0, Math.PI / 2], ['gothic', 2.45, 1.75, z0, 0]];
  const sconces = fittings(k, lights, 'hall', group, ({ sconce, picture }) => {
    for (const [which, x, y, z, yaw] of hangs) picture(x, y, z, yaw, framed(which));
    sconce(-1.2, z0, 0);
    sconce(1.6, z0, 0);
  });
  let lanternLevel = Number.NaN;
  const lantern = {
    get level() { return lanternLevel; },
    setLevel(v: number) {
      if (v === lanternLevel) return;
      lanternLevel = v;
      bulb.intensity = LANTERN * v;
      sconces.setLevel(v);
      glow.albedoColor = lin(AMBER).scale(1.3 * v);
      k.changed();
    },
  };

  hangs.forEach(([which, x, y, z, yaw], i) => {
    const p = painting(k, which, i === 1);
    p.parent = group;
    p.position.set(x, y, z);
    p.rotationQuaternion = euler(0, yaw, 0);
  });

  for (const clash of overlaps(boxes)) console.warn(`Hall layout: colliders ${clash[0]} and ${clash[1]} overlap`);
  mergeStatic(group);
  // The faces carry plates that change; they are kept out of the merge by being added after it.
  const faces = { book: face(k, group, book.face), phone: face(k, group, card.face) };
  return {
    group, boxes, mirror, faces, lantern,
    pickable: { book: book.pages, phone: card.card },
    show: (shown) => group.setEnabled(shown),
  };
}

interface FacePlace { x: number; y: number; z: number; scale: number; tilt?: number }

/** A face for plates: `scale` shrinks the door-sized plates to the prop. */
function face(k: Kit, parent: TransformNode, f: FacePlace): TransformNode {
  const node = k.s.group(parent, { x: f.x, y: f.y, z: f.z, rx: -(f.tilt ?? 0) }, 'face');
  node.scaling.setAll(f.scale);
  data(node).dynamic = true;
  return node;
}

/** A walnut lectern with the guest book open on its sloping top. Returns the face over the book's pages, and the pages to pick. */
function lectern(k: Kit, g: TransformNode, boxes: Box[]): { face: FacePlace; pages: Mesh } {
  const { s, mats } = k;
  const { x, z } = PROPS.book;
  const walnut = mats.wood(PALETTE.walnut, 0.8), leather = mats.felt(PALETTE.oxblood);
  s.add(g, s.turned([[0, 0], [0.22, 0], [0.22, 0.04], [0.06, 0.08], [0.045, 0.3], [0.06, 0.6], [0.04, 0.88], [0.09, 0.95], [0, 0.95]], 16), walnut, { x, z });
  // The sloping top, tipped toward whoever stands before it.
  const slope = 0.45;
  const top = s.group(g, { x, y: 1.02, z: z + 0.02, rx: slope }, 'lecternTop');
  s.add(top, s.rbox(0.62, 0.04, 0.46, 0.01), walnut);
  s.add(top, s.rbox(0.6, 0.02, 0.03, 0.006), walnut, { y: 0.03, z: 0.22 });
  // The book: its cover, and the two pages fanned up from the spine.
  s.add(top, s.rbox(0.56, 0.012, 0.38, 0.004), leather, { y: 0.026 });
  for (const side of [-1, 1]) s.add(top, s.rbox(0.26, 0.02, 0.35, 0.003), mats.paper, { x: side * 0.135, y: 0.042, rz: side * 0.04, cast: false });
  // What a guest points at: an unseen box over the open book, kept out of the merge (src picks the face's plates).
  const pages = s.add(top, s.box(0.56, 0.05, 0.38), mats.paper, { y: 0.04, cast: false, receive: false });
  pickTarget(pages);
  boxes.push(boxAt(x, z, 0.62, 0.5, 1.1));
  // The plates lie over the pages, facing up the slope.
  return { face: { x, y: 1.02 + Math.cos(slope) * 0.06, z: z + 0.02 + Math.sin(slope) * 0.06, scale: 0.4, tilt: Math.PI / 2 - slope }, pages };
}

/** A framed card of numbers on the wall over the telephone. Returns its face, and the card to pick. */
function phoneCard(k: Kit, g: TransformNode): { face: FacePlace; card: Mesh } {
  const { s, mats } = k;
  const { x, z } = PROPS.phone;
  const frame = mats.wood(PALETTE.mahogany, 0.8);
  s.add(g, s.rbox(0.42, 0.5, 0.03, 0.01), frame, { x, y: 1.42, z: z + 0.015 });
  s.add(g, s.rbox(0.37, 0.45, 0.01, 0.003), mats.paper, { x, y: 1.42, z: z + 0.031, cast: false });
  const card = s.add(g, s.box(0.42, 0.5, 0.05), mats.paper, { x, y: 1.42, z: z + 0.025, cast: false, receive: false });
  pickTarget(card);
  return { face: { x, y: 1.42, z: z + 0.04, scale: 0.5 }, card };
}

/**
 * An unseen mesh for scene.pick: pickable, never drawn. scene.pick's default test skips meshes with
 * isVisible false, so pick with a predicate that does not ask for it: House.pickable.
 */
function pickTarget(m: Mesh): void {
  m.isVisible = false;
  m.isPickable = true;
  data(m).dynamic = true;
}

/**
 * The stairs: solid, boxed in below like a cupboard, with oak treads and a rail up the open side.
 * The first flight runs up the right wall toward the front, the landing turns in the corner, and the
 * second flight climbs back along the front wall, coming up through the cinema's stairwell.
 */
function stairs(k: Kit, g: TransformNode, boxes: Box[]): void {
  const { s, mats } = k;
  const { first, landing, second, steps } = STAIRS;
  const rise = UP / 2 / steps;
  const tread = mats.wood(PALETTE.oak, 0.7), side = mats.wood(PALETTE.walnut), runner = mats.velvet(PALETTE.oxblood);
  const goingA = (first.z1 - first.z0) / steps, goingB = (second.x0 - second.x1) / steps;
  // src: BoxGeometry(...).translate(...) with three's own box UVs (no worldUV).
  const solid = (x0: number, x1: number, y1: number, z0: number, z1: number): void => {
    const m = k.s.box(x1 - x0, y1, z1 - z0);
    s.add(g, m, side, { x: (x0 + x1) / 2, y: y1 / 2, z: (z0 + z1) / 2 });
  };
  for (let i = 0; i < steps; i++) {
    // First flight: each step a block from the floor to its tread.
    const top = (i + 1) * rise, za = first.z0 + i * goingA;
    solid(first.x0, first.x1, top, za, za + goingA);
    s.add(g, s.rbox(first.x1 - first.x0 + 0.02, 0.03, goingA + 0.03, 0.008), tread, { x: (first.x0 + first.x1) / 2, y: top - 0.012, z: za + goingA / 2 + 0.012 });
    s.add(g, s.box(0.6, 0.006, goingA), runner, { x: (first.x0 + first.x1) / 2, y: top + 0.006, z: za + goingA / 2, cast: false });
    // Second flight, back along the front wall, from the landing up to the cinema's floor.
    const topB = landing.y + (i + 1) * rise, xb = second.x0 - (i + 1) * goingB;
    solid(xb, xb + goingB, topB, second.z0, second.z1);
    s.add(g, s.rbox(goingB + 0.03, 0.03, second.z1 - second.z0 + 0.02, 0.008), tread, { x: xb + goingB / 2 - 0.012, y: topB - 0.012, z: (second.z0 + second.z1) / 2 });
    s.add(g, s.box(goingB, 0.006, 0.6), runner, { x: xb + goingB / 2, y: topB + 0.006, z: (second.z0 + second.z1) / 2, cast: false });
  }
  // The landing, a block in the corner.
  solid(landing.x0, landing.x1, landing.y, landing.z0, landing.z1);
  s.add(g, s.rbox(landing.x1 - landing.x0 + 0.02, 0.03, landing.z1 - landing.z0 + 0.02, 0.008), tread, { x: (landing.x0 + landing.x1) / 2, y: landing.y - 0.012, z: (landing.z0 + landing.z1) / 2 });
  // Rails up the open sides of both flights, and along the landing's open edge.
  banister(k, g, first.x0 + 0.04, first.z0 + 0.1, first.x0 + 0.04, first.z1, rise, landing.y);
  banister(k, g, second.x0, second.z0 + 0.04, second.x1 + 0.1, second.z0 + 0.04, landing.y, UP);
  // Solid to walkers: the first flight with the landing, and the second flight along the front wall.
  boxes.push(boxAt((first.x0 + first.x1) / 2, (first.z0 + landing.z1) / 2, first.x1 - first.x0, landing.z1 - first.z0, UP));
  boxes.push(boxAt((second.x1 + second.x0) / 2, (second.z0 + second.z1) / 2, second.x0 - second.x1, second.z1 - second.z0, UP));
}
