// The cinema's own light fittings (Babylon build only, not in the three.js house): a pair of
// shaded sconces either side of the screen and a pair on the back wall, and a brass chandelier
// hung from the ceiling rose. A room of the 1920s is lit from its walls and ceiling, not by two
// floor lamps alone: the sconces wash the wallpaper and throw scallops of light up and down it,
// the chandelier lights the ceiling and the middle of the room.
//
// Each fitting's bulbs are real lights in the house's ClusteredLightContainer (lights.ts), which
// draws any number of them for about the cost of one light in each material. They cast no shadows
// (clustered lights cannot), and they dim with the house lights (setLevel).
//
// A sconce's bulb is not a bare point a hand's width from the wallpaper: lit that way the wall behind
// it burns white (inverse square: 0.2 m off, it is lit a hundred times more than a metre off; seen,
// Phase 0). Its shade stops the light sideways, and the light leaves by the shade's open ends: a wide
// cone up and a narrower, weaker one down, which throw the scallops above and below a period sconce.
import { SpotLight, Vector3, type Light, type TransformNode } from '@babylonjs/core';
import { lin, pbr } from '../render/materials';
import { opening } from './shade';
import { AMBER, type HouseLights } from './lights';
import type { RoomName } from './bounce';
import { PALETTE, type Kit } from './kit';

/** A light fitting of the room. */
export interface Fitting {
  object: TransformNode;
  /** Its bulbs' lights, in the house's clustered light container. */
  lights: Light[];
}

export interface Fittings {
  all: Fitting[];
  /** Brightness of every fitting, 0 (off) to 1 (full). */
  readonly level: number;
  setLevel(level: number): void;
}

/**
 * How bright a bulb is at full, candela: a 40 W candle bulb, about 450 lm all round,
 * 36 cd. Its shade lets it out only through its open ends, each at the full candela (shade.ts).
 */
const BULB = 36;
/**
 * A picture lamp's light at full, candela: a small tube behind a brass hood, its reflector throwing it
 * down onto the canvas. At 12 the canvas's middle burnt to white at exposure 4 (screenshots,
 * 2026-12-17); 4 keeps the painting's own colours and still lifts it off the wall round it.
 */
const PICTURE = 4;
/** How far each bulb's light reaches before the clustered system leaves it out, metres. */
const REACH = 6;
/** The chandelier's candle bulbs. */
const CANDLES = 6;
/** How far the chandelier hangs, ceiling to the bottom of its bowl, metres. */
const DROP = 0.9;

/** A light of a fitting, in `parent`, in the cluster: warm, off until setLevel(). */
function bulbLight<L extends Light>(lights: HouseLights, room: RoomName, parent: TransformNode, l: L): L {
  l.parent = parent;
  l.diffuse = lin(AMBER);
  l.specular = lin(AMBER);
  l.range = REACH;
  l.intensity = 0;
  lights.clusters[room].addLight(l);
  return l;
}

/**
 * A room's light fittings, all on one switch (setLevel). `place` hangs them: it is given the sconce and
 * chandelier makers, each fitting built at a place in `parent`, its bulbs in `room`'s light.
 */
export function fittings(k: Kit, lights: HouseLights, room: RoomName, parent: TransformNode, place: (make: { sconce(x: number, z: number, yaw: number, y?: number): void; chandelier(x: number, z: number, ceiling: number): void; picture(x: number, y: number, z: number, yaw: number, frame: { w: number; h: number }): void }) => void): Fittings {
  const { s, mats, scene } = k;
  const brass = mats.brass;
  // Pleated silk shades lit from inside: warm cloth, never white (as the floor lamps' shades).
  const shade = pbr(scene, 'sconceShade', { color: lin(0xe9cf9a), roughness: 0.9, emissive: lin(AMBER), emissiveIntensity: 1 });
  const flame = mats.glow(AMBER, 1.3);
  const all: Fitting[] = [];
  /** Each light's intensity at full. */
  const strength = new Map<Light, number>();

  /**
   * A candle bulb at `at` in `g` under a shade whose top rim is `top.r` out (radius) and `top.h` above the
   * bulb, and its bottom rim `bottom.r` out and `bottom.h` below: the light leaves by those openings.
   */
  type Rim = { r: number; h: number };
  const shadedBulb = (g: TransformNode, name: string, at: Vector3, top: Rim, bottom: Rim): Light[] => {
    const cones = { up: opening(top.r, top.h), down: opening(bottom.r, bottom.h) };
    s.add(g, s.turned([[0, 0], [0.012, 0.01], [0.016, 0.03], [0.01, 0.05], [0, 0.06]], 10), flame, { x: at.x, y: at.y - 0.05, z: at.z, cast: false });
    const up = bulbLight(lights, room, g, new SpotLight(`${name}Up`, at, new Vector3(0, 1, 0), cones.up, 3, scene));
    const down = bulbLight(lights, room, g, new SpotLight(`${name}Down`, at.clone(), new Vector3(0, -1, 0), cones.down, 3, scene));
    strength.set(up, BULB);
    strength.set(down, BULB);
    return [up, down];
  };

  // --- Sconces: a back plate, an arm out and up, a candle socket and a small shade, 0.2 m off the wall.
  const sconce = (x: number, z: number, yaw: number, y = 2.05): void => {
    const g = s.group(parent, { x, y, z, ry: yaw }, 'sconce');
    s.add(g, s.turned([[0, 0], [0.06, 0], [0.065, 0.012], [0.05, 0.02], [0, 0.022]], 20), brass, { rx: Math.PI / 2, cast: false });
    s.add(g, s.cylinder(0.008, 0.008, 0.2, 8), brass, { z: 0.1, y: -0.02, rx: Math.PI / 2 - 0.35, cast: false });
    s.add(g, s.cylinder(0.018, 0.024, 0.06, 12), brass, { z: 0.19, y: 0.04, cast: false });
    s.add(g, s.cylinder(0.065, 0.1, 0.13, 24, true), shade, { z: 0.19, y: 0.13, cast: false });
    s.add(g, s.cylinder(0.1, 0.1, 0.008, 24, true), mats.velvet(PALETTE.oxblood), { z: 0.19, y: 0.066, cast: false });
    // The shade spans 0.065 to 0.195 m up the socket, 0.1 m out at the bottom and 0.065 at the top; the bulb at 0.12.
    all.push({ object: g, lights: shadedBulb(g, 'sconce', new Vector3(0, 0.12, 0.19), { r: 0.065, h: 0.075 }, { r: 0.1, h: 0.055 }) });
  };

  // --- The chandelier: a stem from the rose down to a turned brass bowl, six arms curving out and up
  // from under it, a candle bulb on each under a small silk shade. It hangs to about 2.2 m off the
  // floor, as one does in a room this high, clear of a standing head. The bowl is lit by the bulbs
  // round it; the shades keep the light off the ceiling bar a soft ring through their tops.
  const chandelier = (x: number, z: number, H: number): void => {
    const c = s.group(parent, { x, y: H, z }, 'chandelier');
    s.add(c, s.cylinder(0.012, 0.012, DROP - 0.2, 8), brass, { y: -(DROP - 0.2) / 2, cast: false });
    s.add(c, s.turned([[0, 0], [0.05, 0.02], [0.11, 0.1], [0.13, 0.17], [0.08, 0.22], [0.03, 0.26], [0, 0.27]], 24), brass, { y: -DROP, cast: false });
    const bulbs: Light[] = [];
    for (let i = 0; i < CANDLES; i++) {
      const a = (i / CANDLES) * Math.PI * 2;
      const cx = Math.cos(a), cz = Math.sin(a);
      // The arm, in its own radial plane: out of the bowl's lower flank (its profile is 0.05 m out at
      // 0.02 up, 0.11 at 0.1: the rod starts inside it), down in a swan neck, and straight up into
      // the socket's foot (0.12 up), each end buried in what it joins.
      const out = (r: number, y: number): Vector3 => new Vector3(cx * r, -DROP + y, cz * r);
      s.add(c, s.curve(out(0.06, 0.06), out(0.2, 0.0), out(0.28, -0.07), out(0.28, 0.13), 0.008, 8), brass, { cast: false });
      // The socket, and a drip cup under it where the arm comes up.
      s.add(c, s.cylinder(0.016, 0.02, 0.05, 10), brass, { x: cx * 0.28, y: -DROP + 0.145, z: cz * 0.28, cast: false });
      s.add(c, s.cylinder(0.028, 0.012, 0.012, 14), brass, { x: cx * 0.28, y: -DROP + 0.118, z: cz * 0.28, cast: false });
      const at = new Vector3(cx * 0.28, -DROP + 0.22, cz * 0.28);
      s.add(c, s.cylinder(0.035, 0.06, 0.085, 20, true), shade, { x: at.x, y: at.y + 0.01, z: at.z, cast: false });
      // The shade spans 0.0325 m below the bulb to 0.0525 above, 0.06 out at the bottom and 0.035 at the top.
      bulbs.push(...shadedBulb(c, 'candle', at, { r: 0.035, h: 0.0525 }, { r: 0.06, h: 0.0325 }));
    }
    all.push({ object: c, lights: bulbs });
  };
  // --- Picture lamps: a brass hood on an arm above a framed painting (fixtures.ts painting()),
  // lighting it from above as a gallery's would, so each reads on the lamplit wall. Placed at the
  // painting's middle, facing out from its wall; `frame` is its outer size, the hood about as wide.
  const picture = (x: number, y: number, z: number, yaw: number, frame: { w: number; h: number }): void => {
    const g = s.group(parent, { x, y, z, ry: yaw }, 'pictureLamp');
    const top = frame.h / 2, hood = Math.min(0.6, frame.w * 0.7);
    s.add(g, s.turned([[0, 0], [0.03, 0], [0.032, 0.008], [0, 0.012]], 16), brass, { y: top + 0.075, rx: Math.PI / 2, cast: false });
    s.add(g, s.cylinder(0.007, 0.007, 0.16, 8), brass, { y: top + 0.095, z: 0.075, rx: Math.PI / 2 - 0.25, cast: false });
    s.add(g, s.cylinder(0.032, 0.032, hood, 18), brass, { y: top + 0.115, z: 0.15, rz: Math.PI / 2, cast: false });
    s.add(g, s.box(hood - 0.02, 0.006, 0.026), flame, { y: top + 0.083, z: 0.15, cast: false });
    // From under the hood toward the canvas's middle. Under PBR's physical falloff a spot's cone is a
    // smooth lobe, 1/100 of its middle at `angle` (pbrDirectLightingFalloffFunctions, Babylon 9.40;
    // `exponent` unused): a cone the frame's size left its edges near that and burnt its middle
    // white. Nearly a half space keeps a painting's corners at about half its middle, as a gallery's
    // lamp washes a canvas, and lights a little of the wall round it.
    const at = new Vector3(0, top + 0.085, 0.15);
    const light = bulbLight(lights, room, g, new SpotLight('pictureLamp', at, new Vector3(0, 0.012, 0).subtract(at).normalize(), Math.PI * 0.95, 1, scene));
    strength.set(light, PICTURE);
    all.push({ object: g, lights: [light] });
  };
  place({ sconce, chandelier, picture });

  let level = Number.NaN;
  return {
    all,
    get level() { return level; },
    setLevel(v) {
      if (v === level) return;
      level = v;
      for (const [l, full] of strength) l.intensity = full * v;
      shade.emissiveColor = lin(AMBER).scale(0.1 + 0.5 * v);
      flame.albedoColor = lin(AMBER).scale(0.3 + 1.0 * v);
      k.changed();
    },
  };
}
