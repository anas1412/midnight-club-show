// The tailoring worker: meshes guests' bodies and clothes off the main thread (tailor.ts), one job
// at a time, and hands the arrays over rather than copying them.
import { buffersOf, tailor, type Tailored, type TailorJob } from './tailor';

/** The worker's side of the line. (The page's types are in scope here, not the worker's, so it is named by hand, as src/core/builder.worker.ts does.) */
const scope = self as unknown as {
  postMessage(m: { id: number; tailored?: Tailored; error?: string }, transfer?: Transferable[]): void;
  onmessage: ((e: MessageEvent<{ id: number; job: TailorJob } | 'close'>) => void) | null;
  close(): void;
};

scope.onmessage = (e) => {
  if (e.data === 'close') { scope.close(); return; }
  const { id, job } = e.data;
  try {
    const tailored = tailor(job);
    scope.postMessage({ id, tailored }, buffersOf(tailored));
  } catch (err) {
    scope.postMessage({ id, error: err instanceof Error ? err.stack ?? err.message : String(err) });
  }
};
