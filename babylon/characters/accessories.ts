// The accessory catalogue: rigid things worn on a body (hats, ties, spectacles, garters), fitted
// from the body's measurements and hung on named socket bones, each removable on its own without
// rebuilding the guest. A hat also says where it presses the fur flat. The pieces are the game's
// own (the wardrobe half of each src/characters/cast/*.ts dress(), and cast/hats.ts seat() and
// oval()), built with MeshBuilder: lathes for turned hats, cylinders, spheres, tori.
//
// Socket: each accessory is parented to its bone's TransformNode, the node the bone is linked to
// (rig.ts). That node's world matrix is the bone's pose, worked out by the ordinary node
// hierarchy. Mesh.attachToBone(bone, mesh) is the way for bones with no node: it parents to the
// Bone and multiplies in the skinned mesh's world matrix, and calls skeleton.prepare(true) to have
// the bone's matrix ready (transformNode.pure.js). With linked nodes that is a second route to the
// same matrix, so parenting to the node is the direct one.
import { Material, Mesh, MeshBuilder, PBRMaterial, Quaternion, TransformNode, Vector3, VertexData, type Scene } from '@babylonjs/core';
import { ARM_DROP, along, mirror, type Anatomy } from './anatomy';
import { eulerXYZ } from './animator';
import { brow, dome, perch, pressed, type Brow } from './hats';
import { doubleSided, linear, standard, type WardrobeMaterials } from './materials';
import { mount, place, staging, worldUV, type Mounted } from './mount';
import type { Rig } from './rig';

export interface AccessoryContext { scene: Scene; rig: Rig; anatomy: Anatomy; mats: WardrobeMaterials }

/** An accessory as worn: its meshes, and the materials made for it alone (library materials are not among them). */
export interface Worn extends Mounted { owned: Material[] }

export interface AccessoryEntry {
  /** The bones it rides on: one, or one a side (garters). Its pieces are built once for each. */
  sockets: string[];
  /** Where it presses the fur flat on this body, in the body's own space; negative inside. */
  furMask?(a: Anatomy): (x: number, y: number, z: number) => number;
  /** Builds its pieces for `socket` under `stage`, in the body's rest-pose space; returns the materials it made. */
  build(c: AccessoryContext, stage: TransformNode, socket: string): Material[] | void;
}

/** A node standing on the brow, sunk by `sink`, tilted by Euler XYZ `tilt` (cast/hats.ts seat()). */
function seat(name: string, stage: TransformNode, b: Brow, sink: number, tilt: [number, number, number], scene: Scene): TransformNode {
  const hat = new TransformNode(name, scene);
  hat.parent = stage;
  hat.position.set(b.x, b.y - sink, b.z);
  hat.rotationQuaternion = eulerXYZ(tilt[0], tilt[1], tilt[2], new Quaternion());
  return hat;
}

/**
 * A part turned on a lathe and stretched to the oval of the head (cast/hats.ts oval()). The
 * profile's radii are in multiples of the band: 1 is the head itself at the brow.
 */
function oval(name: string, hat: TransformNode, b: Brow, profile: [number, number][], material: Material, scene: Scene, pad = 0, segments = 40): Mesh {
  const m = place(MeshBuilder.CreateLathe(name, { shape: profile.map(([r, y]) => new Vector3(r, y, 0)), tessellation: segments }, scene), hat, material);
  m.scaling.set(b.rx + pad, 1, b.rz + pad);
  return m;
}

/** Turns three's torus (round the Z axis) into Babylon's (round the Y axis) before `q`. */
const STAND = Quaternion.RotationAxis(Vector3.Right(), Math.PI / 2);

/** A ring of radius `radius` and tube `tube` round the Z axis, as three's TorusGeometry is, turned by `q` after that. */
function torus(name: string, parent: TransformNode, material: Material, radius: number, tube: number, segments: number, at: Vector3, q: Quaternion, scene: Scene, cast: boolean): Mesh {
  const m = place(MeshBuilder.CreateTorus(name, { diameter: radius * 2, thickness: tube * 2, tessellation: segments }, scene), parent, material, { x: at.x, y: at.y, z: at.z, cast });
  m.rotationQuaternion = q.multiply(STAND);
  return m;
}

/** A flat ring between radii `inner` and `outer` from angle `start` through `length`, in the XY plane facing +Z (three's RingGeometry). */
function ring(name: string, inner: number, outer: number, segments: number, start: number, length: number, scene: Scene): Mesh {
  const positions: number[] = [], normals: number[] = [], indices: number[] = [];
  for (const r of [inner, outer]) {
    for (let i = 0; i <= segments; i++) {
      const a = start + (i / segments) * length;
      positions.push(r * Math.cos(a), r * Math.sin(a), 0);
      normals.push(0, 0, 1);
    }
  }
  for (let i = 0; i < segments; i++) {
    const a = i, b = i + segments + 1, c = i + segments + 2, d = i + 1;
    indices.push(a, b, d, b, c, d);
  }
  const v = new VertexData();
  v.positions = positions; v.normals = normals; v.indices = indices;
  const mesh = new Mesh(name, scene);
  v.applyToMesh(mesh);
  return mesh;
}

/** The eye on the guest's left (+X), which spectacles and a monocle are fitted round. */
const leftEye = (a: Anatomy) => a.eyes.reduce((l, e) => (e.pos[0] > l.pos[0] ? e : l));

/**
 * A head measured at a hat band's height, given as a fraction of the skull's height above its
 * centre: the fraction the hat's band sat at on the head it was made for.
 */
const band = (a: Anatomy, fraction: number): Brow => brow(a.body, a.fit.skull.c[1] + a.fit.skull.r[1] * fraction, a.fit.skull.c[2]);

/** Straw boater: its band is perched on the skull a little forward of its middle (cast/fox.ts). */
const boaterBrow = (a: Anatomy): Brow => perch(a.body, 0, a.fit.skull.c[2] + 0.015, 0.078);
/** Flat cap (cast/rat.ts). */
const capBrow = (a: Anatomy): Brow => perch(a.body, 0, a.fit.skull.c[2] + 0.02, 0.076);
/** Fez: perched a touch to the left, so it leans with its tilt (cast/bear.ts). */
const fezBrow = (a: Anatomy): Brow => perch(a.body, 0.01, a.fit.skull.c[2] - 0.02, 0.08);
/** Beret: its band perched well to the right, so the soft top slouches that way (cast/cat.ts). */
const beretBrow = (a: Anatomy): Brow => perch(a.body, -0.03, a.fit.skull.c[2], 0.078);
// Hats that hug the head all the way round sit at a band height: the raccoon's eyeshade at 1.212 m
// on a skull centred at 1.14 m, 0.135 m high; the crow's bowler at 1.3 on 1.22 and 0.13; the
// dragon's top hat at 1.35 on 1.28 and 0.115 (cast/raccoon.ts, crow.ts, dragon.ts).
const shadeBrow = (a: Anatomy): Brow => band(a, 0.072 / 0.135);
const bowlerBrow = (a: Anatomy): Brow => band(a, 0.08 / 0.13);
const topHatBrow = (a: Anatomy): Brow => band(a, 0.07 / 0.115);

const OXBLOOD = 0x6e1423, TWEED = 0x6b5a3c;

/**
 * A silk bow tie at the throat, in front of the collar (cast/build.ts bowTie()). It is sized to
 * the chest: the fox's, 0.15 m in half-width, wears it at its own size.
 */
function bowTie(color: number): AccessoryEntry {
  return {
    sockets: ['chest'],
    build(c, stage) {
      const f = c.anatomy.fit;
      const tie = seat('bowTie', stage, { x: 0, y: f.build.neck + 0.01, z: f.neck.a[2] + f.neck.r[0] + 0.047, rx: 0, rz: 0 }, 0, [0, 0, 0], c.scene);
      tie.scaling.setAll(f.chest.r[0] / 0.15);
      const silk = c.mats.velvet(color);
      for (const side of [1, -1]) {
        const wing = MeshBuilder.CreateSphere('wing', { diameterX: 0.084, diameterY: 0.054, diameterZ: 0.026, segments: 10 }, c.scene);
        place(wing, tie, silk, { x: side * 0.04, rz: side * 0.12 });
      }
      place(MeshBuilder.CreateSphere('knot', { diameterX: 0.028, diameterY: 0.034, diameterZ: 0.028, segments: 8 }, c.scene), tie, silk, { z: 0.006 });
    },
  };
}

export const ACCESSORIES: Record<string, AccessoryEntry> = {
  /** Straw boater with an oxblood felt band (cast/fox.ts). */
  boater: {
    sockets: ['head'],
    furMask: (a) => pressed(boaterBrow(a), 0.03, 0.004),
    build(c, stage) {
      const hat = seat('boater', stage, boaterBrow(c.anatomy), 0.004, [0.1, 0, -0.1], c.scene);
      // Brim, crown and top as one turned profile of [radius, height] points.
      const profile: [number, number][] = [[0.06, 0], [0.118, 0], [0.121, 0.006], [0.118, 0.012], [0.078, 0.014], [0.075, 0.06], [0.07, 0.068], [0, 0.068]];
      const straw = MeshBuilder.CreateLathe('boater', { shape: profile.map(([r, y]) => new Vector3(r, y, 0)), tessellation: 36 }, c.scene);
      place(worldUV(straw, 0.25), hat, c.mats.straw);
      const band = MeshBuilder.CreateCylinder('band', { height: 0.024, diameterTop: 0.155, diameterBottom: 0.157, tessellation: 36, cap: Mesh.NO_CAP }, c.scene);
      place(band, hat, c.mats.felt(OXBLOOD), { y: 0.027 });
    },
  },
  /** Tweed flat cap with a short peak (cast/rat.ts). */
  flatCap: {
    sockets: ['head'],
    // The cap is longer than it is wide: the fur is pressed flat over an oval 0.1 m front to back.
    furMask: (a) => pressed({ ...capBrow(a), rz: 0.1 }, 0.004, 0.004),
    build(c, stage) {
      const cap = seat('flatCap', stage, capBrow(c.anatomy), -0.026, [0.14, 0, 0.05], c.scene);
      const tweed = c.mats.felt(TWEED);
      place(MeshBuilder.CreateSphere('crown', { diameterX: 0.152, diameterY: 0.072, diameterZ: 0.2, segments: 12 }, c.scene), cap, tweed);
      place(MeshBuilder.CreateSphere('peak', { diameterX: 0.124, diameterY: 0.016, diameterZ: 0.1, segments: 8 }, c.scene), cap, tweed, { y: -0.012, z: 0.085 });
      place(MeshBuilder.CreateSphere('button', { diameter: 0.018, segments: 6 }, c.scene), cap, tweed, { y: 0.036 });
    },
  },
  /** Oxblood felt fez with a black tassel (cast/bear.ts). */
  fez: {
    sockets: ['head'],
    furMask: (a) => pressed(fezBrow(a), 0.006, 0.004),
    build(c, stage) {
      const fez = seat('fez', stage, fezBrow(c.anatomy), 0.004, [-0.05, 0, -0.08], c.scene);
      const profile: [number, number][] = [[0, 0], [0.08, 0], [0.066, 0.092], [0.06, 0.096], [0, 0.096]];
      place(MeshBuilder.CreateLathe('fez', { shape: profile.map(([r, y]) => new Vector3(r, y, 0)), tessellation: 32 }, c.scene), fez, c.mats.felt(0x8e1f2a));
      // The tassel: a cord across the top, hanging down the side, and its tuft.
      const black = c.mats.felt(0x15120f);
      place(MeshBuilder.CreateCylinder('cord', { height: 0.07, diameter: 0.006, tessellation: 6 }, c.scene), fez, black, { x: 0.035, y: 0.1, rz: Math.PI / 2 });
      place(MeshBuilder.CreateCylinder('drop', { height: 0.06, diameter: 0.006, tessellation: 6 }, c.scene), fez, black, { x: 0.07, y: 0.07 });
      place(MeshBuilder.CreateSphere('tuft', { diameterX: 0.022, diameterY: 0.022 * 1.7, diameterZ: 0.022, segments: 8 }, c.scene), fez, black, { x: 0.07, y: 0.035 });
    },
  },
  /** Black felt beret: a band on the head and a soft top spread wider, slouched to one side (cast/cat.ts). */
  beret: {
    sockets: ['head'],
    furMask: (a) => pressed(beretBrow(a), 0.02, 0.004),
    build(c, stage) {
      const beret = seat('beret', stage, beretBrow(c.anatomy), -0.021, [0.08, 0, 0.2], c.scene);
      const felt = c.mats.felt(0x17151a);
      place(MeshBuilder.CreateSphere('top', { diameterX: 0.21, diameterY: 0.06, diameterZ: 0.21, segments: 14 }, c.scene), beret, felt);
      place(MeshBuilder.CreateCylinder('band', { height: 0.014, diameterTop: 0.148, diameterBottom: 0.156, tessellation: 28 }, c.scene), beret, felt, { y: -0.018 });
      place(MeshBuilder.CreateCylinder('stalk', { height: 0.02, diameterTop: 0.006, diameterBottom: 0.008, tessellation: 6 }, c.scene), beret, felt, { y: 0.036 });
    },
  },
  /** Dealer's eyeshade: a bakelite band hugging the head, a green see-through visor clear of the eyes (cast/raccoon.ts). */
  eyeshade: {
    sockets: ['head'],
    build(c, stage) {
      const b = shadeBrow(c.anatomy);
      const shade = seat('eyeshade', stage, b, 0, [-0.13, 0, 0], c.scene);
      oval('band', shade, b, [[1, -0.011], [1.03, -0.013], [1.045, 0], [1.03, 0.013], [1, 0.011]], c.mats.bakelite, c.scene, 0.004);
      // three's MeshStandardMaterial, roughness 0.35, 82% opaque, glowing faintly green, drawn from both sides.
      const visor = doubleSided(standard('eyeshade:visor', c.scene, linear(0x1c8a52), 0.35));
      visor.alpha = 0.82;
      visor.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
      visor.emissiveColor = linear(0x0a3a20);
      const brim = place(ring('visor', 1.02, 1.62, 40, Math.PI * 0.14, Math.PI * 0.72, c.scene), shade, visor, { rx: Math.PI / 2 + 0.16, z: 0.005, cast: false });
      brim.scaling.set(b.rx, b.rz, 1);
      return [visor];
    },
  },
  /** Oxblood velvet garters, one round each upper arm, a little over half way to the elbow (cast/raccoon.ts). */
  sleeveGarters: {
    sockets: ['armL', 'armR'],
    build(c, stage, socket) {
      const f = c.anatomy.fit, b = f.build, side = socket === 'armL' ? 1 : -1;
      const mid = along(mirror(b.shoulder, side), side, b.upperArm * 0.62);
      // Turned to face along the arm, then tipped down with it.
      const q = Quaternion.RotationAxis(Vector3.Up(), Math.PI / 2).multiply(Quaternion.RotationAxis(Vector3.Right(), side * ARM_DROP));
      torus('garter', stage, c.mats.velvet(OXBLOOD), f.arm[1] + 0.02, 0.006, 24, new Vector3(...mid), q, c.scene, true);
    },
  },
  /** Round brass spectacles, a rim before each eye and arms back past the ears (cast/rabbit.ts). */
  spectacles: {
    sockets: ['head'],
    build(c, stage) {
      // Fitted to the eyes: on the rabbit the rims stand 3 cm in front of them, a third wider.
      const e = leftEye(c.anatomy), x = e.pos[0] - 0.002, r = e.radius * (4 / 3);
      const specs = new TransformNode('spectacles', c.scene);
      specs.parent = stage;
      specs.position.set(0, e.pos[1] - 0.002, e.pos[2] + 0.03);
      const brass = c.mats.brass;
      for (const side of [1, -1]) {
        torus('rim', specs, brass, r, 0.004, 28, new Vector3(side * x, 0, 0), Quaternion.RotationAxis(Vector3.Up(), side * e.yaw * 0.8), c.scene, false);
        // The arm runs back from the rim to behind the ear.
        place(MeshBuilder.CreateCylinder('arm', { height: 0.14, diameter: 0.006, tessellation: 6 }, c.scene), specs, brass, { x: side * (x + 0.05), z: -0.075, rx: Math.PI / 2, rz: side * 0.16, cast: false });
      }
      place(MeshBuilder.CreateCylinder('bridge', { height: (x - r) * 2 + 0.002, diameter: 0.006, tessellation: 6 }, c.scene), specs, brass, { z: 0.014, rz: Math.PI / 2, cast: false });
    },
  },
  /** A brass monocle over the left eye, its chain dropping to the collar (cast/owl.ts). */
  monocle: {
    sockets: ['head'],
    build(c, stage) {
      const e = leftEye(c.anatomy), z = e.pos[2] + e.radius + 0.003;
      torus('monocle', stage, c.mats.brass, e.radius + 0.007, 0.004, 32, new Vector3(e.pos[0], e.pos[1], z), Quaternion.RotationAxis(Vector3.Up(), e.yaw), c.scene, false);
      place(MeshBuilder.CreateCylinder('chain', { height: 0.17, diameter: 0.0032, tessellation: 5 }, c.scene), stage, c.mats.brass, { x: e.pos[0] + 0.054, y: e.pos[1] - 0.115, z: z - 0.031, rx: 0.2, rz: 0.12, cast: false });
    },
  },
  /** A grey felt bowler the size of the head it sits on: curled brim, straight band, round crown (cast/crow.ts). */
  bowler: {
    sockets: ['head'],
    // The fur is pressed flat as far out as the brim reaches: 1.42 bands.
    furMask: (a) => { const b = bowlerBrow(a); return pressed(b, b.rx * 0.42); },
    build(c, stage) {
      const b = bowlerBrow(c.anatomy), PAD = 0.006;
      const hat = seat('bowler', stage, b, 0, [-0.04, 0, 0.05], c.scene);
      oval('bowler', hat, b, [[1, 0], [1.34, -0.003], [1.42, 0.006], [1.4, 0.019], [1.33, 0.011], [1.02, 0.012], [1.02, 0.046], ...dome(1.02, 0.046, 0.068)], c.mats.felt(0x5b5854), c.scene, PAD);
      oval('band', hat, b, [[1.028, 0.013], [1.028, 0.04]], c.mats.felt(OXBLOOD), c.scene, PAD);
    },
  },
  /** A tall black top hat with a plum band (cast/dragon.ts). */
  topHat: {
    sockets: ['head'],
    // The game's dragon has no fur to press; on a furred head it is pressed as far as the brim reaches, 1.35 bands, as the bowler's is.
    furMask: (a) => { const b = topHatBrow(a); return pressed(b, b.rx * 0.35); },
    build(c, stage) {
      const b = topHatBrow(c.anatomy);
      const hat = seat('topHat', stage, b, 0, [0.04, 0, -0.05], c.scene);
      oval('topHat', hat, b, [[1, 0], [1.28, -0.003], [1.35, 0.006], [1.32, 0.017], [1.03, 0.012], [1, 0.17], [1.07, 0.182], [0, 0.182]], c.mats.felt(0x121117), c.scene);
      oval('band', hat, b, [[1.03, 0.014], [1.01, 0.05]], c.mats.felt(0x8a4a86), c.scene);
    },
  },
  /** Oxblood velvet bow tie (cast/fox.ts). */
  bowTie: bowTie(OXBLOOD),
  /** Black bow tie (cast/bear.ts). */
  blackBowTie: bowTie(0x15120f),
  /** Navy bow tie (cast/rabbit.ts). */
  navyBowTie: bowTie(0x1f2a44),
  /** Mustard bow tie (cast/owl.ts). */
  mustardBowTie: bowTie(0xc49a2e),
  /** White tie, for evening dress (cast/dragon.ts). */
  whiteTie: bowTie(0xf0ebe0),
};

/** One accessory, built and hung on its sockets. */
export function wearAccessory(name: string, c: AccessoryContext): Worn {
  const entry = ACCESSORIES[name];
  if (!entry) throw new Error(`No accessory named ${name}`);
  const worn: Worn = { meshes: [], casters: [], owned: [] };
  for (const socket of entry.sockets) {
    const stage = staging(`${c.anatomy.name}:${name}`, c.scene);
    const owned = entry.build(c, stage, socket);
    if (owned) worn.owned.push(...owned);
    const m = mount(`${c.anatomy.name}:${name}`, stage, socket, c.rig);
    worn.meshes.push(...m.meshes);
    worn.casters.push(...m.casters);
  }
  return worn;
}
