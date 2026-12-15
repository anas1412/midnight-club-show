// Arms and legs as shapes, and the sleeves and trouser legs cut over them. Plain arithmetic on the
// build, shared by the game's cast and the Babylon build's wardrobe.
import { capsule, type Prim } from '../sdf';
import { along, mirror, SIDES, type Build } from './types';

/** How a guest's arms and legs are shaped and coloured. */
export interface LimbLook {
  color: number; hand: number; foot: number;
  /** Radii at the shoulder, elbow and wrist. */
  arm: [number, number, number];
  /** Radii at the hip, knee and ankle. */
  leg: [number, number, number];
  handR: number; footR: number; footLen: number;
  fur: number; pawFur: number;
}

/** Arms, hands, legs and feet. */
export function limbs(b: Build, l: LimbLook): Prim[] {
  const p: Prim[] = [];
  for (const [s, side] of SIDES) {
    const sh = mirror(b.shoulder, side), elbow = along(sh, side, b.upperArm), wrist = along(elbow, side, b.foreArm);
    const x = side * b.hipX;
    p.push(
      capsule(`arm${s}`, `arm${s}`, sh, elbow, l.arm[0], l.arm[1], { color: l.color, fur: l.fur, k: 0.05 }),
      capsule(`fore${s}`, `fore${s}`, elbow, wrist, l.arm[1], l.arm[2], { color: l.color, fur: l.fur * 0.9, k: 0.03 }),
      capsule(`hand${s}`, `hand${s}`, along(wrist, side, 0.01), along(wrist, side, l.handR * 1.9), l.handR * 0.95, l.handR, { color: l.hand, fur: l.pawFur, k: 0.03 }),
      capsule(`thigh${s}`, `thigh${s}`, [x, b.hipY, 0], [x, b.kneeY, 0], l.leg[0], l.leg[1], { color: l.color, fur: l.fur, k: 0.05 }),
      capsule(`shin${s}`, `shin${s}`, [x, b.kneeY, 0], [x, b.ankleY, 0], l.leg[1], l.leg[2], { color: l.color, fur: l.fur * 0.85, k: 0.03 }),
      capsule(`foot${s}`, `foot${s}`, [x, l.footR + 0.002, -0.01], [x, l.footR * 0.88 + 0.002, l.footLen], l.footR, l.footR * 0.86, { color: l.foot, fur: l.pawFur, k: 0.03 }),
    );
  }
  return p;
}

/** Sleeves `pad` thick that cover `cover` of the forearm (0 stops at the elbow, 1 reaches the wrist). */
export function sleeves(b: Build, l: Pick<LimbLook, 'arm'>, pad: number, cover: number, tag = 's'): Prim[] {
  const p: Prim[] = [];
  for (const [s, side] of SIDES) {
    const sh = mirror(b.shoulder, side), elbow = along(sh, side, b.upperArm);
    p.push(capsule(`${tag}Arm${s}`, `arm${s}`, sh, elbow, l.arm[0] + pad, l.arm[1] + pad, { k: 0.05 }));
    if (cover > 0) p.push(capsule(`${tag}Fore${s}`, `fore${s}`, elbow, along(elbow, side, b.foreArm * cover), l.arm[1] + pad, l.arm[1] + (l.arm[2] - l.arm[1]) * cover + pad, { k: 0.03 }));
  }
  return p;
}

/** Trouser legs `pad` thick, down to a hem at height `hem`. */
export function trouserLegs(b: Build, l: Pick<LimbLook, 'leg'>, pad: number, hem: number): Prim[] {
  const p: Prim[] = [];
  for (const [s, side] of SIDES) {
    const x = side * b.hipX;
    p.push(
      capsule(`tThigh${s}`, `thigh${s}`, [x, b.hipY, 0], [x, b.kneeY, 0], l.leg[0] + pad, l.leg[1] + pad, { k: 0.05 }),
      capsule(`tShin${s}`, `shin${s}`, [x, b.kneeY, 0], [x, hem, 0], l.leg[1] + pad, l.leg[2] + pad + 0.008, { k: 0.03 }),
    );
  }
  return p;
}
