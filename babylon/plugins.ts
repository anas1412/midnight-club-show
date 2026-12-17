// The Babylon build: the guests' two custom shaders, fur and cloth, ported from three.js shader
// patches (characters/fur.ts, characters/clothes.ts) to Babylon material plugins on the PBR
// material, the way the plan's phase 3c says. Each is written in GLSL (WebGL2) and WGSL (WebGPU),
// following Babylon's own plugins: a per-instance attribute for the fur's layers (as
// DitheredTileFadeMaterialPlugin has), uniforms in the material's uniform buffer.
import { MaterialPluginBase, ShaderLanguage, type AbstractEngine, type AbstractMesh, type Light, type Material, type MaterialDefines, type Scene, type SubMesh, type UniformBuffer } from '@babylonjs/core';

/**
 * Fur as layers (shells) stacked out from the skin, each showing only the strands tall enough to
 * reach it. The layers are thin instances of one mesh: one draw for the whole coat. The per-instance
 * `shell` attribute says how far out each layer is, 0..1; the skin itself is drawn with `shells` 0.
 */
export class FurPlugin extends MaterialPluginBase {
  /** x: layers (0 on the skin), y: fur length, z: strand density, w: scale pattern (0 for none). */
  settings = [0, 0, 0, 0];

  constructor(material: Material, shells: number, length: number, density: number, scales: number) {
    super(material, 'Fur', 200, { FUR: false, FURSHELL: false });
    this.settings = [shells, length, density, scales];
    this._enable(true);
  }

  override isCompatible(language: ShaderLanguage): boolean {
    return language === ShaderLanguage.GLSL || language === ShaderLanguage.WGSL;
  }

  override prepareDefines(defines: MaterialDefines): void {
    defines.FUR = true;
    defines.FURSHELL = this.settings[0] > 0;
  }

  override getAttributes(attributes: string[], _scene: Scene, mesh: AbstractMesh): void {
    attributes.push('fur');
    if (this.settings[0] > 0 && (mesh as { hasThinInstances?: boolean }).hasThinInstances) attributes.push('shell');
  }

  // In the material's uniform buffer, as Babylon's own plugins keep theirs; the declarations are for engines without one.
  override getUniforms() {
    return { ubo: [{ name: 'furSettings', size: 4, type: 'vec4' }], vertex: 'uniform vec4 furSettings;', fragment: 'uniform vec4 furSettings;' };
  }

  override bindForSubMesh(ubo: UniformBuffer): void {
    const [a, b, c, d] = this.settings;
    ubo.updateFloat4('furSettings', a, b, c, d);
  }

  override getClassName(): string {
    return 'FurPlugin';
  }

  override getCustomCode(shaderType: string, language = ShaderLanguage.GLSL): Record<string, string> | null {
    const wgsl = language === ShaderLanguage.WGSL;
    if (shaderType === 'vertex') {
      return wgsl ? {
        CUSTOM_VERTEX_DEFINITIONS: `
attribute fur: f32;
#ifdef FURSHELL
attribute shell: f32;
#endif
varying vBind: vec3f;
varying vFur: f32;
varying vShell: f32;`,
        CUSTOM_VERTEX_UPDATE_POSITION: `
vertexOutputs.vBind = positionUpdated;
vertexOutputs.vFur = input.fur;
#ifdef FURSHELL
let furShell = input.shell;
positionUpdated += normalize(normalUpdated) * input.fur * uniforms.furSettings.y * furShell;
positionUpdated.y -= input.fur * uniforms.furSettings.y * furShell * furShell * 0.45;
vertexOutputs.vShell = furShell;
#else
vertexOutputs.vShell = 0.0;
#endif`,
      } : {
        CUSTOM_VERTEX_DEFINITIONS: `
attribute float fur;
#ifdef FURSHELL
attribute float shell;
#endif
varying vec3 vBind;
varying float vFur;
varying float vShell;`,
        CUSTOM_VERTEX_UPDATE_POSITION: `
vBind = positionUpdated;
vFur = fur;
#ifdef FURSHELL
positionUpdated += normalize(normalUpdated) * fur * furSettings.y * shell;
positionUpdated.y -= fur * furSettings.y * shell * shell * 0.45;
vShell = shell;
#else
vShell = 0.0;
#endif`,
      };
    }
    if (shaderType !== 'fragment') return null;
    return wgsl ? {
      CUSTOM_FRAGMENT_DEFINITIONS: `
varying vBind: vec3f;
varying vFur: f32;
varying vShell: f32;
fn furHash(p0: vec3f) -> f32 { var p = fract(p0 * vec3f(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }`,
      CUSTOM_FRAGMENT_UPDATE_ALPHA: `
{
  let furAmount = smoothstep(0.0, 0.12, fragmentInputs.vFur);
  let furShellNow = fragmentInputs.vShell;
#ifdef FURSHELL
  if (fragmentInputs.vFur < 0.02) { discard; }
  let q = fragmentInputs.vBind * uniforms.furSettings.z;
  let id = floor(q);
  var f = fract(q) - 0.5;
  let seed = furHash(id);
  let tall = 0.45 + 0.55 * seed;
  f = vec3f(f.x + (furHash(id + 7.0) - 0.5) * 0.4, f.y, f.z + (furHash(id + 13.0) - 0.5) * 0.4);
  let radius = 0.62 * (1.0 - furShellNow / tall);
  let edge = radius - length(f);
  if (edge < 0.0) { discard; }
  surfaceAlbedo *= mix(0.6, 1.1, furShellNow) * (0.93 + 0.14 * seed);
#else
  surfaceAlbedo *= mix(1.0, 0.42, furAmount);
  if (uniforms.furSettings.w > 0.0) {
    var q = fragmentInputs.vBind * uniforms.furSettings.w;
    let row = (floor(q.y) % 2.0) * 0.5;
    q = vec3f(q.x + row, q.y, q.z + row);
    let f = abs(fract(q) - 0.5);
    let crease = smoothstep(0.3, 0.52, length(max(f - 0.12, vec3f(0.0))) + 0.12);
    surfaceAlbedo *= mix(1.0, 0.7, crease) * (0.9 + 0.2 * furHash(floor(q)));
  }
#endif
}`,
    } : {
      CUSTOM_FRAGMENT_DEFINITIONS: `
varying vec3 vBind;
varying float vFur;
varying float vShell;
float furHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }`,
      CUSTOM_FRAGMENT_UPDATE_ALPHA: `
{
  float furAmount = smoothstep(0.0, 0.12, vFur);
#ifdef FURSHELL
  if (vFur < 0.02) discard;
  vec3 q = vBind * furSettings.z;
  vec3 id = floor(q);
  vec3 f = fract(q) - 0.5;
  float seed = furHash(id);
  float tall = 0.45 + 0.55 * seed;
  f.xz += (vec2(furHash(id + 7.0), furHash(id + 13.0)) - 0.5) * 0.4;
  float radius = 0.62 * (1.0 - vShell / tall);
  float edge = radius - length(f);
  if (edge < 0.0) discard;
  surfaceAlbedo *= mix(0.6, 1.1, vShell) * (0.93 + 0.14 * seed);
#else
  surfaceAlbedo *= mix(1.0, 0.42, furAmount);
  if (furSettings.w > 0.0) {
    vec3 q = vBind * furSettings.w;
    float row = mod(floor(q.y), 2.0) * 0.5;
    q.xz += row;
    vec3 f = abs(fract(q) - 0.5);
    float crease = smoothstep(0.3, 0.52, length(max(f - 0.12, 0.0)) + 0.12);
    surfaceAlbedo *= mix(1.0, 0.7, crease) * (0.9 + 0.2 * furHash(floor(q)));
  }
#endif
}`,
    };
  }
}

/** How many joints a guest's clothes crease at (characters/clothes.ts bends(): armpit, elbow, knee, ankle, both sides). */
export const BENDS = 8;

/**
 * Tailored cloth: creases round each bending joint, the long folds of hanging cloth, seams and
 * hems, pinstripes along each limb and a fine weave. The relief bumps the normal, measured where
 * the garment was cut (its bind-pose position), not where it is posed.
 */
export class ClothPlugin extends MaterialPluginBase {
  /** Per bend: x, y, z of the joint and how far it is bent (0..1). */
  readonly bend = new Float32Array(BENDS * 4);
  /** Per bend: the limb's direction through the joint. */
  readonly axis = new Float32Array(BENDS * 4);
  /** rgb of the stripe, and 1 when the cloth has one. */
  stripe = [0, 0, 0, 0];

  constructor(material: Material) {
    super(material, 'Cloth', 200, { CLOTH: false });
    this._enable(true);
  }

  override isCompatible(language: ShaderLanguage): boolean {
    return language === ShaderLanguage.GLSL || language === ShaderLanguage.WGSL;
  }

  override prepareDefines(defines: MaterialDefines): void {
    defines.CLOTH = true;
  }

  override getAttributes(attributes: string[]): void {
    attributes.push('limb', 'sew');
  }

  override getUniforms() {
    return {
      ubo: [
        { name: 'clothBend', size: 4, type: 'vec4', arraySize: BENDS },
        { name: 'clothAxis', size: 4, type: 'vec4', arraySize: BENDS },
        { name: 'clothStripe', size: 4, type: 'vec4' },
      ],
      fragment: `uniform vec4 clothBend[${BENDS}];\nuniform vec4 clothAxis[${BENDS}];\nuniform vec4 clothStripe;`,
    };
  }

  /** The material's uniform buffer, kept from its last binding so push() can update it between bindings. */
  private ubo: UniformBuffer | null = null;

  override bindForSubMesh(ubo: UniformBuffer): void {
    this.ubo = ubo;
    this.write(ubo);
  }

  private write(ubo: UniformBuffer): void {
    ubo.updateFloatArray('clothBend', this.bend);
    ubo.updateFloatArray('clothAxis', this.axis);
    const [r, g, b, on] = this.stripe;
    ubo.updateFloat4('clothStripe', r, g, b, on);
  }

  /**
   * Sends this frame's bends to the GPU. Needed in fast snapshot mode, where recorded draws are
   * replayed without binding their materials again.
   */
  push(): void {
    if (!this.ubo) return;
    this.write(this.ubo);
    this.ubo.update();
  }

  override getClassName(): string {
    return 'ClothPlugin';
  }

  override getCustomCode(shaderType: string, language = ShaderLanguage.GLSL): Record<string, string> | null {
    const wgsl = language === ShaderLanguage.WGSL;
    if (shaderType === 'vertex') {
      return wgsl ? {
        CUSTOM_VERTEX_DEFINITIONS: `
attribute limb: vec3f;
attribute sew: vec2f;
varying vClothBind: vec3f;
varying vLimb: vec3f;
varying vBindNormal: vec3f;
varying vSew: vec2f;`,
        CUSTOM_VERTEX_UPDATE_POSITION: `
vertexOutputs.vClothBind = positionUpdated;
vertexOutputs.vLimb = input.limb;
vertexOutputs.vBindNormal = normalUpdated;
vertexOutputs.vSew = input.sew;`,
      } : {
        CUSTOM_VERTEX_DEFINITIONS: `
attribute vec3 limb;
attribute vec2 sew;
varying vec3 vClothBind;
varying vec3 vLimb;
varying vec3 vBindNormal;
varying vec2 vSew;`,
        CUSTOM_VERTEX_UPDATE_POSITION: `
vClothBind = positionUpdated;
vLimb = limb;
vBindNormal = normalUpdated;
vSew = sew;`,
      };
    }
    if (shaderType !== 'fragment') return null;
    return wgsl ? {
      CUSTOM_FRAGMENT_DEFINITIONS: `
varying vClothBind: vec3f;
varying vLimb: vec3f;
varying vBindNormal: vec3f;
varying vSew: vec2f;
fn clothFolds(p: vec3f) -> f32 {
  var h = 0.0;
  for (var i = 0; i < ${BENDS}; i++) {
    let v = p - uniforms.clothBend[i].xyz;
    let a = uniforms.clothAxis[i].xyz;
    let s = dot(v, a);
    let side = v - a * s;
    let r = length(side);
    if (abs(s) > 0.1 || r > 0.15) { continue; }
    let turn = atan2(dot(side, cross(a, vec3f(0.0, 0.0, 1.0))), side.z);
    let near = exp(-s * s / 0.0011) * (1.0 - smoothstep(0.07, 0.15, r));
    let inner = 0.35 + 0.65 * (0.5 + 0.5 * sin(turn + f32(i) * 2.4));
    h += (0.25 + 1.15 * uniforms.clothBend[i].w) * near * inner * sin(s * 190.0 + 2.6 * sin(turn * 2.0 + f32(i) * 1.7));
  }
  h += 0.35 * sin(p.x * 70.0 + 3.0 * sin(p.y * 9.0) + p.z * 40.0) * sin(p.y * 13.0 + p.z * 21.0);
  return h * 0.0022;
}`,
      CUSTOM_FRAGMENT_UPDATE_ALPHA: `
{
  let clothFold = clothFolds(fragmentInputs.vClothBind);
  let sewn = fragmentInputs.vSew;
  let seamCut = 1.0 - smoothstep(0.0, 0.004, abs(sewn.x));
  let hemRidge = (1.0 - smoothstep(0.014, 0.02, sewn.y)) * 0.0012 - (1.0 - smoothstep(0.0, 0.003, abs(sewn.y - 0.016))) * 0.001;
  let h = clothFold - seamCut * 0.0016 + hemRidge;
  let sx = dpdx(fragmentInputs.vPositionW);
  let sy = dpdy(fragmentInputs.vPositionW);
  let r1 = cross(sy, normalW);
  let r2 = cross(normalW, sx);
  let det = dot(sx, r1);
  let grad = sign(det) * (dpdx(h) * r1 + dpdy(h) * r2);
  normalW = normalize(abs(det) * normalW - grad);
  let ax = normalize(fragmentInputs.vLimb);
  let u = normalize(cross(ax, vec3f(0.0, 0.0, 1.0)));
  let w = cross(ax, u);
  let n = normalize(fragmentInputs.vBindNormal);
  let su = dot(fragmentInputs.vClothBind, u);
  let sw = dot(fragmentInputs.vClothBind, w);
  let pick = smoothstep(0.35, 0.65, abs(dot(n, w)));
  let coord = mix(sw, su, pick) / 0.026;
  let line = 1.0 - smoothstep(0.0, 0.09, abs(fract(coord) - 0.5));
  surfaceAlbedo = mix(surfaceAlbedo, uniforms.clothStripe.rgb, line * 0.75 * uniforms.clothStripe.w);
  let b = fragmentInputs.vClothBind;
  let weave = sin(b.x * 1400.0) * sin(b.y * 1400.0) * sin(b.z * 1400.0);
  surfaceAlbedo *= 0.96 + 0.06 * weave;
  let seam = 1.0 - smoothstep(0.0015, 0.004, abs(sewn.x));
  let hem = 1.0 - smoothstep(0.0015, 0.0035, abs(sewn.y - 0.016));
  surfaceAlbedo *= 1.0 - 0.3 * max(seam, hem);
  surfaceAlbedo *= 0.9 + 0.1 * smoothstep(-0.002, 0.002, clothFold);
}`,
    } : {
      CUSTOM_FRAGMENT_DEFINITIONS: `
varying vec3 vClothBind;
varying vec3 vLimb;
varying vec3 vBindNormal;
varying vec2 vSew;
float clothFolds(vec3 p) {
  float h = 0.0;
  for (int i = 0; i < ${BENDS}; i++) {
    vec3 v = p - clothBend[i].xyz, a = clothAxis[i].xyz;
    float s = dot(v, a);
    vec3 side = v - a * s;
    float r = length(side);
    if (abs(s) > 0.1 || r > 0.15) continue;
    float turn = atan(dot(side, cross(a, vec3(0.0, 0.0, 1.0))), side.z);
    float near = exp(-s * s / 0.0011) * (1.0 - smoothstep(0.07, 0.15, r));
    float inner = 0.35 + 0.65 * (0.5 + 0.5 * sin(turn + float(i) * 2.4));
    h += (0.25 + 1.15 * clothBend[i].w) * near * inner * sin(s * 190.0 + 2.6 * sin(turn * 2.0 + float(i) * 1.7));
  }
  h += 0.35 * sin(p.x * 70.0 + 3.0 * sin(p.y * 9.0) + p.z * 40.0) * sin(p.y * 13.0 + p.z * 21.0);
  return h * 0.0022;
}`,
      CUSTOM_FRAGMENT_UPDATE_ALPHA: `
{
  float clothFold = clothFolds(vClothBind);
  float seamCut = 1.0 - smoothstep(0.0, 0.004, abs(vSew.x));
  float hemRidge = (1.0 - smoothstep(0.014, 0.02, vSew.y)) * 0.0012 - (1.0 - smoothstep(0.0, 0.003, abs(vSew.y - 0.016))) * 0.001;
  float h = clothFold - seamCut * 0.0016 + hemRidge;
  vec3 sx = dFdx(vPositionW), sy = dFdy(vPositionW);
  vec3 r1 = cross(sy, normalW), r2 = cross(normalW, sx);
  float det = dot(sx, r1);
  vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  normalW = normalize(abs(det) * normalW - grad);
  vec3 ax = normalize(vLimb);
  vec3 u = normalize(cross(ax, vec3(0.0, 0.0, 1.0)));
  vec3 w = cross(ax, u);
  vec3 n = normalize(vBindNormal);
  float su = dot(vClothBind, u), sw = dot(vClothBind, w);
  float pick = smoothstep(0.35, 0.65, abs(dot(n, w)));
  float coord = mix(sw, su, pick) / 0.026;
  float line = 1.0 - smoothstep(0.0, 0.09, abs(fract(coord) - 0.5));
  surfaceAlbedo = mix(surfaceAlbedo, clothStripe.rgb, line * 0.75 * clothStripe.w);
  float weave = sin(vClothBind.x * 1400.0) * sin(vClothBind.y * 1400.0) * sin(vClothBind.z * 1400.0);
  surfaceAlbedo *= 0.96 + 0.06 * weave;
  float seam = 1.0 - smoothstep(0.0015, 0.004, abs(vSew.x));
  float hem = 1.0 - smoothstep(0.0015, 0.0035, abs(vSew.y - 0.016));
  surfaceAlbedo *= 1.0 - 0.3 * max(seam, hem);
  surfaceAlbedo *= 0.9 + 0.1 * smoothstep(-0.002, 0.002, clothFold);
}`,
    };
  }
}

/**
 * Two corrections to how Babylon 9.40 (the newest release) turns a material's defines into a shader,
 * made for every lit material once its defines are prepared (plugins run after the lights):
 *
 * - AREALIGHTUSED stays true only while an area light reaches the material. Babylon sets it when an
 *   area light is prepared (areaLight.pure.js prepareLightSpecificDefines) and never clears it:
 *   PrepareDefinesForLights (materialHelper.functions.js) resets each light slot, AREALIGHT0..n, but
 *   not the define. A mesh once reached by the screen's or the TV's RectAreaLight and no longer (the
 *   cinema's film: measured, lit by the lamps and bulbs, still declaring the LTC textures) asked for
 *   textures that only an area light binds; WebGPU refused the draw (createBindGroup: resource
 *   undefined), which stopped the render loop while loading.
 * - The defines are written in one fixed order. Babylon writes them in the order they were first set
 *   on that mesh (MaterialDefines.rebuild: Object.keys) and keys its compiled shaders by that text, so
 *   a light slot first set later (LIGHT4, the first time a guest met five lights) came after
 *   LIGHTCOUNT on one mesh and before it on another: the same shader compiled twice (measured: 29 of
 *   the 39 shaders compiled on stepping inside were built already, in another order, with 0.6 s to
 *   6 s frames). The order does not change the shader: each define is a line of its own.
 */
export class SteadyDefinesPlugin extends MaterialPluginBase {
  constructor(material: Material) {
    super(material, 'SteadyDefines', 50);
    this._enable(true);
  }

  override isCompatible(): boolean {
    return true;
  }

  override prepareDefines(defines: MaterialDefines): void {
    // Called for every unfrozen material on every frame; a shader is only made from dirty defines,
    // so clean ones are left as they are (measured: sorting each time was 9% of a frame's CPU).
    if (!defines.isDirty) return;
    const d = defines as MaterialDefines & Record<string, unknown>;
    const count = typeof d.LIGHTCOUNT === 'number' ? d.LIGHTCOUNT : 0;
    let used = false;
    for (let i = 0; i < count && !used; i++) used = !!d[`AREALIGHT${i}`];
    if (d.AREALIGHTUSED !== undefined) d.AREALIGHTUSED = used;
    // MaterialDefines.toString writes _keys in order; sorted, the same defines give the same text.
    (defines as unknown as { _keys: string[] })._keys.sort();
  }

  override getClassName(): string {
    return 'SteadyDefinesPlugin';
  }
}

/**
 * Which of a mesh's lights reach it, as numbers in its uniforms rather than as its light list.
 *
 * Something that moves about the house (a guest, a plate) is lit by the room it stands in only. Kept
 * to it by each light's excludedMeshes, its light list changed from room to room, and each list is a
 * shader of its own: every guest material was compiled three times, and on Windows the browser's GPU
 * process builds each pipeline in about 0.45 s, one at a time (measured: 75 pipelines, most of the
 * load). With this plugin every light of the house stays on the mesh, one shader everywhere, and a
 * light not of its room is weighed 0: its contribution's shadow factor is multiplied by the room's
 * mask, before it is added (Babylon's lightFragment, `aggShadow+=shadow`, the same for every light).
 * Up to 8 lights (two vec4 masks), the house's live lights.
 */
export class RoomLightsPlugin extends MaterialPluginBase {
  /** Whether a light lights this material's meshes now (their room's). */
  reaches: (light: Light) => boolean = () => true;

  constructor(material: Material) {
    super(material, 'RoomLights', 310, { ROOMLIGHTS: false });
    this._enable(true);
  }

  override isCompatible(language: ShaderLanguage): boolean {
    return language === ShaderLanguage.GLSL || language === ShaderLanguage.WGSL;
  }

  override prepareDefines(defines: MaterialDefines): void {
    defines.ROOMLIGHTS = true;
  }

  override getUniforms() {
    return {
      ubo: [{ name: 'roomLightsA', size: 4, type: 'vec4' }, { name: 'roomLightsB', size: 4, type: 'vec4' }],
      fragment: 'uniform vec4 roomLightsA;\nuniform vec4 roomLightsB;',
    };
  }

  override bindForSubMesh(ubo: UniformBuffer, _scene: Scene, _engine: AbstractEngine, subMesh: SubMesh): void {
    const lights = subMesh.getMesh().lightSources;
    if (lights.length > 8) throw new Error(`RoomLightsPlugin: ${lights.length} lights on ${subMesh.getMesh().name}; it weighs 8 at most`);
    const w = (i: number): number => (i < lights.length && this.reaches(lights[i]) ? 1 : 0);
    ubo.updateFloat4('roomLightsA', w(0), w(1), w(2), w(3));
    ubo.updateFloat4('roomLightsB', w(4), w(5), w(6), w(7));
  }

  override getClassName(): string {
    return 'RoomLightsPlugin';
  }

  override getCustomCode(shaderType: string, language = ShaderLanguage.GLSL): Record<string, string> | null {
    if (shaderType !== 'fragment') return null;
    const wgsl = language === ShaderLanguage.WGSL;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: wgsl
        ? 'fn roomLight(i: i32) -> f32 { if (i < 4) { return uniforms.roomLightsA[i]; } return uniforms.roomLightsB[i - 4]; }'
        : 'float roomLight(int i) { if (i < 4) return roomLightsA[i]; return roomLightsB[i - 4]; }',
      // Each light's block, from its colour hook to where its shadow is counted: the light's own index is in the hook's name.
      '!(#define CUSTOM_LIGHT(\\d+)_COLOR[\\s\\S]*?)aggShadow\\+=shadow;': '$1shadow*=roomLight($2);aggShadow+=shadow;',
    };
  }
}
