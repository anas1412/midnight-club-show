import { BoxGeometry, Group, type HemisphereLight } from 'three';
import type { Seat } from '../player/seats';
import { add, rbox, turned, worldUV } from '../render/geometry';
import type { Materials } from '../render/materials/library';
import { mergeStatic } from '../render/merge';
import { shower } from '../render/shown';
import type { Quality } from '../render/quality';
import { boxAt, overlaps, type Bounds, type Box } from './colliders';
import { FIXTURES, LAYOUT, UP, WALL, WELL } from './layout';
import { wallPieces } from './exterior';
import { PALETTE, type Prop } from './prop';
import { bookshelf } from './props/bookshelf';
import { armchair, wingback } from './props/chairs';
import type { HouseLights } from './lights';
import { framed, nightWindow, painting, projector, type Painting, type PaintingImages, type ProjectorProp } from './props/fixtures';
import { fittings, type Fittings } from './props/fittings';
import { carpet, type CarpetImages } from './props/carpets';
import { dimmer } from '../render/lightmap';
import { futon } from './props/futon';
import { gramophone, type GramophoneProp } from './props/gramophone';
import { lamp, type LampProp } from './props/lamp';
import { tv, type TvProp } from './props/tv';

/** The cinema, upstairs. */
export const ROOM: Bounds = { halfWidth: 4.5, halfDepth: 4, height: 3.1, floor: UP };

export interface Room {
  group: Group;
  boxes: Box[];
  seats: Seat[];
  lamps: LampProp[];
  gramophone: GramophoneProp;
  tv: TvProp;
  projector: ProjectorProp;
  fill: HemisphereLight;
  /** The sconces, the chandelier and the picture lamps (props/fittings.ts). */
  fittings: Fittings;
  /** Shows or hides the room, all but its lights (see render/shown.ts). It is out of sight from the street. */
  show(shown: boolean): void;
}

/** A doorway through a wall: centred `x` along it, `w` wide and `h` high, from the floor. */
export interface Opening { x: number; w: number; h: number }

/** The stretches of [-length/2, length/2] left either side of `gap` (from, to); all of it with no gap. */
function spans(length: number, gap: [number, number] | null): [number, number][] {
  if (!gap) return [[-length / 2, length / 2]];
  return [[-length / 2, gap[0]], [gap[1], length / 2]].filter(([a, b]) => b - a > 0.01) as [number, number][];
}

/**
 * One wall, built along +X with its face at z = 0 looking toward +Z. With an `opening`,
 * the wall stops round a doorway: the wallpaper is cut into pieces round it, and the
 * panelling, skirting and chair rail stop either side.
 */
export function wall(mats: Materials, length: number, opening?: Opening, H = ROOM.height): Group {
  const g = new Group();
  const dark = mats.wood(PALETTE.walnut), trim = mats.wood(PALETTE.mahogany);
  const gap: [number, number] | null = opening ? [opening.x - opening.w / 2, opening.x + opening.w / 2] : null;
  // The plaster: whole, or the pieces either side of the doorway and the one over it. Each piece keeps the
  // texture coordinates it had as part of the whole wall, so the paper's pattern runs on unbroken across them.
  const piece = (x0: number, x1: number, y0: number, y1: number): void => {
    const geo = new BoxGeometry(x1 - x0, y1 - y0, WALL).translate((x0 + x1) / 2, (y0 + y1) / 2 - H / 2, 0);
    // Cast shadows when there is a doorway: that wall faces the street, and the lamps' light must stay indoors.
    add(g, worldUV(geo), mats.wallpaper, { y: H / 2, z: -WALL / 2, cast: !!opening });
  };
  for (const [a, b] of spans(length, gap)) piece(a, b, 0, H);
  if (opening) piece(gap![0], gap![1], opening.h, H);
  // A run of trim below the doorway's head stops at the doorway's frame; above it, it runs right across.
  const cut: [number, number] | null = gap ? [gap[0] - 0.13, gap[1] + 0.13] : null;
  const run = (y: number, h: number, d: number, r: number, mat: typeof dark, z: number): void => {
    for (const [a, b] of spans(length, cut && y - h / 2 < opening!.h ? cut : null)) add(g, rbox(b - a, h, d, r), mat, { x: (a + b) / 2, y, z, cast: false });
  };
  run(0.55, 0.82, 0.02, 0.004, dark, 0.01);
  run(0.08, 0.16, 0.04, 0.012, trim, 0.02);
  run(0.985, 0.06, 0.055, 0.014, trim, 0.0275);
  const panels = Math.round(length / 0.92), pw = length / panels;
  for (let i = 0; i < panels; i++) {
    const x = -length / 2 + pw * (i + 0.5);
    // A panel that would run into the doorway's frame is left out.
    if (cut && x + (pw - 0.18) / 2 > cut[0] && x - (pw - 0.18) / 2 < cut[1]) continue;
    add(g, rbox(pw - 0.18, 0.56, 0.018, 0.012), dark, { x, y: 0.56, z: 0.029, cast: false });
    add(g, rbox(pw - 0.3, 0.44, 0.012, 0.01), dark, { x, y: 0.56, z: 0.044, cast: false });
  }
  add(g, rbox(length, 0.035, 0.03, 0.01), trim, { y: 2.48, z: 0.015, cast: false });
  add(g, rbox(length, 0.16, 0.07, 0.02), mats.plaster, { y: H - 0.08, z: 0.035, cast: false });
  add(g, rbox(length, 0.07, 0.15, 0.02), mats.plaster, { y: H - 0.035, z: 0.075, cast: false });
  return g;
}

function place(prop: Prop, x: number, z: number, yaw: number, room: Room): void {
  prop.object.position.set(x, 0, z);
  prop.object.rotation.y = yaw;
  room.group.add(prop.object);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  for (const b of prop.boxes) room.boxes.push(boxAt(x + b.x * c + b.z * s, z - b.x * s + b.z * c, b.w, b.d, b.h, yaw));
  for (const seat of prop.seats) {
    room.seats.push({ id: room.seats.length + 1, x: x + seat.x * c + seat.z * s, y: seat.y, z: z - seat.x * s + seat.z * c, yaw, tail: seat.tail, width: seat.width, occupant: null });
  }
}

/**
 * The cinema on the first floor, built at floor level and raised to `UP` as a whole. Its lamps are
 * built round the house's lights, made before it. The stairs from the hall come up through its floor.
 */
export function buildRoom(mats: Materials, _quality: Quality, lights: HouseLights, paintings: PaintingImages, carpets: CarpetImages): Room {
  const group = new Group();
  group.position.y = UP;
  const { halfWidth: W, halfDepth: D, height: H } = ROOM;

  // The floorboards round the stairwell. They cast shadows: the lamps' light stays out of the hall below.
  for (const p of wallPieces({ x0: -W - 0.15, x1: W + 0.15, y0: -D - 0.15, y1: D + 0.15 }, [{ x0: WELL.x0, x1: WELL.x1 + 0.2, y0: WELL.z0, y1: WELL.z1 + 0.2 }])) {
    add(group, worldUV(new BoxGeometry(p.x1 - p.x0, 0.1, p.y1 - p.y0).translate((p.x0 + p.x1) / 2, -0.05, (p.y0 + p.y1) / 2), 2), mats.floor);
  }
  stairwell(mats, group);
  add(group, worldUV(new BoxGeometry(W * 2 + 0.3, 0.1, D * 2 + 0.3), 2), mats.plaster, { y: H + 0.05, cast: false });
  // Ceiling rose. The profile runs from its lowest point up to the rim so the faces point down into
  // the room, and it has no flat top: a top lying in the ceiling's own plane flickers against it.
  add(group, turned([[0, -0.13], [0.16, -0.12], [0.2, -0.08], [0.36, -0.07], [0.4, -0.04], [0.52, -0.02], [0.5, 0.01]], 48), mats.plaster, { y: H, cast: false });
  for (const [length, x, z, yaw] of [[W * 2, 0, -D, 0], [W * 2, 0, D, Math.PI], [D * 2, -W, 0, Math.PI / 2], [D * 2, W, 0, -Math.PI / 2]] as const) {
    const w = wall(mats, length);
    w.position.set(x, 0, z);
    w.rotation.y = yaw;
    group.add(w);
  }
  // The Vase Carpet, along the room in front of the seats (props/carpets.ts).
  carpet(group, carpets, 'rug', 3.7, { x: 0, z: 0.25, lengthwise: true });

  const fill = lights.fill;
  group.add(fill);

  const lamps = lights.lamps.map((pool) => lamp(mats, pool));
  const gram = gramophone(mats), set = tv(mats), proj = projector(mats);
  const room: Room = { group, boxes: [], seats: [], lamps, gramophone: gram, tv: set, projector: proj, fill, fittings: { bulbs: [], attachBulbs: () => {} }, show: () => {} };

  const make: Record<string, () => Prop> = {
    futon: () => futon(mats), wingback: () => wingback(mats), armchair: () => armchair(mats),
    bookshelf: () => bookshelf(mats),
    lampA: () => lamps[0], lampB: () => lamps[1], gramophone: () => gram, tv: () => set,
  };
  for (const item of LAYOUT) place(make[item.prop](), item.x, item.z, item.yaw, room);
  for (const f of FIXTURES) room.boxes.push(boxAt(f.x, f.z, f.w, f.d, f.h));
  for (const clash of overlaps(room.boxes)) console.warn(`Room layout: colliders ${clash[0]} and ${clash[1]} overlap`);

  const win = nightWindow(mats, Math.PI / 2);
  win.position.set(-W, 1.75, -1.3); win.rotation.y = Math.PI / 2;
  proj.object.position.set(0, 2.42, D); proj.object.rotation.y = Math.PI;
  group.add(win, proj.object);

  // The paintings: three upright ones close together on the window wall, the two wide ones on
  // the opposite wall, the wave by the projector.
  const hang: [Painting, number, number, number, number][] = [['pearl', -W, 1.7, 1.55, Math.PI / 2], ['scream', -W, 1.95, 2.3, Math.PI / 2], ['kiss', -W, 1.65, 3.05, Math.PI / 2], ['starrynight', W, 1.75, 0.55, -Math.PI / 2], ['nightwatch', W, 1.9, 3.0, -Math.PI / 2], ['wave', 2.6, 1.85, D, Math.PI]];
  hang.forEach(([which, x, y, z, yaw], i) => {
    const p = painting(mats, paintings, which, i % 2 === 1);
    p.position.set(x, y, z); p.rotation.y = yaw;
    group.add(p);
  });
  // Sconces either side of the screen and either side of the projector, the chandelier from the
  // rose, a picture lamp over each painting. They dim with the floor lamps, as their baked light does.
  room.fittings = fittings(mats, group, {
    sconces: [[-3.1, -D, 0], [3.1, -D, 0], [-1.5, D, Math.PI], [1.3, D, Math.PI]],
    chandelier: [0, 0, H],
    paintings: hang.map(([which, x, y, z, yaw]) => ({ x, y, z, yaw, ...framed(which) })),
  }, dimmer);
  mergeStatic(group);
  room.show = shower(group);
  return room;
}

/**
 * A banister: turned balusters under a moulded handrail, from (x0, y0, z0) to (x1, y1, z1) on the
 * floor of `g`; sloped when the two ends are at different heights, as up a flight of stairs.
 */
export function banister(mats: Materials, g: Group, x0: number, z0: number, x1: number, z1: number, y0 = 0, y1 = y0): void {
  const rail = mats.wood(PALETTE.mahogany, 0.6), baluster = mats.wood(PALETTE.walnut);
  const length = Math.hypot(x1 - x0, z1 - z0, y1 - y0), flat = Math.hypot(x1 - x0, z1 - z0);
  const top = 0.92;
  const handrail = add(g, rbox(0.07, 0.06, length, 0.02), rail, { x: (x0 + x1) / 2, y: (y0 + y1) / 2 + top, z: (z0 + z1) / 2 });
  // Turned to the run, then tipped up to the slope.
  handrail.rotation.set(-Math.atan2(y1 - y0, flat), Math.atan2(x1 - x0, z1 - z0), 0, 'YXZ');
  const n = Math.max(2, Math.round(flat / 0.13));
  const shape = turned([[0, 0], [0.022, 0], [0.022, 0.08], [0.014, 0.12], [0.02, 0.3], [0.012, 0.6], [0.016, 0.85], [0.014, top], [0, top]], 8);
  for (let i = 1; i < n; i++) {
    const t = i / n;
    add(g, shape, baluster, { x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t, z: z0 + (z1 - z0) * t, cast: false });
  }
  for (const [x, z, y] of [[x0, z0, y0], [x1, z1, y1]]) add(g, rbox(0.09, top + 0.1, 0.09, 0.012), rail, { x, y: y + (top + 0.1) / 2, z });
}

/** The edge of the stairwell in the cinema's floor: lined down to the hall's ceiling, and railed round. */
function stairwell(mats: Materials, g: Group): void {
  const trim = mats.wood(PALETTE.mahogany);
  const deep = UP - ROOM.height + 0.1;
  // Lining boards on the two open sides, from the floor down to the hall's ceiling.
  add(g, rbox(WELL.x1 - WELL.x0, deep, 0.03, 0.006), trim, { x: (WELL.x0 + WELL.x1) / 2, y: -deep / 2, z: WELL.z0 });
  add(g, rbox(0.03, deep, WELL.z1 - WELL.z0, 0.006), trim, { x: WELL.x0, y: -deep / 2, z: (WELL.z0 + WELL.z1) / 2 });
  // The rail runs along the open side and down the near end, leaving the end where the stairs arrive open.
  banister(mats, g, WELL.x1 - 0.06, WELL.z0, WELL.x0, WELL.z0);
  banister(mats, g, WELL.x0, WELL.z0, WELL.x0, WELL.z0 + 0.8);
  // Where the well opens the cinema's two walls down to the hall, their paper is carried on down.
  add(g, rbox(WELL.x1 - WELL.x0, deep, 0.02, 0), mats.wallpaper, { x: (WELL.x0 + WELL.x1) / 2, y: -deep / 2, z: WELL.z1 - 0.01, cast: false });
  add(g, rbox(0.02, deep, WELL.z1 - WELL.z0, 0), mats.wallpaper, { x: WELL.x1 - 0.01, y: -deep / 2, z: (WELL.z0 + WELL.z1) / 2, cast: false });
}
