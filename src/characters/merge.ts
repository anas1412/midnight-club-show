import { Matrix4, Mesh, type Bone, type BufferGeometry, type Object3D } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Pieces smaller than this cast no shadow of their own: a button's shadow is never seen, and drawing it costs the same as a hat's. */
const SMALL = 0.03;

/**
 * Joins the loose rigid pieces on each bone (buttons, whiskers, claws, the
 * parts of a hat) into one mesh for each material. A guest is dressed from
 * dozens of small pieces, and each one costs a draw for the picture and one
 * more for every shadow; joined, a bone's worth costs one.
 */
export function mergeRigid(bones: Bone[]): void {
  const toBone = new Matrix4(), inverse = new Matrix4();
  for (const bone of bones) {
    const found: Mesh[] = [];
    const walk = (o: Object3D): void => {
      for (const child of o.children) {
        if ((child as Bone).isBone) continue;
        if ((child as Mesh).isMesh && !(child as { isSkinnedMesh?: boolean }).isSkinnedMesh && !Array.isArray((child as Mesh).material)) found.push(child as Mesh);
        walk(child);
      }
    };
    walk(bone);
    if (found.length < 2) continue;
    bone.updateWorldMatrix(true, true);
    inverse.copy(bone.matrixWorld).invert();
    const groups = new Map<string, { first: Mesh; parts: BufferGeometry[] }>();
    for (const mesh of found) {
      mesh.geometry.computeBoundingSphere();
      const scale = mesh.matrixWorld.getMaxScaleOnAxis();
      if ((mesh.geometry.boundingSphere?.radius ?? 1) * scale < SMALL) mesh.castShadow = false;
      const key = `${(mesh.material as { uuid: string }).uuid}|${mesh.castShadow}|${mesh.receiveShadow}|${mesh.userData.noAO ?? false}|${mesh.visible}`;
      // Every part is reduced to the same plain form so they can be joined: unindexed, with position, normal and uv.
      let part = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
      for (const name of Object.keys(part.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') part.deleteAttribute(name);
      if (!part.attributes.normal) part.computeVertexNormals();
      if (!part.attributes.uv) {
        const blank = new Float32Array((part.attributes.position.count) * 2);
        part = part.clone();
        part.setAttribute('uv', new (part.attributes.position.constructor as typeof import('three').BufferAttribute)(blank, 2));
      }
      part.applyMatrix4(toBone.multiplyMatrices(inverse, mesh.matrixWorld));
      const g = groups.get(key);
      if (g) g.parts.push(part); else groups.set(key, { first: mesh, parts: [part] });
    }
    for (const mesh of found) mesh.removeFromParent();
    for (const { first, parts } of groups.values()) {
      const joined = new Mesh(parts.length > 1 ? mergeGeometries(parts) : parts[0], first.material);
      joined.castShadow = first.castShadow;
      joined.receiveShadow = first.receiveShadow;
      joined.visible = first.visible;
      Object.assign(joined.userData, first.userData);
      // The layers too: a part kept out of the occlusion stays out once joined (render/layers.ts).
      joined.layers.mask = first.layers.mask;
      bone.add(joined);
    }
  }
}
