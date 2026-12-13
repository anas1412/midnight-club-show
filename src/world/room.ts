import { BoxGeometry, Group, HemisphereLight } from 'three';
import type { Seat } from '../player/seats';
import { add, rbox, turned, worldUV } from '../render/geometry';
import type { Materials } from '../render/materials/library';
import { mergeStatic } from '../render/merge';
import type { Quality } from '../render/quality';
import { boxAt, overlaps, type Bounds, type Box } from './colliders';
import { FIXTURES, LAYOUT, MIRROR } from './layout';
import { PALETTE, type Prop } from './prop';
import { bookshelf } from './props/bookshelf';
import { armchair, wingback } from './props/chairs';
import { door, nightWindow, portrait, projector, type ProjectorProp } from './props/fixtures';
import { futon } from './props/futon';
import { gramophone, type GramophoneProp } from './props/gramophone';
import { lamp, type LampProp } from './props/lamp';
import { pierGlass, type MirrorProp } from './props/mirror';
import { phoneTable } from './props/phone';
import { tv, type TvProp } from './props/tv';

export const ROOM: Bounds = { halfWidth: 4.5, halfDepth: 4, height: 3.1 };

export interface Room {
  group: Group;
  boxes: Box[];
  seats: Seat[];
  lamps: LampProp[];
  mirror: MirrorProp;
  gramophone: GramophoneProp;
  tv: TvProp;
  projector: ProjectorProp;
  fill: HemisphereLight;
}

/** One wall, built along +X with its face at z = 0 looking toward +Z. */
function wall(mats: Materials, length: number): Group {
  const g = new Group();
  const H = ROOM.height, dark = mats.wood(PALETTE.walnut), trim = mats.wood(PALETTE.mahogany);
  add(g, worldUV(new BoxGeometry(length, H, 0.14)), mats.wallpaper, { y: H / 2, z: -0.07, cast: false });
  add(g, rbox(length, 0.82, 0.02, 0.004), dark, { y: 0.55, z: 0.01, cast: false });
  add(g, rbox(length, 0.16, 0.04, 0.012), trim, { y: 0.08, z: 0.02, cast: false });
  add(g, rbox(length, 0.06, 0.055, 0.014), trim, { y: 0.985, z: 0.0275, cast: false });
  const panels = Math.round(length / 0.92), pw = length / panels;
  for (let i = 0; i < panels; i++) {
    const x = -length / 2 + pw * (i + 0.5);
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

export function buildRoom(mats: Materials, quality: Quality): Room {
  const group = new Group();
  const { halfWidth: W, halfDepth: D, height: H } = ROOM;

  add(group, worldUV(new BoxGeometry(W * 2 + 0.3, 0.1, D * 2 + 0.3), 2), mats.floor, { y: -0.05, cast: false });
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
  add(group, new BoxGeometry(5.3, 0.018, 3.98), mats.rug, { x: 0, y: 0.009, z: 0.25, cast: false });

  const fill = new HemisphereLight(0xffe2bd, 0x3a261a, 0.8);
  group.add(fill);

  const lamps = [lamp(mats, quality.shadowSize), lamp(mats, quality.shadowSize)];
  const gram = gramophone(mats), set = tv(mats), proj = projector(mats);
  const mirror = pierGlass(mats, quality.mirror);
  const room: Room = { group, boxes: [], seats: [], lamps, mirror, gramophone: gram, tv: set, projector: proj, fill };

  const make: Record<string, () => Prop> = {
    futon: () => futon(mats), wingback: () => wingback(mats), armchair: () => armchair(mats),
    bookshelf: () => bookshelf(mats), phone: () => phoneTable(mats),
    lampA: () => lamps[0], lampB: () => lamps[1], gramophone: () => gram, tv: () => set,
  };
  for (const item of LAYOUT) place(make[item.prop](), item.x, item.z, item.yaw, room);
  for (const f of FIXTURES) room.boxes.push(boxAt(f.x, f.z, f.w, f.d, f.h));
  for (const clash of overlaps(room.boxes)) console.warn(`Room layout: colliders ${clash[0]} and ${clash[1]} overlap`);

  const d = door(mats);
  d.position.set(0, 0, D); d.rotation.y = Math.PI;
  const win = nightWindow(mats, Math.PI / 2);
  win.position.set(-W, 1.75, -1.3); win.rotation.y = Math.PI / 2;
  proj.object.position.set(0, 2.42, D); proj.object.rotation.y = Math.PI;
  mirror.object.position.set(MIRROR.x, 0, MIRROR.z); mirror.object.rotation.y = Math.PI;
  group.add(d, win, proj.object, mirror.object);

  const hang: [number, number, number, number][] = [[-W, 1.7, 1.55, Math.PI / 2], [-W, 2.0, 2.3, Math.PI / 2], [-W, 1.65, 3.05, Math.PI / 2], [W, 1.75, 0.55, -Math.PI / 2], [W, 2.02, 3.0, -Math.PI / 2], [2.6, 1.85, D, Math.PI]];
  hang.forEach(([x, y, z, yaw], i) => {
    const p = portrait(mats, i, i % 2 === 1);
    p.position.set(x, y, z); p.rotation.y = yaw;
    group.add(p);
  });
  mergeStatic(group);
  return room;
}
