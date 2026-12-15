// A brass floor lamp with a fringed fabric shade, round its pool of light (src/world/props/lamp.ts).
import { Animation, SpotLight, Vector3, type ShadowGenerator } from '@babylonjs/core';
import { lin, pbr } from '../render/materials';
import { opening } from './shade';
import { AMBER, type HouseLights } from './lights';
import { PALETTE, type Kit, type Prop } from './kit';

export interface LampProp extends Prop {
  /** The lamp's brightness, 0 (off) to 1 (full). Settable, and animatable by a Babylon Animation on `level`. */
  level: number;
  /** Sets the lamp's brightness, 0 (off) to 1 (full). */
  setLevel(level: number): void;
  /** Fades the lamp to `to` over `seconds` with a Babylon Animation. */
  fade(to: number, seconds: number): void;
  /** Sets the size of the shadow map, in pixels a side. */
  setShadowSize(pixels: number): void;
}

/**
 * How bright the lamp's bulb is at full, candela: a 100 W bulb, about 1600 lm all round, 127 cd. Its
 * shade lets it out through its open ends only, each at the bulb's full candela (shade.ts): the
 * bottom, wide, onto the floor (the pool, which casts the shadows: lights.ts), and the top, narrower,
 * onto the ceiling.
 */
const BULB = 127;
/** The bulb's height on the stand, and the shade's: from 1.37 to 1.73 m, 0.32 m across the bottom rim, 0.17 the top. */
const AT = 1.5, RIM = { bottom: 1.37, top: 1.73 };

export function lamp(k: Kit, lights: HouseLights, which: number): LampProp {
  const { s, mats, scene } = k;
  const pool = lights.lamps[which], shadow: ShadowGenerator = lights.shadows[which];
  const g = s.group(null, {}, 'lamp');
  // Out of the shade's top: a ring of light on the ceiling, which casts no shadow (the room's clustered bulbs).
  const ceiling = new SpotLight(`${pool.name}Up`, new Vector3(0, AT, 0), new Vector3(0, 1, 0), opening(0.17, RIM.top - AT), 2, scene);
  pool.angle = opening(0.32, AT - RIM.bottom);
  ceiling.parent = g;
  ceiling.diffuse = lin(AMBER);
  ceiling.specular = lin(AMBER);
  ceiling.intensity = 0;
  lights.clusters.cinema.addLight(ceiling);
  // Dull, aged brass. Polished brass threw the lamp's own light straight back off the foot as a white spot.
  const stand = pbr(scene, 'lampStand', { color: lin(0xb08a3c), metalness: 1, roughness: 0.62 });
  s.add(g, s.turned([[0, 0], [0.17, 0], [0.18, 0.02], [0.12, 0.04], [0.035, 0.07], [0.02, 0.1], [0.03, 0.14], [0.016, 0.18],
    [0.016, 0.8], [0.026, 0.82], [0.016, 0.85], [0.016, 1.34], [0.03, 1.36], [0.012, 1.4], [0, 1.4]], 20), stand);

  const shadeMat = pbr(scene, 'lampShade', { color: lin(0xe9cf9a), roughness: 0.9, emissive: lin(AMBER), emissiveIntensity: 1 });
  const shade = s.cylinder(0.17, 0.32, 0.36, 28, true);
  s.add(g, shade, shadeMat, { y: 1.55, cast: false });
  // The inside of the shade is a hand's width from the bulb. Lit like everything else it burned
  // to a white disc seen from above, so its brightness is set directly: warm cloth, never white.
  const lining = pbr(scene, 'lampLining', { basic: true, color: lin(0xe9cf9a), side: 'back' });
  s.add(g, shade, lining, { y: 1.55, cast: false });
  s.add(g, s.torus(0.32, 0.012, 8, 28), mats.velvet(PALETTE.oxblood), { y: 1.37, rx: Math.PI / 2, cast: false });
  s.add(g, s.torus(0.17, 0.01, 8, 28), mats.velvet(PALETTE.oxblood), { y: 1.73, rx: Math.PI / 2, cast: false });
  const tassel = s.cylinder(0.007, 0.011, 0.075, 5);
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2;
    s.add(g, tassel, mats.velvet(PALETTE.oxblood), { x: Math.cos(a) * 0.32, y: 1.33, z: Math.sin(a) * 0.32, cast: false });
  }
  const bulb = mats.glow(AMBER, 1.3);
  s.add(g, s.turned([[0, 0], [0.03, 0.01], [0.045, 0.05], [0.03, 0.1], [0, 0.11]], 12), bulb, { y: 1.44, cast: false });

  // Not set until the first setLevel() below, so the materials and the level always agree.
  let level = Number.NaN;
  const prop: LampProp = {
    object: g,
    boxes: [{ x: 0, z: 0, w: 0.4, d: 0.4, h: 1.75 }],
    seats: [],
    get level() { return level; },
    set level(v: number) { prop.setLevel(v); },
    setLevel(v: number) {
      // A material or light change is a new snapshot recording (Kit.changed()): only when the level moves.
      if (v === level) return;
      level = v;
      pool.intensity = BULB * v;
      ceiling.intensity = BULB * v;
      // Kept under the level where the shade blooms to white: a dim bulb behind cloth.
      shadeMat.emissiveColor = lin(AMBER).scale(0.1 + 0.5 * v);
      lining.albedoColor = lin(0xf2c98a).scale(0.12 + 0.62 * v);
      // Seen through the open top of the shade: bright, but not a white disc.
      bulb.albedoColor = lin(AMBER).scale(0.3 + 1.0 * v);
      k.changed();
    },
    fade(to: number, seconds: number) {
      scene.stopAnimation(prop, 'lampLevel');
      Animation.CreateAndStartAnimation('lampLevel', prop, 'level', 60, Math.max(1, Math.round(seconds * 60)), level, to, Animation.ANIMATIONLOOPMODE_CONSTANT, undefined, undefined, scene);
    },
    setShadowSize(pixels: number) {
      if (shadow.mapSize !== pixels) shadow.mapSize = pixels;
    },
  };
  prop.setLevel(0);
  return prop;
}
