// Leaning in to watch, as the game does it (src/main.ts, the 'view' key):
//
// - The camera glides from wherever it is to a spot square in front of the big screen, far enough
//   back that the whole picture just fits the window, edge to edge. In Babylon that glide is a camera
//   of its own (`camera`), posed each frame between the camera in play and that spot; the camera in
//   play is left as it was, and is drawn with again once the glide is back out.
// - Once it has arrived, and a show is up, nothing of the room is drawn: the shared <video> itself is
//   shown, untouched, for true colour (bare). It sits behind the canvas (`.theatre`), and the canvas
//   is cleared to nothing over it; a second camera (`theatre`) draws only what carries THEATRE_LAYER,
//   which is the HUD's layer and nothing else, with no post-processing. So the HUD and the pause screen
//   (Babylon GUI, in the canvas) stay on top of the picture, as the game's DOM HUD stayed over its theatre.
import { Axis, Color4, FreeCamera, Matrix, Quaternion, Vector3, type Camera, type Scene } from '@babylonjs/core';
import { damp, lerp } from '../../src/core/math';
import type { ShowScreen } from '../world/screen';

/**
 * The layer bit the theatre camera draws. Only the HUD's layer carries it (give the fullscreen GUI's
 * layer this bit too: `adt.layer.layerMask |= THEATRE_LAYER`); meshes keep Babylon's default mask,
 * 0x0FFFFFFF, without it.
 */
export const THEATRE_LAYER = 0x10000000;

export interface LeanOptions {
  scene: Scene;
  screen: ShowScreen;
  /** The game's canvas: the theatre goes behind it, in its parent. */
  canvas: HTMLCanvasElement;
  /** Changes what is drawn around `change` (another camera, another clear): a snapshot is recorded again (babylon/main.ts rerecord). */
  rerecord: (why: string, change: () => void) => void;
}

/** How near the glide must be to its end, with a show up, for the picture alone to be shown. */
const ARRIVED = 0.93;
/** Below this the glide is over and the camera in play draws again. */
const GONE = 0.002;

export class Lean {
  /** The gliding camera. Give it the house's look with the others (applyLook's cameras). */
  readonly camera: FreeCamera;
  /** Draws the HUD alone, over the bare picture. */
  readonly theatre: FreeCamera;
  private wanted = false;
  private level = 0;
  private isBare = false;
  private shown: HTMLDivElement;
  private clear = new Color4(0, 0, 0, 1);
  private fromQ = new Quaternion();
  private toQ = new Quaternion();
  private look = new Matrix();
  private to = new Vector3();

  constructor(private o: LeanOptions) {
    const { scene } = o;
    this.camera = new FreeCamera('lean', Vector3.Zero(), scene, false);
    this.camera.rotationQuaternion = Quaternion.Identity();
    this.camera.inputs.clear();
    this.theatre = new FreeCamera('theatre', Vector3.Zero(), scene, false);
    this.theatre.inputs.clear();
    this.theatre.layerMask = THEATRE_LAYER;
    this.shown = document.createElement('div');
    this.shown.className = 'theatre';
    (o.canvas.parentElement ?? document.body).insertBefore(this.shown, o.canvas);
  }

  /** Whether the player asked to lean in. */
  get leaning(): boolean { return this.wanted; }
  /** How far the glide has gone, 0..1. */
  get amount(): number { return this.level; }
  /** True while the picture alone is shown. */
  get bare(): boolean { return this.isBare; }

  /** The 'view' key. */
  toggle(): void { this.wanted = !this.wanted; }
  set(on: boolean): void { this.wanted = on; }

  /**
   * Once a frame, after the cameras' own update (scene.onBeforeRenderObservable): `base` is the
   * camera in play, `showLevel` 0..1 how far the show is up. Sets the scene's active camera.
   */
  update(dt: number, base: Camera, showLevel: number): void {
    const { scene, screen } = this.o;
    this.level = lerp(this.level, this.wanted ? 1 : 0, damp(4, dt));
    const gliding = this.level > GONE;
    if (gliding) this.pose(base);
    const bare = this.level > ARRIVED && showLevel > 0.5;
    const drawWith = bare ? this.theatre : gliding ? this.camera : base;
    if (bare !== this.isBare) {
      this.isBare = bare;
      this.o.rerecord(bare ? 'theatre' : 'room', () => {
        // The canvas is cleared to nothing over the picture, and to the room's own colour after.
        if (bare) { this.clear.copyFrom(scene.clearColor); scene.clearColor = new Color4(0, 0, 0, 0); } else scene.clearColor = this.clear.clone();
        scene.activeCamera = drawWith;
      });
      this.shown.classList.toggle('on', bare);
    } else if (scene.activeCamera !== drawWith) this.o.rerecord('lean', () => { scene.activeCamera = drawWith; });
    if (bare) {
      const media = screen.media();
      if (media.parentElement !== this.shown) this.shown.replaceChildren(media);
      // Where the room would be seen from: the house decides what to light and draw by the eye.
      this.theatre.position.copyFrom(this.camera.position);
    }
  }

  /** Poses the gliding camera `level` of the way from `base` to the spot that frames the picture. */
  private pose(base: Camera): void {
    const { scene, screen } = this.o;
    const cam = this.camera;
    cam.fov = base.fov; cam.fovMode = base.fovMode; cam.minZ = base.minZ; cam.maxZ = base.maxZ;
    // Far enough back that the whole picture just fits the window, edge to edge (fov is vertical).
    const pic = screen.pictureSize(), half = Math.tan(cam.fov / 2), aspect = scene.getEngine().getAspectRatio(cam);
    const distance = Math.max(pic.h / 2 / half, pic.w / 2 / (half * aspect));
    const at = screen.picture.getAbsolutePosition();
    // Square in front of the picture, along the way it faces.
    const facing = Vector3.TransformNormal(Axis.Z, screen.picture.getWorldMatrix()).normalize();
    at.addToRef(facing.scaleInPlace(distance), this.to);
    // The spot's turn: the world matrix of a camera there looking at the picture (the scene is right-handed).
    Matrix.LookAtRHToRef(this.to, at, Axis.Y, this.look);
    this.look.invert().decompose(undefined, this.toQ);
    base.getWorldMatrix().decompose(undefined, this.fromQ);
    Vector3.LerpToRef(base.globalPosition, this.to, this.level, cam.position);
    Quaternion.SlerpToRef(this.fromQ, this.toQ, this.level, cam.rotationQuaternion!);
  }
}
