import type { CharacterSpec } from '../spec';
import { bear } from './bear';
import { cat } from './cat';
import { crow } from './crow';
import { dragon } from './dragon';
import { fox } from './fox';
import { owl } from './owl';
import { rabbit } from './rabbit';
import { raccoon } from './raccoon';
import { rat } from './rat';

/** Every guest, in the order the player cycles through them. */
export const CAST: readonly (() => CharacterSpec)[] = [fox, bear, rabbit, raccoon, cat, rat, crow, owl, dragon];
