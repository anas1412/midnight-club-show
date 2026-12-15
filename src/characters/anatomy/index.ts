// Every species' body as engine-free data (types.ts), one file a species. The game's cast
// (cast/*.ts) and the Babylon build (babylon/characters) both read them.
import { bear } from './bear';
import { cat } from './cat';
import { crow } from './crow';
import { dragon } from './dragon';
import { fox } from './fox';
import { owl } from './owl';
import { rabbit } from './rabbit';
import { raccoon } from './raccoon';
import { rat } from './rat';
import type { Anatomy, SpeciesId } from './types';

export * from './types';
export { limbs, sleeves, trouserLegs, type LimbLook } from './limbs';
export { brow, dome, perch, pressed, type Brow } from './brow';

/** Every species. Each call makes a fresh body (prims carry closures, so they are not shared). */
export const ANATOMY: Record<SpeciesId, () => Anatomy> = { fox, bear, rabbit, raccoon, cat, rat, crow, owl, dragon };
export { bear, cat, crow, dragon, fox, owl, rabbit, raccoon, rat };
