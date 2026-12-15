// The game's two hand-written three.js ShaderMaterials, as Babylon ShaderMaterials in GLSL (WebGL2)
// and WGSL (WebGPU):
// - the TV's pane (src/world/props/tv.ts): scan lines, dark corners, and the way an old set opens
//   from a line and shuts to a dot; it writes the alpha that lets the player behind the canvas show;
// - the night seen through the cinema's window (src/world/props/outside.ts nightView()): each pixel
//   looks along its own line of sight to a far sky and a street some metres off.
//
// Snapshot rendering (WebGPU, fast mode) replays recorded draws without binding materials again, so
// nothing that changes per frame may live in a material's own uniforms:
// - the camera and the mesh come from Babylon's Scene and Mesh uniform buffers (the scene's is
//   rewritten every frame; the mesh's by SnapshotRenderingHelper.updateMesh when it moves);
// - the TV's power and time are a UniformBuffer of the material's own ("tvTube"), written with
//   UniformBuffer.update(), which the recorded draw reads as it is.
// Under WebGL2 (no snapshot rendering) the camera comes through ordinary uniforms.
import {
  Constants, ShaderLanguage, ShaderMaterial, UniformBuffer, Vector2, Vector3, type BaseTexture, type Scene,
} from '@babylonjs/core';

const wgsl = (scene: Scene): boolean => scene.getEngine().isWebGPU;

// ---------------------------------------------------------------------------------------------
// The TV's pane.
const PANE_GLSL_VERTEX = /* glsl */ `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec2 vUv;
void main(void) { vUv = uv; gl_Position = viewProjection * world * vec4(position, 1.0); }
`;
const PANE_GLSL_FRAGMENT = /* glsl */ `
precision highp float;
layout(std140) uniform tvTube { float power; float time; };
varying vec2 vUv;
void main(void) {
  vec2 c = vUv - 0.5;
  float wide = clamp(power / 0.3, 0.0, 1.0);
  float tall = clamp((power - 0.25) / 0.75, 0.0, 1.0);
  tall = tall * tall * (3.0 - 2.0 * tall);
  vec2 half_ = vec2(0.5 * wide, max(0.006, 0.5 * tall));
  float inside = step(abs(c.x), half_.x) * step(abs(c.y), half_.y) * step(0.001, power);
  float lines = 0.16 * (0.5 + 0.5 * sin(vUv.y * 3.14159 * 2.0 * 110.0));
  float roll = 0.05 * (0.5 + 0.5 * sin(vUv.y * 5.0 - time * 1.3));
  float corner = 0.55 * smoothstep(0.34, 0.74, length(c * vec2(1.0, 1.12)));
  float cover = clamp(lines + roll + corner, 0.0, 1.0);
  float flash = inside * (1.0 - tall) * (1.0 - tall);
  cover = mix(1.0, cover, inside);
  cover = max(cover, flash);
  gl_FragColor = vec4(vec3(1.0, 0.97, 0.9) * flash * 1.5, cover);
}
`;
const PANE_WGSL_VERTEX = /* wgsl */ `
#include<sceneUboDeclaration>
#include<meshUboDeclaration>
attribute position: vec3f;
attribute uv: vec2f;
varying vUv: vec2f;
@vertex
fn main(input: VertexInputs) -> FragmentInputs {
  vertexOutputs.vUv = vertexInputs.uv;
  vertexOutputs.position = scene.viewProjection * mesh.world * vec4f(vertexInputs.position, 1.0);
}
`;
const PANE_WGSL_FRAGMENT = /* wgsl */ `
struct TvTube { power: f32, time: f32, };
var<uniform> tvTube: TvTube;
varying vUv: vec2f;
@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let uv = fragmentInputs.vUv;
  let power = tvTube.power; let time = tvTube.time;
  let c = uv - 0.5;
  let wide = clamp(power / 0.3, 0.0, 1.0);
  var tall = clamp((power - 0.25) / 0.75, 0.0, 1.0);
  tall = tall * tall * (3.0 - 2.0 * tall);
  let half_ = vec2f(0.5 * wide, max(0.006, 0.5 * tall));
  let inside = step(abs(c.x), half_.x) * step(abs(c.y), half_.y) * step(0.001, power);
  let lines = 0.16 * (0.5 + 0.5 * sin(uv.y * 3.14159 * 2.0 * 110.0));
  let roll = 0.05 * (0.5 + 0.5 * sin(uv.y * 5.0 - time * 1.3));
  let corner = 0.55 * smoothstep(0.34, 0.74, length(c * vec2f(1.0, 1.12)));
  var cover = clamp(lines + roll + corner, 0.0, 1.0);
  let flash = inside * (1.0 - tall) * (1.0 - tall);
  cover = mix(1.0, cover, inside);
  cover = max(cover, flash);
  fragmentOutputs.color = vec4f(vec3f(1.0, 0.97, 0.9) * flash * 1.5, cover);
}
`;

export interface TvPaneMaterial {
  material: ShaderMaterial;
  /** How far the set is on (0..1) and the time for its rolling band: written straight to the GPU buffer. */
  set(power: number, time: number): void;
}

export function tvPaneMaterial(scene: Scene): TvPaneMaterial {
  const gpu = wgsl(scene);
  const material = new ShaderMaterial('tvPane', scene, gpu
    ? { vertexSource: PANE_WGSL_VERTEX, fragmentSource: PANE_WGSL_FRAGMENT }
    : { vertexSource: PANE_GLSL_VERTEX, fragmentSource: PANE_GLSL_FRAGMENT }, {
    attributes: ['position', 'uv'],
    uniforms: gpu ? [] : ['world', 'viewProjection'],
    uniformBuffers: gpu ? ['Scene', 'Mesh'] : [],
    shaderLanguage: gpu ? ShaderLanguage.WGSL : ShaderLanguage.GLSL,
  });
  // three's NoBlending: the colour and the alpha are written as they are.
  material.alphaMode = Constants.ALPHA_DISABLE;
  // One GPU buffer, written in place (trackUBOsInFrame off): a recorded draw keeps reading the buffer
  // it was recorded with, so a fresh buffer per write would never be seen under fast snapshot rendering.
  const ubo = new UniformBuffer(scene.getEngine(), undefined, false, 'tvTube', false, false);
  ubo.addUniform('power', 1);
  ubo.addUniform('time', 1);
  ubo.create();
  ubo.updateFloat('power', 0);
  ubo.updateFloat('time', 0);
  ubo.update();
  material.setUniformBuffer('tvTube', ubo);
  return {
    material,
    set(power, time) { ubo.updateFloat('power', power); ubo.updateFloat('time', time); ubo.update(); },
  };
}

// ---------------------------------------------------------------------------------------------
// The night through the window.
const NIGHT_GLSL_VERTEX = /* glsl */ `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec2 vUv;
varying vec3 vWorld;
void main(void) {
  vUv = uv;
  vec4 w = world * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = viewProjection * w;
}
`;
const NIGHT_GLSL_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D sky;
uniform sampler2D street;
uniform vec2 size;
uniform vec3 right;
uniform vec3 inward;
uniform vec3 cameraPosition;
varying vec2 vUv;
varying vec3 vWorld;
// The canvases are sRGB; three decodes them on sampling, Babylon's ShaderMaterial does not.
vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
void main(void) {
  vec3 ray = normalize(vWorld - cameraPosition);
  vec3 local = vec3(dot(ray, right), ray.y, max(0.02, -dot(ray, inward)));
  vec2 pane = (vUv - 0.5) * size;
  vec2 far = pane + local.xy / local.z * 260.0;
  vec3 colour = toLinear(texture2D(sky, clamp(far / vec2(420.0, 210.0) + vec2(0.5, 0.36), 0.0, 1.0)).rgb) * 1.25;
  vec2 near = (pane + local.xy / local.z * 22.0) / vec2(44.0, 22.0) + vec2(0.5, 0.12);
  vec4 s = texture2D(street, clamp(near, 0.0, 1.0));
  float inside = step(0.0, near.x) * step(near.x, 1.0) * step(near.y, 1.0);
  colour = mix(colour, toLinear(s.rgb) * 1.2, s.a * inside);
  colour = mix(colour, vec3(0.004, 0.006, 0.012), step(near.y, 0.0));
  gl_FragColor = vec4(colour, 1.0);
}
`;
const NIGHT_WGSL_VERTEX = /* wgsl */ `
#include<sceneUboDeclaration>
#include<meshUboDeclaration>
attribute position: vec3f;
attribute uv: vec2f;
varying vUv: vec2f;
varying vWorld: vec3f;
@vertex
fn main(input: VertexInputs) -> FragmentInputs {
  vertexOutputs.vUv = vertexInputs.uv;
  let w = mesh.world * vec4f(vertexInputs.position, 1.0);
  vertexOutputs.vWorld = w.xyz;
  vertexOutputs.position = scene.viewProjection * w;
}
`;
const NIGHT_WGSL_FRAGMENT = /* wgsl */ `
#include<sceneUboDeclaration>
var skySampler: sampler;
var sky: texture_2d<f32>;
var streetSampler: sampler;
var street: texture_2d<f32>;
uniform size: vec2f;
uniform right: vec3f;
uniform inward: vec3f;
varying vUv: vec2f;
varying vWorld: vec3f;
fn toLinear(c: vec3f) -> vec3f { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3f(2.4)), step(vec3f(0.04045), c)); }
@fragment
fn main(input: FragmentInputs) -> FragmentOutputs {
  let ray = normalize(fragmentInputs.vWorld - scene.vEyePosition.xyz);
  let local = vec3f(dot(ray, uniforms.right), ray.y, max(0.02, -dot(ray, uniforms.inward)));
  let pane = (fragmentInputs.vUv - 0.5) * uniforms.size;
  let far = pane + local.xy / local.z * 260.0;
  var colour = toLinear(textureSample(sky, skySampler, clamp(far / vec2f(420.0, 210.0) + vec2f(0.5, 0.36), vec2f(0.0), vec2f(1.0))).rgb) * 1.25;
  let near = (pane + local.xy / local.z * 22.0) / vec2f(44.0, 22.0) + vec2f(0.5, 0.12);
  let s = textureSample(street, streetSampler, clamp(near, vec2f(0.0), vec2f(1.0)));
  let inside = step(0.0, near.x) * step(near.x, 1.0) * step(near.y, 1.0);
  colour = mix(colour, toLinear(s.rgb) * 1.2, s.a * inside);
  colour = mix(colour, vec3f(0.004, 0.006, 0.012), step(near.y, 0.0));
  fragmentOutputs.color = vec4f(colour, 1.0);
}
`;

/**
 * The night seen through a pane `width` x `height` that faces into the room along `yaw` (the way
 * the window will face once placed).
 */
export function nightViewMaterial(scene: Scene, sky: BaseTexture, street: BaseTexture, width: number, height: number, yaw: number): ShaderMaterial {
  const gpu = wgsl(scene);
  const material = new ShaderMaterial('nightView', scene, gpu
    ? { vertexSource: NIGHT_WGSL_VERTEX, fragmentSource: NIGHT_WGSL_FRAGMENT }
    : { vertexSource: NIGHT_GLSL_VERTEX, fragmentSource: NIGHT_GLSL_FRAGMENT }, {
    attributes: ['position', 'uv'],
    uniforms: gpu ? ['size', 'right', 'inward'] : ['world', 'viewProjection', 'cameraPosition', 'size', 'right', 'inward'],
    uniformBuffers: gpu ? ['Scene', 'Mesh'] : [],
    samplers: ['sky', 'street'],
    shaderLanguage: gpu ? ShaderLanguage.WGSL : ShaderLanguage.GLSL,
  });
  material.setTexture('sky', sky);
  material.setTexture('street', street);
  material.setVector2('size', new Vector2(width, height));
  material.setVector3('right', new Vector3(Math.cos(yaw), 0, -Math.sin(yaw)));
  material.setVector3('inward', new Vector3(Math.sin(yaw), 0, Math.cos(yaw)));
  return material;
}
