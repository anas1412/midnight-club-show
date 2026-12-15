// The front door at work (src/main.ts doorOpen, doorWanted, lightTheNight): it opens ahead of
// whoever goes through it and shuts once they are clear, but never on anyone, or on the camera,
// standing in its swing.
//
// How far it is open is a Babylon Animation of `progress` (0 shut, 1 wide open), run at an even
// pace: a full swing open takes OPEN seconds, shut SHUT, and one called off part way turns back from
// where it is. The leaf follows progress eased at both ends, as the game eases it, so it starts and
// stops softly. The atmosphere is given `progress` as the game's doorOpen (atmosphere.ts Moment).
import { Animation, type Scene, type Vector3 } from '@babylonjs/core';
import { DOOR } from '../../src/world/layout';
import { INNER } from '../../src/world/street';
import type { FrontDoor } from './fixtures';

/** Seconds for a full swing open, and shut (src/main.ts: doorOpen moves dt / 1.1 opening, dt / 1.3 shutting). */
const OPEN = 1.1, SHUT = 1.3;
/** Where the leaf hangs, on the mirror's side (-x), at the room's face of the wall (src/main.ts HINGE_X). */
const HINGE = { x: -DOOR.w / 2, z: INNER };

export interface Doorway {
  /** 0 shut, 1 wide open: the swing's progress before easing (src/main.ts doorOpen). Animated. */
  progress: number;
  /** Whether the door is wanted open now: it swings that way, from where it is. */
  readonly wanted: boolean;
  /**
   * Asks for the door open or shut. Shut is put off while any of `clear` (the walkers' feet, the
   * camera) stands in the leaf's swing with the door not shut: it waits, open, for them.
   */
  want(open: boolean, clear?: readonly Vector3[]): void;
}

/** The smooth ease the game draws the leaf with (src/main.ts ease()). */
const ease = (t: number): number => t * t * (3 - 2 * t);

/** Whether `p` stands where the leaf swings, inside the doorway's wall face (src/main.ts frame()). */
const inSwing = (p: Vector3): boolean => p.z < INNER + 0.05 && Math.hypot(p.x - HINGE.x, p.z - HINGE.z) < DOOR.w + 0.1;

export function doorway(scene: Scene, door: FrontDoor): Doorway {
  let progress = 0, wanted = false;
  const self: Doorway = {
    get progress() { return progress; },
    set progress(t: number) {
      progress = Math.min(1, Math.max(0, t));
      door.setOpen(ease(progress));
    },
    get wanted() { return wanted; },
    want(open, clear = []) {
      const hold = !open && progress > 0 && clear.some(inSwing);
      const to = open || hold;
      if (to === wanted) return;
      wanted = to;
      const target = to ? 1 : 0, seconds = Math.abs(target - progress) * (to ? OPEN : SHUT);
      scene.stopAnimation(self, 'doorway');
      if (seconds <= 0) return;
      Animation.CreateAndStartAnimation('doorway', self, 'progress', 60, Math.max(1, Math.round(seconds * 60)), progress, target, Animation.ANIMATIONLOOPMODE_CONSTANT, undefined, undefined, scene);
    },
  };
  self.progress = 0;
  return self;
}
