// The house's look, with Babylon's own tools.
//
// - The soft light from all round is the house's own, each room captured by a probe (world/bounce.ts).
// - Tone mapping: ACES, at an exposure for the house's physical lights (world/lights.ts, candela).
// - The post chain, DefaultRenderingPipeline: multisampling, bloom on the linear picture before tone
//   mapping, and the film grade: a vignette, a fine grain, highlights warmed and shadows cooled.
// - Ambient occlusion: Babylon's SSAO2RenderingPipeline (its own screen-space AO), set for this
//   scene: on its own geometry buffer, occlusion at half size with a full-size depth-aware blur, 16 samples, a 1 m reach
//   (furniture and room corners). It is made before the pipeline above it in the chain, so it
//   darkens the scene's own light, before bloom and tone mapping.
// URL: ?look=0 leaves all of this off, to measure against; ?ao=0 leaves only the occlusion off.
import type { Quality } from '../src/render/quality';
import {
  Color4, ColorCurves, DefaultRenderingPipeline, SSAO2RenderingPipeline, ImageProcessingConfiguration, type Camera, type Scene,
} from '@babylonjs/core';

export interface Look {
  /** Resolves once the look is ready to be recorded. */
  ready: Promise<void>;
  pipeline: DefaultRenderingPipeline | null;
  ao: SSAO2RenderingPipeline | null;
}

/**
 * The camera's exposure: how bright the scene's light is shown. The house is lit in candela by
 * period bulbs, a dim interior. At 2 the rooms read as lamplit but too dark to see into (walls about
 * 0.02 linear); at 4, one stop up, the room and its pictures can be seen and the lamps still lead.
 */
export const EXPOSURE = 4;

/** `quality` is the game's own setting (src/render/quality.ts): MSAA, ambient occlusion and bloom follow it. */
export function applyLook(scene: Scene, cameras: Camera[], quality: Pick<Quality, 'msaa' | 'ambientOcclusion' | 'bloom'>): Look {
  // --- Tone mapping: ACES, at the exposure the house's lamplight reads at (EXPOSURE).
  const ip = scene.imageProcessingConfiguration;
  ip.toneMappingEnabled = true;
  ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
  ip.exposure = EXPOSURE;

  // --- Ambient occlusion, first in the chain.
  const aoWanted = new URLSearchParams(location.search).get('ao') !== '0';
  let ao: SSAO2RenderingPipeline | null = null;
  if (aoWanted && quality.ambientOcclusion && SSAO2RenderingPipeline.IsSupported) {
    // On its own geometry buffer (forceGeometryBuffer), not the prepass renderer: the prepass turns
    // every material into a multi-target one, and the guests' fur shells (a material plugin) then
    // vanished from the picture. The geometry buffer draws depth and normals apart and leaves the
    // scene's own materials as they are.
    ao = new SSAO2RenderingPipeline('ao', scene, { ssaoRatio: 0.5, blurRatio: 1 }, cameras, true);
    // Chosen by eye in the cinema: at 0.5 m and 1.0 the occlusion was too faint to see; at 1 m and
    // 1.3 the TV, the cornice and the wainscot sit in soft contact shadow and the open walls stay clear.
    ao.radius = 1.0;
    ao.totalStrength = 1.3;
    ao.samples = 16;
    ao.base = 0.1;
    ao.maxZ = 60;
    ao.minZAspect = 0.5;
    ao.expensiveBlur = true;
  }

  // --- The post chain.
  const pipeline = new DefaultRenderingPipeline('look', true, scene, cameras);
  pipeline.samples = Math.max(1, quality.msaa);
  // Only what is brighter than white blooms: the bulbs and the lit shades, not the walls.
  pipeline.bloomEnabled = quality.bloom;
  pipeline.bloomThreshold = 1.0;
  pipeline.bloomWeight = 0.32;
  pipeline.bloomKernel = 64;
  pipeline.bloomScale = 0.5;
  // The grade: a vignette darkening the corners by up to 42 %, a fine grain,
  // highlights warmed and shadows cooled a touch.
  pipeline.imageProcessingEnabled = true;
  ip.vignetteEnabled = true;
  ip.vignetteColor = new Color4(0, 0, 0, 0);
  ip.vignetteBlendMode = ImageProcessingConfiguration.VIGNETTEMODE_MULTIPLY;
  ip.vignetteWeight = 1.2;
  ip.vignetteStretch = 0.4;
  pipeline.grainEnabled = true;
  pipeline.grain.intensity = 6;
  pipeline.grain.animated = true;
  const curves = new ColorCurves();
  curves.highlightsHue = 35; curves.highlightsDensity = 12;
  curves.shadowsHue = 215; curves.shadowsDensity = 10;
  ip.colorCurves = curves;
  ip.colorCurvesEnabled = true;

  return { ready: Promise.resolve(), pipeline, ao };
}
