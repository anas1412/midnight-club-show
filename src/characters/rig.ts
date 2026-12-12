import { Bone, Skeleton, Vector3 } from 'three';
import type { BoneSpec } from './spec';

/** A skeleton whose bones all have no rotation in the bind pose. */
export class Rig {
  readonly skeleton: Skeleton;
  readonly root: Bone;
  private byName = new Map<string, Bone>();
  private restPos = new Map<string, Vector3>();
  private index = new Map<string, number>();

  constructor(specs: BoneSpec[]) {
    const bones: Bone[] = [];
    for (const s of specs) {
      const bone = new Bone();
      bone.name = s.name;
      const parent = s.parent ? this.byName.get(s.parent) : undefined;
      if (s.parent && !parent) throw new Error(`Bone ${s.name} is listed before its parent ${s.parent}`);
      const model = new Vector3(...s.pos);
      bone.position.copy(model);
      if (parent) { bone.position.sub(this.restPos.get(s.parent!)!); parent.add(bone); }
      this.byName.set(s.name, bone);
      this.restPos.set(s.name, model);
      this.index.set(s.name, bones.length);
      bones.push(bone);
    }
    this.root = bones[0];
    this.root.updateMatrixWorld(true);
    this.skeleton = new Skeleton(bones);
  }

  bone(name: string): Bone {
    const b = this.byName.get(name);
    if (!b) throw new Error(`No bone named ${name}`);
    return b;
  }

  has(name: string): boolean {
    return this.byName.has(name);
  }

  /** Bind-pose position in the character's own space. */
  rest(name: string): Vector3 {
    return this.restPos.get(name)!;
  }

  /** Bind-pose position relative to the parent bone. */
  restLocal(name: string, out: Vector3): Vector3 {
    const b = this.bone(name);
    out.copy(this.rest(name));
    if (b.parent && (b.parent as Bone).isBone) out.sub(this.rest(b.parent.name));
    return out;
  }

  indexOf(name: string): number {
    return this.index.get(name) ?? 0;
  }
}
