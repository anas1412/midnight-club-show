import { BackSide, Color, DoubleSide, FrontSide, MeshPhysicalNodeMaterial, MeshStandardNodeMaterial, SkinnedMesh, Vector3, type BufferGeometry, type Node, type Skeleton } from 'three/webgpu';
import { abs, atan, attribute, color, Continue, cross, dFdx, dFdy, dot, exp, faceDirection, float, Fn, fract, If, length, Loop, materialColor, max, mix, normalGeometry, normalize, normalView, positionGeometry, positionView, sign, sin, smoothstep, uniformArray, vec3 } from 'three/tsl';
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
 * The relief of tailored cloth, in metres: creases that gather round each bend, and the long soft
 * folds of cloth that hangs. Measured where the garment was cut (`p`, the unposed position), so the
 * creases stay put on the cloth as the guest moves.
 */
function folds(p: Node<'vec3'>, creases: Bend[], flex: { value: number[] }): Node<'float'> {
  const bendAt = uniformArray<'vec3'>(creases.map((c) => c.at), 'vec3');
  const bendAxis = uniformArray<'vec3'>(creases.map((c) => c.axis), 'vec3');
  // The same array the guest writes each frame (Character): read again on every draw.
  const flexed = uniformArray<'float'>(flex.value, 'float');
  return Fn(() => {
    const h = float(0).toVar();
    Loop(creases.length, ({ i }) => {
      const v = p.sub(bendAt.element(i)).toVar();
      const a = bendAxis.element(i).toVar();
      const s = dot(v, a).toVar();
      const side = v.sub(a.mul(s)).toVar();
      const r = length(side).toVar();
      // Most of a garment is nowhere near a given joint: there the crease below is under a ten-thousandth of its depth.
      // Leaving early skips its angle and waves, which are most of the cost of cloth.
      If(abs(s).greaterThan(0.1).or(r.greaterThan(0.15)), () => { Continue(); });
      const n = float(i);
      // Folds run round the limb, wander as they go, and die away from the joint.
      const turn = atan(dot(side, cross(a, vec3(0, 0, 1))), side.z);
      const near = exp(s.mul(s).negate().div(0.0011)).mul(float(1).sub(smoothstep(0.07, 0.15, r)));
      // Deepest on the inside of the bend, where the cloth is squeezed; almost nothing on the outside.
      const inner = sin(turn.add(n.mul(2.4))).mul(0.5).add(0.5).mul(0.65).add(0.35);
      // A straight limb leaves the cloth almost smooth; the creases deepen as the joint bends.
      const depth = flexed.element(i).mul(1.15).add(0.25);
      h.addAssign(depth.mul(near).mul(inner).mul(sin(s.mul(190).add(sin(turn.mul(2).add(n.mul(1.7))).mul(2.6)))));
    });
    // Cloth that hangs falls in long shallow folds.
    h.addAssign(sin(p.x.mul(70).add(sin(p.y.mul(9)).mul(3)).add(p.z.mul(40))).mul(sin(p.y.mul(13).add(p.z.mul(21)))).mul(0.35));
    return h.mul(0.0022);
  }).once()().toVar('clothFold');
}

/** Tailored cloth: a soft sheen, a fine weave, and optional pinstripes that follow each limb. */
function clothMaterial(spec: GarmentSpec, creases: Bend[], flex: { value: number[] }): MeshPhysicalNodeMaterial {
  const tint = new Color(spec.color);
  // Only the outside is drawn here; the inside is the lining, below. The shadow still comes from both faces.
  const m = new MeshPhysicalNodeMaterial({ side: FrontSide, shadowSide: DoubleSide, color: tint, roughness: 0.92, sheen: 0.7, sheenRoughness: 0.6, sheenColor: tint.clone().lerp(new Color(0xffffff), 0.35) });
  // Where the cloth was cut: its unposed position and normal, the limb it wraps, and its seams and hems.
  const bind = positionGeometry, bindNormal = normalGeometry;
  const limb = attribute<'vec3'>('limb', 'vec3'), sew = attribute<'vec2'>('sew', 'vec2');
  const fold = folds(bind, creases, flex);

  // The colour: pinstripes round the limb, the weave, seams and hems a shade darker, creases dimmer.
  const ax = normalize(limb);
  const u = normalize(cross(ax, vec3(0, 0, 1)));
  const w = cross(ax, u);
  const pick = smoothstep(0.35, 0.65, abs(dot(normalize(bindNormal), w)));
  const coord = mix(dot(bind, w), dot(bind, u), pick).div(0.026);
  const line = float(1).sub(smoothstep(0, 0.09, abs(fract(coord).sub(0.5))));
  const striped = spec.stripe === undefined ? materialColor : mix(materialColor, color(new Color(spec.stripe)), line.mul(0.75));
  const weave = sin(bind.x.mul(1400)).mul(sin(bind.y.mul(1400))).mul(sin(bind.z.mul(1400)));
  const seamLine = float(1).sub(smoothstep(0.0015, 0.004, abs(sew.x)));
  const hemLine = float(1).sub(smoothstep(0.0015, 0.0035, abs(sew.y.sub(0.016))));
  m.colorNode = striped
    .mul(weave.mul(0.06).add(0.96))
    .mul(float(1).sub(max(seamLine, hemLine).mul(0.3)))
    .mul(smoothstep(-0.002, 0.002, fold).mul(0.1).add(0.9));

  // The surface, bumped by the relief: the folds, the groove of a seam and the ridge of a hem.
  m.normalNode = Fn(() => {
    const seam = float(1).sub(smoothstep(0, 0.004, abs(sew.x)));
    const hem = float(1).sub(smoothstep(0.014, 0.02, sew.y)).mul(0.0012).sub(float(1).sub(smoothstep(0, 0.003, abs(sew.y.sub(0.016)))).mul(0.001));
    const h = fold.sub(seam.mul(0.0016)).add(hem);
    const sx = dFdx(positionView), sy = dFdy(positionView);
    const n = normalView;
    const r1 = cross(sy, n), r2 = cross(n, sx);
    const det = dot(sx, r1).mul(faceDirection);
    const grad = sign(det).mul(dFdx(h).mul(r1).add(dFdy(h).mul(r2)));
    return normalize(abs(det).mul(n).sub(grad));
  })();
  return m;
}

/**
 * The inside of a garment: a plain, darker cloth. It shows only where a hem hangs free or a cuff opens,
 * so it is cheap to shade, and it is drawn after everything else: by then the outside of the cloth
 * hides nearly all of it, and the hidden part is skipped before it is shaded.
 */
function liningMaterial(spec: GarmentSpec): MeshStandardNodeMaterial {
  return new MeshStandardNodeMaterial({ side: BackSide, color: new Color(spec.color).multiplyScalar(0.55), roughness: 0.95 });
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
