// The game's generated surfaces (src/render/textures/*), drawn on the GPU by Babylon
// ProceduralTextures instead of pixel by pixel in the loading worker. Each surface is one function
// of (u, v) giving a colour, a height and a roughness; the same function is evaluated in a fragment
// shader (GLSL for WebGL2, WGSL for WebGPU), once (refreshRate 0), into three textures: the colour
// map (sRGB), the roughness map (glTF packing: roughness in green, metalness 0 in blue; its red, which
// the materials do not read, holds the height) and the normal map, derived from those heights at the
// four neighbouring texels, wrapping, as bake.ts does.
//
// Compiling: one shader a surface (PATTERN, a define), calling its function once a pixel; the colour
// and roughness maps share it (half floats both, one pipeline), and every normal map shares one small
// shader that reads the heights. Measured on Windows (Chrome, D3D12): all ten surfaces in one shader,
// called six times a pixel (the normal map sampled the surface four times), took the browser's GPU
// process 4.5 to 8.6 s to compile, a synchronous pipeline that held up every other one behind it.
//
// Exactness against the worker's arrays:
// - TileNoise's table is a counter-based hash (core/math.ts seeded(): the i-th value depends only on
//   seed + (i + 1) * 0x6d2b79f5), so the shader computes each table entry with 32-bit unsigned
//   arithmetic, bit for bit as the worker does.
// - noise.ts hash2() multiplies an int32 by 1274126177 in double precision and so rounds away low
//   bits that 32-bit GPU arithmetic would keep. Its few inputs (board rows, brick courses) are known,
//   so its values are computed here on the CPU, exactly, and handed to the shader as a uniform array.
// - The shader works in 32-bit floats where the worker uses doubles: values agree to about 1e-6,
//   below one step of an 8-bit texel.
import {
  Constants, ProceduralTexture, ShaderLanguage, ShaderStore, Texture, type Scene,
} from '@babylonjs/core';

/** Every generated surface, by the names src/render/textures/index.ts gives them. */
export type SurfaceName = 'planks' | 'grain' | 'damask' | 'plaster' | 'pile' | 'woven' | 'straw' | 'rug' | 'runner' | 'brick';

/** The hall's runner, in metres: as wide and as long as it lies (src/render/textures/rug.ts RUNNER). */
export const RUNNER = { w: 1.3, l: 3.4 };

/** Per surface: the pattern's index in the shader, its size in texels, and bake()'s normal strength. */
const SURFACES: Record<SurfaceName, { pattern: number; size: number; strength: number }> = {
  planks: { pattern: 0, size: 512, strength: 0.55 },
  grain: { pattern: 1, size: 256, strength: 0.15 },
  damask: { pattern: 2, size: 512, strength: 0.35 },
  plaster: { pattern: 3, size: 256, strength: 0.4 },
  pile: { pattern: 4, size: 256, strength: 0.4 },
  woven: { pattern: 5, size: 256, strength: 0.4 },
  straw: { pattern: 6, size: 256, strength: 2 },
  rug: { pattern: 7, size: 512, strength: 1.2 },
  runner: { pattern: 8, size: 1024, strength: 1.2 },
  brick: { pattern: 9, size: 256, strength: 3 },
};

/** noise.ts hash2(), in the worker's own double-precision arithmetic. */
function hash2(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** The hash2 values a surface reads, laid out as the shader indexes them (56 slots). */
function hashesFor(name: SurfaceName): number[] {
  const out = new Array<number>(56).fill(0);
  if (name === 'planks') for (let row = 0; row < 12; row++) { out[row * 3] = hash2(row, 7); out[row * 3 + 1] = hash2(row, 3); out[row * 3 + 2] = hash2(row, 4); }
  if (name === 'brick') for (let row = 0; row < 14; row++) for (let col = 0; col < 4; col++) out[row * 4 + col] = hash2(col, row);
  return out;
}

// ---------------------------------------------------------------------------------------------
// GLSL (WebGL2). Babylon's procedural vertex shader supplies vUV in 0..1 at texel centres.
const GLSL = /* glsl */ `
precision highp float;
precision highp int;
varying vec2 vUV;
uniform float channel;
uniform float size;
uniform float strength;
uniform float hashes[56];

struct Texel { vec3 c; float h; float r; };

float cell(uint seed, int ix, int iy, int px, int py) {
  int x = ((ix % px) + px) % px;
  int y = ((iy % py) + py) % py;
  uint i = uint((y * 57 + x * 131) & 0xffff);
  uint t = seed + (i + 1u) * 0x6d2b79f5u;
  t = (t ^ (t >> 15u)) * (t | 1u);
  t ^= t + (t ^ (t >> 7u)) * (t | 61u);
  return float(t ^ (t >> 14u)) / 4294967296.0;
}
float valueNoise(uint seed, float x, float y, int px, int py) {
  float x0 = floor(x), y0 = floor(y);
  int ix = int(x0), iy = int(y0);
  float fx = x - x0, fy = y - y0;
  float sx = fx * fx * (3.0 - 2.0 * fx), sy = fy * fy * (3.0 - 2.0 * fy);
  float a = cell(seed, ix, iy, px, py), b = cell(seed, ix + 1, iy, px, py);
  float c = cell(seed, ix, iy + 1, px, py), d = cell(seed, ix + 1, iy + 1, px, py);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
float fbm(uint seed, float u, float v, int px, int py, int octaves) {
  float sum = 0.0, amp = 0.5, norm = 0.0;
  int fx = px, fy = py;
  for (int o = 0; o < 4; o++) {
    if (o >= octaves) break;
    sum += valueNoise(seed, u * float(fx), v * float(fy), fx, fy) * amp;
    norm += amp; amp *= 0.5; fx *= 2; fy *= 2;
  }
  return sum / norm;
}

const float PI = 3.141592653589793;
const vec3 OX = vec3(0.40, 0.07, 0.12), GREEN = vec3(0.11, 0.27, 0.19), GOLD = vec3(0.74, 0.56, 0.24), CREAM = vec3(0.86, 0.8, 0.66), NAVY = vec3(0.1, 0.12, 0.2);

Texel planks(float u, float v) {
  float rowF = floor(v * 12.0); int row = int(rowF);
  float along = u * 2.0 + hashes[row * 3] * 2.0;
  int board = int(mod(floor(along), 2.0));
  float tone = hashes[row * 3 + 1 + board];
  float grain = fbm(11u, u, v, 3, 96, 4);
  float streak = fbm(11u, u + tone, v, 2, 24, 3);
  float edgeV = min(v * 12.0 - rowF, rowF + 1.0 - v * 12.0);
  float edgeU = min(along - floor(along), ceil(along) - along) / 2.0;
  float gap = min(1.0, min(edgeV * 26.0, edgeU * 140.0));
  float lum = (0.7 + tone * 0.18) * (0.8 + grain * 0.32) * (0.9 + streak * 0.18) * (0.35 + 0.65 * gap);
  return Texel(vec3(lum * 1.04, lum * 0.98, lum * 0.9), gap * 0.75 + grain * 0.25, 0.42 + grain * 0.22 + (1.0 - gap) * 0.3 + streak * 0.1);
}
Texel woodGrain(float u, float v) {
  float g = fbm(23u, u, v, 2, 96, 4);
  float wave = fbm(23u, u, v, 2, 3, 2);
  float ring = 0.5 + 0.5 * sin((v * 9.0 + wave * 2.2) * PI * 2.0);
  float lum = 0.8 + g * 0.14 + ring * 0.04;
  return Texel(vec3(lum * 1.03, lum * 0.98, lum * 0.92), g * 0.9 + ring * 0.1, 0.38 + g * 0.25);
}
float motif(float x, float y) {
  float ax = abs(x), ay = abs(y);
  float diamond = 0.16 - (ax * 1.25 + ay * 0.8);
  float petal = 0.07 - length(vec2(ax - 0.11, ay - 0.1));
  float crown = 0.045 - length(vec2(ax, ay - 0.2));
  float foot = 0.035 - length(vec2(ax - 0.06, ay - 0.19));
  return clamp(max(max(diamond, petal), max(crown, foot)) * 60.0, 0.0, 1.0);
}
Texel damask(float u, float v) {
  float col = floor(u * 2.0);
  float cx = (u * 2.0 - col) - 0.5;
  float cy = fract(v * 2.0 + col * 0.5) - 0.5;
  float m = motif(cx * 0.5, cy * 0.5);
  float stripe = abs(cx) > 0.44 ? 1.0 : 0.0;
  float paper = fbm(5u, u, v, 64, 64, 3);
  float age = fbm(5u, u, v, 3, 3, 3);
  float shade = 0.86 + paper * 0.12 + (age - 0.5) * 0.2;
  vec3 c = mix(mix(vec3(0.47, 0.30, 0.21), vec3(0.37, 0.2, 0.14), m), vec3(0.78, 0.6, 0.3), stripe * 0.75) * shade;
  return Texel(c, m * 0.8 + paper * 0.2, mix(0.78, 0.95, m) - stripe * 0.35);
}
Texel plaster(float u, float v) {
  float bump = fbm(77u, u, v, 24, 24, 4);
  float stain = fbm(77u, u, v, 3, 3, 4);
  float lum = 0.74 + bump * 0.1 + (stain - 0.5) * 0.26;
  return Texel(vec3(lum, lum * 0.95, lum * 0.85), bump, 0.88);
}
Texel cloth(float u, float v, float nap, uint seed) {
  float threads = 48.0;
  float warp = 0.5 + 0.5 * sin(u * threads * PI * 2.0);
  float weft = 0.5 + 0.5 * sin(v * threads * PI * 2.0);
  float weave = (mod(floor(u * threads) + floor(v * threads), 2.0) > 0.5 ? warp : weft) * (1.0 - nap);
  float fuzz = fbm(seed, u, v, 96, 96, 2);
  float crush = fbm(seed, u, v, 5, 5, 3);
  float lum = 0.78 + weave * 0.14 + fuzz * 0.12 * nap + (crush - 0.5) * 0.22 * nap;
  return Texel(vec3(lum), weave * 0.7 + fuzz * 0.5 * nap + crush * 0.2, 0.82 + fuzz * 0.15 - crush * 0.1 * nap);
}
Texel straw(float u, float v) {
  float a = 0.5 + 0.5 * sin((u + v) * 40.0 * PI * 2.0);
  float b = 0.5 + 0.5 * sin((u - v) * 40.0 * PI * 2.0);
  float plait = max(a, b);
  float tone = fbm(41u, u, v, 12, 12, 3);
  float lum = 0.7 + plait * 0.22 + tone * 0.1;
  return Texel(vec3(lum, lum * 0.95, lum * 0.8), plait, 0.6 + (1.0 - plait) * 0.25);
}
Texel rug(float u, float v) {
  float x = abs(u - 0.5) * 2.0, y = abs(v - 0.5) * 2.0;
  float edge = max(x, y);
  vec3 c = GREEN;
  float fx = fract(u * 16.0) - 0.5, fy = fract(v * 12.0) - 0.5;
  if (abs(fx) + abs(fy) < 0.22) c = GOLD;
  else if (abs(fx) + abs(fy) < 0.3) c = NAVY;
  float r = length(vec2((u - 0.5) * 1.33, v - 0.5));
  float ang = atan(v - 0.5, (u - 0.5) * 1.33);
  float lobe = 0.27 + 0.035 * cos(ang * 8.0);
  if (r < lobe) c = OX;
  if (r < lobe && r > lobe - 0.02) c = GOLD;
  if (r < 0.17 + 0.02 * cos(ang * 16.0)) c = CREAM;
  if (r < 0.12) c = NAVY;
  if (r < 0.06 + 0.012 * cos(ang * 6.0)) c = GOLD;
  if (edge > 0.74) c = OX;
  if (edge > 0.76 && edge < 0.9) {
    float along = x > y ? v : u;
    float tooth = abs(fract(along * 28.0) - 0.5);
    c = tooth < 0.2 ? CREAM : tooth < 0.32 ? GOLD : OX;
  }
  if (edge > 0.72 && edge <= 0.74) c = GOLD;
  if (edge >= 0.9 && edge < 0.92) c = GOLD;
  if (edge >= 0.92) c = NAVY;
  if (edge > 0.975) c = CREAM;
  float knot = (0.5 + 0.5 * sin(u * size * 0.9)) * (0.5 + 0.5 * sin(v * size * 0.9));
  float wear = fbm(301u, u, v, 6, 6, 4);
  float shade = 0.78 + knot * 0.16 + (wear - 0.5) * 0.3;
  return Texel(c * shade, knot * 0.7 + wear * 0.3, 0.92);
}
Texel runner(float u, float v) {
  float W = 1.3, L = 3.4;
  float x = u * W, z = v * L;
  float side = min(x, W - x), end = min(z, L - z), edge = min(side, end);
  vec3 c = OX;
  float lx = fract(x / 0.09) - 0.5, lz = fract(z / 0.09) - 0.5;
  if (abs(lx) + abs(lz) < 0.13) c = CREAM;
  float k = floor((z - L / 2.0) / 0.62 + 0.5);
  float mz = z - (L / 2.0 + k * 0.62), mx = x - W / 2.0;
  if (abs(k) <= 2.0) {
    float ax = abs(mx), az = abs(mz);
    float oct = max(max(ax, az), (ax + az) / 1.35);
    if (oct < 0.24) c = NAVY;
    if (oct < 0.225) c = GOLD;
    if (oct < 0.205) c = GREEN;
    if (oct < 0.15) c = CREAM;
    if (oct < 0.13) c = OX;
    if (max(ax, az) < 0.075 && min(ax, az) < 0.022) c = GOLD;
    if (ax + az < 0.03) c = CREAM;
  }
  float BAND0 = 0.06, BAND1 = 0.2;
  if (edge < BAND1 + 0.014) {
    if (edge >= BAND1) c = GOLD;
    else if (edge >= BAND0) {
      float along = side < end ? z : x, across = edge - (BAND0 + BAND1) / 2.0;
      float f = fract(along / 0.13) - 0.5;
      float ring = length(vec2((f * 0.13) / 0.055, across / 0.045));
      c = ring < 0.55 ? OX : ring < 1.0 ? GOLD : NAVY;
    } else if (edge >= BAND0 - 0.014) c = GOLD;
    else c = NAVY;
  }
  bool fringe = false;
  if (end < 0.035) { fringe = true; c = fract(x / 0.012) < 0.55 ? CREAM : vec3(0.3, 0.27, 0.22); }
  float knot = (0.5 + 0.5 * sin(x * 628.0)) * (0.5 + 0.5 * sin(z * 628.0));
  float wear = fbm(457u, u, v, 3, 8, 4);
  float walked = exp(-((x - W / 2.0) * (x - W / 2.0)) / 0.08) * 0.1;
  float shade = (0.8 + knot * 0.14 + (wear - 0.5) * 0.26) * (1.0 + walked);
  return Texel(c * shade, fringe ? 0.3 + knot * 0.3 : knot * 0.7 + wear * 0.3, 0.93);
}
Texel brick(float u, float v) {
  float rowF = floor(v * 14.0), fy = v * 14.0 - rowF; int row = int(rowF);
  float along = u * 4.0 + mod(rowF, 2.0) * 0.5, colF = floor(along), fx = along - colF;
  float edge = min(min(fy, 1.0 - fy), (min(fx, 1.0 - fx) * 14.0) / 4.0);
  float bk = clamp((edge - 0.12 * 0.5) / 0.06, 0.0, 1.0);
  float id = hashes[row * 4 + int(mod(colF, 4.0))];
  float grit = fbm(41u, u, v, 32, 32, 3), soot = fbm(41u, u, v, 3, 3, 3);
  float fired = id < 0.12 ? 0.55 : 0.8 + id * 0.35;
  vec3 br = vec3(0.42, 0.2, 0.13) * fired;
  float mortar = 0.5 + grit * 0.12;
  float dirt = 0.78 + soot * 0.3 + grit * 0.12;
  vec3 c = (br * bk + vec3(mortar * 0.92, mortar * 0.88, mortar * 0.8) * (1.0 - bk)) * dirt;
  return Texel(c, bk * (0.75 + grit * 0.25), 0.8 + grit * 0.15 + (1.0 - bk) * 0.05);
}
// The surface this shader draws (PATTERN, a define): only its code is compiled.
Texel surface(vec2 uv) {
#if PATTERN == 0
  return planks(uv.x, uv.y);
#elif PATTERN == 1
  return woodGrain(uv.x, uv.y);
#elif PATTERN == 2
  return damask(uv.x, uv.y);
#elif PATTERN == 3
  return plaster(uv.x, uv.y);
#elif PATTERN == 4
  return cloth(uv.x, uv.y, 1.0, 61u);
#elif PATTERN == 5
  return cloth(uv.x, uv.y, 0.25, 67u);
#elif PATTERN == 6
  return straw(uv.x, uv.y);
#elif PATTERN == 7
  return rug(uv.x, uv.y);
#elif PATTERN == 8
  return runner(uv.x, uv.y);
#elif PATTERN == 9
  return brick(uv.x, uv.y);
#endif
}

// The colour map (channel 0), or the roughness map with the height in red (channel 1).
void main(void) {
  Texel t = surface(vUV);
  gl_FragColor = channel < 0.5 ? vec4(clamp(t.c, 0.0, 1.0), 1.0) : vec4(t.h, clamp(t.r, 0.0, 1.0), 0.0, 1.0);
}
`;

// ---------------------------------------------------------------------------------------------
// WGSL (WebGPU): the same functions, line for line.
const WGSL = /* wgsl */ `
varying vUV: vec2f;
uniform channel: f32;
uniform size: f32;
uniform strength: f32;
uniform hashes: array<f32, 56>;

struct Texel { c: vec3f, h: f32, r: f32, };

fn cell(seed: u32, ix: i32, iy: i32, px: i32, py: i32) -> f32 {
  let x = ((ix % px) + px) % px;
  let y = ((iy % py) + py) % py;
  let i = u32((y * 57 + x * 131) & 0xffff);
  var t: u32 = seed + (i + 1u) * 0x6d2b79f5u;
  t = (t ^ (t >> 15u)) * (t | 1u);
  t = t ^ (t + (t ^ (t >> 7u)) * (t | 61u));
  return f32(t ^ (t >> 14u)) / 4294967296.0;
}
fn valueNoise(seed: u32, x: f32, y: f32, px: i32, py: i32) -> f32 {
  let x0 = floor(x); let y0 = floor(y);
  let ix = i32(x0); let iy = i32(y0);
  let fx = x - x0; let fy = y - y0;
  let sx = fx * fx * (3.0 - 2.0 * fx); let sy = fy * fy * (3.0 - 2.0 * fy);
  let a = cell(seed, ix, iy, px, py); let b = cell(seed, ix + 1, iy, px, py);
  let c = cell(seed, ix, iy + 1, px, py); let d = cell(seed, ix + 1, iy + 1, px, py);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
fn fbm(seed: u32, u: f32, v: f32, px: i32, py: i32, octaves: i32) -> f32 {
  var sum = 0.0; var amp = 0.5; var norm = 0.0;
  var fx = px; var fy = py;
  for (var o = 0; o < 4; o++) {
    if (o >= octaves) { break; }
    sum += valueNoise(seed, u * f32(fx), v * f32(fy), fx, fy) * amp;
    norm += amp; amp *= 0.5; fx *= 2; fy *= 2;
  }
  return sum / norm;
}

const PI = 3.141592653589793;
const OX = vec3f(0.40, 0.07, 0.12);
const GREEN = vec3f(0.11, 0.27, 0.19);
const GOLD = vec3f(0.74, 0.56, 0.24);
const CREAM = vec3f(0.86, 0.8, 0.66);
const NAVY = vec3f(0.1, 0.12, 0.2);

fn planks(u: f32, v: f32) -> Texel {
  let rowF = floor(v * 12.0); let row = i32(rowF);
  let along = u * 2.0 + uniforms.hashes[row * 3] * 2.0;
  let board = i32(floor(along) % 2.0);
  let tone = uniforms.hashes[row * 3 + 1 + board];
  let grain = fbm(11u, u, v, 3, 96, 4);
  let streak = fbm(11u, u + tone, v, 2, 24, 3);
  let edgeV = min(v * 12.0 - rowF, rowF + 1.0 - v * 12.0);
  let edgeU = min(along - floor(along), ceil(along) - along) / 2.0;
  let gap = min(1.0, min(edgeV * 26.0, edgeU * 140.0));
  let lum = (0.7 + tone * 0.18) * (0.8 + grain * 0.32) * (0.9 + streak * 0.18) * (0.35 + 0.65 * gap);
  return Texel(vec3f(lum * 1.04, lum * 0.98, lum * 0.9), gap * 0.75 + grain * 0.25, 0.42 + grain * 0.22 + (1.0 - gap) * 0.3 + streak * 0.1);
}
fn woodGrain(u: f32, v: f32) -> Texel {
  let g = fbm(23u, u, v, 2, 96, 4);
  let wave = fbm(23u, u, v, 2, 3, 2);
  let ring = 0.5 + 0.5 * sin((v * 9.0 + wave * 2.2) * PI * 2.0);
  let lum = 0.8 + g * 0.14 + ring * 0.04;
  return Texel(vec3f(lum * 1.03, lum * 0.98, lum * 0.92), g * 0.9 + ring * 0.1, 0.38 + g * 0.25);
}
fn motif(x: f32, y: f32) -> f32 {
  let ax = abs(x); let ay = abs(y);
  let diamond = 0.16 - (ax * 1.25 + ay * 0.8);
  let petal = 0.07 - length(vec2f(ax - 0.11, ay - 0.1));
  let crown = 0.045 - length(vec2f(ax, ay - 0.2));
  let foot = 0.035 - length(vec2f(ax - 0.06, ay - 0.19));
  return clamp(max(max(diamond, petal), max(crown, foot)) * 60.0, 0.0, 1.0);
}
fn damask(u: f32, v: f32) -> Texel {
  let col = floor(u * 2.0);
  let cx = (u * 2.0 - col) - 0.5;
  let cy = fract(v * 2.0 + col * 0.5) - 0.5;
  let m = motif(cx * 0.5, cy * 0.5);
  let stripe = select(0.0, 1.0, abs(cx) > 0.44);
  let paper = fbm(5u, u, v, 64, 64, 3);
  let age = fbm(5u, u, v, 3, 3, 3);
  let shade = 0.86 + paper * 0.12 + (age - 0.5) * 0.2;
  let c = mix(mix(vec3f(0.47, 0.30, 0.21), vec3f(0.37, 0.2, 0.14), m), vec3f(0.78, 0.6, 0.3), stripe * 0.75) * shade;
  return Texel(c, m * 0.8 + paper * 0.2, mix(0.78, 0.95, m) - stripe * 0.35);
}
fn plaster(u: f32, v: f32) -> Texel {
  let bump = fbm(77u, u, v, 24, 24, 4);
  let stain = fbm(77u, u, v, 3, 3, 4);
  let lum = 0.74 + bump * 0.1 + (stain - 0.5) * 0.26;
  return Texel(vec3f(lum, lum * 0.95, lum * 0.85), bump, 0.88);
}
fn cloth(u: f32, v: f32, nap: f32, seed: u32) -> Texel {
  let threads = 48.0;
  let warp = 0.5 + 0.5 * sin(u * threads * PI * 2.0);
  let weft = 0.5 + 0.5 * sin(v * threads * PI * 2.0);
  let weave = select(weft, warp, (floor(u * threads) + floor(v * threads)) % 2.0 > 0.5) * (1.0 - nap);
  let fuzz = fbm(seed, u, v, 96, 96, 2);
  let crush = fbm(seed, u, v, 5, 5, 3);
  let lum = 0.78 + weave * 0.14 + fuzz * 0.12 * nap + (crush - 0.5) * 0.22 * nap;
  return Texel(vec3f(lum), weave * 0.7 + fuzz * 0.5 * nap + crush * 0.2, 0.82 + fuzz * 0.15 - crush * 0.1 * nap);
}
fn straw(u: f32, v: f32) -> Texel {
  let a = 0.5 + 0.5 * sin((u + v) * 40.0 * PI * 2.0);
  let b = 0.5 + 0.5 * sin((u - v) * 40.0 * PI * 2.0);
  let plait = max(a, b);
  let tone = fbm(41u, u, v, 12, 12, 3);
  let lum = 0.7 + plait * 0.22 + tone * 0.1;
  return Texel(vec3f(lum, lum * 0.95, lum * 0.8), plait, 0.6 + (1.0 - plait) * 0.25);
}
fn rug(u: f32, v: f32) -> Texel {
  let x = abs(u - 0.5) * 2.0; let y = abs(v - 0.5) * 2.0;
  let edge = max(x, y);
  var c = GREEN;
  let fx = fract(u * 16.0) - 0.5; let fy = fract(v * 12.0) - 0.5;
  if (abs(fx) + abs(fy) < 0.22) { c = GOLD; } else if (abs(fx) + abs(fy) < 0.3) { c = NAVY; }
  let r = length(vec2f((u - 0.5) * 1.33, v - 0.5));
  let ang = atan2(v - 0.5, (u - 0.5) * 1.33);
  let lobe = 0.27 + 0.035 * cos(ang * 8.0);
  if (r < lobe) { c = OX; }
  if (r < lobe && r > lobe - 0.02) { c = GOLD; }
  if (r < 0.17 + 0.02 * cos(ang * 16.0)) { c = CREAM; }
  if (r < 0.12) { c = NAVY; }
  if (r < 0.06 + 0.012 * cos(ang * 6.0)) { c = GOLD; }
  if (edge > 0.74) { c = OX; }
  if (edge > 0.76 && edge < 0.9) {
    let along = select(u, v, x > y);
    let tooth = abs(fract(along * 28.0) - 0.5);
    c = select(select(OX, GOLD, tooth < 0.32), CREAM, tooth < 0.2);
  }
  if (edge > 0.72 && edge <= 0.74) { c = GOLD; }
  if (edge >= 0.9 && edge < 0.92) { c = GOLD; }
  if (edge >= 0.92) { c = NAVY; }
  if (edge > 0.975) { c = CREAM; }
  let knot = (0.5 + 0.5 * sin(u * uniforms.size * 0.9)) * (0.5 + 0.5 * sin(v * uniforms.size * 0.9));
  let wear = fbm(301u, u, v, 6, 6, 4);
  let shade = 0.78 + knot * 0.16 + (wear - 0.5) * 0.3;
  return Texel(c * shade, knot * 0.7 + wear * 0.3, 0.92);
}
fn runner(u: f32, v: f32) -> Texel {
  let W = 1.3; let L = 3.4;
  let x = u * W; let z = v * L;
  let side = min(x, W - x); let end = min(z, L - z); let edge = min(side, end);
  var c = OX;
  let lx = fract(x / 0.09) - 0.5; let lz = fract(z / 0.09) - 0.5;
  if (abs(lx) + abs(lz) < 0.13) { c = CREAM; }
  let k = floor((z - L / 2.0) / 0.62 + 0.5);
  let mz = z - (L / 2.0 + k * 0.62); let mx = x - W / 2.0;
  if (abs(k) <= 2.0) {
    let ax = abs(mx); let az = abs(mz);
    let oct = max(max(ax, az), (ax + az) / 1.35);
    if (oct < 0.24) { c = NAVY; }
    if (oct < 0.225) { c = GOLD; }
    if (oct < 0.205) { c = GREEN; }
    if (oct < 0.15) { c = CREAM; }
    if (oct < 0.13) { c = OX; }
    if (max(ax, az) < 0.075 && min(ax, az) < 0.022) { c = GOLD; }
    if (ax + az < 0.03) { c = CREAM; }
  }
  let BAND0 = 0.06; let BAND1 = 0.2;
  if (edge < BAND1 + 0.014) {
    if (edge >= BAND1) { c = GOLD; }
    else if (edge >= BAND0) {
      let along = select(x, z, side < end); let across = edge - (BAND0 + BAND1) / 2.0;
      let f = fract(along / 0.13) - 0.5;
      let ring = length(vec2f((f * 0.13) / 0.055, across / 0.045));
      c = select(select(NAVY, GOLD, ring < 1.0), OX, ring < 0.55);
    } else if (edge >= BAND0 - 0.014) { c = GOLD; }
    else { c = NAVY; }
  }
  var fringe = false;
  if (end < 0.035) { fringe = true; c = select(vec3f(0.3, 0.27, 0.22), CREAM, fract(x / 0.012) < 0.55); }
  let knot = (0.5 + 0.5 * sin(x * 628.0)) * (0.5 + 0.5 * sin(z * 628.0));
  let wear = fbm(457u, u, v, 3, 8, 4);
  let walked = exp(-((x - W / 2.0) * (x - W / 2.0)) / 0.08) * 0.1;
  let shade = (0.8 + knot * 0.14 + (wear - 0.5) * 0.26) * (1.0 + walked);
  return Texel(c * shade, select(knot * 0.7 + wear * 0.3, 0.3 + knot * 0.3, fringe), 0.93);
}
fn brick(u: f32, v: f32) -> Texel {
  let rowF = floor(v * 14.0); let fy = v * 14.0 - rowF; let row = i32(rowF);
  let along = u * 4.0 + (rowF % 2.0) * 0.5; let colF = floor(along); let fx = along - colF;
  let edge = min(min(fy, 1.0 - fy), (min(fx, 1.0 - fx) * 14.0) / 4.0);
  let bk = clamp((edge - 0.12 * 0.5) / 0.06, 0.0, 1.0);
  let id = uniforms.hashes[row * 4 + i32(colF % 4.0)];
  let grit = fbm(41u, u, v, 32, 32, 3); let soot = fbm(41u, u, v, 3, 3, 3);
  let fired = select(0.8 + id * 0.35, 0.55, id < 0.12);
  let br = vec3f(0.42, 0.2, 0.13) * fired;
  let mortar = 0.5 + grit * 0.12;
  let dirt = 0.78 + soot * 0.3 + grit * 0.12;
  let c = (br * bk + vec3f(mortar * 0.92, mortar * 0.88, mortar * 0.8) * (1.0 - bk)) * dirt;
  return Texel(c, bk * (0.75 + grit * 0.25), 0.8 + grit * 0.15 + (1.0 - bk) * 0.05);
}
// The surface this shader draws (PATTERN, a define), as in the GLSL.
fn surface(uv: vec2f) -> Texel {
#if PATTERN == 0
  return planks(uv.x, uv.y);
#elif PATTERN == 1
  return woodGrain(uv.x, uv.y);
#elif PATTERN == 2
  return damask(uv.x, uv.y);
#elif PATTERN == 3
  return plaster(uv.x, uv.y);
#elif PATTERN == 4
  return cloth(uv.x, uv.y, 1.0, 61u);
#elif PATTERN == 5
  return cloth(uv.x, uv.y, 0.25, 67u);
#elif PATTERN == 6
  return straw(uv.x, uv.y);
#elif PATTERN == 7
  return rug(uv.x, uv.y);
#elif PATTERN == 8
  return runner(uv.x, uv.y);
#elif PATTERN == 9
  return brick(uv.x, uv.y);
#endif
}

@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let t = surface(fragmentInputs.vUV);
  if (uniforms.channel < 0.5) {
    fragmentOutputs.color = vec4f(clamp(t.c, vec3f(0.0), vec3f(1.0)), 1.0);
  } else {
    fragmentOutputs.color = vec4f(t.h, clamp(t.r, 0.0, 1.0), 0.0, 1.0);
  }
}
`;

// ---------------------------------------------------------------------------------------------
// The normal map, from the heights in the roughness map's red: the four neighbouring texels, wrapping
// (the map repeats), at full size (level 0), as bake.ts does from its height array.
const NORMAL_GLSL = /* glsl */ `
precision highp float;
varying vec2 vUV;
uniform sampler2D heights;
uniform float size;
uniform float strength;

float h(vec2 uv) { return texture2DLodEXT(heights, fract(uv), 0.0).r; }

void main(void) {
  float px = 1.0 / size;
  float scale = strength * (size / 256.0);
  float dx = (h(vUV + vec2(px, 0.0)) - h(vUV - vec2(px, 0.0))) * scale;
  float dy = (h(vUV + vec2(0.0, px)) - h(vUV - vec2(0.0, px))) * scale;
  float inv = 1.0 / length(vec3(dx, dy, 1.0));
  gl_FragColor = clamp(vec4(-dx * inv * 0.5 + 0.5, -dy * inv * 0.5 + 0.5, inv * 0.5 + 0.5, 1.0), 0.0, 1.0);
}
`;
const NORMAL_WGSL = /* wgsl */ `
varying vUV: vec2f;
var heightsSampler: sampler;
var heights: texture_2d<f32>;
uniform size: f32;
uniform strength: f32;

fn h(uv: vec2f) -> f32 { return textureSampleLevel(heights, heightsSampler, fract(uv), 0.0).r; }

@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let uv = fragmentInputs.vUV;
  let px = 1.0 / uniforms.size;
  let scale = uniforms.strength * (uniforms.size / 256.0);
  let dx = (h(uv + vec2f(px, 0.0)) - h(uv - vec2f(px, 0.0))) * scale;
  let dy = (h(uv + vec2f(0.0, px)) - h(uv - vec2f(0.0, px))) * scale;
  let inv = 1.0 / length(vec3f(dx, dy, 1.0));
  fragmentOutputs.color = clamp(vec4f(-dx * inv * 0.5 + 0.5, -dy * inv * 0.5 + 0.5, inv * 0.5 + 0.5, 1.0), vec4f(0.0), vec4f(1.0));
}
`;

const SHADER = 'houseSurface', NORMAL = 'houseSurfaceNormal';
/** Puts the surface shaders in Babylon's shader store, in both languages, once. */
function register(): void {
  for (const [name, glsl, wgsl] of [[SHADER, GLSL, WGSL], [NORMAL, NORMAL_GLSL, NORMAL_WGSL]] as const) {
    if (!ShaderStore.ShadersStore[`${name}PixelShader`]) ShaderStore.ShadersStore[`${name}PixelShader`] = glsl;
    if (!ShaderStore.ShadersStoreWGSL[`${name}PixelShader`]) ShaderStore.ShadersStoreWGSL[`${name}PixelShader`] = wgsl;
  }
}

/** The three maps of a PBR surface, as bake.ts's maps() gives them. */
export interface SurfaceMaps {
  map: Texture;
  normalMap: Texture;
  roughnessMap: Texture;
}

/**
 * The three maps of surface `name`, drawn once on the GPU. Repeating, trilinear with mipmaps and
 * 8x anisotropy (bake.ts finish()); the colour map is sRGB, the other two linear.
 */
export function surfaceMaps(scene: Scene, name: SurfaceName): SurfaceMaps {
  register();
  const s = SURFACES[name];
  const language = scene.getEngine().isWebGPU ? ShaderLanguage.WGSL : ShaderLanguage.GLSL;
  // Colour and roughness: half floats both, so they share one pipeline, and the heights keep their
  // precision for the normal map (8 bits would step its slopes).
  const make = (map: string, shader: string, type: number): ProceduralTexture => {
    const t = new ProceduralTexture(`${name}:${map}`, s.size, shader, scene, {
      shaderLanguage: language,
      samplingMode: Texture.TRILINEAR_SAMPLINGMODE,
      generateMipMaps: true,
      type,
      format: Constants.TEXTUREFORMAT_RGBA,
    }, true, false, type);
    t.refreshRate = 0; // drawn once
    t.wrapU = t.wrapV = Texture.WRAP_ADDRESSMODE;
    t.anisotropicFilteringLevel = 8;
    t.setFloat('size', s.size);
    // Drawn here (draw(), below), never by the scene's frames: off the scene's list.
    scene.proceduralTextures.splice(scene.proceduralTextures.indexOf(t), 1);
    return t;
  };
  const surface = (map: string, channel: number): ProceduralTexture => {
    const t = make(map, SHADER, Constants.TEXTURETYPE_HALF_FLOAT);
    t.defines = `#define PATTERN ${s.pattern}\n`;
    t.setFloat('channel', channel);
    t.setFloats('hashes', hashesFor(name));
    return t;
  };
  const map = surface('colour', 0), roughnessMap = surface('rough', 1);
  map.gammaSpace = true;
  roughnessMap.gammaSpace = false;
  const normalMap = make('normal', NORMAL, Constants.TEXTURETYPE_UNSIGNED_BYTE);
  normalMap.gammaSpace = false;
  normalMap.setTexture('heights', roughnessMap);
  normalMap.setFloat('strength', s.strength);
  // Each is drawn once, as soon as its shader is ready, while the house is still being built, rather
  // than by the scene's first frame: its pipeline is a synchronous one, which the browser's GPU process
  // compiles before anything sent after it, so made at the first frame these held up every pipeline
  // of the scene. The normal map after the heights it reads.
  const draw = (t: ProceduralTexture, then?: () => void): void => t.executeWhenReady(() => { t.render(); then?.(); });
  draw(map);
  draw(roughnessMap, () => draw(normalMap));
  return { map, normalMap, roughnessMap };
}
