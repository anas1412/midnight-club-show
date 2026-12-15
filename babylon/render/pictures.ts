// The game's small canvas pictures that are plain shapes, drawn on the GPU by Babylon
// ProceduralTextures (GLSL for WebGL2, WGSL for WebGPU), in place of a 2D canvas:
// - the oval portraits on the walls (src/world/props/fixtures.ts portrait()): a sepia ground, a
//   radial vignette in the oval, and a dark sitter (ears, head, shoulders) with two pale eyes;
// - the TV's little 64 x 48 picture (src/world/props/tv.ts): dark, static, or the music programme's
//   bouncing bars with a little snow.
// The pictures are drawn in canvas pixels (x right, y down from the top), with the top row at v = 1
// as three's CanvasTexture (flipY) puts it. Edges are smoothed over a pixel, as the canvas's are.
// What stays a canvas (render/canvases.ts): pictures that need text in a system font, a CSS blur
// filter, or hundreds of primitives placed by a sequential random stream.
import { Constants, ProceduralTexture, ShaderLanguage, ShaderStore, Texture, type Scene } from '@babylonjs/core';

const GLSL = /* glsl */ `
precision highp float;
varying vec2 vUV;
uniform float picture;
uniform vec2 pixels;
uniform vec3 ears;
uniform vec4 tube;

vec3 hex(float r, float g, float b) { return vec3(r, g, b) / 255.0; }
// How far inside an ellipse a point is, in about pixels: positive inside.
float ellipseIn(vec2 p, vec2 c, vec2 r) { return (1.0 - length((p - c) / r)) * min(r.x, r.y); }
float cover(float d) { return clamp(d + 0.5, 0.0, 1.0); }
float hash(vec2 p, float seed) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + seed * 43.7585) * 43758.5453); }

vec3 portrait(vec2 p) {
  vec3 c = hex(203.0, 185.0, 145.0);
  // The vignette: canvas createRadialGradient(92, 112, 20, 92, 116, 130), largest t with r(t) >= 0.
  vec2 pd = p - vec2(92.0, 112.0), dc = vec2(0.0, 4.0);
  float r0 = 20.0, dr = 110.0;
  float a = dot(dc, dc) - dr * dr, b = -2.0 * (dot(pd, dc) + r0 * dr), k = dot(pd, pd) - r0 * r0;
  float t = (-b - sqrt(max(0.0, b * b - 4.0 * a * k))) / (2.0 * a);
  vec3 grad = mix(hex(139.0, 115.0, 85.0), hex(58.0, 44.0, 32.0), clamp(t, 0.0, 1.0));
  c = mix(c, grad, cover(ellipseIn(p, vec2(92.0, 116.0), vec2(74.0, 98.0))));
  float sitter = 0.0;
  for (int i = 0; i < 2; i++) {
    float s = i == 0 ? -1.0 : 1.0;
    vec2 q = p - vec2(92.0 + s * 30.0, 84.0);
    float an = -s * ears.z, cs = cos(an), sn = sin(an);
    q = vec2(cs * q.x - sn * q.y, sn * q.x + cs * q.y);
    sitter = max(sitter, cover(ellipseIn(q, vec2(0.0, -ears.y / 2.0), vec2(ears.x / 2.0, ears.y / 2.0 + 6.0))));
  }
  sitter = max(sitter, cover(ellipseIn(p, vec2(92.0, 116.0), vec2(40.0, 38.0))));
  sitter = max(sitter, cover(ellipseIn(p, vec2(92.0, 214.0), vec2(62.0, 62.0))));
  c = mix(c, hex(31.0, 23.0, 17.0), sitter);
  float eyes = max(cover(3.2 - length(p - vec2(78.0, 110.0))), cover(3.2 - length(p - vec2(106.0, 110.0))));
  return mix(c, hex(230.0, 214.0, 170.0), 0.5 * eyes);
}

vec3 tubePicture(vec2 p) {
  vec2 px = floor(p);
  float mode = tube.x, time = tube.y, pulse = tube.z, seed = tube.w;
  if (mode < 0.5) return vec3(0.0);
  if (mode < 1.5) {
    float v = (hash(px, seed) * 190.0 + 40.0) / 255.0;
    return vec3(v, v * 0.97, v * 0.9);
  }
  vec3 c = hex(16.0, 19.0, 28.0);
  for (int i = 0; i < 9; i++) {
    float fi = float(i);
    float h = 6.0 + (14.0 + 12.0 * pulse) * (0.5 + 0.5 * sin(time * (2.1 + fi * 0.37) + fi * 1.7));
    float x0 = 5.0 + fi * 6.0;
    float inX = step(x0, px.x) * step(px.x, x0 + 3.0);
    float inY = clamp(min(px.y + 1.0, 42.0) - max(px.y, 42.0 - h), 0.0, 1.0);
    vec3 bar = mod(fi, 3.0) < 0.5 ? hex(233.0, 180.0, 90.0) : hex(207.0, 199.0, 178.0);
    c = mix(c, bar, inX * inY);
  }
  // A little snow: about forty pixels of 3072 lit a touch.
  float snow = step(1.0 - 40.0 / 3072.0, hash(px, seed + 17.0));
  return mix(c, vec3(1.0), 0.14 * snow);
}

void main(void) {
  vec2 p = vec2(vUV.x, 1.0 - vUV.y) * pixels;
  vec3 c = picture < 0.5 ? portrait(p) : tubePicture(p);
  gl_FragColor = vec4(c, 1.0);
}
`;

const WGSL = /* wgsl */ `
varying vUV: vec2f;
uniform picture: f32;
uniform pixels: vec2f;
uniform ears: vec3f;
uniform tube: vec4f;

fn hex(r: f32, g: f32, b: f32) -> vec3f { return vec3f(r, g, b) / 255.0; }
fn ellipseIn(p: vec2f, c: vec2f, r: vec2f) -> f32 { return (1.0 - length((p - c) / r)) * min(r.x, r.y); }
fn cover(d: f32) -> f32 { return clamp(d + 0.5, 0.0, 1.0); }
fn hash(p: vec2f, seed: f32) -> f32 { return fract(sin(dot(p, vec2f(12.9898, 78.233)) + seed * 43.7585) * 43758.5453); }

fn portrait(p: vec2f) -> vec3f {
  var c = hex(203.0, 185.0, 145.0);
  let pd = p - vec2f(92.0, 112.0); let dc = vec2f(0.0, 4.0);
  let r0 = 20.0; let dr = 110.0;
  let a = dot(dc, dc) - dr * dr; let b = -2.0 * (dot(pd, dc) + r0 * dr); let k = dot(pd, pd) - r0 * r0;
  let t = (-b - sqrt(max(0.0, b * b - 4.0 * a * k))) / (2.0 * a);
  let grad = mix(hex(139.0, 115.0, 85.0), hex(58.0, 44.0, 32.0), clamp(t, 0.0, 1.0));
  c = mix(c, grad, cover(ellipseIn(p, vec2f(92.0, 116.0), vec2f(74.0, 98.0))));
  var sitter = 0.0;
  for (var i = 0; i < 2; i++) {
    let s = select(1.0, -1.0, i == 0);
    var q = p - vec2f(92.0 + s * 30.0, 84.0);
    let an = -s * uniforms.ears.z; let cs = cos(an); let sn = sin(an);
    q = vec2f(cs * q.x - sn * q.y, sn * q.x + cs * q.y);
    sitter = max(sitter, cover(ellipseIn(q, vec2f(0.0, -uniforms.ears.y / 2.0), vec2f(uniforms.ears.x / 2.0, uniforms.ears.y / 2.0 + 6.0))));
  }
  sitter = max(sitter, cover(ellipseIn(p, vec2f(92.0, 116.0), vec2f(40.0, 38.0))));
  sitter = max(sitter, cover(ellipseIn(p, vec2f(92.0, 214.0), vec2f(62.0, 62.0))));
  c = mix(c, hex(31.0, 23.0, 17.0), sitter);
  let eyes = max(cover(3.2 - length(p - vec2f(78.0, 110.0))), cover(3.2 - length(p - vec2f(106.0, 110.0))));
  return mix(c, hex(230.0, 214.0, 170.0), 0.5 * eyes);
}

fn tubePicture(p: vec2f) -> vec3f {
  let px = floor(p);
  let mode = uniforms.tube.x; let time = uniforms.tube.y; let pulse = uniforms.tube.z; let seed = uniforms.tube.w;
  if (mode < 0.5) { return vec3f(0.0); }
  if (mode < 1.5) {
    let v = (hash(px, seed) * 190.0 + 40.0) / 255.0;
    return vec3f(v, v * 0.97, v * 0.9);
  }
  var c = hex(16.0, 19.0, 28.0);
  for (var i = 0; i < 9; i++) {
    let fi = f32(i);
    let h = 6.0 + (14.0 + 12.0 * pulse) * (0.5 + 0.5 * sin(time * (2.1 + fi * 0.37) + fi * 1.7));
    let x0 = 5.0 + fi * 6.0;
    let inX = step(x0, px.x) * step(px.x, x0 + 3.0);
    let inY = clamp(min(px.y + 1.0, 42.0) - max(px.y, 42.0 - h), 0.0, 1.0);
    let bar = select(hex(207.0, 199.0, 178.0), hex(233.0, 180.0, 90.0), i % 3 == 0);
    c = mix(c, bar, inX * inY);
  }
  let snow = step(1.0 - 40.0 / 3072.0, hash(px, seed + 17.0));
  return mix(c, vec3f(1.0), 0.14 * snow);
}

@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let p = vec2f(fragmentInputs.vUV.x, 1.0 - fragmentInputs.vUV.y) * uniforms.pixels;
  var c: vec3f;
  if (uniforms.picture < 0.5) { c = portrait(p); } else { c = tubePicture(p); }
  fragmentOutputs.color = vec4f(c, 1.0);
}
`;

const SHADER = 'housePicture';
function register(): void {
  if (!ShaderStore.ShadersStore[`${SHADER}PixelShader`]) ShaderStore.ShadersStore[`${SHADER}PixelShader`] = GLSL;
  if (!ShaderStore.ShadersStoreWGSL[`${SHADER}PixelShader`]) ShaderStore.ShadersStoreWGSL[`${SHADER}PixelShader`] = WGSL;
}

function picture(scene: Scene, name: string, width: number, height: number, mipmaps: boolean, sampling: number): ProceduralTexture {
  register();
  const t = new ProceduralTexture(name, { width, height }, SHADER, scene, {
    shaderLanguage: scene.getEngine().isWebGPU ? ShaderLanguage.WGSL : ShaderLanguage.GLSL,
    samplingMode: sampling,
    generateMipMaps: mipmaps,
  }, mipmaps, false, Constants.TEXTURETYPE_UNSIGNED_BYTE);
  t.setVector2('pixels', { x: width, y: height });
  t.setVector3('ears', { x: 0, y: 0, z: 0 });
  t.setVector4('tube', { x: 0, y: 0, z: 0, w: 0 });
  t.refreshRate = 0; // drawn once, and again only when asked (resetRefreshCounter)
  t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE;
  t.gammaSpace = true; // sRGB, as the canvas was
  return t;
}

/** The ear shapes of the portraits' sitters, by seed (fixtures.ts): width, height, tilt. */
const EARS: [number, number, number][] = [[22, 26, 0], [14, 46, 0], [18, 34, 0.5], [20, 22, 0], [16, 30, 0.45], [13, 14, 0]];

/** A portrait's oval picture, 184 x 232. `seed` picks the sitter. */
export function portraitPicture(scene: Scene, seed: number): ProceduralTexture {
  const t = picture(scene, `portrait${seed}`, 184, 232, true, Texture.TRILINEAR_SAMPLINGMODE);
  const [w, h, tilt] = EARS[seed % EARS.length];
  t.setFloat('picture', 0);
  t.setVector3('ears', { x: w, y: h, z: tilt });
  return t;
}

/** The TV's picture, 64 x 48, sampled nearest as the canvas was. */
export class TubePicture {
  readonly texture: ProceduralTexture;
  private frame = 0;
  constructor(scene: Scene) {
    this.texture = picture(scene, 'tvPicture', 64, 48, false, Texture.NEAREST_SAMPLINGMODE);
    this.texture.setFloat('picture', 1);
  }
  /** Fresh static. */
  static(): void { this.draw(1, 0, 0); }
  /** The music programme's bars at `time`, `pulse` 0..1 how fresh the beat is. */
  programme(time: number, pulse: number): void { this.draw(2, time, pulse); }
  private draw(mode: number, time: number, pulse: number): void {
    this.texture.setVector4('tube', { x: mode, y: time, z: pulse, w: this.frame++ % 997 });
    this.texture.resetRefreshCounter();
  }
}
