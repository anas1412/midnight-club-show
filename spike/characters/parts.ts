// The rigid parts of a body that belong to the species, not to its wardrobe: noses, teeth and
// whiskers (the body half of cast/fox.ts and cast/rat.ts dress()). Built with MeshBuilder in the
// guest's rest-pose space and mounted on the head (mount.ts).
//
// Fingers and talons (cast/build.ts) belong to species not ported yet (bear, cat, crow, owl...):
// the hook is here, `parts` per species, for them to be added.
import { MeshBuilder, PBRMaterial, type Scene } from '@babylonjs/core';
import type { Anatomy, SpeciesId } from './anatomy';
import { glossy, linear, standard, type WardrobeMaterials } from './materials';
import { mount, place, staging, type Mounted } from './mount';
import type { Rig } from './rig';

export interface PartsContext { scene: Scene; rig: Rig; anatomy: Anatomy; mats: WardrobeMaterials }
/** Body parts, mounted, and the materials made for them (the guest disposes these; library materials it does not). */
export interface Parts extends Mounted { owned: PBRMaterial[] }

/** A glossy nose on the head (cast/build.ts nose()): a sphere of `radius` squashed by `squash`. */
function nose(c: PartsContext, at: [number, number, number], radius: number, mat: PBRMaterial, squash: [number, number, number]): Parts {
  const stage = staging(`${c.anatomy.name}:nose`, c.scene);
  place(MeshBuilder.CreateSphere('nose', { diameterX: radius * 2 * squash[0], diameterY: radius * 2 * squash[1], diameterZ: radius * 2 * squash[2], segments: 10 }, c.scene), stage, mat, { x: at[0], y: at[1], z: at[2] });
  return { ...mount(`${c.anatomy.name}:nose`, stage, 'head', c.rig), owned: [mat] };
}

const PARTS: Record<SpeciesId, (c: PartsContext) => Parts> = {
  fox: (c) => nose(c, [0, 1.27, 0.33], 0.025, glossy(`${c.anatomy.name}:nose`, c.scene, linear(0x120c0a), 0.25, 0.8, 0), [1.15, 0.85, 0.9]),
  rat: (c) => {
    const stage = staging(`${c.anatomy.name}:face`, c.scene);
    // The nose: three's MeshPhysicalMaterial, clearcoat 0.6 (clearcoatRoughness left at three's 0); its envMapIntensity is replaced by the scene's in three.
    const gloss = glossy(`${c.anatomy.name}:nose`, c.scene, linear(0xc97f80), 0.3, 0.6, 0);
    place(MeshBuilder.CreateSphere('nose', { diameter: 0.034, segments: 10 }, c.scene), stage, gloss, { y: 1.03, z: 0.298 });
    // The teeth: the game's is a box with 3 mm rounded edges (three's RoundedBoxGeometry); MeshBuilder
    // has no rounded box, so this is a plain box of the same size.
    place(MeshBuilder.CreateBox('teeth', { width: 0.026, height: 0.024, depth: 0.008 }, c.scene), stage, c.mats.paper, { y: 0.994, z: 0.256, rx: 0.15 });
    // Whiskers: tapered rods (three's CylinderGeometry(0.0016, 0.0006, 0.11, 5)), which is what
    // CreateCylinder makes; a tube or a line system would be a different shape.
    const hair = standard(`${c.anatomy.name}:whisker`, c.scene, linear(0xe9e1d0), 0.6);
    for (const side of [1, -1]) for (let i = 0; i < 3; i++) {
      const w = MeshBuilder.CreateCylinder('whisker', { height: 0.11, diameterTop: 0.0032, diameterBottom: 0.0012, tessellation: 5 }, c.scene);
      place(w, stage, hair, { x: side * 0.078, y: 1.018 + (i - 1) * 0.012, z: 0.245 - i * 0.004, rz: side * (-Math.PI / 2 + (i - 1) * 0.22), ry: side * -0.25, cast: false });
    }
    return { ...mount(`${c.anatomy.name}:face`, stage, 'head', c.rig), owned: [gloss, hair] };
  },
};

export function buildParts(c: PartsContext): Parts {
  return PARTS[c.anatomy.id](c);
}
