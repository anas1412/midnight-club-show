import { BackSide, Color, DoubleSide, FrontSide, MeshPhysicalMaterial, MeshStandardMaterial, SkinnedMesh, Vector3, type BufferGeometry, type Skeleton } from 'three';
import type { Rig } from './rig';
import type { GarmentSpec } from './spec';

/** Where cloth bunches: a joint, and the direction of the limb through it. */
export interface Bend { at: Vector3; axis: Vector3; bone: string }

/** The elbows, knees, armpits and ankles of a guest, where sleeves and trouser legs crease. */
export function bends(rig: Rig): Bend[] {
  const out: Bend[] = [];
  for (const s of ['L', 'R']) {
    const arm = rig.rest(`arm${s}`), fore = rig.rest(`fore${s}`), hand = rig.rest(`hand${s}`);
    const thigh = rig.rest(`thigh${s}`), shin = rig.rest(`shin${s}`), foot = rig.rest(`foot${s}`);
    const along = hand.clone().sub(arm).normalize(), down = foot.clone().sub(thigh).normalize();
    // Armpit, elbow, knee, and the break of the trouser over the foot.
    out.push(
      { at: arm.clone().lerp(fore, 0.18), axis: along, bone: `arm${s}` }, { at: fore.clone(), axis: along, bone: `fore${s}` },
      { at: shin.clone(), axis: down, bone: `shin${s}` }, { at: foot.clone().lerp(shin, 0.25), axis: down, bone: `foot${s}` },
    );
  }
  return out;
}

/**
 * The relief of tailored cloth, in metres: creases that gather round each bend,
 * the long soft folds of cloth that hangs, the groove of a seam and the ridge of a hem.
 */
const RELIEF = /* glsl */ `
uniform vec3 uBendAt[BENDS];
uniform vec3 uBendAxis[BENDS];
uniform float uFlex[BENDS];
// Worked out once for each pixel and used for both the shading and the relief.
float clothFold;
float folds(vec3 p) {
  float h = 0.0;
  for (int i = 0; i < BENDS; i++) {
    vec3 v = p - uBendAt[i], a = uBendAxis[i];
    float s = dot(v, a);
    vec3 side = v - a * s;
    float r = length(side);
    // Most of a garment is nowhere near a given joint: there the crease below is under a ten-thousandth of its depth.
    // Leaving early skips its angle and waves, which are most of the cost of cloth.
    if (abs(s) > 0.1 || r > 0.15) continue;
    // Folds run round the limb, wander as they go, and die away from the joint.
    float turn = atan(dot(side, cross(a, vec3(0.0, 0.0, 1.0))), side.z);
    float near = exp(-s * s / 0.0011) * (1.0 - smoothstep(0.07, 0.15, r));
    // Deepest on the inside of the bend, where the cloth is squeezed; almost nothing on the outside.
    float inner = 0.35 + 0.65 * (0.5 + 0.5 * sin(turn + float(i) * 2.4));
    // A straight limb leaves the cloth almost smooth; the creases deepen as the joint bends.
    h += (0.25 + 1.15 * uFlex[i]) * near * inner * sin(s * 190.0 + 2.6 * sin(turn * 2.0 + float(i) * 1.7));
  }
  // Cloth that hangs falls in long shallow folds.
  h += 0.35 * sin(p.x * 70.0 + 3.0 * sin(p.y * 9.0) + p.z * 40.0) * sin(p.y * 13.0 + p.z * 21.0);
  return h * 0.0022;
}
float relief() {
  float seam = 1.0 - smoothstep(0.0, 0.004, abs(vSew.x));
  float hem = (1.0 - smoothstep(0.014, 0.02, vSew.y)) * 0.0012 - (1.0 - smoothstep(0.0, 0.003, abs(vSew.y - 0.016))) * 0.001;
  return clothFold - seam * 0.0016 + hem;
}
`;

/** Tailored cloth: a soft sheen, a fine weave, and optional pinstripes that follow each limb. */
function clothMaterial(spec: GarmentSpec, creases: Bend[], flex: { value: number[] }): MeshPhysicalMaterial {
  const color = new Color(spec.color);
  // Only the outside is drawn here; the inside is the lining, below. The shadow still comes from both faces.
  const m = new MeshPhysicalMaterial({ side: FrontSide, shadowSide: DoubleSide, color, roughness: 0.92, sheen: 0.7, sheenRoughness: 0.6, sheenColor: color.clone().lerp(new Color(0xffffff), 0.35) });
  const stripe = new Color(spec.stripe ?? spec.color);
  m.onBeforeCompile = (s) => {
    s.uniforms.uStripe = { value: stripe };
    s.uniforms.uStripes = { value: spec.stripe === undefined ? 0 : 1 };
    s.uniforms.uBendAt = { value: creases.map((c) => c.at) };
    s.uniforms.uBendAxis = { value: creases.map((c) => c.axis) };
    s.uniforms.uFlex = flex;
    s.vertexShader = 'attribute vec3 limb;\nattribute vec2 sew;\nvarying vec3 vBind, vLimb, vBindNormal;\nvarying vec2 vSew;\n' +
      s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = position; vLimb = limb; vBindNormal = normal; vSew = sew;');
    s.fragmentShader = `uniform vec3 uStripe;\nuniform float uStripes;\nvarying vec3 vBind, vLimb, vBindNormal;\nvarying vec2 vSew;\n${RELIEF.replaceAll('BENDS', String(creases.length))}` +
      s.fragmentShader.replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
      {
        // Bump the surface by the cloth's relief, measured where the garment was cut, not where it is posed.
        float h = relief();
        vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
        vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
        float det = dot(sx, r1) * faceDirection;
        vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
        normal = normalize(abs(det) * normal - grad);
      }`).replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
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
        // Seams and the stitched line of a hem sit a shade darker, as a shadow in the fold.
        float seam = 1.0 - smoothstep(0.0015, 0.004, abs(vSew.x));
        float hem = 1.0 - smoothstep(0.0015, 0.0035, abs(vSew.y - 0.016));
        diffuseColor.rgb *= 1.0 - 0.3 * max(seam, hem);
        // Creases catch less light in their valleys.
        clothFold = folds(vBind);
        diffuseColor.rgb *= 0.9 + 0.1 * smoothstep(-0.002, 0.002, clothFold);
      }`);
  };
  m.customProgramCacheKey = () => 'cloth';
  return m;
}

/**
 * The inside of a garment: a plain, darker cloth. It shows only where a hem hangs free or a cuff opens,
 * so it is cheap to shade, and it is drawn after everything else: by then the outside of the cloth
 * hides nearly all of it, and the hidden part is skipped before it is shaded.
 */
function liningMaterial(spec: GarmentSpec): MeshStandardMaterial {
  return new MeshStandardMaterial({ side: BackSide, color: new Color(spec.color).multiplyScalar(0.55), roughness: 0.95 });
}

/** A garment, as its outside and its lining, both moving with `skeleton`. */
export function garmentMeshes(geometry: BufferGeometry, spec: GarmentSpec, skeleton: Skeleton, creases: Bend[], flex: { value: number[] }): SkinnedMesh[] {
  const outside = new SkinnedMesh(geometry, clothMaterial(spec, creases, flex));
  outside.castShadow = true;
  const lining = new SkinnedMesh(geometry, liningMaterial(spec));
  lining.castShadow = false;
  lining.renderOrder = 1;
  for (const mesh of [outside, lining]) {
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.bind(skeleton);
  }
  return [outside, lining];
}
