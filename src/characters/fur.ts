import { MeshLambertMaterial, SkinnedMesh, type BufferGeometry, type Skeleton } from 'three';

const VERTEX_HEAD = /* glsl */ `
attribute float fur;
uniform float uShell, uLength;
varying vec3 vBind;
varying float vFur;
`;
const VERTEX_BODY = /* glsl */ `
vBind = position;
vFur = fur;
transformed += normalize(objectNormal) * fur * uLength * uShell;
transformed.y -= fur * uLength * uShell * uShell * 0.45;
`;
const FRAGMENT_HEAD = /* glsl */ `
uniform float uShell, uDensity, uScales;
varying vec3 vBind;
varying float vFur;
float furHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
`;
const FRAGMENT_BODY = /* glsl */ `
float furAmount = smoothstep(0.0, 0.12, vFur);
if (uShell > 0.0) {
  if (vFur < 0.02) discard;
  vec3 q = vBind * uDensity;
  vec3 id = floor(q);
  vec3 f = fract(q) - 0.5;
  float seed = furHash(id);
  float tall = 0.45 + 0.55 * seed;
  f.xz += (vec2(furHash(id + 7.0), furHash(id + 13.0)) - 0.5) * 0.4;
  float radius = 0.62 * (1.0 - uShell / tall);
  float edge = radius - length(f);
  if (edge < 0.0) discard;
  diffuseColor.a = smoothstep(0.0, 0.08, edge);
  diffuseColor.rgb *= mix(0.6, 1.1, uShell) * (0.93 + 0.14 * seed);
} else {
  diffuseColor.rgb *= mix(1.0, 0.42, furAmount);
  if (uScales > 0.0) {
    // Bare hide: a grid of scales, each a slightly different shade, dark in the creases.
    // Each row is shifted half a scale, like roof tiles, and the corners are rounded.
    vec3 q = vBind * uScales;
    float row = mod(floor(q.y), 2.0) * 0.5;
    q.xz += row;
    vec3 f = abs(fract(q) - 0.5);
    float crease = smoothstep(0.3, 0.52, length(max(f - 0.12, 0.0)) + 0.12);
    diffuseColor.rgb *= mix(1.0, 0.7, crease) * (0.9 + 0.2 * furHash(floor(q)));
  }
}
`;

function furMaterial(shell: number, length: number, density: number, scales = 0): MeshLambertMaterial {
  // Fur is drawn many times over, so it uses the cheapest lit shading.
  const m = new MeshLambertMaterial({ vertexColors: true });
  m.alphaToCoverage = shell > 0;
  m.onBeforeCompile = (s) => {
    s.uniforms.uShell = { value: shell };
    s.uniforms.uLength = { value: length };
    s.uniforms.uDensity = { value: density };
    s.uniforms.uScales = { value: scales };
    s.vertexShader = VERTEX_HEAD + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERTEX_BODY);
    s.fragmentShader = FRAGMENT_HEAD + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAGMENT_BODY);
  };
  m.customProgramCacheKey = () => `fur:${shell > 0 ? 'shell' : 'skin'}`;
  return m;
}

/**
 * The skin and its coat. Fur is drawn as thin layers stacked outward from the
 * skin, each one showing only the strands tall enough to reach it.
 */
export function furMeshes(skin: BufferGeometry, fur: BufferGeometry, skeleton: Skeleton, shells: number, length: number, scales = 0): SkinnedMesh[] {
  const out: SkinnedMesh[] = [];
  const base = new SkinnedMesh(skin, furMaterial(0, length, 0, scales));
  base.castShadow = true;
  base.receiveShadow = true;
  out.push(base);
  for (let i = 1; i <= shells; i++) {
    const mesh = new SkinnedMesh(fur, furMaterial(i / shells, length, 190));
    mesh.receiveShadow = true;
    mesh.userData.noAO = true;
    out.push(mesh);
  }
  for (const mesh of out) { mesh.bind(skeleton); mesh.frustumCulled = false; }
  return out;
}
