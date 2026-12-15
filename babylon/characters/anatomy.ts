// What a species is made of, as plain data: the shared anatomy (src/characters/anatomy), which the
// game's cast reads too. Nothing here but the wardrobe's own arithmetic on it. No three.js and no
// Babylon scene objects: this runs in the tailoring worker as well as on the page.
import type { V3 } from '../../src/characters/sdf';

export * from '../../src/characters/anatomy/types';
export { sleeves, trouserLegs } from '../../src/characters/anatomy/limbs';

/** `r` grown by `pad` on each axis. */
export const grow = (r: V3, pad: V3): V3 => [r[0] + pad[0], r[1] + pad[1], r[2] + pad[2]];
