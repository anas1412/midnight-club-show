import type { Materials } from '../../render/materials/library';
import { dragon as anatomy } from '../anatomy/dragon';
import { sleeves, trouserLegs } from '../anatomy/limbs';
import { ball, bodySpec, type Anatomy, type Fit } from '../anatomy/types';
import type { DressedSpec } from '../dressed';
import type { Rig } from '../rig';
import { capsule, ellipsoid, type Prim } from '../sdf';
import type { GarmentSpec } from '../spec';
import { bowTie, grow } from './build';
import { brow, oval, seat, type Brow } from './hats';
import { buildParts } from './parts';

/** The Dragon: "the illusionist". Top hat, black tailcoat, white tie, on the body anatomy/dragon.ts describes. */
const BLACK = 0x1a1a22, WHITE = 0xf0ebe0, CHARCOAL = 0x2c2c33, PLUM = 0x8a4a86;

function garments(f: Fit): GarmentSpec[] {
  const B = f.build, HIPS = f.hips, BELLY = f.belly, CHEST = f.chest;
  const trousers: Prim[] = [ellipsoid('seat', 'hips', HIPS.c, grow(HIPS, 0.016), { k: 0.05 }), ...trouserLegs(B, f, 0.02, B.ankleY - 0.01)];
  const shirt: Prim[] = [
    ellipsoid('sChest', 'chest', CHEST.c, grow(CHEST, 0.012), { k: 0.06 }),
    ellipsoid('sBelly', 'spine', BELLY.c, grow(BELLY, 0.012), { k: 0.06 }),
    capsule('sCollar', 'neck', [0, 1.035, 0.004], [0, 1.085, 0.008], 0.086, 0.084, { k: 0.02 }),
  ];
  const coat: Prim[] = [
    ellipsoid('jChest', 'chest', CHEST.c, grow(CHEST, 0.028), { k: 0.06 }),
    ellipsoid('jBelly', 'spine', BELLY.c, grow(BELLY, 0.028), { k: 0.06 }),
    // The tails hang behind the hips.
    ellipsoid('jTails', 'hips', [0, 0.56, -0.05], [0.165, 0.19, 0.13], { k: 0.05 }),
    ...sleeves(B, f, 0.022, 0.9, 'j'),
  ];
  return [
    { name: 'trousers', prims: trousers, color: CHARCOAL, carve: (_x, y) => Math.min(y - 0.105, 0.73 - y) },
    { name: 'shirt', collar: true, prims: shirt, color: WHITE, carve: (_x, y) => y - 0.66 },
    {
      name: 'tailcoat', lapels: true, buttons: { count: 2, color: 0x2c2c34 }, drape: 0.18, prims: coat, color: BLACK,
      // Open V at the chest, neck hole, and a front cut away below the waist so only the tails remain.
      carve: (x, y, z) => Math.min(ball(x, y, z, [0, 1.0, 0.15], [0.062, 0.18, 0.1]), ball(x, y, z, [0, 1.11, 0], [0.1, 0.075, 0.1]), Math.max(y - 0.685, 0.02 - z), y - 0.4),
    },
  ];
}

/** Top hat and white tie, and the body's own horns, wings, spines and fingers. */
function dress(rig: Rig, mats: Materials, a: Anatomy, fit: Brow): void {
  buildParts(rig, mats, a);
  const head = rig.bone('head'), h = rig.rest('head');
  const felt = mats.felt(0x121117);
  // The horns grow from the sides of the head and sweep back, clear of the brim.
  const hat = seat(head, h, fit);
  hat.rotation.set(0.04, 0, -0.05);
  oval(hat, fit, [[1, 0], [1.28, -0.003], [1.35, 0.006], [1.32, 0.017], [1.03, 0.012], [1, 0.17], [1.07, 0.182], [0, 0.182]], felt);
  oval(hat, fit, [[1.03, 0.014], [1.01, 0.05]], mats.felt(PLUM));
  bowTie(rig, mats, [0, 1.055, 0.1], 0xf0ebe0, 0.95);
}

export function dragon(): DressedSpec {
  const a = anatomy(), fit = brow(a.body, 1.35);
  return {
    ...bodySpec(a),
    garments: garments(a.fit),
    dress: (rig, mats) => dress(rig, mats, a, fit),
  };
}
