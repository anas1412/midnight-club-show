import { BufferGeometry, Mesh, type Material, type Object3D } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const EMPTY = new BufferGeometry();

/**
 * Collapses every still mesh under `root` into one mesh per material, which
 * cuts hundreds of draw calls to a few dozen. Anything that moves must be
 * flagged `userData.dynamic` (it and its children are left alone).
 */
export function mergeStatic(root: Object3D): void {
  root.updateMatrixWorld(true);
  const toRoot = root.matrixWorld.clone().invert();
  const buckets = new Map<string, { material: Material; cast: boolean; receive: boolean; parts: BufferGeometry[] }>();
  const done: Mesh[] = [];

  const visit = (o: Object3D): void => {
    if (o.userData.dynamic || o.userData.noAO) return;
    const m = o as Mesh;
    if (m.isMesh && !Array.isArray(m.material) && !('isSkinnedMesh' in m)) {
      const src = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      for (const name of Object.keys(src.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') src.deleteAttribute(name);
      if (src.getAttribute('normal') && src.getAttribute('uv')) {
        src.applyMatrix4(m.matrixWorld.clone().premultiply(toRoot));
        const key = `${m.material.uuid}:${m.castShadow}:${m.receiveShadow}`;
        if (!buckets.has(key)) buckets.set(key, { material: m.material, cast: m.castShadow, receive: m.receiveShadow, parts: [] });
        buckets.get(key)!.parts.push(src);
        done.push(m);
      }
    }
    for (const child of o.children) visit(child);
  };
  visit(root);

  // Children first, so a parent whose children were all merged can go too.
  for (const m of done.reverse()) {
    if (m.children.length === 0) m.removeFromParent();
    else { m.geometry = EMPTY; m.frustumCulled = false; }
  }
  for (const b of buckets.values()) {
    const merged = new Mesh(mergeGeometries(b.parts), b.material);
    merged.castShadow = b.cast;
    merged.receiveShadow = b.receive;
    root.add(merged);
    for (const p of b.parts) p.dispose();
  }
}

