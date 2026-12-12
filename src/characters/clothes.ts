import { Color, MeshPhysicalMaterial, SkinnedMesh, type BufferGeometry, type Skeleton } from 'three';
import type { GarmentSpec } from './spec';

/** Tailored cloth: a soft sheen, a fine weave, and optional pinstripes that follow each limb. */
function clothMaterial(spec: GarmentSpec): MeshPhysicalMaterial {
  const color = new Color(spec.color);
  const m = new MeshPhysicalMaterial({ color, roughness: 0.92, sheen: 0.7, sheenRoughness: 0.6, sheenColor: color.clone().lerp(new Color(0xffffff), 0.35) });
  const stripe = new Color(spec.stripe ?? spec.color);
  m.onBeforeCompile = (s) => {
    s.uniforms.uStripe = { value: stripe };
    s.uniforms.uStripes = { value: spec.stripe === undefined ? 0 : 1 };
    s.vertexShader = 'attribute vec3 limb;\nvarying vec3 vBind, vLimb, vBindNormal;\n' +
      s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = position; vLimb = limb; vBindNormal = normal;');
    s.fragmentShader = 'uniform vec3 uStripe;\nuniform float uStripes;\nvarying vec3 vBind, vLimb, vBindNormal;\n' +
      s.fragmentShader.replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
      {
        vec3 ax = normalize(vLimb);
        vec3 u = normalize(cross(ax, vec3(0.0, 0.0, 1.0)));
        vec3 w = cross(ax, u);
        vec3 n = normalize(vBindNormal);
        float su = dot(vBind, u), sw = dot(vBind, w);
        float pick = smoothstep(0.35, 0.65, abs(dot(n, w)));
        float coord = mix(sw, su, pick) / 0.026;
        float line = 1.0 - smoothstep(0.0, 0.09, abs(fract(coord) - 0.5));
        diffuseColor.rgb = mix(diffuseColor.rgb, uStripe, line * 0.75 * uStripes);
        float weave = sin(vBind.x * 1400.0) * sin(vBind.y * 1400.0) * sin(vBind.z * 1400.0);
        diffuseColor.rgb *= 0.96 + 0.06 * weave;
      }`);
  };
  m.customProgramCacheKey = () => 'cloth';
  return m;
}

export function garmentMesh(geometry: BufferGeometry, spec: GarmentSpec, skeleton: Skeleton): SkinnedMesh {
  const mesh = new SkinnedMesh(geometry, clothMaterial(spec));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.bind(skeleton);
  return mesh;
}
