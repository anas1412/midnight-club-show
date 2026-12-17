// What every builder of the house gets: the scene, the shape makers, the material library, and a
// way to say that something drawn changed (see House.sync()).
import type { Material, Scene, TransformNode } from '@babylonjs/core';
import type { LocalBox, LocalSeat } from '../../src/world/furnishing';
import type { Shapes } from '../render/geometry';
import type { Materials } from '../render/materials';

export { PALETTE } from '../../src/world/furnishing';

export interface Kit {
  scene: Scene;
  s: Shapes;
  mats: Materials;
  /**
   * Called when a light or a material changed after the scene was drawn. Under fast snapshot
   * rendering the recorded draws hold their uniforms, so House.sync() has them recorded again.
   */
  changed(): void;
  /**
   * Called when what is drawn changed, not only its values: a texture swapped in a material, a mesh
   * shown or hidden. Recorded draws keep the bind groups and meshes they were recorded with in both
   * snapshot modes (Babylon's own Texture.updateURL resets the snapshot for that, texture.ts), so
   * House.sync() has them recorded again whatever the mode.
   */
  rebound(): void;
  /**
   * Registers a material that never changes, to be frozen (House.freeze()). Not a PBR material: each
   * binds the scene's environment strength, which follows the house's lighting from frame to frame.
   */
  still(material: Material): void;
}

/** A piece of furniture: what to draw, what to bump into, where to sit (src/world/prop.ts). */
export interface Prop {
  object: TransformNode;
  boxes: LocalBox[];
  seats: LocalSeat[];
}
