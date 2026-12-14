import { Euler, Quaternion, Vector3 } from 'three';
import { clamp, damp, lerp } from '../core/math';
import type { Face } from './face';
import { solveLeg } from './ik';
import type { Rig } from './rig';
import type { CharacterSpec } from './spec';
import { Spring } from './springs';

/** What the character is doing this frame. */
export interface Motion {
  /** Ground speed, metres a second. */
  speed: number;
  /** Turning rate, radians a second. */
  turn: number;
  seated: boolean;
  /** Height of the cushion top, when seated. */
  seatHeight: number;
  /** Which way the tail curls on the seat: positive to the right. */
  tailCurl: number;
  /** Half the clear width of the seat; arms tuck in front of the body when it is narrower than the guest. */
  seatWidth?: number;
  /** Where to look, relative to the body: yaw and pitch in radians. */
  gazeYaw: number;
  gazePitch: number;
  /** 0..1, how much the character is speaking. */
  talking: number;
  /** How much the ground behind rises, in radians: the tail is lifted by as much, to stay off the steps. */
  tailLift?: number;
}

const e = new Euler(), q1 = new Quaternion(), q2 = new Quaternion(), qHips = new Quaternion();
const qUpper = new Quaternion(), qLower = new Quaternion(), qFoot = new Quaternion();
const hip = new Vector3(), target = new Vector3(), pole = new Vector3(), v = new Vector3();
const rot = (x: number, y: number, z: number, out: Quaternion): Quaternion => out.setFromEuler(e.set(x, y, z, 'XYZ'));
const TAU = Math.PI * 2;
/** A seated tail's sweep round to the side, in radians, for each unit of a seat's curl, and at most: about to the sitter's side, never round in front. */
const CURL_EACH = 1.4, CURL_MOST = 1.9;

/** Poses the skeleton every frame: idle, walk, sit, look, blink, tail and ears. */
export class Animator {
  private time = 0;
  private phase = 0;
  private walk = 0;
  private sit = 0;
  private sway = 0;
  private blinkIn = 2;
  private blink = 0;
  private gazeYaw = 0;
  private halfWidth: number;
  private gazePitch = 0;
  private tailLag = new Spring(60, 9);
  private earLag = new Spring(120, 10);
  private bounce = new Spring(90, 8);

  constructor(private rig: Rig, private spec: CharacterSpec, private face: Face) {
    this.halfWidth = rig.rest('armL').x * 1.42;
  }

  update(dt: number, m: Motion): void {
    const { rig, spec } = this;
    this.time += dt;
    const t = this.time;
    this.walk = lerp(this.walk, clamp(m.speed / 0.9, 0, 1), damp(9, dt));
    this.sit = lerp(this.sit, m.seated ? 1 : 0, damp(7, dt));
    const walk = this.walk * (1 - this.sit), sit = this.sit * this.sit * (3 - 2 * this.sit);
    const stride = 0.12 + 0.07 * m.speed;
    this.phase = (this.phase + (dt * TAU * m.speed) / (4 * stride)) % TAU;
    const ph = this.phase, breath = Math.sin(t * 1.7);

    // Hips carry the whole body.
    const rest = rig.rest('hips');
    const standY = rest.y - walk * 0.025 + walk * 0.02 * Math.cos(2 * ph) + 0.003 * breath;
    const sitY = m.seatHeight + spec.seatRise + (rest.y - rig.rest('thighL').y);
    const hips = rig.bone('hips');
    hips.position.set(walk * 0.014 * Math.sin(ph), lerp(standY, sitY, sit), 0);
    rot(-0.14 * sit + walk * 0.07, walk * 0.1 * Math.sin(ph), walk * 0.04 * Math.cos(ph), qHips);
    hips.quaternion.copy(qHips);
    rot(0.02 * breath + sit * 0.06, 0, 0, rig.bone('spine').quaternion);
    rot(0.015 * breath + sit * 0.06, -walk * 0.16 * Math.sin(ph), 0, rig.bone('chest').quaternion);

    // Head follows the gaze and nothing else: it does not look about on its own.
    this.gazeYaw = lerp(this.gazeYaw, clamp(m.gazeYaw, -1.1, 1.1), damp(5, dt));
    this.gazePitch = lerp(this.gazePitch, clamp(m.gazePitch, -0.45, 0.5), damp(5, dt));
    const nod = m.talking * 0.07 * Math.sin(t * 11) * Math.sin(t * 3.1);
    rot(this.gazePitch * 0.35, this.gazeYaw * 0.4, 0, rig.bone('neck').quaternion);
    rot(this.gazePitch * 0.5 + nod - walk * 0.04, this.gazeYaw * 0.45, 0, rig.bone('head').quaternion);
    this.face.setGaze(this.gazeYaw * 0.15, this.gazePitch * 0.15);

    // Ears sweep back with speed and flick now and then.
    const flick = Math.max(0, Math.sin(t * 0.83 + 2)) ** 24 * 0.35;
    const ear = this.earLag.update(-walk * 0.3 - this.bounce.update(walk * Math.cos(2 * ph), dt) * 0.08, dt);
    if (rig.has('earL')) {
      rot(ear, 0, -flick, rig.bone('earL').quaternion);
      rot(ear, 0, flick * 0.4, rig.bone('earR').quaternion);
    }

    // Arms: hang at the sides, swing opposite the legs, rest on the lap when seated.
    for (const side of [1, -1] as const) {
      const s = side === 1 ? 'L' : 'R';
      // In a seat too narrow for the shoulders, the elbows come forward of the chair's sides and
      // the hands meet on the lap, so no arm passes through an armrest or a wing.
      const tuck = sit * clamp((this.halfWidth - (m.seatWidth ?? 1) + 0.09) / 0.12, 0, 1);
      const swing = side * 0.55 * Math.cos(ph) * walk + 0.02 * Math.sin(t * 1.7 + side) - sit * 0.2 - tuck * 0.28;
      rot(swing, 0, -side * (0.99 - sit * 0.1 + tuck * 0.12), rig.bone(`arm${s}`).quaternion);
      const bend = 0.22 + walk * (0.35 + 0.3 * Math.max(0, -side * Math.cos(ph))) + sit * 0.78 + tuck * 0.12;
      rot(0, -side * bend, 0, rig.bone(`fore${s}`).quaternion);
      rot(0, -side * 0.15, 0, rig.bone(`hand${s}`).quaternion);
    }

    // Legs: place each foot, then solve the knee.
    const legs = spec.legs;
    for (const side of [1, -1] as const) {
      const s = side === 1 ? 'L' : 'R';
      hip.copy(rig.rest(`thigh${s}`)).sub(rest).applyQuaternion(qHips).add(hips.position);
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
      target.lerp(v, sit);
      pole.set(0, sit, 1);
      solveLeg(hip, target, pole, legs.thigh, legs.shin, qUpper, qLower);
      rig.bone(`thigh${s}`).quaternion.copy(q1.copy(qHips).invert()).multiply(qUpper);
      rig.bone(`shin${s}`).quaternion.copy(q1.copy(qUpper).invert()).multiply(qLower);
      rot(lerp(pitch * walk, -1.15, sit), 0, 0, qFoot);
      rig.bone(`foot${s}`).quaternion.copy(q1.copy(qLower).invert()).multiply(qFoot);
    }

    // Tail: sways on its own, trails behind a turn, and curls round to the side on a seat.
    this.sway += dt * (1.3 + walk * 5);
    const lag = this.tailLag.update(clamp(-m.turn * 0.16, -0.5, 0.5), dt);
    // On a seat the tail sweeps round to the sitter's side, never further: the whole sweep is set by
    // the seat, and shared out along however many bones the tail has, so a long tail curls more
    // gently instead of further. Half of it at the root, the rest evenly along.
    const sweep = Math.sign(m.tailCurl) * Math.min(CURL_MOST, CURL_EACH * Math.abs(m.tailCurl));
    const along = spec.tailBones > 1 ? (sweep * 0.5) / (spec.tailBones - 1) : 0;
    for (let i = 0; i < spec.tailBones; i++) {
      const wave = (0.06 + walk * 0.07) * Math.sin(this.sway - i * 0.75) * (1 - sit * 0.6);
      const curl = sit * (i === 0 ? (spec.tailBones > 1 ? sweep * 0.5 : sweep) : along);
      rot(i === 0 ? sit * (spec.tailSeat ?? -0.1) + (m.tailLift ?? 0) : 0, wave + lag * 0.6 + curl, 0, q2);
      rig.bone(`tail${i}`).quaternion.copy(q2);
    }

    // Blink: a quick close and a slower open, at uneven intervals.
    this.blinkIn -= dt;
    if (this.blinkIn < -0.2) this.blinkIn = 2 + 3.5 * Math.abs(Math.sin(t * 12.9898));
    const since = -this.blinkIn;
    this.blink = since < 0 ? 0 : since < 0.07 ? since / 0.07 : Math.max(0, 1 - (since - 0.07) / 0.13);
    this.face.setBlink(this.blink);
  }
}
