// How the house is lit from moment to moment, as the game's frame loop does it (src/main.ts
// lightTheNight() and the lamp flicker in frame()): everything follows where the camera is (out on
// the street, down in the hall, up in the cinema), how far the front door is open, and how far the
// film has dimmed the house. Nothing here is a fixed state: it is worked out every frame.
//
// Under snapshot rendering these are per-frame light and material changes. Babylon's docs: in FAST
// mode "only the scene uniform buffer is updated automatically", and "animating light ... would not
// work"; in STANDARD mode "the uniform buffers are still updated". So the house runs in STANDARD
// mode while anything here moves (spike/main.ts), and FAST mode is the measured alternative.
import { Color3, type Scene, type Vector3 } from '@babylonjs/core';
import { clamp, lerp, smoothstep } from '../../src/core/math';
import { FACADE, HALL, UP, WALL } from '../../src/world/layout';
import { lin } from '../render/materials';
import type { HouseLights } from './lights';
import type { Hall } from './hall';
import type { Room } from './room';

const WARM_SKY = lin(0xffe2bd), WARM_GROUND = lin(0x3a261a), MOON_SKY = lin(0x6f86b8), MOON_GROUND = lin(0x10140f);
/** The room's inside face of the door wall, and the street face of the brick front (src/world/exterior.ts). */
const INNER = HALL.z1, FRONT = INNER + WALL + FACADE;
const ease = (t: number): number => t * t * (3 - 2 * t);

export interface Moment {
  /** Where the camera is: what you see decides which lights are showing. */
  eye: Vector3;
  /** 0 shut, 1 wide open (src/main.ts doorOpen, before easing). */
  doorOpen: number;
  /** 0 no film, 1 the film fully up (src/main.ts showLevel). */
  showLevel: number;
  /** Seconds since the start, for the lamps' flicker. */
  time: number;
}

export interface Atmosphere {
  /** Sets every light, the lamps and what is shown for this moment. Returns true when what is shown changed (meshes enabled or disabled). */
  update(m: Moment): boolean;
  /** 0 on the street, 1 indoors, from the last update. */
  readonly indoors: number;
  readonly upstairs: number;
}

export function atmosphere(scene: Scene, lights: HouseLights, room: Room, hall: Hall): Atmosphere {
  let indoors = 0, upstairs = 0, roomShown: boolean | null = null, hallShown: boolean | null = null;
  const fillColor = new Color3(), groundColor = new Color3();
  return {
    get indoors() { return indoors; },
    get upstairs() { return upstairs; },
    update({ eye, doorOpen, showLevel, time }) {
      const house = 1 - showLevel * 0.985;
      const open = ease(clamp(doorOpen, 0, 1));
      indoors = smoothstep(FRONT + 0.4, INNER - 0.3, eye.z);
      upstairs = smoothstep(UP + 0.3, UP + 1.4, eye.y);
      // The hall's lantern, seen from the hall and from the street through the open door; dimmer from up the stairs.
      lights.hall.intensity = 7 * Math.max(indoors, open) * (1 - 0.7 * upstairs);
      Color3.LerpToRef(MOON_SKY, WARM_SKY, indoors, fillColor);
      Color3.LerpToRef(MOON_GROUND, WARM_GROUND, indoors, groundColor);
      lights.fill.diffuse.copyFrom(fillColor);
      lights.fill.groundColor.copyFrom(groundColor);
      // three's hemisphere light is divided by π in its shader and Babylon's is not.
      lights.fill.intensity = lerp(0.32, 0.015 + 0.855 * house, indoors) / Math.PI;
      lights.moon.intensity = 0.55 * (1 - indoors);
      lights.porch.intensity = 3.2 * (1 - indoors * 0.85);
      // The soft light from all around goes down with the lamps, or the room never gets dark.
      scene.environmentIntensity = lerp(0.14, lerp(0.3, 0.02 + 0.28 * house, upstairs), indoors);
      // The cinema's lamps glow down the stairwell into the hall, and are fully lit once you are up there.
      const lamps = indoors * (0.35 + 0.65 * upstairs);
      room.lamps.forEach((l, i) => l.setLevel(lamps * house * (0.96 + 0.04 * Math.sin(time * 9 + i * 2))));
      const showRoom = lamps > 0.001, showHall = indoors > 0.001 || doorOpen > 0.001;
      const changed = showRoom !== roomShown || showHall !== hallShown;
      if (showRoom !== roomShown) { room.show(showRoom); roomShown = showRoom; }
      if (showHall !== hallShown) { hall.show(showHall); hallShown = showHall; }
      return changed;
    },
  };
}
