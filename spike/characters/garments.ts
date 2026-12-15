// The garment catalogue: every garment is cut from the measurements a body publishes (its Fit),
// so any species can wear any of them. The cuts are the game's own (src/characters/cast/fox.ts and
// rat.ts garments()), with each number written as the body measurement it was taken from plus
// the cloth's allowance: on the species they were made for they come out exactly as before.
// Worker-safe: plain data and distance functions.
import { capsule, ellipsoid, type Prim } from '../../src/characters/sdf';
import type { GarmentSpec } from '../../src/characters/spec';
import { along, ball, grow, mirror, SIDES, type Fit } from './anatomy';

export interface GarmentEntry {
  /** Garments go on from the inside out: lower layers first, whatever order an outfit lists them in. */
  layer: number;
  cut(fit: Fit): GarmentSpec;
}

// Colours of the cloth (cast/fox.ts, cast/rat.ts).
const SUIT = 0x4f3323, PIN = 0xa58a6a, FOX_SHIRT = 0xede0c4;
const CHARCOAL = 0x2f3a33, RAT_SHIRT = 0xe8dcc3, OXBLOOD = 0x6e1423;

/** Trousers: a seat over the hips and a leg over each thigh and shin, `ease` looser than the body; hemmed `hem` above the ankle joint's floor. */
function trousers(f: Fit, name: string, color: number, seat: [number, number, number], ease: number, shinEase: number, hem: number, stripe?: number): GarmentSpec {
  const b = f.build;
  const prims: Prim[] = [ellipsoid('seat', 'hips', f.hips.c, grow(f.hips.r, seat), { k: 0.05 })];
  for (const [s, side] of SIDES) {
    const x = side * b.hipX;
    prims.push(
      capsule(`tThigh${s}`, `thigh${s}`, [x, b.hipY, 0], [x, b.kneeY, 0], f.leg[0] + ease, f.leg[1] + ease, { k: 0.05 }),
      capsule(`tShin${s}`, `shin${s}`, [x, b.kneeY, 0], [x, b.ankleY - hem, 0], f.leg[1] + ease, f.leg[2] + shinEase, { k: 0.03 }),
    );
  }
  // Cut at the ankle and at the waist, just above the spine joint.
  const ankle = b.ankleY + 0.015, waist = b.spine + 0.01;
  return { name, prims, color, stripe, carve: (_x, y) => Math.min(y - ankle, waist - y) };
}

export const GARMENTS: Record<string, GarmentEntry> = {
  /** The fox's pinstripe suit trousers. */
  suitTrousers: { layer: 0, cut: (f) => trousers(f, 'suitTrousers', SUIT, [0.018, 0.018, 0.017], 0.018, 0.024, 0.02, PIN) },
  /** The rat's plain charcoal trousers. */
  workTrousers: { layer: 0, cut: (f) => trousers(f, 'workTrousers', CHARCOAL, [0.017, 0.016, 0.016], 0.016, 0.02, 0.015) },

  /** The fox's dress shirt: a collar and a front, worn under a jacket (it has no sleeves). */
  dressShirt: {
    layer: 1,
    cut: (f) => {
      const n = f.neck;
      const prims: Prim[] = [
        ellipsoid('sChest', 'chest', f.chest.c, grow(f.chest.r, [0.014, 0.012, 0.013]), { k: 0.06 }),
        ellipsoid('sBelly', 'spine', f.belly.c, grow(f.belly.r, [0.015, 0.01, 0.014]), { k: 0.06 }),
        capsule('sCollar', 'neck', [0, n.a[1] + 0.01, n.a[2] + 0.004], [0, n.a[1] + 0.06, n.a[2] + 0.008], n.r[0] + 0.017, n.r[1] + 0.02, { k: 0.02 }),
      ];
      const tuck = f.build.spine - 0.04;
      return { name: 'dressShirt', collar: true, prims, color: FOX_SHIRT, carve: (_x, y) => y - tuck };
    },
  },
  /** The rat's shirt, sleeves rolled to mid-forearm. */
  rolledShirt: {
    layer: 1,
    cut: (f) => {
      const b = f.build, n = f.neck;
      const prims: Prim[] = [
        ellipsoid('sChest', 'chest', f.chest.c, grow(f.chest.r, [0.013, 0.012, 0.012]), { k: 0.06 }),
        ellipsoid('sBelly', 'spine', f.belly.c, grow(f.belly.r, [0.012, 0.012, 0.012]), { k: 0.06 }),
        capsule('sCollar', 'neck', [0, n.a[1] + 0.005, n.a[2] + 0.004], [0, n.a[1] + 0.045, n.a[2] + 0.008], n.r[0] + 0.016, n.r[1] + 0.017, { k: 0.02 }),
      ];
      for (const [s, side] of SIDES) {
        const sh = mirror(b.shoulder, side), elbow = along(sh, side, b.upperArm);
        prims.push(
          capsule(`sArm${s}`, `arm${s}`, sh, elbow, f.arm[0] + 0.013, f.arm[1] + 0.014, { k: 0.05 }),
          // Rolled up to 0.08 m of the rat's 0.17 m forearm: just under half way.
          capsule(`sFore${s}`, `fore${s}`, elbow, along(elbow, side, b.foreArm * (0.08 / 0.17)), f.arm[1] + 0.014, f.arm[1] + 0.012, { k: 0.03 }),
        );
      }
      const tuck = b.spine - 0.03;
      return { name: 'rolledShirt', collar: true, prims, color: RAT_SHIRT, carve: (_x, y) => y - tuck };
    },
  },

  /** The fox's pinstripe jacket: lapels, two buttons, padded shoulders, open in a V to the button. */
  suitJacket: {
    layer: 2,
    cut: (f) => {
      const b = f.build;
      const prims: Prim[] = [
        ellipsoid('jChest', 'chest', f.chest.c, grow(f.chest.r, [0.026, 0.022, 0.024]), { k: 0.06 }),
        ellipsoid('jBelly', 'spine', f.belly.c, grow(f.belly.r, [0.028, 0.02, 0.026]), { k: 0.06 }),
        ellipsoid('jSkirt', 'hips', [f.hips.c[0], f.hips.c[1] + 0.06, f.hips.c[2]], grow(f.hips.r, [0.032, -0.01, 0.031]), { k: 0.04 }),
      ];
      for (const [s, side] of SIDES) {
        const sh = mirror(b.shoulder, side), elbow = along(sh, side, b.upperArm), cuff = along(elbow, side, b.foreArm - 0.025);
        prims.push(
          ellipsoid(`jPad${s}`, 'chest', [sh[0] - side * 0.005, sh[1] + 0.005, sh[2]], [0.075, 0.066, 0.078], { k: 0.04 }),
          capsule(`jArm${s}`, `arm${s}`, sh, elbow, f.arm[0] + 0.019, f.arm[1] + 0.018, { k: 0.05 }),
          capsule(`jFore${s}`, `fore${s}`, elbow, cuff, f.arm[1] + 0.018, f.arm[2] + 0.02, { k: 0.03 }),
        );
      }
      const front = f.chest.c[2] + f.chest.r[2] + 0.04, neck = b.neck + 0.07, hem = f.hips.c[1] + 0.005;
      return {
        name: 'suitJacket', lapels: true, buttons: { count: 2, color: 0xd8c8a0 }, drape: 0.16, prims, color: SUIT, stripe: PIN,
        // Open the front in a V down to the button, and cut the neck hole and hem.
        carve: (x, y, z) => Math.min(ball(x, y, z, [0, b.shoulder[1], front], [0.06, 0.185, 0.1]), ball(x, y, z, [0, neck, 0], [0.1, 0.075, 0.1]), y - hem),
      };
    },
  },
  /** The rat's oxblood waistcoat, three brass buttons. */
  waistcoat: {
    layer: 2,
    cut: (f) => {
      const b = f.build;
      const prims: Prim[] = [
        ellipsoid('wChest', 'chest', f.chest.c, grow(f.chest.r, [0.025, 0.022, 0.024]), { k: 0.06 }),
        ellipsoid('wBelly', 'spine', f.belly.c, grow(f.belly.r, [0.026, 0.024, 0.026]), { k: 0.06 }),
      ];
      const front = f.chest.c[2] + f.chest.r[2] + 0.04, neck = b.neck + 0.05, hem = f.hips.c[1] + 0.035;
      return {
        name: 'waistcoat', buttons: { count: 3, color: 0xc9a24a }, drape: 0.08, prims, color: OXBLOOD,
        carve: (x, y, z) => Math.min(ball(x, y, z, [0, b.shoulder[1] + 0.01, front], [0.05, 0.125, 0.09]), ball(x, y, z, [0, neck, 0], [0.088, 0.06, 0.088]), y - hem),
      };
    },
  },
};

/** The garments of an outfit, cut for `fit`, from the inside out. Unknown names are an error, not skipped. */
export function cutGarments(names: string[], fit: Fit): GarmentSpec[] {
  const entries = names.map((n) => {
    const e = GARMENTS[n];
    if (!e) throw new Error(`No garment named ${n}`);
    return e;
  });
  return entries.sort((a, b) => a.layer - b.layer).map((e) => e.cut(fit));
}
