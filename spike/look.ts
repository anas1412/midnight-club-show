// Phase 0 spike: the three.js build's look, with Babylon's own tools.
//
// - The soft light from all round: three.js lights every material with a prefiltered "room"
//   (RoomEnvironment through PMREM, src/render/renderer.ts) at 0.3 strength. Here the same room,
//   box for box, is drawn once into a ReflectionProbe and prefiltered with HDRFiltering, then
//   becomes scene.environmentTexture. Built offline, nothing fetched.
// - Tone mapping: ACES filmic at three's exposure 1.3 (Babylon's 1.3 / 0.6), as renderer.ts sets it.
// - The post chain (src/render/post.ts): bloom, the film grade's vignette, grain and warm
//   highlights / cool shadows, and 4x multisampling, through DefaultRenderingPipeline.
// - Ambient occlusion: Babylon's SSAO2RenderingPipeline (its own screen-space AO), set for this
//   scene: on its own geometry buffer, occlusion at half size with a full-size depth-aware blur, 16 samples, a 1 m reach
//   (furniture and room corners). It is made before the pipeline above it in the chain, so it
//   darkens the scene's own light, before bloom and tone mapping.
// URL: ?look=0 leaves all of this off, to measure against; ?ao=0 leaves only the occlusion off.
import type { Quality } from '../src/render/quality';
import {
  Color3, Color4, ColorCurves, DefaultRenderingPipeline, SSAO2RenderingPipeline, HDRFiltering, ImageProcessingConfiguration, Mesh, MeshBuilder,
  PBRMaterial, PointLight, ReflectionProbe, Vector3, type Camera, type Scene,
} from '@babylonjs/core';

/** three's RoomEnvironment, transcribed: the room box, six boxes in it, six glowing panels and one light. */
const ROOM = { pos: [-0.757, 13.219, 0.717], scale: [31.713, 28.305, 28.591] };
const BOXES: { pos: number[]; yaw: number; scale: number[] }[] = [
  { pos: [-10.906, 2.009, 1.846], yaw: -0.195, scale: [2.328, 7.905, 4.651] },
  { pos: [-5.607, -0.754, -0.758], yaw: 0.994, scale: [1.97, 1.534, 3.955] },
  { pos: [6.167, 0.857, 7.803], yaw: 0.561, scale: [3.927, 6.285, 3.687] },
  { pos: [-2.017, 0.018, 6.124], yaw: 0.333, scale: [2.002, 4.566, 2.064] },
  { pos: [2.291, -0.756, -2.621], yaw: -0.286, scale: [1.546, 1.552, 1.496] },
  { pos: [-2.193, -0.369, -5.547], yaw: 0.516, scale: [3.875, 3.487, 2.986] },
];
const PANELS: { pos: number[]; scale: number[]; glow: number }[] = [
  { pos: [-16.116, 14.37, 8.208], scale: [0.1, 2.428, 2.739], glow: 50 },
  { pos: [-16.109, 18.021, -8.207], scale: [0.1, 2.425, 2.751], glow: 50 },
  { pos: [14.904, 12.198, -1.832], scale: [0.15, 4.265, 6.331], glow: 17 },
  { pos: [-0.462, 8.89, 14.52], scale: [4.38, 5.441, 0.088], glow: 43 },
  { pos: [3.235, 11.486, -12.541], scale: [2.5, 2.0, 0.1], glow: 20 },
  { pos: [0.0, 20.0, 0.0], scale: [1.0, 0.1, 1.0], glow: 100 },
];
/** The whole room sits 3.5 m down, as three's does. */
const DROP = -3.5;

export interface Look {
  /** Resolves once the environment is captured and prefiltered: before snapshot rendering is recorded. */
  ready: Promise<void>;
  pipeline: DefaultRenderingPipeline | null;
  ao: SSAO2RenderingPipeline | null;
}

/** `quality` is the game's own setting (src/render/quality.ts): MSAA, ambient occlusion and bloom follow it. */
export function applyLook(scene: Scene, cameras: Camera[], quality: Pick<Quality, 'msaa' | 'ambientOcclusion' | 'bloom'>): Look {
  // --- Tone mapping, as three's renderer: ACES filmic, exposure 1.3.
  const ip = scene.imageProcessingConfiguration;
  ip.toneMappingEnabled = true;
  ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES;
  // Same curve as three's (both the Narkowicz/Hill ACES fit, same matrices), but three's
  // ACESFilmicToneMapping first scales by exposure / 0.6 (tonemapping_pars_fragment.glsl) and
  // Babylon's ACESFitted does not: three's 1.3 is Babylon's 1.3 / 0.6.
  ip.exposure = 1.3 / 0.6;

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
  // UnrealBloomPass(strength 0.32, radius 0.7, threshold 1.0) on the linear picture, before tone mapping.
  pipeline.bloomEnabled = quality.bloom;
  pipeline.bloomThreshold = 1.0;
  pipeline.bloomWeight = 0.32;
  pipeline.bloomKernel = 64;
  pipeline.bloomScale = 0.5;
  // The grade (post.ts GradeShader): a vignette darkening the corners by up to 42 %, a fine grain,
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

  // --- The environment.
  const room: Mesh[] = [];
  const grey = new PBRMaterial('envGrey', scene);
  grey.albedoColor = Color3.White(); grey.metallic = 0; grey.roughness = 1;
  const box = (name: string, pos: number[], scale: number[], yaw = 0, inward = false): Mesh => {
    // The room is seen from inside: its faces turned in, normals too (three's BackSide), so the
    // light inside it lights its walls. Drawing an outward box from both sides would leave its
    // inner faces lit from behind, black.
    const m = MeshBuilder.CreateBox(name, { size: 1, sideOrientation: inward ? Mesh.BACKSIDE : Mesh.DEFAULTSIDE }, scene);
    m.position.set(pos[0], pos[1] + DROP, pos[2]);
    m.scaling.set(scale[0], scale[1], scale[2]);
    m.rotation.y = yaw;
    m.isPickable = false;
    room.push(m);
    return m;
  };
  box('envRoom', ROOM.pos, ROOM.scale, 0, true).material = grey;
  BOXES.forEach((b, i) => { box(`envBox${i}`, b.pos, b.scale, b.yaw).material = grey; });
  PANELS.forEach((p, i) => {
    // three's createAreaLightMaterial: black, emissive white at `glow`.
    // PBR, not StandardMaterial: StandardMaterial clamps what it draws to 1, and these glow at up to 100.
    const m = new PBRMaterial(`envPanel${i}`, scene);
    m.albedoColor = Color3.Black(); m.metallic = 0; m.roughness = 1;
    m.emissiveColor = new Color3(p.glow, p.glow, p.glow);
    box(`envPanel${i}`, p.pos, p.scale).material = m;
  });
  // three: PointLight(0xffffff, 900, 28, 2) at (0.418, 16.199, 0.300), lighting the room only.
  const lamp = new PointLight('envLight', new Vector3(0.418, 16.199 + DROP, 0.3), scene);
  lamp.intensity = 900; lamp.range = 28;
  lamp.includedOnlyMeshes = [...room];
  // The house's own lights stay off the room, and the room stays out of every camera.
  for (const l of scene.lights) if (l !== lamp) l.excludedMeshes.push(...room);
  // A layer no camera draws (cameras show 0x0FFFFFFF); a render target with its own list ignores layers.
  for (const m of room) { m.layerMask = 0x10000000; m.setEnabled(false); }
  lamp.setEnabled(false);

  const ready = (async () => {
    const probe = new ReflectionProbe('envProbe', 256, scene, true, true, true);
    probe.renderList!.push(...room);
    probe.refreshRate = 0; // never on its own: it is drawn once, below
    // Drawn by hand, once, inside a frame of the scene (before its cameras draw). The probe is a
    // render pass of its own, and a render target skips every mesh whose material is not yet
    // ready for its pass, so the room and its light stay on, frame after frame, until
    // isReadyForRendering() says the room's shaders for the probe are built; then it is drawn
    // and everything of it switched off again.
    await new Promise<void>((done) => {
      const tryCapture = scene.onBeforeRenderObservable.add(() => {
        for (const m of room) m.setEnabled(true);
        lamp.setEnabled(true);
        if (!probe.cubeTexture.isReadyForRendering()) return;
        probe.cubeTexture.render();
        for (const m of room) m.setEnabled(false);
        lamp.setEnabled(false);
        scene.onBeforeRenderObservable.remove(tryCapture);
        done();
      });
    });
    // The drawing above is only recorded in this frame's commands, which reach the GPU when the
    // frame ends. Filtering before that would read an empty cube (and swap the empty result in).
    await new Promise<void>((done) => scene.getEngine().onEndFrameObservable.addOnce(() => done()));
    // PMREM's job in three.js: blur each mip for its roughness.
    await new HDRFiltering(scene.getEngine()).prefilter(probe.cubeTexture);
    scene.environmentTexture = probe.cubeTexture;
    // Its strength is the house's to set, moment by moment (spike/world/atmosphere.ts).
    for (const m of room) m.dispose();
    lamp.dispose();
  })();
  return { ready, pipeline, ao };
}
