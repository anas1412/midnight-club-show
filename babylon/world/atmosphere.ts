// The house's switches, and which rooms are drawn, from moment to moment.
//
// Light: each fitting is as bright as its switch makes it (lights.ts), whoever is looking from
// wherever. The cinema's lamps, sconces and chandelier are on one dimmer, which goes down as the
// film comes up (showLevel): to a low glow, so guests still see each other by it and by the screen's
// light. The hall's lantern stays on, and so do the street's lamps (exterior.ts). Nothing here
// depends on the camera.
//
// Drawing: a room out of sight (the cinema from the street, the hall from the street with the door
// shut, the street from indoors with the door shut) is not drawn, which changes no light and no
// shader (room.ts, hall.ts, exterior.ts show()). Which side of the front wall the camera is on
// decides it, at the doorway's middle, and whether the door is open: under snapshot rendering each
// change records every draw again (a dropped frame), and the smoothed `indoors` used before turned
// the street on whenever the camera came within 0.3 m of the shut door, off as it moved away.
//
// Under snapshot rendering a switch that moves is a light and material change: Babylon's docs say
// STANDARD mode keeps uniform buffers updated, so the house runs in STANDARD mode (babylon/main.ts).
import { type Scene, type Vector3 } from '@babylonjs/core';
import { smoothstep } from '../../src/core/math';
import { bakedLight } from '../render/lightmap';
import { UP } from '../../src/world/layout';
import { FRONT, INNER } from '../../src/world/street';
import type { Exterior } from './exterior';
import type { HouseLights } from './lights';
import type { Hall } from './hall';
import type { Room } from './room';

/** How far the cinema's dimmer goes down for a show: a quarter of the light stays, enough to see faces by. */
const DIM = 0.75;

export interface Moment {
  /** Where the camera is: which rooms are drawn. */
  eye: Vector3;
  /** 0 shut, 1 wide open (src/main.ts doorOpen, before easing). */
  doorOpen: number;
  /** 0 no show, 1 the show fully up (src/main.ts showLevel). */
  showLevel: number;
}

export interface Atmosphere {
  /** Sets the switches and what is drawn for this moment. Returns true when what is drawn changed (meshes enabled or disabled). */
  update(m: Moment): boolean;
  /** 0 on the street, 1 indoors, from the last update: where the camera is, for what is drawn. */
  readonly indoors: number;
}

export function atmosphere(_scene: Scene, _lights: HouseLights, room: Room, hall: Hall, street: Exterior): Atmosphere {
  let indoors = 0, roomShown: boolean | null = null, hallShown: boolean | null = null, streetShown: boolean | null = null, mirrorShown: boolean | null = null;
  return {
    get indoors() { return indoors; },
    update({ eye, doorOpen, showLevel }) {
      // The switches: the cinema's dimmer down with the show.
      const house = 1 - showLevel * DIM;
      for (const l of room.lamps) l.setLevel(house);
      room.fittings.setLevel(house);
      // The cinema's baked light dims with its fittings (render/lightmap.ts).
      bakedLight.dimmer = house;
      hall.lantern.setLevel(1);
      street.lamps.setLevel(1);
      // What is drawn.
      indoors = smoothstep(FRONT + 0.4, INNER - 0.3, eye.z);
      const inside = eye.z < (INNER + FRONT) / 2, open = doorOpen > 0.001;
      const showRoom = inside, showHall = inside || open, showStreet = !inside || open;
      // The mirror is only worth drawing from in the hall, not up in the cinema (src/main.ts); while
      // it reflects nothing (mirror.ts REFLECTS) there is nothing to draw from anywhere.
      const showMirror = hall.mirror.reflects && inside && smoothstep(UP + 0.3, UP + 1.4, eye.y) < 0.99;
      const changed = showRoom !== roomShown || showHall !== hallShown || showStreet !== streetShown || showMirror !== mirrorShown;
      if (showRoom !== roomShown) { room.show(showRoom); roomShown = showRoom; }
      if (showHall !== hallShown) { hall.show(showHall); hallShown = showHall; }
      if (showStreet !== streetShown) { street.show(showStreet); streetShown = showStreet; }
      if (showMirror !== mirrorShown) { hall.mirror.setActive(showMirror); mirrorShown = showMirror; }
      return changed;
    },
  };
}
