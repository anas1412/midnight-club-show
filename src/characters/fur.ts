import { InstancedBufferGeometry, MeshLambertMaterial, SkinnedMesh, type BufferGeometry, type Skeleton } from 'three';

const VERTEX_HEAD = /* glsl */ `
attribute float fur;
uniform float uShells, uStride, uLength;
varying vec3 vBind;
varying float vFur, vShell;
`;
const VERTEX_BODY = /* glsl */ `
vBind = position;
vFur = fur;
// Every layer of the coat is drawn in one go; which layer this is comes from its place in the batch.
float shell = uShells > 0.0 ? (float(gl_InstanceID) * uStride + uStride) / uShells : 0.0;
vShell = shell;
transformed += normalize(objectNormal) * fur * uLength * shell;
transformed.y -= fur * uLength * shell * shell * 0.45;
`;
const FRAGMENT_HEAD = /* glsl */ `
uniform float uDensity, uScales;
varying vec3 vBind;
varying float vFur, vShell;
float furHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
`;
const FRAGMENT_BODY = /* glsl */ `
float furAmount = smoothstep(0.0, 0.12, vFur);
float uShell = vShell;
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

function furMaterial(shells: number, stride: { value: number }, length: number, density: number, scales = 0): MeshLambertMaterial {
  // Fur is drawn many times over, so it uses the cheapest lit shading.
  const m = new MeshLambertMaterial({ vertexColors: true });
  m.alphaToCoverage = shells > 0;
  m.onBeforeCompile = (s) => {
    s.uniforms.uShells = { value: shells };
    s.uniforms.uStride = stride;
    s.uniforms.uLength = { value: length };
    s.uniforms.uDensity = { value: density };
    s.uniforms.uScales = { value: scales };
    s.vertexShader = VERTEX_HEAD + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERTEX_BODY);
    s.fragmentShader = FRAGMENT_HEAD + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n' + FRAGMENT_BODY);
  };
  m.customProgramCacheKey = () => `fur:${shells > 0 ? 'shell' : 'skin'}`;
  return m;
}

/** A guest's coat: the skin, and all the layers of fur over it as one mesh. */
export interface Coat {
  meshes: SkinnedMesh[];
  /** Draws every layer (`false`) or every other one (`true`): from across the room the coat looks the same at half the cost. */
  thin(on: boolean): void;
}

/**
 * The skin and its coat. Fur is drawn as thin layers stacked outward from the
 * skin, each one showing only the strands tall enough to reach it. The layers
 * are copies of one mesh drawn together, so a coat costs one draw, not one for each layer.
 */
export function furMeshes(skin: BufferGeometry, fur: BufferGeometry, skeleton: Skeleton, shells: number, length: number, scales = 0): Coat {
  const none = { value: 1 };
  const base = new SkinnedMesh(skin, furMaterial(0, none, length, 0, scales));
  base.castShadow = true;
  base.receiveShadow = true;
  const meshes = [base];
  const stride = { value: 1 };
  let layers: InstancedBufferGeometry | null = null;
  if (shells > 0) {
    layers = new InstancedBufferGeometry();
    layers.index = fur.index;
    for (const name of Object.keys(fur.attributes)) layers.setAttribute(name, fur.attributes[name]);
    layers.instanceCount = shells;
    const mesh = new SkinnedMesh(layers, furMaterial(shells, stride, length, 190));
    mesh.receiveShadow = true;
    mesh.userData.noAO = true;
    meshes.push(mesh);
  }
  for (const mesh of meshes) { mesh.bind(skeleton); mesh.frustumCulled = false; }
  return {
    meshes,
    thin(on) {
      if (!layers) return;
      stride.value = on ? 2 : 1;
      layers.instanceCount = on ? Math.floor(shells / 2) : shells;
    },
  };
}
