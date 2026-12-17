// The house's light, baked: what the lamps, sconces, lantern, street lamps and moon throw on every
// still surface, worked out once with Babylon's own PBR shader and kept in textures (lightmaps).
//
// Why: lit live, every pixel of every frame added up a dozen lights, two shadow maps and a
// screen-space occlusion pass (measured on a GTX 1650 in the hall: 29.6 ms a frame at 2400x1350,
// most of it that). Baked, a still surface reads its light from a texture: no lights in its shader.
// What moves (the guests, the door, the knobs) is still lit live, as is the screen's and the TV's
// glow, which follows the film.
//
// - Each baked material has one atlas (render/lightmapUV.ts): every mesh using it laid out in it.
// - The bake (?bakeLight=1, dev server): each atlas drawn in its own coordinates, uv2 as the position,
//   by the material's own shader with every light of the house, writing the light that reaches the
//   surface before its colour (Babylon's diffuseBase: the sum of each light's diffuse times its
//   shadow). Twice: with the cinema's fittings alone (they dim for the film), then with every other
//   light. All the cinema's fittings are one colour (AMBER), so their part is one number: rgb holds
//   the steady light, a the cinema's, in AMBER units.
// - At run time (LightmapPlugin) a baked surface adds rgb + a * dimmer * AMBER to its diffuse light,
//   times its own albedo, as a live light would (pbrBlockFinalUnlitComponents: diffuseBase * albedo *
//   vLightingIntensity.x).
// - Files: babylon/public/lightmaps/<room>.bin, gzipped: a JSON header and each atlas's texels as half floats.
//   An atlas whose layout no longer matches its file (the house changed) is not used: the whole room
//   then stays lit live, and the log says to bake again.
import {
  Color3, Color4, Constants, GetSupportedSimultaneousLights, MaterialPluginBase, PBRMaterial, RawTexture, RenderTargetTexture, ShaderLanguage, WebGPUCacheRenderPipeline,
  type AbstractMesh, type BaseTexture, type Light, type Material, type MaterialDefines, type Mesh, type Scene, type UniformBuffer,
} from '@babylonjs/core';
import { PAD, unwrap, type Atlas } from './lightmapUV';

/**
 * Texels per metre: indoors about 6 cm, finer than a lamp's soft pool or a PCF shadow's edge; the
 * street, seen from further off and lit by the moon and two lamps, 12 cm.
 */
export const DENSITY = { cinema: 16, hall: 16, street: 8 } as const;

/** The shared dimmer: how far up the cinema's fittings are now, 0..1 (atmosphere.ts). */
export const bakedLight = { dimmer: 1, tint: new Color3(1, 1, 1) };

/** A material's baked light: its atlas texture, and whether it is drawing the bake. */
export class LightmapPlugin extends MaterialPluginBase {
  texture: BaseTexture | null = null;
  baking = false;

  constructor(material: Material) {
    super(material, 'Lightmap', 300, { BAKEDLIGHT: false, BAKEDLIGHT_BAKE: false });
    this._enable(true);
  }

  override isCompatible(language: ShaderLanguage): boolean {
    return language === ShaderLanguage.GLSL || language === ShaderLanguage.WGSL;
  }

  override isReadyForSubMesh(): boolean {
    return !this.texture || this.texture.isReady();
  }

  override prepareDefines(defines: MaterialDefines): void {
    defines.BAKEDLIGHT = !!this.texture && !this.baking;
    defines.BAKEDLIGHT_BAKE = this.baking;
  }

  override getAttributes(attributes: string[], _scene: Scene, mesh: AbstractMesh): void {
    if ((this.texture || this.baking) && mesh.isVerticesDataPresent('uv2') && !attributes.includes('uv2')) attributes.push('uv2');
  }

  override getSamplers(samplers: string[]): void {
    samplers.push('bakedLight');
  }

  override getUniforms() {
    return {
      ubo: [{ name: 'bakedDimmer', size: 1, type: 'float' }, { name: 'bakedTint', size: 3, type: 'vec3' }],
      fragment: 'uniform float bakedDimmer;\nuniform vec3 bakedTint;',
    };
  }

  override bindForSubMesh(ubo: UniformBuffer): void {
    if (!this.texture || this.baking) return;
    ubo.updateFloat('bakedDimmer', bakedLight.dimmer);
    ubo.updateColor3('bakedTint', bakedLight.tint);
    ubo.setTexture('bakedLight', this.texture);
  }

  override getClassName(): string {
    return 'LightmapPlugin';
  }

  override getCustomCode(shaderType: string, language = ShaderLanguage.GLSL): Record<string, string> | null {
    const wgsl = language === ShaderLanguage.WGSL;
    if (shaderType === 'vertex') {
      return wgsl ? {
        CUSTOM_VERTEX_DEFINITIONS: `
#if defined(BAKEDLIGHT) || defined(BAKEDLIGHT_BAKE)
#ifndef UV2
attribute uv2: vec2f;
#endif
varying vBakedUV: vec2f;
#endif`,
        CUSTOM_VERTEX_MAIN_END: `
#if defined(BAKEDLIGHT) || defined(BAKEDLIGHT_BAKE)
vertexOutputs.vBakedUV = vertexInputs.uv2;
#endif
#ifdef BAKEDLIGHT_BAKE
// WebGL's way up: Babylon's WebGPU engine draws render targets flipped to match it (yFactor), and
// the texture made from the readback is then sampled as that target would be.
vertexOutputs.position = vec4f(vertexInputs.uv2.x * 2.0 - 1.0, vertexInputs.uv2.y * 2.0 - 1.0, 0.5, 1.0);
#endif`,
      } : {
        CUSTOM_VERTEX_DEFINITIONS: `
#if defined(BAKEDLIGHT) || defined(BAKEDLIGHT_BAKE)
#ifndef UV2
attribute vec2 uv2;
#endif
varying vec2 vBakedUV;
#endif`,
        CUSTOM_VERTEX_MAIN_END: `
#if defined(BAKEDLIGHT) || defined(BAKEDLIGHT_BAKE)
vBakedUV = uv2;
#endif
#ifdef BAKEDLIGHT_BAKE
gl_Position = vec4(uv2.x * 2.0 - 1.0, uv2.y * 2.0 - 1.0, 0.5, 1.0);
#endif`,
      };
    }
    if (shaderType !== 'fragment') return null;
    return wgsl ? {
      CUSTOM_FRAGMENT_DEFINITIONS: `
#if defined(BAKEDLIGHT) || defined(BAKEDLIGHT_BAKE)
varying vBakedUV: vec2f;
#endif
#ifdef BAKEDLIGHT
var bakedLightSampler: sampler;
var bakedLight: texture_2d<f32>;
#endif`,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
#ifdef BAKEDLIGHT
{
  let baked = textureSample(bakedLight, bakedLightSampler, fragmentInputs.vBakedUV);
  finalDiffuse += (baked.rgb + baked.a * uniforms.bakedDimmer * uniforms.bakedTint) * surfaceAlbedo.rgb * uniforms.vLightingIntensity.x;
}
#endif`,
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `
#ifdef BAKEDLIGHT_BAKE
finalColor = vec4f(diffuseBase, 1.0);
#endif`,
    } : {
      CUSTOM_FRAGMENT_DEFINITIONS: `
#if defined(BAKEDLIGHT) || defined(BAKEDLIGHT_BAKE)
varying vec2 vBakedUV;
#endif
#ifdef BAKEDLIGHT
uniform sampler2D bakedLight;
#endif`,
      CUSTOM_FRAGMENT_BEFORE_FINALCOLORCOMPOSITION: `
#ifdef BAKEDLIGHT
{
  vec4 baked = texture2D(bakedLight, vBakedUV);
  finalDiffuse += (baked.rgb + baked.a * bakedDimmer * bakedTint) * surfaceAlbedo.rgb * vLightingIntensity.x;
}
#endif`,
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `
#ifdef BAKEDLIGHT_BAKE
finalColor = vec4(diffuseBase, 1.0);
#endif`,
    };
  }
}

/** One material's atlas: the meshes it is laid out over. */
export interface LightAtlas {
  name: string;
  material: PBRMaterial;
  meshes: Mesh[];
  atlas: Atlas;
  plugin: LightmapPlugin;
}

/** Lays out each material's meshes in an atlas and gives the material its plugin (render/lightmapUV.ts). */
export function prepareAtlases(byMaterial: Map<PBRMaterial, Mesh[]>, density: number): LightAtlas[] {
  const out: LightAtlas[] = [];
  for (const [material, meshes] of byMaterial) {
    const atlas = unwrap(meshes, density);
    out.push({ name: material.name, material, meshes, atlas, plugin: new LightmapPlugin(material) });
  }
  return out;
}

// --- Half floats, for the files.
const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
function toHalf(v: number): number {
  f32[0] = v;
  const x = u32[0], sign = (x >>> 16) & 0x8000;
  let e = ((x >>> 23) & 0xff) - 127 + 15;
  const m = x & 0x7fffff;
  if (e <= 0) return sign;
  if (e >= 31) return sign | 0x7bff;
  return sign | (e << 10) | (m >>> 13);
}

/**
 * Spreads each covered texel's light into the empty texels round it, `steps` times: the margin round
 * every chart (lightmapUV.ts PAD) takes its edge's light, so bilinear sampling never reads black.
 */
function dilate(px: Float32Array, covered: Uint8Array, w: number, h: number, steps: number): void {
  for (let s = 0; s < steps; s++) {
    const add: number[] = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (covered[i]) continue;
        let n = 0; const sum = [0, 0, 0, 0];
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const j = yy * w + xx;
          if (!covered[j]) continue;
          for (let c = 0; c < 4; c++) sum[c] += px[j * 4 + c];
          n++;
        }
        if (n) { add.push(i); for (let c = 0; c < 4; c++) px[i * 4 + c] = sum[c] / n; }
      }
    }
    for (const i of add) covered[i] = 1;
  }
}

/**
 * Resolves once no WebGPU pipeline has been pending for `frames` frames in a row. A render target
 * drawn before then leaves out, without a word, every mesh whose pipeline is still being built
 * (asynchronous pipelines, WebGPU): a bake or a capture waits for this, draws once to have its own
 * pipelines built, waits again, and only then draws for keeps.
 */
export function settled(scene: Scene, frames: number): Promise<void> {
  return new Promise((done) => {
    let quiet = 0;
    const watch = scene.onAfterRenderObservable.add(() => {
      quiet = WebGPUCacheRenderPipeline.NumPendingPipelines > 0 ? 0 : quiet + 1;
      if (quiet >= frames) { scene.onAfterRenderObservable.remove(watch); done(); }
    });
  });
}

/** Draws one atlas's light as it is now, in its own coordinates: rgb light, a 1 where a surface is. */
async function drawAtlas(scene: Scene, a: LightAtlas): Promise<Float32Array> {
  const { width, height } = a.atlas;
  const rtt = new RenderTargetTexture(`bake:${a.name}`, { width, height }, scene, {
    generateMipMaps: false, type: Constants.TEXTURETYPE_FLOAT, format: Constants.TEXTUREFORMAT_RGBA, generateDepthBuffer: false,
  });
  rtt.clearColor = new Color4(0, 0, 0, 0);
  rtt.renderList = a.meshes;
  rtt.activeCamera = scene.activeCamera;
  scene.customRenderTargets.push(rtt);
  const t0 = performance.now();
  while (!rtt.isReadyForRendering()) {
    if (performance.now() - t0 > 20000) {
      const waiting = a.meshes.filter((m) => !m.subMeshes.every((sm) => a.material.isReadyForSubMesh(m, sm, false))).map((m) => m.name);
      throw new Error(`Bake: ${a.name}'s atlas never got ready to draw (${waiting.join(', ') || 'its target'})`);
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  await settled(scene, 10);
  const px = (await rtt.readPixels()) as Float32Array;
  scene.customRenderTargets.splice(scene.customRenderTargets.indexOf(rtt), 1);
  rtt.dispose();
  return new Float32Array(px.buffer, px.byteOffset, width * height * 4);
}

/**
 * Draws one atlas lit by every light of `lights` that is on, a shader's worth of lights at a time,
 * and adds the drawings up: light adds, and a shader holds only so many lights. On WebGPU that is 8
 * (Babylon's GetSupportedSimultaneousLights: a uniform buffer each, 12 to a shader stage); the
 * lights past it are left out of the drawing with only a console warning, so a cinema of 24 bulbs
 * baked in one drawing came out lit by 8 of them, its chandelier dark. Every other light in the scene
 * is off for each drawing: one left on (the screen's and TV's glows, the clusters) holds a shader
 * slot, and a batch's own lights then fall past the 8 with no warning at all (Babylon warns only
 * when a material asks for more than the engine holds), about 3 bulbs a batch in the cinema.
 */
async function drawLit(scene: Scene, a: LightAtlas, lights: readonly Light[]): Promise<Float32Array> {
  const on = lights.filter((l) => l.intensity > 0);
  const room = GetSupportedSimultaneousLights(scene, a.material.maxSimultaneousLights);
  const every = [...new Set([...scene.lights, ...lights])];
  const was = new Map(every.map((l) => [l, l.isEnabled(false)]));
  const sum = new Float32Array(a.atlas.width * a.atlas.height * 4);
  try {
    // At least one drawing, for where a surface is (alpha) when no light is on.
    for (let from = 0; from === 0 || from < on.length; from += room) {
      const batch = new Set(on.slice(from, from + room));
      for (const l of every) l.setEnabled(batch.has(l));
      const px = await drawAtlas(scene, a);
      for (let i = 0; i < sum.length; i += 4) {
        sum[i] += px[i]; sum[i + 1] += px[i + 1]; sum[i + 2] += px[i + 2];
        sum[i + 3] = Math.max(sum[i + 3], px[i + 3]);
      }
    }
  } finally {
    for (const [l, enabled] of was) l.setEnabled(enabled);
  }
  return sum;
}

/**
 * Bakes every atlas by `lights`: first with `cinemaOnly()` set (the cinema's fittings, dimmable),
 * then with `othersOnly()`. Returns the room's file. Every mesh is drawn whatever the camera sees,
 * two-sided, with as many lights a drawing as a shader holds (drawLit).
 */
export async function bake(scene: Scene, atlases: LightAtlas[], lights: readonly Light[], cinemaOnly: () => void, othersOnly: () => void, tint: Color3): Promise<ArrayBuffer> {
  for (const a of atlases) {
    a.material.backFaceCulling = false;
    a.material.twoSidedLighting = false;
    a.material.maxSimultaneousLights = GetSupportedSimultaneousLights(scene, 32);
    a.plugin.baking = true;
    a.material.markAsDirty(Constants.MATERIAL_AllDirtyFlag);
    for (const m of a.meshes) m.alwaysSelectAsActiveMesh = true;
  }
  const header: { name: string; key: string; width: number; height: number }[] = [];
  const chunks: Uint16Array[] = [];
  const results = new Map<LightAtlas, Float32Array[]>();
  for (const [pass, set] of [cinemaOnly, othersOnly].entries()) {
    set();
    for (const a of atlases) {
      console.info('[bake]', pass ? 'other lights' : 'cinema lights', a.name, `${a.atlas.width}x${a.atlas.height}`);
      const px = await drawLit(scene, a, lights);
      const list = results.get(a) ?? [];
      list[pass] = px;
      results.set(a, list);
    }
  }
  const tintDot = tint.r * tint.r + tint.g * tint.g + tint.b * tint.b;
  for (const a of atlases) {
    const [cinema, others] = results.get(a)!;
    const { width: w, height: h } = a.atlas;
    const px = new Float32Array(w * h * 4), covered = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      covered[i] = others[i * 4 + 3] > 0.5 || cinema[i * 4 + 3] > 0.5 ? 1 : 0;
      px[i * 4] = others[i * 4]; px[i * 4 + 1] = others[i * 4 + 1]; px[i * 4 + 2] = others[i * 4 + 2];
      // The cinema's light, in AMBER units (least squares: it is AMBER times a number).
      px[i * 4 + 3] = (cinema[i * 4] * tint.r + cinema[i * 4 + 1] * tint.g + cinema[i * 4 + 2] * tint.b) / tintDot;
    }
    dilate(px, covered, w, h, PAD + 1);
    const half = new Uint16Array(px.length);
    for (let i = 0; i < px.length; i++) half[i] = toHalf(px[i]);
    header.push({ name: a.name, key: a.atlas.key, width: w, height: h });
    chunks.push(half);
  }
  const json = new TextEncoder().encode(JSON.stringify({ version: 1, atlases: header }));
  const headerBytes = Math.ceil((json.length + 4) / 8) * 8;
  const out = new Uint8Array(headerBytes + chunks.reduce((s, c) => s + c.byteLength, 0));
  new DataView(out.buffer).setUint32(0, json.length, true);
  out.set(json, 4);
  let at = headerBytes;
  for (const c of chunks) { out.set(new Uint8Array(c.buffer), at); at += c.byteLength; }
  // Gzipped: light changes slowly across a surface, and the margins are copies (measured: about 5x).
  return new Response(new Blob([out]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
}

/**
 * Loads a room's baked light onto its atlases. Returns false, changing nothing, when the file is
 * missing or was made for another layout (the house changed since it was baked).
 */
export async function loadBaked(scene: Scene, url: string, atlases: LightAtlas[], log: (...a: unknown[]) => void): Promise<boolean> {
  const res = await fetch(url);
  if (!res.ok) { log('Lightmaps: none at', url, '(bake them: npm run babylon, then ?bakeLight=1)'); return false; }
  const buf = await new Response(res.body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const len = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len))) as { version: number; atlases: { name: string; key: string; width: number; height: number }[] };
  if (head.atlases.length !== atlases.length || head.atlases.some((h, i) => h.name !== atlases[i].name || h.key !== atlases[i].atlas.key)) {
    log('Lightmaps:', url, 'was baked for another house (bake again: ?bakeLight=1); lit live instead');
    return false;
  }
  let at = Math.ceil((len + 4) / 8) * 8;
  for (const [i, h] of head.atlases.entries()) {
    const n = h.width * h.height * 4;
    const data = new Uint16Array(buf, at, n);
    at += n * 2;
    const tex = new RawTexture(data, h.width, h.height, Constants.TEXTUREFORMAT_RGBA, scene, false, false, Constants.TEXTURE_BILINEAR_SAMPLINGMODE, Constants.TEXTURETYPE_HALF_FLOAT);
    tex.name = `lightmap:${h.name}`;
    tex.wrapU = tex.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
    atlases[i].plugin.texture = tex;
    atlases[i].material.markAsDirty(Constants.MATERIAL_AllDirtyFlag);
  }
  return true;
}
