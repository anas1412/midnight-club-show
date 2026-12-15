// The accessory catalogue: rigid things worn on a body (hats, ties), fitted from the body's
// measurements and hung on a named socket bone, each removable on its own without rebuilding the
// guest. A hat also says where it presses the fur flat. The pieces are the game's own (the
// wardrobe half of cast/fox.ts and cast/rat.ts dress(), and cast/hats.ts seat()), built with
// MeshBuilder: lathes for turned hats, cylinders, spheres.
//
// Socket: each accessory is parented to its bone's TransformNode, the node the bone is linked to
// (rig.ts). That node's world matrix is the bone's pose, worked out by the ordinary node
// hierarchy. Mesh.attachToBone(bone, mesh) is the way for bones with no node: it parents to the
// Bone and multiplies in the skinned mesh's world matrix, and calls skeleton.prepare(true) to have
// the bone's matrix ready (transformNode.pure.js). With linked nodes that is a second route to the
// same matrix, so parenting to the node is the direct one.
import { Mesh, MeshBuilder, Quaternion, TransformNode, Vector3, type Scene } from '@babylonjs/core';
import type { Anatomy } from './anatomy';
import { eulerXYZ } from './animator';
import { perch, pressed, type Brow } from './hats';
import type { WardrobeMaterials } from './materials';
import { mount, place, staging, worldUV, type Mounted } from './mount';
import type { Rig } from './rig';

export interface AccessoryContext { scene: Scene; rig: Rig; anatomy: Anatomy; mats: WardrobeMaterials }

export interface AccessoryEntry {
  /** The bone it rides on. */
  socket: string;
  /** Where it presses the fur flat on this body, in the body's own space; negative inside. */
  furMask?(a: Anatomy): (x: number, y: number, z: number) => number;
  /** Builds its pieces under `stage`, in the body's rest-pose space. */
  build(c: AccessoryContext, stage: TransformNode): void;
}

/** A hat's node standing on the brow, sunk by `sink`, tilted by Euler XYZ `tilt` (cast/hats.ts seat()). */
function seat(name: string, stage: TransformNode, b: Brow, sink: number, tilt: [number, number, number], scene: Scene): TransformNode {
  const hat = new TransformNode(name, scene);
  hat.parent = stage;
  hat.position.set(b.x, b.y - sink, b.z);
  hat.rotationQuaternion = eulerXYZ(tilt[0], tilt[1], tilt[2], new Quaternion());
  return hat;
}

/** The fox's straw boater: its band is perched on the skull a little forward of its middle. */
const boaterBrow = (a: Anatomy): Brow => perch(a.body, 0, a.fit.skull.c[2] + 0.015, 0.078);
/** The rat's flat cap. */
const capBrow = (a: Anatomy): Brow => perch(a.body, 0, a.fit.skull.c[2] + 0.02, 0.076);

const OXBLOOD = 0x6e1423, TWEED = 0x6b5a3c;

export const ACCESSORIES: Record<string, AccessoryEntry> = {
  /** Straw boater with an oxblood felt band (cast/fox.ts). */
  boater: {
    socket: 'head',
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
  /** Oxblood velvet bow tie at the throat (cast/fox.ts). */
  bowTie: {
    socket: 'chest',
    build(c, stage) {
      const f = c.anatomy.fit;
      const tie = seat('bowTie', stage, { x: 0, y: f.build.neck + 0.01, z: f.chest.c[2] + f.chest.r[2] + 0.002, rx: 0, rz: 0 }, 0, [0, 0, 0], c.scene);
      const silk = c.mats.velvet(OXBLOOD);
      for (const side of [1, -1]) {
        const wing = MeshBuilder.CreateSphere('wing', { diameterX: 0.084, diameterY: 0.054, diameterZ: 0.026, segments: 10 }, c.scene);
        place(wing, tie, silk, { x: side * 0.04, rz: side * 0.12 });
      }
      place(MeshBuilder.CreateSphere('knot', { diameterX: 0.028, diameterY: 0.034, diameterZ: 0.028, segments: 8 }, c.scene), tie, silk, { z: 0.006 });
    },
  },
  /** Tweed flat cap with a short peak (cast/rat.ts). */
  flatCap: {
    socket: 'head',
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
};

/** One accessory, built and hung on its socket. */
export function wearAccessory(name: string, c: AccessoryContext): Mounted {
  const entry = ACCESSORIES[name];
  if (!entry) throw new Error(`No accessory named ${name}`);
  const stage = staging(`${c.anatomy.name}:${name}`, c.scene);
  entry.build(c, stage);
  return mount(`${c.anatomy.name}:${name}`, stage, entry.socket, c.rig);
}
