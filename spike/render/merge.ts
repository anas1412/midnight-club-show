// src/render/merge.ts with Babylon's Mesh.MergeMeshes: every still mesh under a root becomes one
// mesh per material (and per shadow casting / receiving), which cuts hundreds of draws to a few
// dozen. A node marked dynamic is left alone with everything under it.
import { Matrix, Mesh, TransformNode, type Node } from '@babylonjs/core';
import { data, type PartData } from './geometry';

/** Every node under `root`, parents before children. */
function descendants(root: Node): Node[] {
  const out: Node[] = [];
  const walk = (n: Node): void => { for (const c of n.getChildren()) { out.push(c); walk(c); } };
  walk(root);
  return out;
}

/**
 * Merges the still meshes under `root` into one mesh per (material, casts, receives), children of
 * `root` in its own space, as src's mergeStatic(). Returns the merged meshes. The sources are
 * disposed, and so are the groups the merge left empty.
 */
export function mergeStatic(root: TransformNode): Mesh[] {
  root.computeWorldMatrix(true);
  for (const n of descendants(root)) if (n instanceof TransformNode) n.computeWorldMatrix(true);
  const buckets = new Map<string, { meshes: Mesh[]; cast: boolean; receive: boolean }>();
  const visit = (n: Node): void => {
    for (const c of n.getChildren()) {
      if (!(c instanceof TransformNode)) continue;
      const d = (c.metadata ?? {}) as PartData;
      if (d.dynamic || d.merged) continue;
      if (c instanceof Mesh && c.material && c.getTotalVertices() > 0) {
        const cast = d.cast ?? true, receive = d.receive ?? true;
        const k = `${c.material.uniqueId}:${cast}:${receive}`;
        let b = buckets.get(k);
        if (!b) { b = { meshes: [], cast, receive }; buckets.set(k, b); }
        b.meshes.push(c);
      }
      visit(c);
    }
  };
  visit(root);

  const toRoot = Matrix.Invert(root.getWorldMatrix());
  const merged: Mesh[] = [];
  const sources: Mesh[] = [];
  for (const b of buckets.values()) {
    // Not disposed here: a source may still be the parent of a source in another bucket.
    const m = Mesh.MergeMeshes(b.meshes, false, true);
    if (!m) throw new Error(`mergeStatic: could not merge ${b.meshes.length} meshes under ${root.name}`);
    // MergeMeshes bakes each source's world matrix: bring the vertices back into the root's space.
    m.bakeTransformIntoVertices(toRoot);
    m.parent = root;
    m.name = `${root.name}:${b.meshes[0].material!.name}`;
    m.metadata = { cast: b.cast, receive: b.receive, merged: true } satisfies PartData;
    m.receiveShadows = b.receive;
    m.isPickable = false;
    merged.push(m);
    sources.push(...b.meshes);
  }
  for (const s of sources) s.dispose(true);
  // Groups left with nothing under them go too, deepest first.
  for (const n of descendants(root).reverse()) {
    if (n instanceof Mesh || !(n instanceof TransformNode) || n.isDisposed()) continue;
    if (data(n).dynamic) continue;
    if (n.getChildren().length === 0) n.dispose();
  }
  return merged;
}
