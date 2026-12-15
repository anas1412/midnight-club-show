// The television's live picture in the Babylon build: YouTube's own player (src/show/tube-player.ts),
// behind the canvas, laid over the set's glass as Babylon's camera sees it. The set's pane
// (render/shaders.ts tvPaneMaterial) leaves the canvas's alpha open there, so the player shows
// through, and guests or furniture in front of the set still hide it.
//
// Why not a texture: a page cannot read a cross-origin YouTube picture, so it cannot be put in a
// VideoTexture or DynamicTexture (docs/BABYLON_PLAN.md, exceptions: "YouTube player").
import type { Camera, Vector3 } from '@babylonjs/core';
import { TubePlayer } from '../../src/show/tube-player';

export { loudnessAt } from '../../src/show/tube-player';

export class Tube extends TubePlayer {
  /**
   * Lays the player over the set's screen as `camera` sees it. `corners`: top-left, top-right,
   * bottom-right, bottom-left, in the world. Call after the camera has its pose for the frame.
   */
  place(corners: readonly Vector3[], camera: Camera): void {
    const canvas = camera.getEngine().getRenderingCanvas();
    if (!canvas) return;
    // The player's layer covers the window; the canvas's box, in CSS pixels, is where the picture is drawn.
    const box = canvas.getBoundingClientRect();
    camera.getViewMatrix();
    camera.getProjectionMatrix();
    // View times projection, for row vectors (Babylon's Matrix): clip = (x, y, z, 1) * m.
    const m = camera.getTransformationMatrix().m;
    const p: number[] = [];
    for (const c of corners) {
      const x = c.x * m[0] + c.y * m[4] + c.z * m[8] + m[12];
      const y = c.x * m[1] + c.y * m[5] + c.z * m[9] + m[13];
      const w = c.x * m[3] + c.y * m[7] + c.z * m[11] + m[15];
      // A corner behind the camera has no place on screen; the set is out of view anyway.
      if (w < 0.05) { this.lay(null); return; }
      p.push(box.left + (x / w * 0.5 + 0.5) * box.width, box.top + (0.5 - y / w * 0.5) * box.height);
    }
    this.lay(p);
  }
}
