import { PerspectiveCamera, Vector3 } from 'three';
import { clamp, damp } from '../core/math';
import { castArm, type Bounds, type Box } from '../world/colliders';
import { VIEW } from './tuning';

/**
 * Third-person camera on a spring arm. The arm shortens when furniture or a
 * wall is in the way, so the camera never ends up inside anything. Scrolling
 * all the way in gives first person.
 */
export class FollowCamera {
  yaw = 0;
  pitch = VIEW.pitch;
  /** Requested arm length; 0 is first person. */
  zoom = VIEW.zoom;
  private arm = VIEW.zoom;
  private focus = new Vector3();
  private ready = false;

  constructor(readonly camera: PerspectiveCamera, private boxes: readonly Box[], private bounds: Bounds) {}

  /** Changes floor: the walls and furniture the arm keeps clear of. */
  setLevel(boxes: readonly Box[], bounds: Bounds): void {
    this.boxes = boxes; this.bounds = bounds;
  }

  /** Jump straight to the next target instead of gliding there. */
  snap(): void {
    this.ready = false;
  }

  /** True while the camera is at the guest's eyes, when their own body must not be drawn. */
  get inside(): boolean {
    return this.arm < 0.45;
  }

  get firstPerson(): boolean {
    return this.zoom < 0.4;
  }

  look(dx: number, dy: number, wheel: number): void {
    this.yaw -= dx * VIEW.yawPerPixel;
    this.pitch = clamp(this.pitch + dy * VIEW.pitchPerPixel, VIEW.pitchMin, VIEW.pitchMax);
    if (wheel) this.zoom = clamp(this.zoom + wheel * VIEW.zoomStep, 0, VIEW.zoomMax);
    if (this.zoom < VIEW.firstPersonBelow && wheel < 0) this.zoom = 0;
    if (this.zoom < VIEW.firstPersonBelow && wheel > 0) this.zoom = VIEW.nearest;
  }

  /** `eye` is the point to orbit: the character's head. */
  update(dt: number, eye: Vector3): void {
    if (!this.ready) { this.focus.copy(eye); this.ready = true; }
    this.focus.lerp(eye, damp(14, dt));
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    // Unit vector from the head back to the camera.
    const dir = { x: Math.sin(this.yaw) * cp, y: sp, z: Math.cos(this.yaw) * cp };
    const reach = this.firstPerson ? 0 : castArm(this.focus, dir, this.zoom, this.boxes, this.bounds, VIEW.armMargin);
    // Glide in quickly and back out slowly. The arm never jumps, so turning beside a
    // wall or a chair moves the camera in smoothly instead of teleporting it.
    this.arm += (reach - this.arm) * damp(reach < this.arm ? VIEW.armIn : VIEW.armOut, dt);
    this.camera.position.set(this.focus.x + dir.x * this.arm, this.focus.y + dir.y * this.arm, this.focus.z + dir.z * this.arm);
    // Always look along the view direction, so the picture is the same whether the arm is long or gone.
    this.camera.lookAt(this.camera.position.x - dir.x, this.camera.position.y - dir.y, this.camera.position.z - dir.z);
  }
}
