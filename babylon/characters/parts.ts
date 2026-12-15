// The rigid parts of a body that belong to the species, not to its wardrobe: noses, teeth,
// whiskers, fingers, claws, beaks, horns, wings and spines. What and where is the shared anatomy's
// (src/characters/anatomy, BodyPart), the same data the game builds them from with three.js
// (src/characters/cast/parts.ts); here each is built with MeshBuilder in the guest's rest-pose
// space and mounted on its bone (mount.ts).
import { Matrix, Mesh, MeshBuilder, Quaternion, TransformNode, Vector3, VertexData, type Material, type Scene } from '@babylonjs/core';
import { ARM_DROP, along, mirror, SIDES, type Anatomy, type BodyPart, type Outline } from './anatomy';
import { eulerXYZ } from './animator';
import { doubleSided, glossy, linear, standard, type WardrobeMaterials } from './materials';
import { mount, place, staging, type Mounted } from './mount';
import type { Rig } from './rig';
import type { V3 } from '../../src/characters/sdf';

export interface PartsContext { scene: Scene; rig: Rig; anatomy: Anatomy; mats: WardrobeMaterials }
/** Body parts, mounted, and the materials made for them (the guest disposes these; library materials it does not). */
export interface Parts extends Mounted { owned: Material[] }

/** Where the pieces are built: one staging node for each bone they ride on. */
class Stages {
  private nodes = new Map<string, TransformNode>();
  constructor(private name: string, private scene: Scene) {}
  on(socket: string): TransformNode {
    let s = this.nodes.get(socket);
    if (!s) { s = staging(`${this.name}:${socket}`, this.scene); this.nodes.set(socket, s); }
    return s;
  }
  mount(rig: Rig): Mounted {
    const out: Mounted = { meshes: [], casters: [] };
    for (const [socket, stage] of this.nodes) {
      const m = mount(this.name, stage, socket, rig);
      out.meshes.push(...m.meshes);
      out.casters.push(...m.casters);
    }
    return out;
  }
}

const UP = Vector3.Up();
const v3 = (p: V3): Vector3 => new Vector3(p[0], p[1], p[2]);

/** A capsule whose cylinder runs `len` from `from` along `dir`, with round ends of `radius` (three's CapsuleGeometry, translated to start at its base). */
function digit(stage: TransformNode, mat: Material, from: Vector3, dir: Vector3, radius: number, len: number, scene: Scene): void {
  const d = dir.normalizeToNew();
  const m = MeshBuilder.CreateCapsule('digit', { radius, height: len + radius * 2, tessellation: 8, capSubdivisions: 3, orientation: d }, scene);
  const at = from.add(d.scale(len / 2));
  place(m, stage, mat, { x: at.x, y: at.y, z: at.z });
}

/** A cone with its base at `from`, reaching `len` along `dir` (three's ConeGeometry stood on its base and turned). */
function claw(stage: TransformNode, mat: Material, from: Vector3, dir: Vector3, radius: number, len: number, segments: number, scene: Scene): void {
  const d = dir.normalizeToNew();
  const m = MeshBuilder.CreateCylinder('claw', { height: len, diameterTop: 0, diameterBottom: radius * 2, tessellation: segments }, scene);
  const at = from.add(d.scale(len / 2));
  place(m, stage, mat, { x: at.x, y: at.y, z: at.z });
  m.rotationQuaternion = Quaternion.FromUnitVectorsToRef(UP, d, new Quaternion());
}

/**
 * A point on three's CatmullRomCurve3 through `points` at parameter `t` (its default: centripetal,
 * not closed, the ends extended straight), as its getPoint() works it out.
 */
function catmullRom(points: Vector3[], t: number): Vector3 {
  const l = points.length, p = (l - 1) * t;
  let i = Math.floor(p), w = p - i;
  if (w === 0 && i === l - 1) { i = l - 2; w = 1; }
  const p0 = i > 0 ? points[i - 1] : points[0].scale(2).subtract(points[1]);
  const p1 = points[i], p2 = points[i + 1];
  const p3 = i + 2 < l ? points[i + 2] : points[l - 1].scale(2).subtract(points[l - 2]);
  let dt0 = Math.pow(Vector3.DistanceSquared(p0, p1), 0.25), dt1 = Math.pow(Vector3.DistanceSquared(p1, p2), 0.25), dt2 = Math.pow(Vector3.DistanceSquared(p2, p3), 0.25);
  if (dt1 < 1e-4) dt1 = 1;
  if (dt0 < 1e-4) dt0 = dt1;
  if (dt2 < 1e-4) dt2 = dt1;
  const axis = (x0: number, x1: number, x2: number, x3: number): number => {
    const t1 = ((x1 - x0) / dt0 - (x2 - x0) / (dt0 + dt1) + (x2 - x1) / dt1) * dt1;
    const t2 = ((x2 - x1) / dt1 - (x3 - x1) / (dt1 + dt2) + (x3 - x2) / dt2) * dt1;
    const c2 = -3 * x1 + 3 * x2 - 2 * t1 - t2, c3 = 2 * x1 - 2 * x2 + t1 + t2;
    return x1 + t1 * w + c2 * w * w + c3 * w * w * w;
  };
  return new Vector3(axis(p0.x, p1.x, p2.x, p3.x), axis(p0.y, p1.y, p2.y, p3.y), axis(p0.z, p1.z, p2.z, p3.z));
}

/** The curve's parameter at fraction `u` of its length, measured over 200 steps (three's Curve getUtoTmapping()). */
function byLength(points: Vector3[], u: number): number {
  const N = 200, lengths = [0];
  let last = catmullRom(points, 0);
  for (let i = 1; i <= N; i++) { const p = catmullRom(points, i / N); lengths.push(lengths[i - 1] + Vector3.Distance(last, p)); last = p; }
  const target = u * lengths[N];
  let i = 0;
  while (i < N - 1 && lengths[i + 1] <= target) i++;
  const span = lengths[i + 1] - lengths[i];
  return (i + (span > 0 ? (target - lengths[i]) / span : 0)) / N;
}

/**
 * A horn (cast/parts.ts hornGeometry()): a tube through `points` that tapers to 8% of `radius`.
 * The game's tube rings stand at even lengths along the curve and are drawn in toward the curve's
 * point at the same parameter as they shrink; each ring here is centred where that puts it.
 */
function horn(name: string, points: Vector3[], radius: number, scene: Scene): Mesh {
  const SEGMENTS = 14, path: Vector3[] = [], keep: number[] = [];
  for (let i = 0; i <= SEGMENTS; i++) {
    const t = i / SEGMENTS, k = 1 - 0.92 * t;
    const ring = catmullRom(points, byLength(points, t)), centre = catmullRom(points, t);
    path.push(centre.add(ring.subtract(centre).scale(k)));
    keep.push(k);
  }
  return MeshBuilder.CreateTube(name, { path, radius, tessellation: 8, radiusFunction: (i) => radius * keep[i], cap: Mesh.NO_CAP }, scene);
}

/** The points of an outline, mirrored across x when `s` is -1: each curve in `curveSegments` steps, a straight line in one (three's Shape.extractPoints()). */
function outlinePoints(outline: Outline, s: number, curveSegments: number): [number, number][] {
  const pts: [number, number][] = [];
  const push = (x: number, y: number): void => { const l = pts[pts.length - 1]; if (!l || l[0] !== x || l[1] !== y) pts.push([x, y]); };
  outline.forEach((step, i) => {
    const [x, y] = step.to;
    if (i === 0 || !('via' in step)) { push(s * x, y); return; }
    const [ax, ay] = pts[pts.length - 1], vx = s * step.via[0], vy = step.via[1], bx = s * x;
    for (let k = 1; k <= curveSegments; k++) {
      const t = k / curveSegments, u = 1 - t;
      push(u * u * ax + 2 * u * t * vx + t * t * bx, u * u * ay + 2 * u * t * vy + t * t * y);
    }
  });
  const first = pts[0], last = pts[pts.length - 1];
  if (pts.length > 1 && first[0] === last[0] && first[1] === last[1]) pts.pop();
  return pts;
}

/** Triangles filling a simple polygon, by clipping its ears one at a time. */
function triangulate(pts: [number, number][]): number[] {
  const area = pts.reduce((a, p, i) => { const q = pts[(i + 1) % pts.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0);
  const idx = pts.map((_, i) => i);
  if (area < 0) idx.reverse();
  const cross = (a: number, b: number, c: number): number => (pts[b][0] - pts[a][0]) * (pts[c][1] - pts[a][1]) - (pts[b][1] - pts[a][1]) * (pts[c][0] - pts[a][0]);
  const inside = (p: number, a: number, b: number, c: number): boolean => cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0;
  const out: number[] = [];
  let guard = idx.length * idx.length;
  while (idx.length > 3 && guard-- > 0) {
    for (let i = 0; i < idx.length; i++) {
      const a = idx[(i + idx.length - 1) % idx.length], b = idx[i], c = idx[(i + 1) % idx.length];
      if (cross(a, b, c) <= 0) continue;
      if (idx.some((p) => p !== a && p !== b && p !== c && inside(p, a, b, c))) continue;
      out.push(a, b, c);
      idx.splice(i, 1);
      break;
    }
  }
  if (idx.length !== 3) throw new Error('Could not fill the outline: it crosses itself');
  out.push(idx[0], idx[1], idx[2]);
  return out;
}

/** A flat shape in the XY plane facing +Z, filling `pts` (three's ShapeGeometry). */
function flat(name: string, pts: [number, number][], scene: Scene): Mesh {
  const v = new VertexData();
  v.positions = pts.flatMap(([x, y]) => [x, y, 0]);
  v.indices = triangulate(pts);
  v.normals = pts.flatMap(() => [0, 0, 1]);
  const mesh = new Mesh(name, scene);
  v.applyToMesh(mesh);
  return mesh;
}

function build(c: PartsContext, at: Stages, part: BodyPart, owned: Material[]): void {
  const { scene, anatomy: a } = c, name = a.name, b = a.fit.build;
  const mat = <T extends Material>(m: T): T => { owned.push(m); return m; };
  switch (part.kind) {
    case 'nose': {
      const g = part.gloss, r = part.radius, s = part.squash;
      const m = mat(glossy(`${name}:nose`, scene, linear(g.color), g.roughness, g.clearcoat, g.clearcoatRoughness ?? 0));
      place(MeshBuilder.CreateSphere('nose', { diameterX: r * 2 * s[0], diameterY: r * 2 * s[1], diameterZ: r * 2 * s[2], segments: 10 }, scene), at.on('head'), m, { x: part.at[0], y: part.at[1], z: part.at[2] });
      return;
    }
    case 'teeth': {
      // The game's is a box with rounded edges (three's RoundedBoxGeometry); MeshBuilder has no rounded box, so this is a plain box of the same size.
      place(MeshBuilder.CreateBox('teeth', { width: part.size[0], height: part.size[1], depth: part.size[2] }, scene), at.on('head'), c.mats.paper, { x: part.at[0], y: part.at[1], z: part.at[2], rx: part.rx });
      return;
    }
    case 'whiskers': {
      // Tapered rods (three's CylinderGeometry(0.0016, 0.0006, length, 5)), which is what CreateCylinder makes.
      const hair = mat(standard(`${name}:whisker`, scene, linear(part.color), 0.6));
      const p = part.at, len = part.length;
      for (const side of [1, -1]) for (let i = 0; i < 3; i++) {
        const w = MeshBuilder.CreateCylinder('whisker', { height: len, diameterTop: 0.0032, diameterBottom: 0.0012, tessellation: 5 }, scene);
        place(w, at.on('head'), hair, { x: side * (p[0] + len * 0.45), y: p[1] + (i - 1) * 0.012, z: p[2] - i * 0.004, rz: side * (-Math.PI / 2 + (i - 1) * 0.22), ry: side * -0.25, cast: false });
      }
      return;
    }
    case 'fingers': {
      // Three stubby fingers and a thumb on each hand (cast/build.ts fingers()).
      const skin = mat(standard(`${name}:fingers`, scene, linear(part.color), 0.85));
      const palm = part.palm, size = palm * 0.3;
      for (const [s, side] of SIDES) {
        const stage = at.on(`hand${s}`);
        const wrist = along(mirror(b.shoulder, side), side, b.upperArm + b.foreArm);
        const reach = along(wrist, side, palm * 2.35), d = new Vector3(side * Math.cos(ARM_DROP), -Math.sin(ARM_DROP), 0);
        for (let i = 0; i < part.digits; i++) {
          const t = part.digits === 1 ? 0 : (i / (part.digits - 1)) * 2 - 1;
          digit(stage, skin, new Vector3(reach[0], reach[1], reach[2] + t * palm * 0.62), d.add(new Vector3(0, 0, t * 0.22)), size, size * (t === 0 ? 2.1 : 1.6), scene);
        }
        const base = along(wrist, side, palm * 1.2);
        digit(stage, skin, new Vector3(base[0], base[1], base[2] + palm * 0.7), d.scale(0.7).add(new Vector3(0, 0, 0.9)), size, size * 1.5, scene);
      }
      return;
    }
    case 'talons': {
      // Three forward claws and one back claw on each foot (cast/build.ts talons()).
      const horn = mat(glossy(`${name}:talons`, scene, linear(part.color), 0.35, 0.5, 0));
      const size = part.size;
      for (const [s, side] of SIDES) {
        const stage = at.on(`foot${s}`), x = side * b.hipX;
        const one = (dx: number, z: number, yaw: number, len: number): void =>
          claw(stage, horn, new Vector3(x + dx, size * 1.6, z), new Vector3(Math.sin(yaw), -0.18, Math.cos(yaw)), size, len, 6, scene);
        for (const t of [-1, 0, 1]) one(t * size * 2.4, part.reach - Math.abs(t) * 0.012, t * 0.3, size * 4.5);
        one(0, -0.03, Math.PI, size * 3.5);
      }
      return;
    }
    case 'beak': {
      const g = part.gloss, horn = mat(glossy(`${name}:beak`, scene, linear(g.color), g.roughness, g.clearcoat, g.clearcoatRoughness ?? 0));
      for (const k of part.cones) {
        const m = MeshBuilder.CreateCylinder('beak', { height: k.length, diameterTop: 0, diameterBottom: k.radius * 2, tessellation: k.segments }, scene);
        place(m, at.on('head'), horn, { x: k.at[0], y: k.at[1], z: k.at[2], rx: k.rx });
        m.scaling.set(k.scale[0], k.scale[1], k.scale[2]);
      }
      return;
    }
    case 'horns': {
      const g = part.gloss, bone = mat(glossy(`${name}:horn`, scene, linear(g.color), g.roughness, g.clearcoat, g.clearcoatRoughness ?? 0));
      for (const side of [1, -1]) place(horn('horn', part.path.map((p) => new Vector3(side * p[0], p[1], p[2])), part.radius, scene), at.on('head'), bone);
      return;
    }
    case 'studs': {
      const dark = mat(standard(`${name}:studs`, scene, linear(part.color), part.roughness));
      for (const side of [1, -1]) place(MeshBuilder.CreateSphere('stud', { diameter: part.radius * 2, segments: 4 }, scene), at.on('head'), dark, { x: side * part.at[0], y: part.at[1], z: part.at[2], cast: false });
      return;
    }
    case 'wings': {
      const membrane = mat(doubleSided(standard(`${name}:membrane`, scene, linear(part.membrane), 0.75)));
      const strut = mat(standard(`${name}:strut`, scene, linear(part.strut), 0.6));
      for (const side of [1, -1]) {
        // Each wing is drawn for its own side: mirrored with a negative scale, one would be inside out to the lights.
        const wing = new TransformNode('wing', scene);
        wing.parent = at.on('chest');
        wing.position.set(side * part.root[0], part.root[1], part.root[2]);
        wing.rotationQuaternion = eulerXYZ(0, side * part.yaw, side * part.roll, new Quaternion());
        wing.scaling.setAll(part.scale);
        place(flat('membrane', outlinePoints(part.outline, side, 10), scene), wing, membrane);
        const hub = new Vector3(side * part.hub[0], part.hub[1], 0);
        for (const [x, y] of part.fingers) {
          const to = new Vector3(side * x, y, 0), len = Vector3.Distance(hub, to);
          const rib = MeshBuilder.CreateCylinder('rib', { height: len, diameterTop: 0.008, diameterBottom: 0.016, tessellation: 6 }, scene);
          place(rib, wing, strut, { x: (hub.x + to.x) / 2, y: (hub.y + to.y) / 2, rz: Math.atan2(to.y - hub.y, to.x - hub.x) - Math.PI / 2 });
        }
        // The arm of the wing, from its root up to the hub the struts fan out from.
        const arm = MeshBuilder.CreateCylinder('arm', { height: Math.hypot(part.hub[0], part.hub[1]), diameterTop: 0.022, diameterBottom: 0.016, tessellation: 6 }, scene);
        place(arm, wing, strut, { x: hub.x / 2, y: hub.y / 2, rz: -side * Math.atan2(part.hub[0], part.hub[1]) });
      }
      return;
    }
    case 'spines': {
      const spine = mat(standard(`${name}:spines`, scene, linear(part.color), 0.7));
      const cone = (stage: TransformNode, r: number, h: number, y: number, z: number, rx: number): void => {
        const m = MeshBuilder.CreateCylinder('spine', { height: h, diameterTop: 0, diameterBottom: r * 2, tessellation: 4 }, scene);
        place(m, stage, spine, { y, z, rx });
        m.scaling.x = 0.5;
      };
      const nk = part.neck;
      for (let i = 0; i < nk.count; i++) cone(at.on('neck'), 0.014, 0.045, nk.y + i * nk.step, nk.z, -Math.PI / 2 + 0.5);
      const { joints, radii } = part.tail;
      for (let i = 0; i < joints.length - 1; i++) {
        const p = joints[i], q = joints[i + 1], slope = Math.atan2(q[1] - p[1], -(q[2] - p[2]));
        for (let j = 0; j < 2; j++) {
          const t = (j + 0.5) / 2, r = radii[i] + (radii[i + 1] - radii[i]) * t;
          cone(at.on(`tail${i}`), r * 0.3, r * 0.6, p[1] + (q[1] - p[1]) * t + r * 0.98 * Math.cos(slope), p[2] + (q[2] - p[2]) * t + r * 0.98 * Math.sin(slope), slope);
        }
      }
      // The spade sits on the very end of the tail, pointing along its last stretch: a four-sided cone turned to a diamond and flattened.
      const last = joints.length - 2, tip = v3(joints[joints.length - 1]), dir = tip.subtract(v3(joints[last])).normalize();
      const blade = MeshBuilder.CreateCylinder('spade', { height: part.spade.length, diameterTop: 0, diameterBottom: part.spade.radius * 2, tessellation: 4 }, scene);
      blade.bakeTransformIntoVertices(Matrix.RotationY(Math.PI / 4).multiply(Matrix.Scaling(1, 1, 0.28)));
      const end = tip.add(dir.scale(0.04));
      place(blade, at.on(`tail${last}`), spine, { x: end.x, y: end.y, z: end.z });
      blade.rotationQuaternion = Quaternion.FromUnitVectorsToRef(UP, dir, new Quaternion());
      return;
    }
  }
}

/** Builds and mounts every rigid part of the guest's body. */
export function buildParts(c: PartsContext): Parts {
  const at = new Stages(`${c.anatomy.name}:parts`, c.scene), owned: Material[] = [];
  for (const part of c.anatomy.parts) build(c, at, part, owned);
  return { ...at.mount(c.rig), owned };
}
