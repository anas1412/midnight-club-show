import type { Node } from 'three/webgpu';
import { mrt } from 'three/tsl';

/**
 * The name of the scene's second output: how much of each pixel is a window onto the film
 * playing behind the canvas (0 solid, 1 open). Only the television's tube opens one; the post
 * chain leaves those pixels clear (render/post.ts).
 */
export const WINDOW = 'window';

/** What a material sets as its `mrtNode` to open the window by `open` (0..1). */
export function opensWindow(open: Node<'float'>): ReturnType<typeof mrt> {
  return mrt({ [WINDOW]: open });
}
