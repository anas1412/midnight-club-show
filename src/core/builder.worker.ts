// The heavy arithmetic of loading, off the main thread: textures pixel by pixel, and each guest's
// body and clothes from their shapes. The street stays smooth to look at while it runs.
import { buildCharacter } from '../characters/body';
import { CAST } from '../characters/cast';
import { Rig } from '../characters/rig';
import { packCharacter } from '../characters/transfer';
import { TEXTURES } from '../render/textures';
import type { BuildJob, BuildResult } from './builder';
import { keep, recall, written } from './store';

/** The worker's side of the line. (The page's own types are in scope here, not the worker's, so it is named by hand.) */
const scope = self as unknown as { postMessage(m: BuildResult, transfer: Transferable[]): void; onmessage: ((e: MessageEvent<BuildJob | 'close'>) => void) | null; close(): void };
const post = (result: BuildResult, transfer: Transferable[]): void => scope.postMessage(result, transfer);

/**
 * Which code built what is kept: this worker's own file, whose name carries a hash of its
 * contents (and so of every shape and texture it builds) in a built site. While developing,
 * the name never changes, so nothing is kept.
 */
const VERSION = import.meta.env.DEV ? null : (self as unknown as { location: { pathname: string } }).location.pathname;

/** Every buffer under `value`, to hand over rather than copy. */
function buffersIn(value: unknown, into = new Set<ArrayBuffer>()): ArrayBuffer[] {
  if (ArrayBuffer.isView(value)) into.add(value.buffer as ArrayBuffer);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) buffersIn(v, into);
  return [...into];
}

/** Read back from an earlier visit, or else built here and kept for the next. */
async function made<T>(key: string, build: () => T): Promise<T> {
  const kept = VERSION ? await recall<T>(VERSION, key) : undefined;
  if (kept !== undefined) return kept;
  const value = build();
  // Copied into the store before it is handed over, which empties its buffers here.
  if (VERSION) await keep(VERSION, key, value);
  return value;
}

async function run(job: BuildJob | 'close'): Promise<void> {
  // Loading is done: stop once what is being kept is written.
  if (job === 'close') { await written(); scope.close(); return; }
  if (job.kind === 'texture') {
    const baked = await made(`texture:${job.name}`, () => TEXTURES[job.name]());
    post({ id: job.id, kind: 'texture', baked }, buffersIn(baked));
  } else {
    const built = await made(`guest:${job.index}:${job.cell}`, () => {
      const spec = CAST[job.index]();
      return packCharacter(buildCharacter(spec, new Rig(spec.bones), job.cell)).packed;
    });
    post({ id: job.id, kind: 'guest', built }, buffersIn(built));
  }
}

// One job at a time, in the order given: while one waits on the store, the next must not start
// building, or the first is handed over only after it.
let queue = Promise.resolve();
scope.onmessage = (e) => { queue = queue.then(() => run(e.data)); };
