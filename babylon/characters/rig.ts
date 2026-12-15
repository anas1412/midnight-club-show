// A guest's skeleton, the Babylon way for code-driven animation: a Skeleton whose every Bone is
// linked to a TransformNode (Bone.linkTransformNode: "the local matrix of this bone is overwritten
// by the transform of the node every frame"). The animator poses the nodes; the skeleton follows.
// The nodes form the same hierarchy as the bones under the guest's root, so each node's world
// matrix is where its bone is: rigid pieces (eyes, buttons, hats) are simply parented to the node
// they ride on, which is their socket. Port of src/characters/rig.ts.
import { Bone, Matrix, Quaternion, Skeleton, TransformNode, Vector3, type Scene } from '@babylonjs/core';
import type { BoneSpec } from '../../src/characters/spec';

export class Rig {
  readonly skeleton: Skeleton;
  /** The node of the root bone; parented to the guest's root. */
  readonly root: TransformNode;
  private nodes = new Map<string, TransformNode>();
  private restPos = new Map<string, Vector3>();
  private index = new Map<string, number>();

  /** Bones must be listed parents first. Every bone's bind pose has no rotation, as in the game. */
  constructor(name: string, specs: BoneSpec[], parent: TransformNode, scene: Scene) {
    this.skeleton = new Skeleton(`${name}-skeleton`, `${name}-skeleton`, scene);
    const bones = new Map<string, Bone>();
    specs.forEach((s, i) => {
      const model = new Vector3(s.pos[0], s.pos[1], s.pos[2]);
      const parentRest = s.parent ? this.restPos.get(s.parent) : undefined;
      if (s.parent && !parentRest) throw new Error(`Bone ${s.name} is listed before its parent ${s.parent}`);
      const local = parentRest ? model.subtract(parentRest) : model.clone();
      const node = new TransformNode(`${name}:${s.name}`, scene);
      node.parent = s.parent ? this.nodes.get(s.parent)! : parent;
      node.position.copyFrom(local);
      node.rotationQuaternion = Quaternion.Identity();
      // The bind pose is the rest pose: the local matrix, the rest matrix and the bind matrix are one translation.
      const matrix = Matrix.Translation(local.x, local.y, local.z);
      const bone = new Bone(s.name, this.skeleton, s.parent ? bones.get(s.parent)! : null, matrix, matrix.clone(), matrix.clone());
      bone.linkTransformNode(node);
      bones.set(s.name, bone);
      this.nodes.set(s.name, node);
      this.restPos.set(s.name, model);
      this.index.set(s.name, i);
    });
    this.root = this.nodes.get(specs[0].name)!;
  }

  /** The node that drives bone `name`: pose it, or parent rigid pieces to it. */
  node(name: string): TransformNode {
    const n = this.nodes.get(name);
    if (!n) throw new Error(`No bone named ${name}`);
    return n;
  }

  has(name: string): boolean {
    return this.nodes.has(name);
  }

  /** Bind-pose position in the guest's own space. */
  rest(name: string): Vector3 {
    const p = this.restPos.get(name);
    if (!p) throw new Error(`No bone named ${name}`);
    return p;
  }

  indexOf(name: string): number {
    return this.index.get(name) ?? 0;
  }

  dispose(): void {
    this.skeleton.dispose();
    for (const n of this.nodes.values()) n.dispose();
  }
}
