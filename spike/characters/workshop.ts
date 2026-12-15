// The page's side of tailoring: a few workers (tailor.worker.ts), each job to whichever has least
// to do. Where workers cannot be had, the work is done on the page, a job per frame (as
// src/core/builder.ts does for the game's own guests).
import { tailor, type Tailored, type TailorJob } from './tailor';

export class Workshop {
  private workers: { worker: Worker; busy: number }[] = [];
  private waiting = new Map<number, { done: (t: Tailored) => void; fail: (e: Error) => void }>();
  private next = 0;

  constructor(count = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1))) {
    try {
      for (let i = 0; i < count; i++) {
        const worker = new Worker(new URL('./tailor.worker.ts', import.meta.url), { type: 'module' });
        const slot = { worker, busy: 0 };
        worker.onmessage = (e: MessageEvent<{ id: number; tailored?: Tailored; error?: string }>) => {
          slot.busy--;
          const w = this.waiting.get(e.data.id);
          this.waiting.delete(e.data.id);
          if (e.data.tailored) w?.done(e.data.tailored);
          else w?.fail(new Error(`Tailoring failed: ${e.data.error}`));
        };
        this.workers.push(slot);
      }
    } catch {
      this.workers = [];
    }
  }

  /** Meshes `job`'s body and clothes. */
  make(job: TailorJob): Promise<Tailored> {
    if (!this.workers.length) return new Promise((done, fail) => requestAnimationFrame(() => { try { done(tailor(job)); } catch (e) { fail(e as Error); } }));
    const slot = this.workers.reduce((a, b) => (b.busy < a.busy ? b : a));
    slot.busy++;
    const id = this.next++;
    return new Promise((done, fail) => {
      this.waiting.set(id, { done, fail });
      slot.worker.postMessage({ id, job });
    });
  }

  /** Lets the workers go. Clothes changed after this are tailored on the page. */
  close(): void {
    for (const w of this.workers) w.worker.postMessage('close');
    this.workers = [];
  }
}
