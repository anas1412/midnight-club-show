// Rigid pieces on a socket: buttons, noses, whiskers, hats. Each piece is built with MeshBuilder in
// the guest's own rest-pose space (under a staging node at the origin), then the pieces that share
// a material are joined with Mesh.MergeMeshes, which bakes each piece's world matrix into its
// vertices, and the joined mesh is parented to the socket's TransformNode, offset by the socket's
// rest position. Joined, a socket's worth of pieces costs one draw and one shadow draw for each
// material (src/characters/merge.ts mergeRigid() does the same for three.js).
import { Mesh, Quaternion, TransformNode, VertexBuffer, type Material, type Scene } from '@babylonjs/core';
import { eulerXYZ } from './animator';
import type { Rig } from './rig';

/** Pieces smaller than this cast no shadow of their own: a button's shadow is never seen, and drawing it costs the same as a hat's. */
const SMALL = 0.03;

/** Where a piece goes in its parent, as the game's render/geometry.ts add() places it: Euler XYZ rotation; `cast` defaults to true. */
export interface Place { x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number; cast?: boolean }

/** Gives `mesh` its material and place under `parent`; remembers whether it may cast a shadow. */
export function place<T extends Mesh>(mesh: T, parent: TransformNode, material: Material, p: Place = {}): T {
  mesh.material = material;
  mesh.parent = parent;
  mesh.position.set(p.x ?? 0, p.y ?? 0, p.z ?? 0);
  mesh.rotationQuaternion = eulerXYZ(p.rx ?? 0, p.ry ?? 0, p.rz ?? 0, new Quaternion());
  mesh.metadata = { cast: p.cast ?? true };
  return mesh;
}

/** A node in the guest's rest-pose space for building pieces in: at the origin, not under the guest. */
export function staging(name: string, scene: Scene): TransformNode {
  return new TransformNode(`${name}:staging`, scene);
}

/**
 * Rewrites a mesh's UVs by projecting along each vertex's dominant normal axis, `metresPerTile` to
 * a tile (the game's render/geometry.ts worldUV()), so every prop shares one texel density.
 */
export function worldUV(mesh: Mesh, metresPerTile = 1): Mesh {
  const pos = mesh.getVerticesData(VertexBuffer.PositionKind)!, nor = mesh.getVerticesData(VertexBuffer.NormalKind)!;
  const n = pos.length / 3, uv = new Float32Array(n * 2), s = 1 / metresPerTile;
  for (let i = 0; i < n; i++) {
    const ax = Math.abs(nor[i * 3]), ay = Math.abs(nor[i * 3 + 1]), az = Math.abs(nor[i * 3 + 2]);
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    if (ay >= ax && ay >= az) { uv[i * 2] = x * s; uv[i * 2 + 1] = z * s; }
    else if (ax >= az) { uv[i * 2] = z * s; uv[i * 2 + 1] = y * s; }
    else { uv[i * 2] = x * s; uv[i * 2 + 1] = y * s; }
  }
  mesh.setVerticesData(VertexBuffer.UVKind, uv);
  return mesh;
}

export interface Mounted { meshes: Mesh[]; casters: Mesh[] }

/**
 * Joins the pieces built under `stage` by material (and by whether they cast a shadow), hangs the
 * joined meshes on bone `socket`, and disposes the stage. The guest's rest pose has no rotation in
 * any bone, so the socket's rest transform is a translation to its rest position.
 */
export function mount(name: string, stage: TransformNode, socket: string, rig: Rig): Mounted {
  const pieces = stage.getChildMeshes(false).filter((m): m is Mesh => m instanceof Mesh && m.getTotalVertices() > 0);
  const groups = new Map<string, Mesh[]>();
  for (const m of pieces) {
    m.refreshBoundingInfo();
    m.computeWorldMatrix(true);
    const cast = (m.metadata?.cast ?? true) && m.getBoundingInfo().boundingSphere.radiusWorld >= SMALL;
    const key = `${m.material?.uniqueId ?? -1}|${cast}`;
    m.metadata = { cast };
    const list = groups.get(key);
    if (list) list.push(m); else groups.set(key, [m]);
  }
  const out: Mounted = { meshes: [], casters: [] };
  const at = rig.rest(socket), node = rig.node(socket);
  for (const list of groups.values()) {
    const cast = list[0].metadata.cast as boolean;
    const joined = Mesh.MergeMeshes(list, true, true);
    if (!joined) throw new Error(`Could not join the pieces of ${name}`);
    joined.name = `${name}:${socket}`;
    joined.parent = node;
    joined.position.copyFrom(at.scale(-1));
    joined.rotationQuaternion = Quaternion.Identity();
    joined.receiveShadows = true;
    out.meshes.push(joined);
    if (cast) out.casters.push(joined);
  }
  stage.dispose();
  return out;
}

/** The highest point of mounted meshes, in the guest's rest-pose space (their vertices are in it). */
export function topOf(meshes: Mesh[]): number {
  let top = -Infinity;
  for (const m of meshes) top = Math.max(top, m.getBoundingInfo().boundingBox.maximum.y);
  return top;
}
