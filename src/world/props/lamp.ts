import { BackSide, CylinderGeometry, Group, MeshBasicMaterial, MeshStandardMaterial, SpotLight, TorusGeometry } from 'three';
import { add, turned } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import { PALETTE, type Prop } from '../prop';

export interface LampProp extends Prop {
  /** Sets the lamp's brightness, 0 (off) to 1 (full). */
  setLevel(level: number): void;
  /** Sets the size of the shadow map, in pixels a side. */
  setShadowSize(pixels: number): void;
}

/** The warm colour of every bulb in the house. */
export const AMBER = 0xffb868;
/** A lamp's light at full level (setLevel(1)): what the baked lamplight is drawn at (render/lightmap.ts). */
export const LAMP_INTENSITY = 30;

/**
 * The pool of light under a lamp's shade, which casts the shadows. It is made before the lamp
 * itself, with the house's other lights: every light there will ever be is in the scene from
 * the first picture on, so no surface ever needs its shader built again for a new count of lights.
 */
export function lampLight(shadowSize: number): SpotLight {
  const pool = new SpotLight(AMBER, 0, 9, 1.15, 0.9, 1.6);
  pool.castShadow = true;
  pool.shadow.mapSize.set(shadowSize, shadowSize);
  pool.shadow.bias = -0.0008;
  pool.shadow.normalBias = 0.03;
  pool.shadow.camera.near = 0.2;
  return pool;
}

/** A brass floor lamp with a fringed fabric shade, round the light `pool` from lampLight(). */
export function lamp(mats: Materials, pool: SpotLight): LampProp {
  const g = new Group();
  // Dull, aged brass. Polished brass threw the lamp's own light straight back off the foot as a white spot.
  const stand = new MeshStandardMaterial({ color: 0xb08a3c, metalness: 1, roughness: 0.62, envMapIntensity: 2 });
  add(g, turned([[0, 0], [0.17, 0], [0.18, 0.02], [0.12, 0.04], [0.035, 0.07], [0.02, 0.1], [0.03, 0.14], [0.016, 0.18],
    [0.016, 0.8], [0.026, 0.82], [0.016, 0.85], [0.016, 1.34], [0.03, 1.36], [0.012, 1.4], [0, 1.4]], 20), stand);

  const shadeMat = new MeshStandardMaterial({ color: 0xe9cf9a, roughness: 0.9, emissive: AMBER, emissiveIntensity: 1 });
  const shade = new CylinderGeometry(0.17, 0.32, 0.36, 28, 1, true);
  add(g, shade, shadeMat, { y: 1.55, cast: false });
  // The inside of the shade is a hand's width from the bulb. Lit like everything else it burned
  // to a white disc seen from above, so its brightness is set directly: warm cloth, never white.
  const lining = new MeshBasicMaterial({ color: 0xe9cf9a, side: BackSide });
  add(g, shade, lining, { y: 1.55, cast: false });
  add(g, new TorusGeometry(0.32, 0.012, 8, 28), mats.velvet(PALETTE.oxblood), { y: 1.37, rx: Math.PI / 2, cast: false });
  add(g, new TorusGeometry(0.17, 0.01, 8, 28), mats.velvet(PALETTE.oxblood), { y: 1.73, rx: Math.PI / 2, cast: false });
  const tassel = new CylinderGeometry(0.007, 0.011, 0.075, 5);
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2;
    add(g, tassel, mats.velvet(PALETTE.oxblood), { x: Math.cos(a) * 0.32, y: 1.33, z: Math.sin(a) * 0.32, cast: false });
  }
  const bulb = mats.glow(AMBER, 1.3);
  add(g, turned([[0, 0], [0.03, 0.01], [0.045, 0.05], [0.03, 0.1], [0, 0.11]], 12), bulb, { y: 1.44, cast: false });

  // The pool of light under the shade casts the shadows. The shade glows by its own emissive cloth, with no light
  // thrown round the room: a glow light washed the walls flat, cost a light in every lit pixel, and looked worse without.
  pool.position.set(0, 1.5, 0);
  pool.target.position.set(0, 0, 0);
  g.add(pool, pool.target);

  return {
    object: g,
    setShadowSize(pixels: number) {
      if (pool.shadow.mapSize.x === pixels) return;
      pool.shadow.mapSize.set(pixels, pixels);
      // The renderer makes a new map of the new size the next time it draws the shadow.
      pool.shadow.map?.dispose();
      pool.shadow.map = null;
    },
    boxes: [{ x: 0, z: 0, w: 0.4, d: 0.4, h: 1.75 }],
    seats: [],
    setLevel(level: number) {
      pool.intensity = LAMP_INTENSITY * level;
      // Kept under the level where the shade blooms to white: a dim bulb behind cloth.
      shadeMat.emissiveIntensity = 0.1 + 0.5 * level;
      lining.color.set(0xf2c98a).multiplyScalar(0.12 + 0.62 * level);
      // Seen through the open top of the shade: bright, but not a white disc.
      bulb.color.set(AMBER).multiplyScalar(0.3 + 1.0 * level);
    },
  };
}
