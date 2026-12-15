import { DoubleSide, MeshStandardMaterial, RingGeometry, TorusGeometry } from 'three';
import { add } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import { raccoon as anatomy } from '../anatomy/raccoon';
import { sleeves, trouserLegs } from '../anatomy/limbs';
import { ARM_DROP, along, ball, bodySpec, mirror, type Anatomy, type Fit } from '../anatomy/types';
import type { DressedSpec } from '../dressed';
import type { Rig } from '../rig';
import { capsule, ellipsoid, type Prim } from '../sdf';
import type { GarmentSpec } from '../spec';
import { grow } from './build';
import { brow, oval, seat, type Brow } from './hats';
import { buildParts } from './parts';

/** The Raccoon: "the card sharp". Dealer's eyeshade, striped shirt, black waistcoat, sleeve garters, on the body anatomy/raccoon.ts describes. */
const SHIRT = 0xece2cc, STRIPE = 0x6f88ad, BLACK = 0x1d1b1e, SLATE = 0x4a4a50, OXBLOOD = 0x6e1423;

function garments(f: Fit): GarmentSpec[] {
  const B = f.build, HIPS = f.hips, BELLY = f.belly, CHEST = f.chest;
  const trousers: Prim[] = [ellipsoid('seat', 'hips', HIPS.c, grow(HIPS, 0.016), { k: 0.05 }), ...trouserLegs(B, f, 0.018, B.ankleY - 0.01)];
  const shirt: Prim[] = [
    ellipsoid('sChest', 'chest', CHEST.c, grow(CHEST, 0.011), { k: 0.06 }),
    ellipsoid('sBelly', 'spine', BELLY.c, grow(BELLY, 0.011), { k: 0.06 }),
    capsule('sCollar', 'neck', [0, 0.905, 0.004], [0, 0.95, 0.008], 0.086, 0.084, { k: 0.02 }),
    ...sleeves(B, f, 0.014, 0.85),
  ];
  const waistcoat: Prim[] = [
    ellipsoid('wChest', 'chest', CHEST.c, grow(CHEST, 0.026), { k: 0.06 }),
    ellipsoid('wBelly', 'spine', BELLY.c, grow(BELLY, 0.026), { k: 0.06 }),
  ];
  return [
    { name: 'trousers', prims: trousers, color: SLATE, carve: (_x, y) => Math.min(y - 0.095, 0.64 - y) },
    { name: 'shirt', collar: true, prims: shirt, color: SHIRT, stripe: STRIPE, carve: (_x, y) => y - 0.58 },
    {
      name: 'waistcoat', buttons: { count: 4, color: 0xd8d2c8 }, drape: 0.08, prims: waistcoat, color: BLACK,
      carve: (x, y, z) => Math.min(ball(x, y, z, [0, 0.9, 0.16], [0.06, 0.14, 0.1]), ball(x, y, z, [0, 0.96, 0], [0.105, 0.06, 0.105]), y - 0.555),
    },
  ];
}

/** Green eyeshade and sleeve garters, and the body's own nose, whiskers and fingers. */
function dress(rig: Rig, mats: Materials, a: Anatomy, fit: Brow): void {
  buildParts(rig, mats, a);
  const head = rig.bone('head'), h = rig.rest('head'), B = a.fit.build;
  // The band hugs the head all the way round; the brim stays clear of the eyes.
  const shade = seat(head, h, fit);
  shade.rotation.x = -0.13;
  oval(shade, fit, [[1, -0.011], [1.03, -0.013], [1.045, 0], [1.03, 0.013], [1, 0.011]], mats.bakelite, 0.004);
  const visor = new MeshStandardMaterial({ color: 0x1c8a52, roughness: 0.35, transparent: true, opacity: 0.82, side: DoubleSide, emissive: 0x0a3a20 });
  const brim = add(shade, new RingGeometry(1.02, 1.62, 40, 1, Math.PI * 0.14, Math.PI * 0.72), visor, { rx: Math.PI / 2 + 0.16, z: 0.005, cast: false });
  brim.scale.set(fit.rx, fit.rz, 1);
  brim.userData.noAO = true;

  // Sleeve garters, one round each upper arm.
  for (const side of [1, -1]) {
    const s = side === 1 ? 'L' : 'R', at = rig.rest(`arm${s}`);
    const mid = along(mirror(B.shoulder, side), side, B.upperArm * 0.62);
    const garter = add(rig.bone(`arm${s}`), new TorusGeometry(a.fit.arm[1] + 0.02, 0.006, 8, 24), mats.velvet(OXBLOOD), { x: mid[0] - at.x, y: mid[1] - at.y, z: mid[2] - at.z });
    garter.rotation.set(0, Math.PI / 2, 0);
    garter.rotateX(side * ARM_DROP);
  }
}

export function raccoon(): DressedSpec {
  const a = anatomy(), fit = brow(a.body, 1.212);
  return {
    ...bodySpec(a),
    garments: garments(a.fit),
    dress: (rig, mats) => dress(rig, mats, a, fit),
  };
}
