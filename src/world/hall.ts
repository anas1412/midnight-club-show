import { BoxGeometry, CylinderGeometry, Group, SphereGeometry, type PointLight } from 'three';
import { add, rbox, turned, worldUV } from '../render/geometry';
import type { Materials } from '../render/materials/library';
import { mergeStatic } from '../render/merge';
import type { Quality } from '../render/quality';
import { shower } from '../render/shown';
import { boxAt, overlaps, type Bounds, type Box } from './colliders';
import { DOORWAY, HALL, MIRROR, STAIRS, UP, WELL } from './layout';
import { PALETTE, type Prop } from './prop';
import { portrait } from './props/fixtures';
import { pierGlass, type MirrorProp } from './props/mirror';
import { phoneTable } from './props/phone';
import { banister, wall } from './room';

/** The hall's walls, as a walker and the camera know them. */
export const HALL_BOUNDS: Bounds = {
  halfWidth: (HALL.x1 - HALL.x0) / 2, halfDepth: (HALL.z1 - HALL.z0) / 2, height: HALL.height,
  x: (HALL.x0 + HALL.x1) / 2, z: (HALL.z0 + HALL.z1) / 2, floor: 0,
};

/** Where the telephone stands, in the back corner on the left. */
export const PHONE = { x: HALL.x0 + 0.45, z: HALL.z0 + 0.5, yaw: Math.PI / 4 };

export interface Hall {
  group: Group;
  boxes: Box[];
  mirror: MirrorProp;
  /** Shows or hides the hall: it is out of sight from the street with the door shut. */
  show(shown: boolean): void;
}

/**
 * The entrance hall, inside the front door: panelled and papered like the cinema over it, lit by
 * a lantern hanging from the ceiling. The dressing mirror is on its left wall, the telephone in
 * the far corner, and the stairs go up the right wall and back along the front, to the cinema.
 */
export function buildHall(mats: Materials, quality: Quality, lantern: PointLight): Hall {
  const group = new Group();
  const { x0, x1, z0, z1, height: H } = HALL;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, width = x1 - x0, depth = z1 - z0;

  add(group, worldUV(new BoxGeometry(width + 0.3, 0.1, depth + 0.3).translate(cx, -0.05, cz), 2), mats.floor, { cast: false });
  // The ceiling, round the stairwell that opens up into the cinema.
  for (const [a, b, c, d] of [[x0 - 0.15, WELL.x0, z0 - 0.15, z1 + 0.15], [WELL.x0, x1 + 0.15, z0 - 0.15, WELL.z0]]) {
    add(group, worldUV(new BoxGeometry(b - a, 0.1, d - c).translate((a + b) / 2, H + 0.05, (c + d) / 2), 2), mats.plaster, { cast: false });
  }
  // The front wall has the front door in it, on x = 0; the wall is laid out from its own middle.
  for (const [length, x, z, yaw, door] of [[width, cx, z1, Math.PI, true], [width, cx, z0, 0, false], [depth, x0, cz, Math.PI / 2, false], [depth, x1, cz, -Math.PI / 2, false]] as const) {
    const w = wall(mats, length, door ? { x: cx, w: DOORWAY.w, h: DOORWAY.h } : undefined, H);
    w.position.set(x, 0, z);
    w.rotation.y = yaw;
    group.add(w);
  }
  // A runner from the door down the hall.
  add(group, new BoxGeometry(1.3, 0.016, 3.4), mats.rug, { x: 0.2, y: 0.008, z: 1.85, cast: false });

  const boxes: Box[] = [];
  stairs(mats, group, boxes);

  const mirror = pierGlass(mats, quality.mirror);
  mirror.object.position.set(MIRROR.x, 0, MIRROR.z);
  mirror.object.rotation.y = MIRROR.yaw;
  group.add(mirror.object);
  boxes.push(boxAt(MIRROR.x + 0.1, MIRROR.z, 0.2, 1.0, 2.3));

  const phone: Prop = phoneTable(mats);
  phone.object.position.set(PHONE.x, 0, PHONE.z);
  phone.object.rotation.y = PHONE.yaw;
  group.add(phone.object);
  for (const b of phone.boxes) boxes.push(boxAt(PHONE.x + b.x, PHONE.z + b.z, b.w, b.d, b.h, PHONE.yaw));

  // The lantern over the middle of the hall, round the light that hangs in it.
  const brass = mats.brass;
  const hang = new Group();
  hang.position.set(cx - 0.4, H, 1.1);
  add(hang, new CylinderGeometry(0.006, 0.006, 0.5, 6), brass, { y: -0.25, cast: false });
  add(hang, turned([[0, 0], [0.12, 0], [0.1, -0.05], [0.03, -0.07], [0, -0.07]], 16), brass, { y: -0.5, cast: false });
  add(hang, new CylinderGeometry(0.1, 0.08, 0.26, 8, 1, true), mats.paper, { y: -0.7, cast: false });
  add(hang, turned([[0, 0], [0.09, 0], [0.08, -0.04], [0, -0.05]], 16), brass, { y: -0.83, cast: false });
  add(hang, new SphereGeometry(0.035, 10, 8), mats.paper, { y: -0.7, cast: false });
  group.add(hang);
  lantern.position.set(hang.position.x, H - 0.7, hang.position.z);

  // Pictures on the left wall either side of the mirror, and one on the back wall.
  const hangs: [number, number, number, number][] = [[x0, 1.75, 0.2, Math.PI / 2], [x0, 1.7, 3.0, Math.PI / 2], [cx - 1.4, 1.8, z0, 0]];
  hangs.forEach(([x, y, z, yaw], i) => {
    const p = portrait(mats, 7 + i, i === 1);
    p.position.set(x, y, z); p.rotation.y = yaw;
    group.add(p);
  });

  for (const clash of overlaps(boxes)) console.warn(`Hall layout: colliders ${clash[0]} and ${clash[1]} overlap`);
  mergeStatic(group);
  return { group, boxes, mirror, show: shower(group) };
}

/**
 * The stairs: solid, boxed in below like a cupboard, with oak treads and a rail up the open side.
 * The first flight runs up the right wall toward the front, the landing turns in the corner, and the
 * second flight climbs back along the front wall, coming up through the cinema's stairwell.
 */
function stairs(mats: Materials, g: Group, boxes: Box[]): void {
  const { first, landing, second, steps } = STAIRS;
  const rise = UP / 2 / steps;
  const tread = mats.wood(PALETTE.oak, 0.7), side = mats.wood(PALETTE.walnut), runner = mats.velvet(PALETTE.oxblood);
  const goingA = (first.z1 - first.z0) / steps, goingB = (second.x0 - second.x1) / steps;
  for (let i = 0; i < steps; i++) {
    // First flight: each step a block from the floor to its tread.
    const top = (i + 1) * rise, za = first.z0 + i * goingA;
    add(g, new BoxGeometry(first.x1 - first.x0, top, goingA).translate((first.x0 + first.x1) / 2, top / 2, za + goingA / 2), side);
    add(g, rbox(first.x1 - first.x0 + 0.02, 0.03, goingA + 0.03, 0.008), tread, { x: (first.x0 + first.x1) / 2, y: top - 0.012, z: za + goingA / 2 + 0.012 });
    add(g, new BoxGeometry(0.6, 0.006, goingA), runner, { x: (first.x0 + first.x1) / 2, y: top + 0.006, z: za + goingA / 2, cast: false });
    // Second flight, back along the front wall, from the landing up to the cinema's floor.
    const topB = landing.y + (i + 1) * rise, xb = second.x0 - (i + 1) * goingB;
    add(g, new BoxGeometry(goingB, topB, second.z1 - second.z0).translate(xb + goingB / 2, topB / 2, (second.z0 + second.z1) / 2), side);
    add(g, rbox(goingB + 0.03, 0.03, second.z1 - second.z0 + 0.02, 0.008), tread, { x: xb + goingB / 2 - 0.012, y: topB - 0.012, z: (second.z0 + second.z1) / 2 });
    add(g, new BoxGeometry(goingB, 0.006, 0.6), runner, { x: xb + goingB / 2, y: topB + 0.006, z: (second.z0 + second.z1) / 2, cast: false });
  }
  // The landing, a block in the corner.
  add(g, new BoxGeometry(landing.x1 - landing.x0, landing.y, landing.z1 - landing.z0).translate((landing.x0 + landing.x1) / 2, landing.y / 2, (landing.z0 + landing.z1) / 2), side);
  add(g, rbox(landing.x1 - landing.x0 + 0.02, 0.03, landing.z1 - landing.z0 + 0.02, 0.008), tread, { x: (landing.x0 + landing.x1) / 2, y: landing.y - 0.012, z: (landing.z0 + landing.z1) / 2 });
  // Rails up the open sides of both flights, and along the landing's open edge.
  banister(mats, g, first.x0 + 0.04, first.z0 + 0.1, first.x0 + 0.04, first.z1, rise, landing.y);
  banister(mats, g, second.x0, second.z0 + 0.04, second.x1 + 0.1, second.z0 + 0.04, landing.y, UP);
  // Solid to walkers: the first flight with the landing, and the second flight along the front wall.
  boxes.push(boxAt((first.x0 + first.x1) / 2, (first.z0 + landing.z1) / 2, first.x1 - first.x0, landing.z1 - first.z0, UP));
  boxes.push(boxAt((second.x1 + second.x0) / 2, (second.z0 + second.z1) / 2, second.x0 - second.x1, second.z1 - second.z0, UP));
}
