import type { Baked } from './bake';
import { bricks } from './brick';
import { cloth, straw } from './fabric';
import { rug, runner } from './rug';
import { damask, plaster } from './wallpaper';
import { grain, planks } from './wood';

/**
 * Every generated texture, by name. The same functions run in the loading worker and,
 * for anything wanted before the worker has sent it, on the spot.
 */
export const TEXTURES = {
  planks: () => planks(),
  grain: () => grain(),
  damask: () => damask(),
  plaster: () => plaster(),
  pile: () => cloth(1, 61),
  woven: () => cloth(0.25, 67),
  straw: () => straw(),
  rug: () => rug(),
  runner: () => runner(),
  brick: () => bricks(),
} satisfies Record<string, () => Baked>;

export type TextureName = keyof typeof TEXTURES;
