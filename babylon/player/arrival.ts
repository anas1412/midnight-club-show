// The way in and the way out (src/main.ts streetCamera, startWalk, enterHouse, leaveHouse, walkOn,
// finishWalk): the title on the street, with the camera coming up the garden path to the door and
// your guest waiting on the step; the walk in through the front door; and, from the house, the walk
// back down the stairs, across the hall and out onto the step, the camera going out ahead of them.
//
// The Babylon build walks with Havok's character controller, so the walks here only steer: each
// frame steer() gives the direction to the next point of the way (src/player/doorway.ts wayIn), as
// babylon/main.ts's own routes do, and the controller walks it, stairs and all. The door opens ahead
// of the walker and shuts once they are clear (world/door.ts), never on them or on the camera.
//
// The cameras: on the street the build's FreeCamera, framed here; walking, Babylon's FollowCamera,
// which glides from wherever it is put on its own (`bearing` says where round the walker it should
// be); going out, the FreeCamera again from the doorway on, along a Catmull-Rom path (Babylon Curve3
// and Path3D) out through the doorway to the door's framing.
import { Curve3, Path3D, Vector3, type FreeCamera, type Scene } from '@babylonjs/core';
import { angleDelta, damp, smoothstep } from '../../src/core/math';
import { wayIn, type Point } from '../../src/player/doorway';
import { WALK } from '../../src/player/tuning';
import { DOOR, PORCH, STAIR_PATH, STAIRS, UP } from '../../src/world/layout';
import { ARRIVE, ARRIVE_SECONDS, backFor, DOOR_SHOT, FRONT, GUEST_SHOT, INNER, INSIDE_DOOR, type Framing } from '../../src/world/street';
import type { Doorway } from '../world/door';

/** Where the arrival is: on the street (the title), walking in, walking out, or in the house. */
export type Stage = 'street' | 'in' | 'out' | 'house';
/** What a walk ended in: in the house (go to the room), or back out on the step (the title again). */
export type Ended = 'inside' | 'outside';

/** The walker as the controller has them this frame, and the camera in use. */
export interface Walker {
  /** Where their feet are. */
  feet: Vector3;
  /** Where the camera follows them from: the FollowCamera's anchor over their head. */
  head: Vector3;
  /** The camera in use, where it is. */
  eye: Vector3;
  /**
   * Whether that camera is on the spring arm (the FollowCamera, babylon/main.ts arm()). The arm stops
   * short of the door's leaf, so the door never waits for it: waiting made a loop, the opening leaf
   * pulling the camera out of its swing, the door shutting, the arm letting the camera back in.
   */
  armed: boolean;
}

export interface Arrival {
  readonly stage: Stage;
  /** Which camera shows the moment: 'street', the FreeCamera this module frames; 'follow', the FollowCamera behind the walker. */
  readonly camera: 'street' | 'follow';
  /** Where round the walker the FollowCamera should be while walking (radians, world; FollowCamera.rotationOffset in degrees), or null. */
  readonly bearing: number | null;
  /** The way the walker should turn to while standing (yaw, 0 faces +Z), or null to leave them be. */
  readonly facing: number | null;
  /** How fast the walker walks while steered, m/s. */
  readonly pace: number;
  /** Where the walker waits on the street: on the step beside the door (src/world/layout.ts PORCH), feet on the step. */
  readonly porch: Vector3;
  /** Where the 'Step inside' prompt hangs on the street, and the 'Leave' prompt at the door inside (src/main.ts). */
  readonly prompts: { stepInside: Vector3; leave: Vector3 };
  /** Back to the street from the start: the camera comes up the path from the gate again (src/main.ts arrival = 0). */
  restart(): void;
  /** From the step, in through the front door to just inside it. */
  enter(): void;
  /** From where the walker stands in the house (down the stairs first, from upstairs), out of the front door onto the step. */
  leave(feet: Vector3): void;
  /** The direction to walk in now, flat and of length 1, or null to stand. */
  steer(feet: Vector3): Vector3 | null;
  /** Whether a walker standing at `feet` is in the hall at the front door, where E leaves (src/main.ts atDoor()). */
  atDoor(feet: Vector3): boolean;
  /** Once a frame, after the controller has moved: the door, the cameras, the walk's end. Returns how a walk ended, on the frame it ends. */
  update(dt: number, time: number, walker: Walker): Ended | null;
}

/** How long after setting off the walker starts to move: the door gets going first (src/main.ts walkOn). */
const SET_OFF = { in: 0.45, out: 0.3 };
/** How close to a point of the way counts as there, metres (as babylon/main.ts's routes). */
const REACHED = 0.12;
/** Seconds the camera takes out through the doorway to the step (src/main.ts: dt / 3). */
const OUT_SECONDS = 3;

/** The game's camera on the street (src/main.ts streetCamera) on `camera`, framing the house front for the window's shape. */
function framing(f: Framing, camera: FreeCamera, scene: Scene, out: { from: Vector3; at: Vector3 }): { from: Vector3; at: Vector3 } {
  const back = backFor(f, camera.fov, scene.getEngine().getAspectRatio(camera)) + f.extra;
  out.from.set(f.from.x, f.from.y, FRONT + back);
  out.at.set(f.at.x, f.at.y, f.at.z);
  return out;
}

/**
 * The arrival, on `camera` (the build's FreeCamera: the look's post-processes are on it) and the
 * front door's `doorway`. It starts on the street, the camera at the gate.
 */
export function arrival(scene: Scene, camera: FreeCamera, doorway: Doorway): Arrival {
  let stage: Stage = 'street';
  let cameraIn: 'street' | 'follow' = 'street';
  // The street's framing: where it is now, where it is going, and how far up the path the camera has come.
  const shot = { from: new Vector3(), at: new Vector3() }, wanted = { from: new Vector3(), at: new Vector3() };
  const arriveFrom = new Vector3(ARRIVE.from.x, ARRIVE.from.y, ARRIVE.from.z), arriveAt = new Vector3(ARRIVE.at.x, ARRIVE.at.y, ARRIVE.at.z);
  let came = 0, shotReady = false;
  const lookAt = new Vector3();
  // The walk.
  let path: Point[] = [], next = 1, t = 0, arrived = 0, bearing: number | null = null, facing: number | null = null;
  let way: 'in' | 'out' = 'in';
  /** Going out: the camera's way out through the doorway, once the walker nears the door, and how far along it is. */
  let out: Path3D | null = null, outT = 0;

  /** The street's camera: toward the framing of the guest on the step, with a slow breathing drift. */
  const streetCamera = (dt: number, time: number): void => {
    framing(GUEST_SHOT, camera, scene, wanted);
    if (!shotReady) { shot.from.copyFrom(wanted.from); shot.at.copyFrom(wanted.at); shotReady = true; }
    const k = damp(2.2, dt);
    Vector3.LerpToRef(shot.from, wanted.from, k, shot.from);
    Vector3.LerpToRef(shot.at, wanted.at, k, shot.at);
    came = Math.min(1, came + dt / ARRIVE_SECONDS);
    const a = smoothstep(0, 1, came);
    Vector3.LerpToRef(arriveFrom, shot.from, a, camera.position);
    Vector3.LerpToRef(arriveAt, shot.at, a, lookAt);
    camera.position.x += Math.sin(time * 0.21) * 0.05;
    camera.position.y += Math.sin(time * 0.17 + 1) * 0.025;
    camera.setTarget(lookAt);
  };

  const walk = (w: 'in' | 'out', points: Point[]): void => {
    way = w;
    stage = w;
    path = points;
    next = 1;
    t = 0; arrived = 0; out = null; outT = 0;
    bearing = null;
    facing = null;
  };
  const done = (): boolean => next >= path.length;
  /** How far the walker is along the leg they are on, metres from its start. */
  const alongLeg = (feet: Vector3): number => {
    const a = path[next - 1], b = path[Math.min(next, path.length - 1)];
    const lx = b.x - a.x, lz = b.z - a.z, len = Math.hypot(lx, lz);
    return len > 0 ? ((feet.x - a.x) * lx + (feet.z - a.z) * lz) / len : 0;
  };
  /** The way of the leg the walker is on (yaw). */
  const legYaw = (): number => {
    const a = path[Math.max(0, Math.min(next, path.length - 1) - 1)], b = path[Math.min(next, path.length - 1)];
    return Math.atan2(b.x - a.x, b.z - a.z);
  };

  return {
    get stage() { return stage; },
    get camera() { return cameraIn; },
    get bearing() { return bearing; },
    get facing() { return facing; },
    pace: WALK,
    porch: new Vector3(PORCH.x, 0, PORCH.z),
    prompts: { stepInside: new Vector3(0.33, 1.05, FRONT + 0.05), leave: new Vector3(0.33, 1.05, INNER - 0.05) },
    restart() { came = 0; },
    enter() {
      walk('in', wayIn({ x: PORCH.x, z: PORCH.z }, INSIDE_DOOR, INNER));
      // The FollowCamera takes over from where the street's camera is, and glides in behind.
      cameraIn = 'follow';
    },
    leave(feet) {
      const from: Point = { x: feet.x, z: feet.z, y: feet.y };
      // Down the stairs first, from the cinema or from part way (src/main.ts climb('down')).
      const down: Point[] = [];
      if (feet.y > 0.05) {
        const stairs = STAIR_PATH.map((p) => ({ ...p })).reverse();
        down.push(...(feet.y > UP - 0.2 ? stairs : stairs.filter((p) => (p.y ?? 0) < feet.y - 0.01)));
      }
      const foot = down.length ? down[down.length - 1] : from;
      // From the foot of the stairs, round the end of the first flight before heading for the door.
      const round: Point[] = foot.x > STAIRS.first.x0 - 0.6 && foot.z < STAIRS.first.z0 + 0.4 ? [{ x: STAIRS.first.x0 - 0.6, z: STAIRS.first.z0 - 0.3 }] : [];
      walk('out', [from, ...down, ...round, { x: 0, z: INNER - 0.6 }, { x: 0, z: INNER + 0.9 }, { x: PORCH.x, z: PORCH.z }]);
      cameraIn = 'follow';
    },
    steer(feet) {
      if (stage !== 'in' && stage !== 'out') return null;
      if (t < SET_OFF[way]) return null;
      while (!done()) {
        const p = path[next];
        const d = new Vector3(p.x - feet.x, 0, p.z - feet.z);
        if (d.length() >= REACHED) return d.normalize();
        next++;
      }
      return null;
    },
    atDoor: (feet) => feet.y < 0.5 && Math.abs(feet.x) < DOOR.w * 0.8 && feet.z > INNER - 0.95 && feet.z < INNER,
    update(dt, time, { feet, head, eye, armed }) {
      // What the door must not shut on: the walker, and a camera not kept off the leaf by the arm.
      const clear = armed ? [feet] : [feet, eye];
      if (stage === 'street') {
        doorway.want(false, clear);
        streetCamera(dt, time);
        // Your guest waits on the step beside the door, turned to the camera.
        facing = Math.atan2(camera.position.x - feet.x, camera.position.z - feet.z);
        return null;
      }
      if (stage === 'house') {
        doorway.want(false, clear);
        return null;
      }
      t += dt;
      if (done()) arrived += dt;
      const last = next >= path.length - 1;
      // The door opens ahead of whoever goes through it, and shuts once they are 0.35 m along the last leg.
      const clearOfDoor = done() || (last && alongLeg(feet) >= 0.35);
      doorway.want(way === 'in' ? !clearOfDoor : feet.z > INNER - 2 && !clearOfDoor, clear);
      // Turned to face down the hall at the end of the way in; back toward the camera at the end of the way out.
      facing = arrived > 0 ? (way === 'in' ? Math.PI : Math.atan2(eye.x - feet.x, eye.z - feet.z)) : null;

      if (way === 'in') {
        // The FollowCamera behind the walker, swinging round as they turn: from where the street's camera was, at first.
        const behind = legYaw() + Math.PI;
        bearing = bearing === null ? Math.atan2(eye.x - head.x, eye.z - head.z) : bearing;
        bearing += angleDelta(bearing, behind) * damp(3, dt);
        if (arrived > 0.6) { stage = 'house'; bearing = null; facing = null; return 'inside'; }
        return null;
      }
      // Out: behind the walker, more slowly on the stairs, until near the door; then the street's
      // camera goes out ahead through the doorway to the step.
      if (!out && feet.z > INNER - 1.1) {
        const end = framing(DOOR_SHOT, camera, scene, { from: new Vector3(), at: new Vector3() });
        const curve = Curve3.CreateCatmullRomSpline([eye.clone(), new Vector3(0, 1.6, INNER - 0.2), new Vector3(0.2, 1.5, FRONT + 1.2), end.from], 24, false);
        out = new Path3D(curve.getPoints());
        camera.position.copyFrom(eye);
        camera.setTarget(head);
        cameraIn = 'street';
        bearing = null;
      }
      if (!out) {
        const onStairs = feet.y > 0.05;
        bearing = bearing === null ? Math.atan2(eye.x - head.x, eye.z - head.z) : bearing;
        bearing += angleDelta(bearing, legYaw() + Math.PI) * damp(onStairs ? 2.2 : 3, dt);
        return null;
      }
      outT = Math.min(1, outT + dt / OUT_SECONDS);
      const u = smoothstep(0, 1, outT);
      camera.position.copyFrom(out.getPointAt(u));
      framing(DOOR_SHOT, camera, scene, wanted);
      Vector3.LerpToRef(head, wanted.at, smoothstep(0.55, 1, u), lookAt);
      camera.setTarget(lookAt);
      if (u >= 1 && arrived > 0.5 && doorway.progress === 0) {
        // Out on the step with the door shut behind: the street's framing carries on from here.
        stage = 'street';
        facing = null;
        shot.from.copyFrom(camera.position); shot.at.copyFrom(lookAt); shotReady = true;
        came = 1;
        return 'outside';
      }
      return null;
    },
  };
}
