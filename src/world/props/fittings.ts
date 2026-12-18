import { BoxGeometry, CubicBezierCurve3, CylinderGeometry, Group, Object3D, SpotLight, TubeGeometry, Vector3 } from 'three';
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial, type Node } from 'three/webgpu';
import { color } from 'three/tsl';
import { add, turned } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import { PALETTE } from '../prop';
import { AMBER } from './lamp';

// A room's own light fittings: shaded sconces on the walls, a brass chandelier from the cinema's
// ceiling rose, and a picture lamp over each painting. A room of the 1920s is lit from its walls
// and ceiling, not by floor lamps alone. (Ported from the Babylon build, its fixed version: arms
// fitted bowl to socket, every end buried in what it joins.)
//
// Their light is baked (render/lightmap.ts): the bulbs below are lights only while the house's light
// is baked, never in play, so no surface's shader has a light more to work out for them. In play the
// shades and flames glow by their own material, which follows the room's level; the walls, floor and
// ceiling have the bulbs' light from the bake, dimmed with the lamps in the cinema (the bake's
// dimmable part), steady in the hall.
//
// A shade does not weaken a bulb's light, it blocks directions: each of its openings is a spot at
// the bulb's full candela, as wide as the opening is seen from the bulb (opening()).

/** A bulb's light for the bake: where it hangs, and its strength at full. */
export interface Bulb {
  light: SpotLight;
  intensity: number;
}

export interface Fittings {
  /** Every bulb, not yet in the scene (attachBulbs). */
  bulbs: Bulb[];
  /** Hangs every bulb's light in its fitting, for the bake; play never calls it. */
  attachBulbs(): void;
}

/**
 * A candle bulb, candela through each opening of its shade. Set to this house's exposure, not to a
 * real bulb's 35 cd: the wall half a metre under a sconce has about 10 lux from it, half the light of
 * a floor lamp's pool (lamp.ts LAMP_INTENSITY) on the floor under it. At 36 a sconce burnt its wall white.
 */
const BULB = 6;
/** A picture lamp, candela: about 10 lux on the canvas's middle, lifting it off the wall without burning it. */
const PICTURE = 1.5;
/** How far each bulb's light reaches, metres. */
const REACH = 6;
/** The chandelier's candle bulbs. */
const CANDLES = 6;
/** How far the chandelier hangs, ceiling to the bottom of its bowl, metres. */
const DROP = 0.9;

/** Half the angle of a round opening of `radius`, `distance` from the bulb along its axis (three's SpotLight.angle). */
const opening = (radius: number, distance: number): number => Math.atan2(radius, distance);

/** Where a painting hangs (its middle, facing out from its wall), and its frame's outer size. */
export interface Hung { x: number; y: number; z: number; yaw: number; w: number; h: number }

export interface FittingPlaces {
  sconces: [x: number, z: number, yaw: number][];
  /** The chandelier's place on the ceiling (x, z), and the ceiling's height; none if absent. */
  chandelier?: [x: number, z: number, ceiling: number];
  paintings: Hung[];
}

/**
 * Builds a room's fittings into `parent`. `level` (0..1) is how bright they are, read every frame
 * by the shades' and flames' glow: the lamps' dimmer in the cinema, a steady 1 in the hall.
 */
export function fittings(mats: Materials, parent: Group, places: FittingPlaces, level: Node<'float'>): Fittings {
  const brass = mats.brass;
  // Pleated silk shades lit from inside: warm cloth, never white (as the floor lamps' shades).
  const shade = new MeshStandardNodeMaterial({ color: 0xe9cf9a, roughness: 0.9 });
  shade.emissiveNode = color(AMBER).mul(level.mul(0.5).add(0.1));
  const flame = new MeshBasicNodeMaterial();
  flame.colorNode = color(AMBER).mul(level.add(0.3).mul(1.3));
  const bulbs: Bulb[] = [];
  const hang: { light: SpotLight; parent: Object3D }[] = [];

  /** A spot at `at` in `g`, shining along `dir`, half-angle `angle`, off until the bake turns it on. */
  const spot = (g: Object3D, at: Vector3, dir: Vector3, angle: number, penumbra: number, intensity: number): void => {
    const light = new SpotLight(AMBER, 0, REACH, Math.min(angle, Math.PI / 2), penumbra, 2);
    light.position.copy(at);
    light.target.position.copy(at).add(dir);
    bulbs.push({ light, intensity });
    hang.push({ light, parent: g });
  };
  /**
   * A candle bulb at `at` in `g` under a shade whose top rim is `top.r` out (radius) and `top.h`
   * above the bulb, its bottom rim `bottom.r` out and `bottom.h` below: the light leaves by those.
   */
  type Rim = { r: number; h: number };
  const shadedBulb = (g: Object3D, at: Vector3, top: Rim, bottom: Rim): void => {
    add(g, turned([[0, 0], [0.012, 0.01], [0.016, 0.03], [0.01, 0.05], [0, 0.06]], 10), flame, { x: at.x, y: at.y - 0.05, z: at.z, cast: false });
    spot(g, at, new Vector3(0, 1, 0), opening(top.r, top.h), 0.5, BULB);
    spot(g, at, new Vector3(0, -1, 0), opening(bottom.r, bottom.h), 0.5, BULB);
  };
  const group = (x: number, y: number, z: number, yaw = 0): Group => {
    const g = new Group();
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    parent.add(g);
    return g;
  };

  // Sconces: a back plate, an arm out and up, a candle socket and a small shade, 0.2 m off the wall.
  for (const [x, z, yaw] of places.sconces) {
    const g = group(x, 2.05, z, yaw);
    add(g, turned([[0, 0], [0.06, 0], [0.065, 0.012], [0.05, 0.02], [0, 0.022]], 20), brass, { rx: Math.PI / 2, cast: false });
    add(g, new CylinderGeometry(0.008, 0.008, 0.2, 8), brass, { z: 0.1, y: -0.02, rx: Math.PI / 2 - 0.35, cast: false });
    add(g, new CylinderGeometry(0.018, 0.024, 0.06, 12), brass, { z: 0.19, y: 0.04, cast: false });
    add(g, new CylinderGeometry(0.065, 0.1, 0.13, 24, 1, true), shade, { z: 0.19, y: 0.13, cast: false });
    add(g, new CylinderGeometry(0.1, 0.1, 0.008, 24, 1, true), mats.velvet(PALETTE.oxblood), { z: 0.19, y: 0.066, cast: false });
    // The shade spans 0.065 to 0.195 m up the socket, 0.1 m out at the bottom and 0.065 at the top; the bulb at 0.12.
    shadedBulb(g, new Vector3(0, 0.12, 0.19), { r: 0.065, h: 0.075 }, { r: 0.1, h: 0.055 });
  }

  // The chandelier: a stem from the rose down to a turned brass bowl, six arms curving out and up
  // from under it, a candle bulb on each under a small silk shade, hanging clear of a standing head.
  if (places.chandelier) {
    const [x, z, ceiling] = places.chandelier;
    const c = group(x, ceiling, z);
    add(c, new CylinderGeometry(0.012, 0.012, DROP - 0.2, 8), brass, { y: -(DROP - 0.2) / 2, cast: false });
    add(c, turned([[0, 0], [0.05, 0.02], [0.11, 0.1], [0.13, 0.17], [0.08, 0.22], [0.03, 0.26], [0, 0.27]], 24), brass, { y: -DROP, cast: false });
    for (let i = 0; i < CANDLES; i++) {
      const a = (i / CANDLES) * Math.PI * 2;
      const cx = Math.cos(a), cz = Math.sin(a);
      // The arm, in its own radial plane: out of the bowl's lower flank (0.05 m out at 0.02 up, 0.11
      // at 0.1: the rod starts inside it), down in a swan neck and straight up into the socket's foot.
      const out = (r: number, y: number): Vector3 => new Vector3(cx * r, -DROP + y, cz * r);
      const arm = new CubicBezierCurve3(out(0.06, 0.06), out(0.2, 0.0), out(0.28, -0.07), out(0.28, 0.13));
      add(c, new TubeGeometry(arm, 24, 0.008, 8, false), brass, { cast: false });
      // The socket, and a drip cup under it where the arm comes up.
      add(c, new CylinderGeometry(0.016, 0.02, 0.05, 10), brass, { x: cx * 0.28, y: -DROP + 0.145, z: cz * 0.28, cast: false });
      add(c, new CylinderGeometry(0.028, 0.012, 0.012, 14), brass, { x: cx * 0.28, y: -DROP + 0.118, z: cz * 0.28, cast: false });
      const at = new Vector3(cx * 0.28, -DROP + 0.22, cz * 0.28);
      add(c, new CylinderGeometry(0.035, 0.06, 0.085, 20, 1, true), shade, { x: at.x, y: at.y + 0.01, z: at.z, cast: false });
      // The shade spans 0.0325 m below the bulb to 0.0525 above, 0.06 out at the bottom and 0.035 at the top.
      shadedBulb(c, at, { r: 0.035, h: 0.0525 }, { r: 0.06, h: 0.0325 });
    }
  }

  // Picture lamps: a brass hood on an arm above each painting, lighting it from above as a gallery's
  // would. Placed at the painting's middle, facing out from its wall; the hood about as wide as it.
  for (const p of places.paintings) {
    const g = group(p.x, p.y, p.z, p.yaw);
    const top = p.h / 2, hood = Math.min(0.6, p.w * 0.7);
    add(g, turned([[0, 0], [0.03, 0], [0.032, 0.008], [0, 0.012]], 16), brass, { y: top + 0.075, rx: Math.PI / 2, cast: false });
    add(g, new CylinderGeometry(0.007, 0.007, 0.16, 8), brass, { y: top + 0.095, z: 0.075, rx: Math.PI / 2 - 0.25, cast: false });
    add(g, new CylinderGeometry(0.032, 0.032, hood, 18), brass, { y: top + 0.115, z: 0.15, rz: Math.PI / 2, cast: false });
    add(g, new BoxGeometry(hood - 0.02, 0.006, 0.026), flame, { y: top + 0.083, z: 0.15, cast: false });
    // From under the hood toward the canvas's middle, nearly a half space wide: the canvas's corners
    // keep about half its middle's light, as a gallery's lamp washes a canvas, with a little of the wall.
    const at = new Vector3(0, top + 0.085, 0.15);
    spot(g, at, new Vector3(0, 0.012, 0).sub(at).normalize(), Math.PI * 0.475, 1, PICTURE);
  }

  return {
    bulbs,
    attachBulbs() {
      for (const { light, parent: g } of hang) g.add(light, light.target);
    },
  };
}
