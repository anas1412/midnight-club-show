import type { Object3D } from 'three';

/**
 * The camera layers the house is drawn in. Solid surfaces are on SOLID, the only layer the
 * ambient occlusion's pre-pass sees (render/post.ts); things with no surface of their own (light
 * beams, dust, fur, the sky dome) are on SURFACELESS only. Every camera that draws the house sees
 * both (seeAll): the player's, and the mirror's reflection.
 */
export const LAYER = { SOLID: 0, SURFACELESS: 1 } as const;

/** Keeps `object` out of the ambient occlusion: it darkens nothing behind it. */
export function skipOcclusion(object: Object3D): void {
  object.userData.noAO = true;
  object.layers.set(LAYER.SURFACELESS);
}

/** Lets a camera draw every layer of the house. */
export function seeAll(camera: { layers: Object3D['layers'] }): void {
  camera.layers.enable(LAYER.SOLID);
  camera.layers.enable(LAYER.SURFACELESS);
}
