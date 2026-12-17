// The TV's little picture, a plain shape drawn on the GPU by a Babylon ProceduralTexture (GLSL for
// WebGL2, WGSL for WebGPU), in place of a 2D canvas:
// - the TV's 64 x 48 picture (src/world/props/tv.ts): dark, static, or the music programme's
//   bouncing bars with a little snow.
// The pictures are drawn in canvas pixels (x right, y down from the top), with the top row at v = 1
// as three's CanvasTexture (flipY) puts it. Edges are smoothed over a pixel, as the canvas's are.
// What stays a canvas (render/canvases.ts): pictures that need text in a system font, a CSS blur
// filter, or hundreds of primitives placed by a sequential random stream.
import { Constants, ProceduralTexture, ShaderLanguage, ShaderStore, Texture, type Scene } from '@babylonjs/core';

const GLSL = /* glsl */ `
precision highp float;
varying vec2 vUV;
uniform vec2 pixels;
uniform vec4 tube;

vec3 hex(float r, float g, float b) { return vec3(r, g, b) / 255.0; }
// How far inside an ellipse a point is, in about pixels: positive inside.
float ellipseIn(vec2 p, vec2 c, vec2 r) { return (1.0 - length((p - c) / r)) * min(r.x, r.y); }
float cover(float d) { return clamp(d + 0.5, 0.0, 1.0); }
float hash(vec2 p, float seed) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + seed * 43.7585) * 43758.5453); }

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
  gl_FragColor = vec4(tubePicture(p), 1.0);
}
`;

const WGSL = /* wgsl */ `
varying vUV: vec2f;
uniform pixels: vec2f;
uniform tube: vec4f;

fn hex(r: f32, g: f32, b: f32) -> vec3f { return vec3f(r, g, b) / 255.0; }
fn ellipseIn(p: vec2f, c: vec2f, r: vec2f) -> f32 { return (1.0 - length((p - c) / r)) * min(r.x, r.y); }
fn cover(d: f32) -> f32 { return clamp(d + 0.5, 0.0, 1.0); }
fn hash(p: vec2f, seed: f32) -> f32 { return fract(sin(dot(p, vec2f(12.9898, 78.233)) + seed * 43.7585) * 43758.5453); }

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
  fragmentOutputs.color = vec4f(tubePicture(p), 1.0);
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
  t.setVector4('tube', { x: 0, y: 0, z: 0, w: 0 });
  t.refreshRate = 0; // drawn once, and again only when asked (resetRefreshCounter)
  t.wrapU = t.wrapV = Texture.CLAMP_ADDRESSMODE;
  t.gammaSpace = true; // sRGB, as the canvas was
  return t;
}

/** The TV's picture, 64 x 48, sampled nearest as the canvas was. */
export class TubePicture {
  readonly texture: ProceduralTexture;
  private frame = 0;
  constructor(scene: Scene) {
    this.texture = picture(scene, 'tvPicture', 64, 48, false, Texture.NEAREST_SAMPLINGMODE);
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
