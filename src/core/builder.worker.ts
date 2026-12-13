// The heavy arithmetic of loading, off the main thread: textures pixel by pixel, and each guest's
// body and clothes from their shapes. The street stays smooth to look at while it runs.
import { buildCharacter } from '../characters/body';
import { CAST } from '../characters/cast';
import { Rig } from '../characters/rig';
import { packCharacter } from '../characters/transfer';
import { TEXTURES } from '../render/textures';
import type { BuildJob, BuildResult } from './builder';

/** The worker's side of the line. (The page's own types are in scope here, not the worker's, so it is named by hand.) */
const scope = self as unknown as { postMessage(m: BuildResult, transfer: Transferable[]): void; onmessage: ((e: MessageEvent<BuildJob>) => void) | null };
const post = (result: BuildResult, transfer: Transferable[]): void => scope.postMessage(result, transfer);

scope.onmessage = (e) => {
  const job = e.data;
  if (job.kind === 'texture') {
    const baked = TEXTURES[job.name]();
    post({ id: job.id, kind: 'texture', baked }, [baked.colour.buffer, baked.normal.buffer, baked.rough.buffer]);
  } else {
    const spec = CAST[job.index]();
    const { packed, transfer } = packCharacter(buildCharacter(spec, new Rig(spec.bones), job.cell));
    post({ id: job.id, kind: 'guest', built: packed }, transfer);
  }
};
