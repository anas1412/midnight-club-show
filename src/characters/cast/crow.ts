import type { Materials } from '../../render/materials/library';
import { crow as anatomy } from '../anatomy/crow';
import { ball, bodySpec, type Anatomy, type Fit } from '../anatomy/types';
import type { DressedSpec } from '../dressed';
import type { Rig } from '../rig';
import { capsule, ellipsoid, type Prim } from '../sdf';
import type { GarmentSpec } from '../spec';
import { brow, dome, oval, pressed, seat, type Brow } from './hats';
import { buildParts } from './parts';

/** The Crow: "the impresario". Bowler hat, mustard waistcoat, cravat, on the body anatomy/crow.ts describes. */
const STRIPE_GREY = 0x45464c, MUSTARD = 0xb98a2e, OXBLOOD = 0x6e1423;

/** Where the hat band sits, and the room it leaves for the feathers pressed under it. */
const BAND = 1.3, PAD = 0.006;

function garments(f: Fit): GarmentSpec[] {
  const B = f.build;
  const trousers: Prim[] = [ellipsoid('seat', 'hips', f.hips.c, [0.158, 0.117, 0.127], { k: 0.05 })];
  for (const side of [1, -1] as const) {
    const s = side === 1 ? 'L' : 'R';
    trousers.push(
      capsule(`tThigh${s}`, `thigh${s}`, [side * B.hipX, B.hipY, 0], [side * B.hipX, B.kneeY, 0], 0.086, 0.064, { k: 0.05 }),
      capsule(`tShin${s}`, `shin${s}`, [side * B.hipX, B.kneeY, 0], [side * B.hipX, 0.13, 0], 0.064, 0.056, { k: 0.03 }),
    );
  }
  const waistcoat: Prim[] = [
    ellipsoid('wChest', 'chest', f.chest.c, [0.172, 0.158, 0.148], { k: 0.06 }),
    ellipsoid('wBelly', 'spine', f.belly.c, [0.16, 0.15, 0.14], { k: 0.06 }),
  ];
  const cravat: Prim[] = [
    capsule('cBand', 'neck', [0, 1.0, 0.005], [0, 1.04, 0.01], 0.088, 0.086, { k: 0.02 }),
    ellipsoid('cKnot', 'chest', [0, 0.985, 0.105], [0.046, 0.052, 0.03], { k: 0.02 }),
  ];
  return [
    { name: 'trousers', prims: trousers, color: STRIPE_GREY, stripe: 0x9a9ba3, carve: (_x, y) => Math.min(y - 0.17, 0.72 - y) },
    {
      name: 'waistcoat', buttons: { count: 4, color: 0x1a1a1e }, drape: 0.08, prims: waistcoat, color: MUSTARD,
      carve: (x, y, z) => Math.min(ball(x, y, z, [0, 0.98, 0.17], [0.055, 0.15, 0.09]), ball(x, y, z, [0, 1.07, 0], [0.1, 0.07, 0.1]), y - 0.66),
    },
    { name: 'cravat', prims: cravat, color: OXBLOOD },
  ];
}

/** Bowler hat, and the body's own beak and talons. */
function dress(rig: Rig, mats: Materials, a: Anatomy, fit: Brow): void {
  buildParts(rig, mats, a);
  const head = rig.bone('head'), h = rig.rest('head');
  const felt = mats.felt(0x5b5854);
  // A bowler the size of the head it sits on: curled brim, straight band, round crown.
  const hat = seat(head, h, fit);
  hat.rotation.set(-0.04, 0, 0.05);
  oval(hat, fit, [[1, 0], [1.34, -0.003], [1.42, 0.006], [1.4, 0.019], [1.33, 0.011], [1.02, 0.012], [1.02, 0.046], ...dome(1.02, 0.046, 0.068)], felt, PAD);
  oval(hat, fit, [[1.028, 0.013], [1.028, 0.04]], mats.felt(OXBLOOD), PAD);
}

export function crow(): DressedSpec {
  const a = anatomy(), fit = brow(a.body, BAND);
  return {
    ...bodySpec(a),
    garments: garments(a.fit),
    furMask: pressed(fit, fit.rx * 0.42),
    dress: (rig, mats) => dress(rig, mats, a, fit),
  };
}
