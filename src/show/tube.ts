import { Vector4, type Camera, type Vector3 } from 'three';
import { TubePlayer } from './tube-player';

// The player and its sums are engine-free (tube-player.ts), shared with the Babylon build.
export { loudnessAt, quadTransform } from './tube-player';

const clip = new Vector4();

/**
 * The television's picture: YouTube's own player, sitting behind the game's
 * canvas and seen through a window cut in the set's screen (tube-player.ts),
 * laid over the set as three's camera sees it.
 */
export class Tube extends TubePlayer {
  /** Lays the player over the set's screen as the camera sees it. `corners`: top-left, top-right, bottom-right, bottom-left, in the world. */
  place(corners: readonly Vector3[], camera: Camera, width: number, height: number): void {
    const p: number[] = [];
    for (const c of corners) {
      clip.set(c.x, c.y, c.z, 1).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
      // A corner behind the camera has no place on screen; the set is out of view anyway.
      if (clip.w < 0.05) { this.lay(null); return; }
      p.push((clip.x / clip.w * 0.5 + 0.5) * width, (0.5 - clip.y / clip.w * 0.5) * height);
    }
    this.lay(p);
  }
}
