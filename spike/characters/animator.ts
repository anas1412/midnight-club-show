// Poses a guest's skeleton every frame: idle, walk, sit, look, tail and ears, and when to blink.
// Port of src/characters/animator.ts to Babylon math, same behaviour and the same Motion. It
// writes the rig's TransformNodes (position, rotationQuaternion); their linked bones follow.
//
// Gait, IK, gaze, tail and the ear springs are procedural and stay in code: each frame's pose is
// worked out from this frame's motion. The blink is a fixed clip, so it is a Babylon AnimationGroup
// (face.ts); this only decides when it plays, on the game's own uneven schedule.
import { Clamp, Lerp, Quaternion, Vector3 } from '@babylonjs/core';
import type { Motion } from '../../src/characters/animator';
import { Spring } from '../../src/characters/springs';
import type { Anatomy } from './anatomy';
import type { Face } from './face';
import { solveLeg } from './ik';
import type { Rig } from './rig';

export type { Motion };

/** Frame-rate independent smoothing factor for a rate (1/s): the fraction of the way to go this frame. */
const damp = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

const AX = Vector3.Right(), AY = Vector3.Up(), AZ = new Vector3(0, 0, 1);
const qa = new Quaternion(), qb = new Quaternion(), qc = new Quaternion();

/**
 * three.js's Euler 'XYZ' as a quaternion: its matrix is Rx·Ry·Rz, so the quaternion is qx·qy·qz.
 * Babylon's Quaternion.FromEulerAngles is Y-X-Z order (it calls RotationYawPitchRollToRef), so it
 * is composed here instead. Babylon's multiplyToRef is the Hamilton product `this · q`, as three's
 * multiply is (both checked in their sources), and both rotate vectors the same way.
 */
export function eulerXYZ(x: number, y: number, z: number, out: Quaternion): Quaternion {
  Quaternion.RotationAxisToRef(AX, x, qa);
  Quaternion.RotationAxisToRef(AY, y, qb);
  Quaternion.RotationAxisToRef(AZ, z, qc);
  return qa.multiplyToRef(qb, out).multiplyInPlace(qc);
}

const q1 = new Quaternion(), q2 = new Quaternion(), qHips = new Quaternion();
const qUpper = new Quaternion(), qLower = new Quaternion(), qFoot = new Quaternion();
const hip = new Vector3(), target = new Vector3(), pole = new Vector3(), v = new Vector3();
const TAU = Math.PI * 2;
/** A seated tail's sweep round to the side, in radians, for each unit of a seat's curl, and at most. */
const CURL_EACH = 1.4, CURL_MOST = 1.9;

export class Animator {
  private time = 0;
  private phase = 0;
  private walk = 0;
  private sit = 0;
  private sway = 0;
  private blinkIn = 2;
  private blinked = false;
  private gazeYaw = 0;
  private gazePitch = 0;
  private halfWidth: number;
  private tailLag = new Spring(60, 9);
  private earLag = new Spring(120, 10);
  private bounce = new Spring(90, 8);

  constructor(private rig: Rig, private spec: Anatomy, private face: Face) {
    this.halfWidth = rig.rest('armL').x * 1.42;
  }

  /** The rotation of bone `name`'s node, to be written. */
  private q(name: string): Quaternion {
    return this.rig.node(name).rotationQuaternion!;
  }

  update(dt: number, m: Motion): void {
    const { rig, spec } = this;
    this.time += dt;
    const t = this.time;
    this.walk = Lerp(this.walk, Clamp(m.speed / 0.9, 0, 1), damp(9, dt));
    this.sit = Lerp(this.sit, m.seated ? 1 : 0, damp(7, dt));
    const walk = this.walk * (1 - this.sit), sit = this.sit * this.sit * (3 - 2 * this.sit);
    const stride = 0.12 + 0.07 * m.speed;
    this.phase = (this.phase + (dt * TAU * m.speed) / (4 * stride)) % TAU;
    const ph = this.phase, breath = Math.sin(t * 1.7);

    // Hips carry the whole body.
    const rest = rig.rest('hips');
    const standY = rest.y - walk * 0.025 + walk * 0.02 * Math.cos(2 * ph) + 0.003 * breath;
    const sitY = m.seatHeight + spec.seatRise + (rest.y - rig.rest('thighL').y);
    const hips = rig.node('hips');
    hips.position.set(walk * 0.014 * Math.sin(ph), Lerp(standY, sitY, sit), 0);
    eulerXYZ(-0.14 * sit + walk * 0.07, walk * 0.1 * Math.sin(ph), walk * 0.04 * Math.cos(ph), qHips);
    this.q('hips').copyFrom(qHips);
    eulerXYZ(0.02 * breath + sit * 0.06, 0, 0, this.q('spine'));
    eulerXYZ(0.015 * breath + sit * 0.06, -walk * 0.16 * Math.sin(ph), 0, this.q('chest'));

    // Head follows the gaze and nothing else: it does not look about on its own.
    this.gazeYaw = Lerp(this.gazeYaw, Clamp(m.gazeYaw, -1.1, 1.1), damp(5, dt));
    this.gazePitch = Lerp(this.gazePitch, Clamp(m.gazePitch, -0.45, 0.5), damp(5, dt));
    const nod = m.talking * 0.07 * Math.sin(t * 11) * Math.sin(t * 3.1);
    eulerXYZ(this.gazePitch * 0.35, this.gazeYaw * 0.4, 0, this.q('neck'));
    eulerXYZ(this.gazePitch * 0.5 + nod - walk * 0.04, this.gazeYaw * 0.45, 0, this.q('head'));
    this.face.setGaze(this.gazeYaw * 0.15, this.gazePitch * 0.15);

    // Ears sweep back with speed and flick now and then. The flick shares the ear's one rotation
    // with its spring, so it is worked out here with it rather than played as a separate clip.
    const flick = Math.max(0, Math.sin(t * 0.83 + 2)) ** 24 * 0.35;
    const ear = this.earLag.update(-walk * 0.3 - this.bounce.update(walk * Math.cos(2 * ph), dt) * 0.08, dt);
    if (rig.has('earL')) {
      eulerXYZ(ear, 0, -flick, this.q('earL'));
      eulerXYZ(ear, 0, flick * 0.4, this.q('earR'));
    }

    // Arms: hang at the sides, swing opposite the legs, rest on the lap when seated.
    for (const side of [1, -1] as const) {
      const s = side === 1 ? 'L' : 'R';
      // In a seat too narrow for the shoulders, the elbows come forward and the hands meet on the lap.
      const tuck = sit * Clamp((this.halfWidth - (m.seatWidth ?? 1) + 0.09) / 0.12, 0, 1);
      const swing = side * 0.55 * Math.cos(ph) * walk + 0.02 * Math.sin(t * 1.7 + side) - sit * 0.2 - tuck * 0.28;
      eulerXYZ(swing, 0, -side * (0.99 - sit * 0.1 + tuck * 0.12), this.q(`arm${s}`));
      const bend = 0.22 + walk * (0.35 + 0.3 * Math.max(0, -side * Math.cos(ph))) + sit * 0.78 + tuck * 0.12;
      eulerXYZ(0, -side * bend, 0, this.q(`fore${s}`));
      eulerXYZ(0, -side * 0.15, 0, this.q(`hand${s}`));
    }

    // Legs: place each foot, then solve the knee.
    const legs = spec.legs;
    for (const side of [1, -1] as const) {
      const s = side === 1 ? 'L' : 'R';
      rig.rest(`thigh${s}`).subtractToRef(rest, hip).applyRotationQuaternionInPlace(qHips).addInPlace(hips.position);
      const f = (ph + (side === 1 ? 0 : Math.PI)) % TAU;
      let z: number, lift = 0, pitch = 0;
      if (f < Math.PI) z = stride * (1 - (2 * f) / Math.PI);
      else {
        const u = (f - Math.PI) / Math.PI;
        z = -stride * Math.cos(Math.PI * u);
        lift = Math.sin(Math.PI * u) * (0.05 + 0.03 * m.speed);
        pitch = 0.45 * Math.sin(TAU * u);
      }
      target.set(side * legs.hipWidth, legs.ankle + lift * walk, z * walk);
      v.set(side * (legs.hipWidth + 0.015), hip.y - 0.045, hip.z + (legs.thigh + legs.shin) * 0.93);
      Vector3.LerpToRef(target, v, sit, target);
      pole.set(0, sit, 1);
      solveLeg(hip, target, pole, legs.thigh, legs.shin, qUpper, qLower);
      // Each bone's rotation relative to its parent: the inverse of the parent's (a conjugate, for a unit quaternion) times its own.
      qHips.conjugateToRef(q1).multiplyToRef(qUpper, this.q(`thigh${s}`));
      qUpper.conjugateToRef(q1).multiplyToRef(qLower, this.q(`shin${s}`));
      eulerXYZ(Lerp(pitch * walk, -1.15, sit), 0, 0, qFoot);
      qLower.conjugateToRef(q1).multiplyToRef(qFoot, this.q(`foot${s}`));
    }

    // Tail: sways on its own, trails behind a turn, and curls round to the side on a seat.
    this.sway += dt * (1.3 + walk * 5);
    const lag = this.tailLag.update(Clamp(-m.turn * 0.16, -0.5, 0.5), dt);
    const sweep = Math.sign(m.tailCurl) * Math.min(CURL_MOST, CURL_EACH * Math.abs(m.tailCurl));
    const along = spec.tailBones > 1 ? (sweep * 0.5) / (spec.tailBones - 1) : 0;
    for (let i = 0; i < spec.tailBones; i++) {
      const wave = (0.06 + walk * 0.07) * Math.sin(this.sway - i * 0.75) * (1 - sit * 0.6);
      const curl = sit * (i === 0 ? (spec.tailBones > 1 ? sweep * 0.5 : sweep) : along);
      eulerXYZ(i === 0 ? sit * (spec.tailSeat ?? -0.1) + (m.tailLift ?? 0) : 0, wave + lag * 0.6 + curl, 0, q2);
      this.q(`tail${i}`).copyFrom(q2);
    }

    // Blink at uneven intervals: the clip itself (a quick close, a slower open) is the face's.
    this.blinkIn -= dt;
    if (this.blinkIn <= 0 && !this.blinked) { this.face.blink(); this.blinked = true; }
    if (this.blinkIn < -0.2) { this.blinkIn = 2 + 3.5 * Math.abs(Math.sin(t * 12.9898)); this.blinked = false; }
  }
}
