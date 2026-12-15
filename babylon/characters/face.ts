// Glass eyes with lids, in sockets on the head (port of src/characters/face.ts).
//
// The iris is a DynamicTexture drawn once with the same Canvas 2D strokes as face.ts: it is a
// still picture, so a ProceduralTexture (a shader re-rendered into a texture, to be written for
// GLSL and WGSL) would buy nothing. The eye is MeshBuilder's sphere and the lid its top half
// (slice 0.5). The blink is a clip, a Babylon AnimationGroup over both lids: shut in 0.07 s,
// open again by 0.2 s, linear, as the game's blink curve is.
import { Animation, AnimationGroup, DynamicTexture, Mesh, MeshBuilder, Quaternion, TransformNode, Vector3, type Scene } from '@babylonjs/core';
import type { Anatomy } from './anatomy';
import { eulerXYZ } from './animator';
import { glossy, linear, standard } from './materials';
import type { Rig } from './rig';

export interface Face {
  /** Turns the eyes, in radians, relative to the head. */
  setGaze(yaw: number, pitch: number): void;
  /** Plays one blink. */
  blink(): void;
  meshes: Mesh[];
  dispose(): void;
}

/** Lid angles about its socket's X axis: open, it sits back over the top of the eye; shut, it has rolled over the front. */
const OPEN = -0.55, SHUT = -0.55 + 1.75;
/** Blink timing, in frames at 60 a second: shut at 0.07 s, open at 0.2 s. */
const FPS = 60, SHUT_AT = 0.07 * FPS, OPEN_AT = 0.2 * FPS;

/**
 * The iris picture, as face.ts draws it. Babylon's sphere is unwrapped differently from three's:
 * u = 0.75 faces +Z (its vertex at angle 2πu is (cos, 0, −sin) after Matrix.RotationY, read in
 * sphereBuilder.pure.js), and v = 0 is the top pole. So the iris is centred at u = 0.75 rather
 * than three's 0.5, and the canvas is uploaded without flipping (update(false)), so its top row
 * is v = 0, the top of the eye: the highlight stays above the pupil, as in the game.
 */
function irisTexture(name: string, iris: number, scene: Scene): DynamicTexture {
  const W = 256, H = 128, cx = W * 0.75, cy = H / 2;
  const tex = new DynamicTexture(name, { width: W, height: H }, scene, true);
  const x = tex.getContext();
  const col = linear(iris);
  // three's getHexString: the scaled linear colour back to sRGB, clamped (toHexString clamps).
  const hex = (k: number): string => col.scale(k).toGammaSpace(true).toHexString();
  x.fillStyle = '#efe6d2'; x.fillRect(0, 0, W, H);
  const g = x.createRadialGradient(cx, cy, 4, cx, cy, 40);
  g.addColorStop(0, hex(1.25)); g.addColorStop(0.75, hex(0.8)); g.addColorStop(1, hex(0.3));
  // Babylon's canvas interface has arc() but not ellipse(): the pupil's 17 by 19 oval is a circle scaled upright.
  x.fillStyle = g; x.beginPath(); x.arc(cx, cy, 40, 0, Math.PI * 2); x.fill();
  x.save(); x.translate(cx, cy); x.scale(1, 19 / 17);
  x.fillStyle = '#0a0706'; x.beginPath(); x.arc(0, 0, 17, 0, Math.PI * 2); x.fill();
  x.restore();
  x.fillStyle = 'rgba(255,255,255,.9)'; x.beginPath(); x.arc(cx - 10, cy - 12, 5, 0, Math.PI * 2); x.fill();
  tex.update(false);
  tex.gammaSpace = true;
  return tex;
}

export function buildFace(spec: Anatomy, rig: Rig, scene: Scene): Face {
  const head = rig.node('head'), origin = rig.rest('head');
  const lidMat = standard(`${spec.name}:lid`, scene, linear(spec.lid), 0.95);
  const glassFor = new Map<number, ReturnType<typeof glossy>>();
  const balls: { ball: Mesh; yaw: number }[] = [], meshes: Mesh[] = [], sockets: TransformNode[] = [];
  const blink = new AnimationGroup(`${spec.name}:blink`, scene);
  const open = Quaternion.RotationAxis(Vector3.Right(), OPEN), shut = Quaternion.RotationAxis(Vector3.Right(), SHUT);
  spec.eyes.forEach((e, i) => {
    const socket = new TransformNode(`${spec.name}:eye${i}`, scene);
    socket.parent = head;
    socket.position.set(e.pos[0] - origin.x, e.pos[1] - origin.y, e.pos[2] - origin.z);
    socket.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), e.yaw);
    sockets.push(socket);
    let glass = glassFor.get(e.iris);
    if (!glass) {
      // face.ts: MeshPhysicalMaterial, roughness 0.08, clearcoat 1 at 0.03, the iris as its map (its envMapIntensity 6 is replaced by the scene's in three: render/materials.ts note).
      glass = glossy(`${spec.name}:glass`, scene, linear(0xffffff), 0.08, 1, 0.03);
      glass.albedoTexture = irisTexture(`${spec.name}:iris`, e.iris, scene);
      glassFor.set(e.iris, glass);
    }
    const ball = MeshBuilder.CreateSphere(`${spec.name}:eyeball${i}`, { diameter: e.radius * 2, segments: 14 }, scene);
    ball.material = glass;
    ball.parent = socket;
    ball.rotationQuaternion = Quaternion.Identity();
    const lid = MeshBuilder.CreateSphere(`${spec.name}:lid${i}`, { diameter: e.radius * 2.2, segments: 8, slice: 0.5 }, scene);
    lid.material = lidMat;
    lid.parent = socket;
    lid.rotationQuaternion = open.clone();
    const clip = new Animation(`${spec.name}:blink${i}`, 'rotationQuaternion', FPS, Animation.ANIMATIONTYPE_QUATERNION, Animation.ANIMATIONLOOPMODE_CONSTANT);
    clip.setKeys([{ frame: 0, value: open }, { frame: SHUT_AT, value: shut }, { frame: OPEN_AT, value: open }]);
    blink.addTargetedAnimation(clip, lid);
    balls.push({ ball, yaw: e.yaw });
    meshes.push(ball, lid);
  });
  return {
    meshes,
    setGaze(yaw, pitch) {
      for (const b of balls) eulerXYZ(pitch, yaw - b.yaw * 0.6, 0, b.ball.rotationQuaternion!);
    },
    blink() {
      if (blink.isStarted) blink.stop();
      blink.start(false, 1, 0, OPEN_AT);
    },
    dispose() {
      blink.dispose();
      for (const s of sockets) s.dispose(false, true);
    },
  };
}
