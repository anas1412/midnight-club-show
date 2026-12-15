// The garment catalogue: every garment is cut from the measurements a body publishes (its Fit),
// so any species can wear any of them. The cuts are the game's own (the garments() of each
// src/characters/cast/*.ts), with each number written as the body measurement it was taken from
// plus the cloth's allowance: on the species they were made for they come out as the game's.
// Worker-safe: plain data and distance functions.
import { capsule, ellipsoid, type Prim, type V3 } from '../../src/characters/sdf';
import type { GarmentSpec } from '../../src/characters/spec';
import { along, ball, grow, mirror, sleeves, SIDES, type Fit } from './anatomy';

export interface GarmentEntry {
  /** Garments go on from the inside out: lower layers first, whatever order an outfit lists them in. */
  layer: number;
  cut(fit: Fit): GarmentSpec;
}

/** The same allowance on every axis. */
const even = (pad: number): V3 => [pad, pad, pad];

/** How a pair of trousers is cut, as allowances over the body. */
interface TrouserCut {
  color: number;
  stripe?: number;
  /** Over the hips. */
  seat: V3;
  /** Blend of the seat into the legs. */
  seatK?: number;
  /** Over the thigh, and over the knee and ankle. */
  ease: number; shinEase: number;
  /** How far below the ankle joint the leg reaches (negative: above it, for a leg cut short). */
  hem: number;
  /** The leg's cut edge, above the ankle joint, and the waistband above the spine joint. */
  cuff: number; waist: number;
}

/** Trousers: a seat over the hips and a leg over each thigh and shin. */
function trousers(f: Fit, name: string, t: TrouserCut): GarmentSpec {
  const b = f.build;
  const prims: Prim[] = [ellipsoid('seat', 'hips', f.hips.c, grow(f.hips.r, t.seat), { k: t.seatK ?? 0.05 })];
  for (const [s, side] of SIDES) {
    const x = side * b.hipX;
    prims.push(
      capsule(`tThigh${s}`, `thigh${s}`, [x, b.hipY, 0], [x, b.kneeY, 0], f.leg[0] + t.ease, f.leg[1] + t.ease, { k: 0.05 }),
      capsule(`tShin${s}`, `shin${s}`, [x, b.kneeY, 0], [x, b.ankleY - t.hem, 0], f.leg[1] + t.ease, f.leg[2] + t.shinEase, { k: 0.03 }),
    );
  }
  const ankle = b.ankleY + t.cuff, waist = b.spine + t.waist;
  return { name, prims, color: t.color, stripe: t.stripe, carve: (_x, y) => Math.min(y - ankle, waist - y) };
}

/** How a shirt (or anything worn next to the body above the waist) is cut. */
interface ShirtCut {
  color: number;
  stripe?: number;
  /** Prim names start with this: 's' for a shirt, 'k' for knitwear. */
  tag: string;
  chest: V3; belly: V3; k: number;
  /** The collar band up the neck: from and to, above the base of the neck, and its allowance at each end. */
  band: { from: number; to: number; pad: [number, number] };
  /** A turned-down collar on the band. */
  collar: boolean;
  /** Sleeves this much looser than the arm, covering this much of the forearm. */
  sleeves?: { pad: number; cover: number };
  /** Tucked in this far below the spine joint. */
  tuck: number;
  drape?: number;
}

function shirt(f: Fit, name: string, c: ShirtCut): GarmentSpec {
  const n = f.neck, t = c.tag;
  const prims: Prim[] = [
    ellipsoid(`${t}Chest`, 'chest', f.chest.c, grow(f.chest.r, c.chest), { k: c.k }),
    ellipsoid(`${t}Belly`, 'spine', f.belly.c, grow(f.belly.r, c.belly), { k: c.k }),
    capsule(`${t}${c.collar ? 'Collar' : 'Roll'}`, 'neck', [0, n.a[1] + c.band.from, n.a[2] + 0.004], [0, n.a[1] + c.band.to, n.a[2] + 0.008], n.r[0] + c.band.pad[0], n.r[1] + c.band.pad[1], { k: 0.02 }),
  ];
  if (c.sleeves) prims.push(...sleeves(f.build, f, c.sleeves.pad, c.sleeves.cover, t));
  const tuck = f.build.spine - c.tuck;
  return { name, collar: c.collar || undefined, drape: c.drape, prims, color: c.color, stripe: c.stripe, carve: (_x, y) => y - tuck };
}

/** A garment's front opening, neck hole and hem, as offsets from the body: the V reaches up to the shoulders. */
interface Opening {
  /** The V: its height above the shoulder joint, how far in front of the chest, and its radii. */
  vee: { up: number; out: number; r: V3 };
  /** The neck hole: its height above the neck joint, and its radii. */
  neck: { up: number; r: V3 };
  /** The hem, above the centre of the hips. */
  hem: number;
}

const opening = (f: Fit, o: Opening): ((x: number, y: number, z: number) => number) => {
  const b = f.build, front = f.chest.c[2] + f.chest.r[2] + o.vee.out, neck = b.neck + o.neck.up, hem = f.hips.c[1] + o.hem;
  return (x, y, z) => Math.min(ball(x, y, z, [0, b.shoulder[1] + o.vee.up, front], o.vee.r), ball(x, y, z, [0, neck, 0], o.neck.r), y - hem);
};

/** A waistcoat or a vest: chest and belly, open at the front, buttoned. */
function waistcoat(f: Fit, name: string, color: number, chest: V3, belly: V3, buttons: { count: number; color: number }, o: Opening): GarmentSpec {
  const prims: Prim[] = [
    ellipsoid('wChest', 'chest', f.chest.c, grow(f.chest.r, chest), { k: 0.06 }),
    ellipsoid('wBelly', 'spine', f.belly.c, grow(f.belly.r, belly), { k: 0.06 }),
  ];
  return { name, buttons, drape: 0.08, prims, color, carve: opening(f, o) };
}

// Colours of the cloth (cast/*.ts).
const SUIT = 0x4f3323, PIN = 0xa58a6a, CREAM_SHIRT = 0xede0c4;
const CHARCOAL = 0x2f3a33, RAT_SHIRT = 0xe8dcc3, OXBLOOD = 0x6e1423;

export const GARMENTS: Record<string, GarmentEntry> = {
  /** Brown pinstripe suit trousers (cast/fox.ts). */
  suitTrousers: { layer: 0, cut: (f) => trousers(f, 'suitTrousers', { color: SUIT, stripe: PIN, seat: [0.018, 0.018, 0.017], ease: 0.018, shinEase: 0.024, hem: 0.02, cuff: 0.015, waist: 0.01 }) },
  /** Plain charcoal trousers (cast/rat.ts). */
  workTrousers: { layer: 0, cut: (f) => trousers(f, 'workTrousers', { color: CHARCOAL, seat: [0.017, 0.016, 0.016], ease: 0.016, shinEase: 0.02, hem: 0.015, cuff: 0.015, waist: 0.01 }) },
  /** Tweed trousers, cut generously (cast/bear.ts). */
  tweedTrousers: { layer: 0, cut: (f) => trousers(f, 'tweedTrousers', { color: 0x8a6d47, seat: even(0.018), seatK: 0.06, ease: 0.02, shinEase: 0.028, hem: 0.015, cuff: 0.01, waist: 0.02 }) },
  /** Wide cream trousers: the legs are cut fuller than a suit's (cast/cat.ts). */
  wideTrousers: { layer: 0, cut: (f) => trousers(f, 'wideTrousers', { color: 0xcfc2a6, seat: even(0.02), ease: 0.034, shinEase: 0.042, hem: 0, cuff: 0.015, waist: 0.03 }) },
  /** Brown trousers (cast/rabbit.ts). */
  brownTrousers: { layer: 0, cut: (f) => trousers(f, 'brownTrousers', { color: 0x5a4632, seat: even(0.016), ease: 0.018, shinEase: 0.026, hem: 0, cuff: 0.015, waist: 0.01 }) },
  /** Slate trousers (cast/raccoon.ts). */
  slateTrousers: { layer: 0, cut: (f) => trousers(f, 'slateTrousers', { color: 0x4a4a50, seat: even(0.016), ease: 0.018, shinEase: 0.026, hem: 0.01, cuff: 0.015, waist: 0.01 }) },
  /** Grey striped morning trousers, cut short of the ankle (cast/crow.ts). */
  stripedTrousers: { layer: 0, cut: (f) => trousers(f, 'stripedTrousers', { color: 0x45464c, stripe: 0x9a9ba3, seat: [0.018, 0.017, 0.017], ease: 0.018, shinEase: 0.024, hem: -0.045, cuff: 0.085, waist: 0.02 }) },
  /** Umber trousers, cut short of the ankle (cast/owl.ts). */
  umberTrousers: { layer: 0, cut: (f) => trousers(f, 'umberTrousers', { color: 0x3d2f24, seat: even(0.016), ease: 0.02, shinEase: 0.028, hem: -0.055, cuff: 0.07, waist: 0.01 }) },
  /** Charcoal evening trousers (cast/dragon.ts). */
  eveningTrousers: { layer: 0, cut: (f) => trousers(f, 'eveningTrousers', { color: 0x2c2c33, seat: even(0.016), ease: 0.02, shinEase: 0.028, hem: 0.01, cuff: 0.015, waist: 0.01 }) },

  /** A cream dress shirt: a collar and a front, worn under a jacket (it has no sleeves) (cast/fox.ts). */
  dressShirt: { layer: 1, cut: (f) => shirt(f, 'dressShirt', { color: CREAM_SHIRT, tag: 's', chest: [0.014, 0.012, 0.013], belly: [0.015, 0.01, 0.014], k: 0.06, band: { from: 0.01, to: 0.06, pad: [0.017, 0.02] }, collar: true, tuck: 0.04 }) },
  /** A white evening shirt, worn under a tailcoat (cast/dragon.ts). */
  whiteShirt: { layer: 1, cut: (f) => shirt(f, 'whiteShirt', { color: 0xf0ebe0, tag: 's', chest: even(0.012), belly: even(0.012), k: 0.06, band: { from: 0.005, to: 0.055, pad: [0.016, 0.018] }, collar: true, tuck: 0.06 }) },
  /** A pale shirt with long sleeves, for wearing under a vest (cast/rabbit.ts). */
  oxfordShirt: { layer: 1, cut: (f) => shirt(f, 'oxfordShirt', { color: 0xf0e6cf, tag: 's', chest: even(0.011), belly: even(0.011), k: 0.06, band: { from: 0.005, to: 0.05, pad: [0.016, 0.018] }, collar: true, sleeves: { pad: 0.013, cover: 0.9 }, tuck: 0.05 }) },
  /** A blue-striped shirt with long sleeves (cast/raccoon.ts). */
  stripedShirt: { layer: 1, cut: (f) => shirt(f, 'stripedShirt', { color: 0xece2cc, stripe: 0x6f88ad, tag: 's', chest: even(0.011), belly: even(0.011), k: 0.06, band: { from: 0.005, to: 0.05, pad: [0.016, 0.018] }, collar: true, sleeves: { pad: 0.014, cover: 0.85 }, tuck: 0.05 }) },
  /** A plum roll-neck jumper, worn loose (cast/cat.ts). */
  rollNeck: { layer: 1, cut: (f) => shirt(f, 'rollNeck', { color: 0x5a2a4a, tag: 'k', chest: even(0.02), belly: even(0.022), k: 0.06, band: { from: 0.01, to: 0.065, pad: [0.025, 0.026] }, collar: false, sleeves: { pad: 0.018, cover: 0.95 }, tuck: 0.06, drape: 0.16 }) },
  /** A shirt with its sleeves rolled to mid-forearm (cast/rat.ts). */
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

  /** A pinstripe jacket: lapels, two buttons, padded shoulders, open in a V to the button (cast/fox.ts). */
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
      return {
        name: 'suitJacket', lapels: true, buttons: { count: 2, color: 0xd8c8a0 }, drape: 0.16, prims, color: SUIT, stripe: PIN,
        carve: opening(f, { vee: { up: 0, out: 0.04, r: [0.06, 0.185, 0.1] }, neck: { up: 0.07, r: [0.1, 0.075, 0.1] }, hem: 0.005 }),
      };
    },
  },
  /** A bottle-green smoking jacket: no lapels, three brass buttons, hanging loose (cast/bear.ts). */
  smokingJacket: {
    layer: 2,
    cut: (f) => {
      const prims: Prim[] = [
        ellipsoid('jChest', 'chest', f.chest.c, grow(f.chest.r, even(0.028)), { k: 0.07 }),
        ellipsoid('jBelly', 'spine', f.belly.c, grow(f.belly.r, even(0.028)), { k: 0.07 }),
        ellipsoid('jSkirt', 'hips', [f.hips.c[0], f.hips.c[1] + 0.06, f.hips.c[2]], grow(f.hips.r, [0.03, -0.04, 0.03]), { k: 0.05 }),
        ...sleeves(f.build, f, 0.024, 0.88, 'j'),
      ];
      return {
        name: 'smokingJacket', buttons: { count: 3, color: 0xc9a24a }, drape: 0.2, prims, color: 0x1f4a3a,
        carve: opening(f, { vee: { up: 0, out: 0.06, r: [0.08, 0.21, 0.15] }, neck: { up: 0.11, r: [0.14, 0.085, 0.14] }, hem: -0.01 }),
      };
    },
  },
  /** A tweed jacket with a fleck, lapels and two buttons, its sleeves a little short (cast/owl.ts). */
  tweedJacket: {
    layer: 2,
    cut: (f) => {
      const prims: Prim[] = [
        ellipsoid('jChest', 'chest', f.chest.c, grow(f.chest.r, even(0.027)), { k: 0.06 }),
        ellipsoid('jBelly', 'spine', f.belly.c, grow(f.belly.r, even(0.027)), { k: 0.06 }),
        ellipsoid('jSkirt', 'hips', [f.hips.c[0], f.hips.c[1] + 0.05, f.hips.c[2]], grow(f.hips.r, [0.025, -0.02, 0.025]), { k: 0.04 }),
        ...sleeves(f.build, f, 0.022, 0.7, 'j'),
      ];
      return {
        name: 'tweedJacket', lapels: true, buttons: { count: 2, color: 0x4a3320 }, drape: 0.16, prims, color: 0x5f5a3c, stripe: 0x8c8458,
        carve: opening(f, { vee: { up: 0, out: 0.03, r: [0.065, 0.17, 0.12] }, neck: { up: 0.05, r: [0.13, 0.065, 0.13] }, hem: 0 }),
      };
    },
  },
  /** A black tailcoat: lapels, cut away at the front below the waist so only the tails hang behind (cast/dragon.ts). */
  tailcoat: {
    layer: 2,
    cut: (f) => {
      const b = f.build, tails: V3 = [f.hips.c[0], f.hips.c[1] - 0.06, f.hips.c[2] - 0.05], tailsR = grow(f.hips.r, [0.015, 0.08, 0.005]);
      const prims: Prim[] = [
        ellipsoid('jChest', 'chest', f.chest.c, grow(f.chest.r, even(0.028)), { k: 0.06 }),
        ellipsoid('jBelly', 'spine', f.belly.c, grow(f.belly.r, even(0.028)), { k: 0.06 }),
        // The tails hang behind the hips.
        ellipsoid('jTails', 'hips', tails, tailsR, { k: 0.05 }),
        ...sleeves(b, f, 0.022, 0.9, 'j'),
      ];
      const front = f.chest.c[2] + f.chest.r[2] + 0.027, neck = b.neck + 0.06;
      const waist = f.hips.c[1] + 0.065, ahead = f.hips.c[2] + 0.02, tailEnd = tails[1] - tailsR[1] + 0.03;
      return {
        name: 'tailcoat', lapels: true, buttons: { count: 2, color: 0x2c2c34 }, drape: 0.18, prims, color: 0x1a1a22,
        // Open V at the chest, neck hole, and a front cut away below the waist so only the tails remain.
        carve: (x, y, z) => Math.min(ball(x, y, z, [0, b.shoulder[1], front], [0.062, 0.18, 0.1]), ball(x, y, z, [0, neck, 0], [0.1, 0.075, 0.1]), Math.max(y - waist, ahead - z), y - tailEnd),
      };
    },
  },
  /** An oxblood waistcoat, three brass buttons (cast/rat.ts). */
  waistcoat: { layer: 2, cut: (f) => waistcoat(f, 'waistcoat', OXBLOOD, [0.025, 0.022, 0.024], [0.026, 0.024, 0.026], { count: 3, color: 0xc9a24a }, { vee: { up: 0.01, out: 0.04, r: [0.05, 0.125, 0.09] }, neck: { up: 0.05, r: [0.088, 0.06, 0.088] }, hem: 0.035 }) },
  /** A blue sweater vest, three pale buttons (cast/rabbit.ts). */
  sweaterVest: { layer: 2, cut: (f) => waistcoat(f, 'sweaterVest', 0x5f7f9a, even(0.026), even(0.026), { count: 3, color: 0xf0ead8 }, { vee: { up: 0.03, out: 0.035, r: [0.058, 0.13, 0.1] }, neck: { up: 0.04, r: [0.095, 0.06, 0.095] }, hem: 0.03 }) },
  /** A black waistcoat, four bone buttons (cast/raccoon.ts). */
  blackWaistcoat: { layer: 2, cut: (f) => waistcoat(f, 'blackWaistcoat', 0x1d1b1e, even(0.026), even(0.026), { count: 4, color: 0xd8d2c8 }, { vee: { up: 0.02, out: 0.035, r: [0.06, 0.14, 0.1] }, neck: { up: 0.04, r: [0.105, 0.06, 0.105] }, hem: 0.015 }) },
  /** A mustard waistcoat, four black buttons, cut high at the neck (cast/crow.ts). */
  mustardWaistcoat: { layer: 2, cut: (f) => waistcoat(f, 'mustardWaistcoat', 0xb98a2e, [0.017, 0.018, 0.018], even(0.02), { count: 4, color: 0x1a1a1e }, { vee: { up: 0.01, out: 0.015, r: [0.055, 0.15, 0.09] }, neck: { up: 0.07, r: [0.1, 0.07, 0.1] }, hem: 0.07 }) },

  /** An oxblood cravat: a band round the neck and a knot at the throat, over whatever is worn beneath (cast/crow.ts). */
  cravat: {
    layer: 3,
    cut: (f) => {
      const n = f.neck;
      const prims: Prim[] = [
        capsule('cBand', 'neck', [0, n.a[1] + 0.02, n.a[2] + 0.005], [0, n.a[1] + 0.06, n.a[2] + 0.01], n.r[0] + 0.018, n.r[1] + 0.021, { k: 0.02 }),
        ellipsoid('cKnot', 'chest', [0, f.build.neck - 0.015, n.a[2] + n.r[0] + 0.035], [0.046, 0.052, 0.03], { k: 0.02 }),
      ];
      return { name: 'cravat', prims, color: OXBLOOD };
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
