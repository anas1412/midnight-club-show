// The house's switches, and which rooms are drawn, from moment to moment.
//
// Light: each fitting is as bright as its switch makes it (lights.ts), whoever is looking from
// wherever. The cinema's lamps, sconces and chandelier are on one circuit, which dims as the film
// comes up (showLevel); the hall's lantern stays on. Nothing here depends on the camera.
//
// Drawing: a room out of sight (the cinema from the street, the hall from the street with the door
// shut) is not drawn, which changes no light and no shader (room.ts, hall.ts show()).
//
// Under snapshot rendering a switch that moves is a light and material change: Babylon's docs say
// STANDARD mode keeps uniform buffers updated, so the house runs in STANDARD mode (spike/main.ts).
import { type Scene, type Vector3 } from '@babylonjs/core';
import { smoothstep } from '../../src/core/math';
import { FACADE, HALL, WALL } from '../../src/world/layout';
import type { HouseLights } from './lights';
import type { Hall } from './hall';
import type { Room } from './room';

/** The room's inside face of the door wall, and the street face of the brick front (src/world/exterior.ts). */
const INNER = HALL.z1, FRONT = INNER + WALL + FACADE;
/** How far the house lights go down for the film: to a glow, never quite off. */
const DIM = 0.985;

export interface Moment {
  /** Where the camera is: which rooms are drawn. */
  eye: Vector3;
  /** 0 shut, 1 wide open (src/main.ts doorOpen, before easing). */
  doorOpen: number;
  /** 0 no film, 1 the film fully up (src/main.ts showLevel). */
  showLevel: number;
}

export interface Atmosphere {
  /** Sets the switches and what is drawn for this moment. Returns true when what is drawn changed (meshes enabled or disabled). */
  update(m: Moment): boolean;
  /** 0 on the street, 1 indoors, from the last update: where the camera is, for what is drawn. */
  readonly indoors: number;
}

export function atmosphere(_scene: Scene, _lights: HouseLights, room: Room, hall: Hall): Atmosphere {
  let indoors = 0, roomShown: boolean | null = null, hallShown: boolean | null = null;
  return {
    get indoors() { return indoors; },
    update({ eye, doorOpen, showLevel }) {
      // The switches.
      const house = 1 - showLevel * DIM;
      for (const l of room.lamps) l.setLevel(house);
      room.fittings.setLevel(house);
      hall.lantern.setLevel(1);
      // What is drawn.
      indoors = smoothstep(FRONT + 0.4, INNER - 0.3, eye.z);
      const showRoom = indoors > 0.001, showHall = indoors > 0.001 || doorOpen > 0.001;
      const changed = showRoom !== roomShown || showHall !== hallShown;
      if (showRoom !== roomShown) { room.show(showRoom); roomShown = showRoom; }
      if (showHall !== hallShown) { hall.show(showHall); hallShown = showHall; }
      return changed;
    },
  };
}
