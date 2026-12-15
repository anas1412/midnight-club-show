// Every light the house will ever have (src/world/lights.ts), as Babylon lights, made before anything
// else and kept throughout, dimmed to nothing where not wanted: a light arriving later would have
// every surface's shader built again mid-game. Converted as the Phase 0 conversion notes (docs/BABYLON_PLAN.md) established:
// - spot: Babylon's angle is the full cone (three's angle × 2), glTF falloff (three's range
//   window), inner angle = cone × (1 − penumbra), range = distance. three's decay of 1.6 on the
//   lamps has no Babylon equivalent: Babylon's is 2.
// - point: glTF falloff, range = distance.
// - hemisphere: three divides it by π and Babylon does not; no specular.
// - shadows: ShadowGenerator at the game's map size, PCF at medium quality, bias |b| + 0.0002.
import {
  Color3, DirectionalLight, HemisphericLight, Light, PointLight, ShadowGenerator, SpotLight, Vector3, type Scene,
} from '@babylonjs/core';
import { HALL, LAYOUT, UP } from '../../src/world/layout';
import { lin } from '../render/materials';

/** The lamps' amber. */
export const AMBER = 0xffb868;

export interface HouseLights {
  /** Soft light from all round: warm lamplight indoors, cool moonlight out. */
  fill: HemisphericLight;
  /** The floor lamps' pools of light, lampA then lampB of the layout. */
  lamps: SpotLight[];
  /** Each lamp's shadows. */
  shadows: ShadowGenerator[];
  /** The lamp in the porch over the front door. */
  porch: PointLight;
  /** The moon over the street. */
  moon: DirectionalLight;
  /** The lantern hanging in the hall. It casts no shadow. */
  hall: PointLight;
  /** All of them. */
  all: Light[];
}

/** Sets a light's colour as three's light.color: diffuse and specular both. */
function tint(l: Light, hex: number): void {
  l.diffuse = lin(hex);
  l.specular = lin(hex);
}

/** The pool of light under a lamp's shade, which casts the shadows (props/lamp.ts lampLight()), at its world place. */
function lampLight(scene: Scene, name: string, x: number, z: number, shadowSize: number): { pool: SpotLight; shadow: ShadowGenerator } {
  // three: SpotLight(AMBER, 0, distance 9, angle 1.15, penumbra 0.9, decay 1.6), over the lamp's foot at the bulb's height, pointing down.
  const angle = 1.15, penumbra = 0.9, distance = 9;
  const pool = new SpotLight(name, new Vector3(x, UP + 1.5, z), new Vector3(0, -1, 0), angle * 2, 1, scene);
  pool.falloffType = Light.FALLOFF_GLTF;
  pool.innerAngle = angle * 2 * (1 - penumbra);
  pool.range = distance;
  pool.intensity = 0;
  tint(pool, AMBER);
  const shadow = new ShadowGenerator(shadowSize, pool);
  shadow.usePercentageCloserFiltering = true;
  shadow.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
  shadow.bias = Math.abs(-0.0008) + 0.0002;
  shadow.normalBias = 0.03;
  pool.shadowMinZ = 0.2;
  pool.shadowMaxZ = distance;
  return { pool, shadow };
}

export function houseLights(scene: Scene, shadowSize: number): HouseLights {
  // three: HemisphereLight(0xffe2bd, 0x3a261a, 0.8), straight up.
  const fill = new HemisphericLight('fill', new Vector3(0, 1, 0), scene);
  tint(fill, 0xffe2bd);
  fill.groundColor = lin(0x3a261a);
  fill.specular = Color3.Black();
  fill.intensity = 0.8 / Math.PI;
  const made = ['lampA', 'lampB'].map((name) => {
    const at = LAYOUT.find((p) => p.prop === name)!;
    return lampLight(scene, name, at.x, at.z, shadowSize);
  });
  // three: PointLight(0xffc27a, 0, 7, 2). The game never moves it from the origin (it is made in
  // lights.ts and nothing positions it), so neither does this.
  const porch = new PointLight('porch', Vector3.Zero(), scene);
  porch.falloffType = Light.FALLOFF_GLTF; porch.range = 7; porch.intensity = 0;
  tint(porch, 0xffc27a);
  // three: PointLight(0xffc98a, 0, 9, 2), where the hall's lantern holds it (hall.ts).
  const hall = new PointLight('hallLantern', new Vector3((HALL.x0 + HALL.x1) / 2 - 0.4, HALL.height - 0.7, 1.1), scene);
  hall.falloffType = Light.FALLOFF_GLTF; hall.range = 9; hall.intensity = 0;
  tint(hall, 0xffc98a);
  // three: DirectionalLight(0x9fb4ff, 0) from (-7, 11, 16) toward (0, 2, 4).
  const moon = new DirectionalLight('moon', new Vector3(0, 2, 4).subtract(new Vector3(-7, 11, 16)).normalize(), scene);
  moon.intensity = 0;
  tint(moon, 0x9fb4ff);
  const lamps = made.map((m) => m.pool);
  return { fill, lamps, shadows: made.map((m) => m.shadow), porch, moon, hall, all: [fill, ...lamps, porch, hall, moon] };
}
