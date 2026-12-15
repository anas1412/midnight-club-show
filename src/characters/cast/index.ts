import type { SpeciesId } from '../anatomy/types';
import type { DressedSpec } from '../dressed';
import { CAST_ORDER } from '../order';
import { bear } from './bear';
import { cat } from './cat';
import { crow } from './crow';
import { dragon } from './dragon';
import { fox } from './fox';
import { owl } from './owl';
import { rabbit } from './rabbit';
import { raccoon } from './raccoon';
import { rat } from './rat';

const BY_SPECIES: Record<SpeciesId, () => DressedSpec> = { fox, bear, rabbit, raccoon, cat, rat, crow, owl, dragon };

/** Every guest, in the order the player cycles through them (order.ts, which the Babylon build reads too). */
export const CAST: readonly (() => DressedSpec)[] = CAST_ORDER.map((id) => BY_SPECIES[id]);
