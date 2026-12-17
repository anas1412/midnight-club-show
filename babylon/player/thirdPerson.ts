// The game's third-person camera (src/player/camera.ts), placing a Babylon TargetCamera: the same
// camera the street's shots and the props' views place, so taking it over records nothing again.
//
// - The camera sits exactly on its orbit round a focus over the guest's head, every frame: yaw and
//   pitch from the mouse, the arm's length from the wheel, cut short by what is in the way. Only the
//   focus eases after the head (damp 14, by time), as in the game.
// - Babylon's FollowCamera, used before, moved a tenth of the way to its place each frame: it lagged
//   behind the guest and caught up, at a rate that changed with the frame rate, and chased a turn of
//   the mouse in a straight line through the orbit, into walls, until the arm pulled it out.
// - The mouse is read from Babylon's pointer events, as the game reads it: while the pointer is
//   locked or a button is held, one step larger than SPIKE pixels dropped (browsers report a bogus
//   leap now and then under pointer lock, which threw the view sideways).
// - The spring arm: a ray from the focus toward where the camera wants to be, against the house's
//   colliders (`cast`); the arm stops VIEW.armMargin short of a hit, gliding in at VIEW.armIn and
//   out at VIEW.armOut, so it never jumps.
import { PointerEventTypes, Vector3, type Observer, type PointerInfo, type Scene, type TargetCamera } from '@babylonjs/core';
import { SPIKE } from '../../src/core/input';
import { clamp, damp } from '../../src/core/math';
import { VIEW } from '../../src/player/tuning';

/** How far from `from` a ray toward `to` first meets something, no further than `to`; null for nothing. */
/** The game's arm length under which the camera is at the eyes (src/player/camera.ts inside), and the band round it. */
const INSIDE = 0.45, BAND = 0.03;

export type Cast = (from: Vector3, to: Vector3) => number | null;

export class ThirdPerson {
  /** The camera's bearing round the guest, radians (the game's view.yaw: the camera is at sin, cos of it). */
  yaw = 0;
  pitch = VIEW.pitch;
  /** The arm's length the player chose with the wheel, metres. */
  zoom = VIEW.zoom;
  /** Whether the mouse and wheel turn the view (not while leaning in or at a prop). */
  enabled = false;
  /** The point the camera orbits, easing after the head. */
  readonly focus = new Vector3();
  /** The arm's length now, metres: `zoom`, cut short by what is in the way. */
  arm = VIEW.zoom;
  /**
   * True while the camera is at the guest's eyes, when their own body must not be drawn (the game's
   * view.inside: an arm under 0.45 m). With a band of 3 cm either side: each change hides or shows the
   * guest, which records the snapshot again (main.ts), so an arm resting on the edge must not toggle it.
   */
  get inside(): boolean {
    if (this.arm < INSIDE - BAND) this.wasInside = true;
    else if (this.arm > INSIDE + BAND) this.wasInside = false;
    return this.wasInside;
  }
  /** At the eyes by choice: the wheel zoomed all the way in (the game's view.firstPerson). */
  get firstPerson(): boolean {
    return this.zoom < 0.4;
  }
  private wasInside = false;
  private ready = false;
  private dx = 0;
  private dy = 0;
  private wheel = 0;
  private dragging = false;
  /** Walking in: the camera comes from where the street's camera was, `glide` of the way back there. */
  glide = 0;
  private readonly from = new Vector3();
  private readonly to = new Vector3();
  private readonly observer: Observer<PointerInfo>;

  constructor(private readonly scene: Scene, readonly camera: TargetCamera, private readonly cast: Cast) {
    this.observer = scene.onPointerObservable.add((info) => {
      const e = info.event as PointerEvent & WheelEvent;
      if (info.type === PointerEventTypes.POINTERDOWN) this.dragging = true;
      else if (info.type === PointerEventTypes.POINTERUP) this.dragging = false;
      else if (info.type === PointerEventTypes.POINTERWHEEL) { if (this.enabled) this.wheel += Math.sign(e.deltaY); }
      else if (info.type === PointerEventTypes.POINTERMOVE) {
        if (!this.enabled || !(scene.getEngine().isPointerLock || this.dragging)) return;
        if (Math.abs(e.movementX) > SPIKE || Math.abs(e.movementY) > SPIKE) return;
        this.dx += e.movementX;
        this.dy += e.movementY;
      }
    });
  }

  /** Its focus straight to `eye` and its arm to its length, with nothing to ease from (a glide in goes on). */
  snap(eye: Vector3): void {
    this.ready = false;
    this.update(0, eye);
  }

  /** Glides from `position` (the street's camera, walking in) to its place. */
  glideFrom(position: Vector3): void {
    this.from.copyFrom(position);
    this.glide = 1;
  }

  /** Places the camera for this frame, round `eye` (the guest's head as drawn). */
  update(dt: number, eye: Vector3): void {
    // The mouse and wheel since the last frame, as the game's view.look().
    this.yaw -= this.dx * VIEW.yawPerPixel;
    this.pitch = clamp(this.pitch + this.dy * VIEW.pitchPerPixel, VIEW.pitchMin, VIEW.pitchMax);
    if (this.wheel) this.zoom = clamp(this.zoom + this.wheel * VIEW.zoomStep, 0, VIEW.zoomMax);
    if (this.zoom < VIEW.firstPersonBelow && this.wheel < 0) this.zoom = 0;
    if (this.zoom < VIEW.firstPersonBelow && this.wheel > 0) this.zoom = VIEW.nearest;
    this.dx = this.dy = this.wheel = 0;
    const snap = !this.ready;
    if (snap) { this.focus.copyFrom(eye); this.ready = true; }
    else this.focus.addInPlace(eye.subtract(this.focus).scaleInPlace(damp(14, dt)));
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    // Unit vector from the head back to the camera.
    const dir = new Vector3(Math.sin(this.yaw) * cp, sp, Math.cos(this.yaw) * cp);
    let reach = 0;
    if (!this.firstPerson) {
      this.to.copyFrom(this.focus).addInPlace(dir.scale(this.zoom));
      const hit = this.cast(this.focus, this.to);
      reach = hit === null ? this.zoom : Math.max(0, hit - VIEW.armMargin);
    }
    this.arm = snap ? reach : this.arm + (reach - this.arm) * damp(reach < this.arm ? VIEW.armIn : VIEW.armOut, dt);
    const at = this.focus.add(dir.scale(this.arm));
    if (this.glide > 0) {
      this.glide *= 1 - damp(3, dt);
      if (this.glide < 0.001) this.glide = 0;
      at.scaleInPlace(1 - this.glide).addInPlace(this.from.scale(this.glide));
    }
    this.camera.position.copyFrom(at);
    // Always along the view direction, so the picture is the same whether the arm is long or short;
    // gliding in, at the head.
    this.camera.setTarget(this.glide > 0 ? this.focus : at.subtract(dir));
  }

  dispose(): void {
    this.scene.onPointerObservable.remove(this.observer);
  }
}
