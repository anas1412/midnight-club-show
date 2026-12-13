import { buildCharacter, type BuiltCharacter } from '../characters/body';
import { CAST } from '../characters/cast';
import { Rig } from '../characters/rig';
import { unpackCharacter, type PackedCharacter } from '../characters/transfer';
import type { Baked } from '../render/textures/bake';
import { TEXTURES, type TextureName } from '../render/textures';

export type BuildJob = { id: number } & ({ kind: 'texture'; name: TextureName } | { kind: 'guest'; index: number; cell: number });
export type BuildResult = { id: number } & ({ kind: 'texture'; baked: Baked } | { kind: 'guest'; built: PackedCharacter });

/**
 * Hands loading's heavy arithmetic to a few workers, each job to whichever has least to do,
 * in the order asked. Where workers cannot be had, the work is done here, a job per frame.
 */
export class Builder {
  private workers: { worker: Worker; busy: number }[] = [];
  private waiting = new Map<number, (r: BuildResult) => void>();
  private next = 0;

  constructor() {
    const count = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1));
    try {
      for (let i = 0; i < count; i++) {
        const worker = new Worker(new URL('./builder.worker.ts', import.meta.url), { type: 'module' });
        const slot = { worker, busy: 0 };
        worker.onmessage = (e: MessageEvent<BuildResult>) => {
          slot.busy--;
          this.waiting.get(e.data.id)?.(e.data);
          this.waiting.delete(e.data.id);
        };
        this.workers.push(slot);
      }
    } catch {
      this.workers = [];
    }
  }

  private run(job: BuildJob): Promise<BuildResult> {
    const slot = this.workers.reduce((a, b) => (b.busy < a.busy ? b : a));
    slot.busy++;
    return new Promise((done) => {
      this.waiting.set(job.id, done);
      slot.worker.postMessage(job);
    });
  }

  texture(name: TextureName): Promise<Baked> {
    if (!this.workers.length) return nextFrame(() => TEXTURES[name]());
    return this.run({ id: this.next++, kind: 'texture', name }).then((r) => (r as Extract<BuildResult, { kind: 'texture' }>).baked);
  }

  /** Guest `index` of the cast, meshed at `cell` metres. */
  guest(index: number, cell: number): Promise<BuiltCharacter> {
    if (!this.workers.length) return nextFrame(() => { const spec = CAST[index](); return buildCharacter(spec, new Rig(spec.bones), cell); });
    return this.run({ id: this.next++, kind: 'guest', index, cell }).then((r) => unpackCharacter((r as Extract<BuildResult, { kind: 'guest' }>).built));
  }

  /** Lets the workers go once loading is done; each stops when it has finished keeping what it built. */
  close(): void {
    for (const w of this.workers) w.worker.postMessage('close');
    this.workers = [];
  }
}

/** Does `work` here on the next frame: one job per frame, so the picture keeps moving between them. */
function nextFrame<T>(work: () => T): Promise<T> {
  return new Promise((done) => requestAnimationFrame(() => done(work())));
}
