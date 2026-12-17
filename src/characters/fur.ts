import { InstancedBufferGeometry, MeshStandardNodeMaterial, SkinnedMesh, type BufferGeometry, type Node, type Skeleton, type UniformNode } from 'three/webgpu';
import { abs, attribute, Discard, dot, float, floor, Fn, fract, If, instanceIndex, length, max, mix, mod, normalLocal, positionGeometry, positionLocal, smoothstep, uniform, varying, vec2, vec3, vec4 } from 'three/tsl';
import { skipOcclusion } from '../render/layers';

/** A hash of a 3D cell, 0..1. */
const furHash = (cell: Node<'vec3'>): Node<'float'> => {
  const p = fract(cell.mul(vec3(0.1031, 0.103, 0.0973)));
  const q = p.add(dot(p, p.yxz.add(33.33)));
  return fract(q.x.add(q.y).mul(q.z));
};

/**
 * The coat's shading, as a node material. `shells` is how many fur layers the mesh draws (0: the
 * skin itself), `stride` 1 or 2 (every layer, or every other one), `furLength` the fur's length,
 * `density` strands a metre, `scales` scales a metre on bare hide (0: none).
 */
function furMaterial(shells: number, stride: UniformNode<'float'>, furLength: number, density: number, scales = 0): MeshStandardNodeMaterial {
  // Fully rough and not metal: a matt coat, lit by the same light as everything else in the house,
  // the room's soft environment light included (three's WebGPU Lambert material leaves that out,
  // and the coat came out black).
  const m = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
  m.alphaToCoverage = shells > 0;
  const fur = attribute<'float'>('fur', 'float');
  // Where the strand grows, measured on the body as it was built, not as it is posed.
  const bind = positionGeometry;
  if (shells > 0) {
    // Every layer of the coat is drawn in one go; which layer this is comes from its place in the batch.
    const shell = float(instanceIndex).mul(stride).add(stride).div(shells);
    const reach = fur.mul(furLength).mul(shell);
    m.positionNode = positionLocal.add(normalLocal.normalize().mul(reach)).sub(vec3(0, reach.mul(shell).mul(0.45), 0));
    const layer = varying(shell);
    // The vertex colour is multiplied in after this (vertexColors): here the strands' shape and shade.
    m.colorNode = Fn(() => {
      If(fur.lessThan(0.02), () => { Discard(); });
      const q = bind.mul(density);
      const id = floor(q);
      const seed = furHash(id);
      const tall = seed.mul(0.55).add(0.45);
      const lean = vec2(furHash(id.add(7)), furHash(id.add(13))).sub(0.5).mul(0.4);
      const f = fract(q).sub(0.5).add(vec3(lean.x, 0, lean.y));
      const radius = float(0.62).mul(float(1).sub(layer.div(tall)));
      const edge = radius.sub(length(f));
      If(edge.lessThan(0), () => { Discard(); });
      return vec4(vec3(mix(0.6, 1.1, layer).mul(seed.mul(0.14).add(0.93))), smoothstep(0, 0.08, edge));
    })();
  } else {
    let shade: Node<'float'> = mix(1, 0.42, smoothstep(0, 0.12, fur));
    if (scales > 0) {
      // Bare hide: a grid of scales, each a slightly different shade, dark in the creases.
      // Each row is shifted half a scale, like roof tiles, and the corners are rounded.
      const cut = bind.mul(scales);
      const row = mod(floor(cut.y), 2).mul(0.5);
      const q = cut.add(vec3(row, 0, row));
      const f = abs(fract(q).sub(0.5));
      const crease = smoothstep(0.3, 0.52, length(max(f.sub(0.12), 0)).add(0.12));
      shade = shade.mul(mix(1, 0.7, crease)).mul(furHash(floor(q)).mul(0.2).add(0.9));
    }
    m.colorNode = vec4(vec3(shade), 1);
  }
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
  const none = uniform(1);
  const base = new SkinnedMesh(skin, furMaterial(0, none, length, 0, scales));
  base.castShadow = true;
  base.receiveShadow = true;
  const meshes = [base];
  const stride = uniform(1);
  let layers: InstancedBufferGeometry | null = null;
  if (shells > 0) {
    layers = new InstancedBufferGeometry();
    layers.index = fur.index;
    for (const name of Object.keys(fur.attributes)) layers.setAttribute(name, fur.attributes[name]);
    layers.instanceCount = shells;
    const mesh = new SkinnedMesh(layers, furMaterial(shells, stride, length, 190));
    mesh.receiveShadow = true;
    skipOcclusion(mesh);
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
