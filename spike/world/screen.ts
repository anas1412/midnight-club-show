// A roll-down projection screen with a built-in test reel (src/show/screen.ts). Origin on the floor
// at the wall face; faces +Z.
//
// The picture is a matte white PBR screen whose emissive texture is the film: the test reel (a
// canvas, DynamicTexture) or a shared screen's video (Babylon VideoTexture), swapped by setSource().
import { Color3, SpotLight, Texture, Vector3, VideoTexture, type Mesh, type TransformNode } from '@babylonjs/core';
import { contain, type ScreenShare } from '../../src/show/share';
import { data } from '../render/geometry';
import { lin, pbr } from '../render/materials';
import { mergeStatic } from '../render/merge';
import { Reel } from '../render/canvases';
import type { Kit } from './kit';

export const SCREEN = { width: 3.8, height: 2.1375, y: 1.74 };

export interface ShowScreen {
  object: TransformNode;
  /** The picture, kept out of the merge: it changes shape to fit whatever is shared. */
  picture: Mesh;
  /** Advances the reel. `level` 0..1 fades the picture and its light in. */
  update(time: number, level: number): void;
  /** Shows a shared screen in place of the test reel; `null` brings the reel back. */
  setSource(share: ScreenShare | null): void;
  /** Width and height of the picture as shown right now, in metres. */
  pictureSize(): { w: number; h: number };
  /** The picture itself, untouched: the shared video, or the reel's canvas. */
  media(): HTMLVideoElement | HTMLCanvasElement;
  /** Hides the screen's own frame, leaving only the picture. */
  setBare(bare: boolean): void;
  /** The light the picture throws on the room. Made disabled; enabled only while the screen is lit. */
  readonly spill: SpotLight;
}

/**
 * The screen. `at` is where its origin goes in the world and `yaw` its turn: the spill light is
 * placed in the world there (src keeps it in the screen's group).
 */
export function showScreen(k: Kit, at: Vector3, yaw: number): ShowScreen {
  const { s, mats, scene } = k;
  const g = s.group(null, { x: at.x, y: at.y, z: at.z, ry: yaw }, 'screen');
  const { width: W, height: H, y: Y } = SCREEN;
  // The cloth hangs clear of the wall's panelling and rail, which stand up to 0.055 off the wall.
  s.add(g, s.rbox(W + 0.3, 0.12, 0.12, 0.03), mats.wood(0x1b1410, 0.6), { y: Y + H / 2 + 0.13, z: 0.07 });
  s.add(g, s.plane(W + 0.12, H + 0.14), mats.felt(0x12100e), { y: Y, z: 0.066, cast: false });
  s.add(g, s.cylinder(0.022, 0.022, W + 0.2, 12), mats.iron, { y: Y - H / 2 - 0.085, z: 0.072, rz: Math.PI / 2 });

  const reel = new Reel(scene);
  // A matte white screen: it shows the room's light when idle and the film when the projector runs.
  const film = pbr(scene, 'film', { color: lin(0xcfcabd), roughness: 0.95, emissive: Color3.White(), emissiveMap: reel.texture, emissiveIntensity: 0 });

  // The screen lights the room in front of it: three SpotLight(0xdfe6ff, 0, 9, 1.15, 1, 1.3) at
  // (0, Y, 0.3) toward (0, 0.6, 4) in the screen's space. Every light is paid for by every lit
  // pixel, so it is out of the scene (disabled) while it gives nothing.
  g.computeWorldMatrix(true);
  const from = Vector3.TransformCoordinates(new Vector3(0, Y, 0.3), g.getWorldMatrix());
  const to = Vector3.TransformCoordinates(new Vector3(0, 0.6, 4), g.getWorldMatrix());
  const spill = new SpotLight('screenSpill', from, to.subtract(from).normalize(), 1.15 * 2, 1, scene);
  spill.falloffType = SpotLight.FALLOFF_GLTF;
  spill.innerAngle = 0; // penumbra 1
  spill.range = 9;
  spill.intensity = 0;
  spill.diffuse = lin(0xdfe6ff); spill.specular = lin(0xdfe6ff);
  spill.setEnabled(false);

  mergeStatic(g);
  // Added after the merge: this one changes shape to fit whatever is shared.
  const picture = s.add(g, s.plane(W, H), film, { y: Y, z: 0.072, cast: false });
  data(picture).dynamic = true;
  let share: ScreenShare | null = null, live: VideoTexture | null = null;
  let level = -1, intensity = -1;

  // Material and light values are written only when they change: each change has a snapshot re-recorded (Kit.changed()).
  const set = (emissive: number, colour: number, light: number, lit: boolean): void => {
    if (emissive === intensity && colour === level && light === spill.intensity && lit === spill.isEnabled()) return;
    intensity = emissive; level = colour;
    film.emissiveIntensity = emissive;
    // three's color.setScalar(): linear RGB, as Babylon's albedoColor is.
    film.albedoColor = new Color3(colour, colour, colour);
    spill.intensity = light;
    // Every light in the scene is paid for by every lit pixel, whatever its brightness, so a light that gives nothing is taken out of the scene.
    if (lit !== spill.isEnabled()) spill.setEnabled(lit);
    k.changed();
  };

  return {
    object: g,
    picture,
    spill,
    pictureSize: () => ({ w: W * picture.scaling.x, h: H * picture.scaling.y }),
    media: () => share?.video ?? reel.canvas,
    setBare(bare) {
      for (const child of g.getChildMeshes(true)) if (child !== picture) child.setEnabled(!bare);
      k.changed();
    },
    setSource(next) {
      share = next;
      live?.dispose();
      live = next ? new VideoTexture('share', next.video, scene, false, true, Texture.TRILINEAR_SAMPLINGMODE) : null;
      film.emissiveTexture = live ?? reel.texture;
      if (!next) { picture.scaling.set(1, 1, 1); spill.diffuse = lin(0xdfe6ff); spill.specular = lin(0xdfe6ff); }
      k.changed();
    },
    update(time, lvl) {
      if (share) {
        share.update(time);
        // The whole picture, uncropped; the dark felt behind shows as the bars.
        const fit = contain(share.aspect || W / H, W / H);
        if (picture.scaling.x !== fit.x || picture.scaling.y !== fit.y) { picture.scaling.set(fit.x, fit.y, 1); k.changed(); }
        const t = share.tint;
        const tint = new Color3(0.25 + t.r, 0.25 + t.g, 0.25 + t.b);
        if (!tint.equals(spill.diffuse)) { spill.diffuse = tint; spill.specular = tint; k.changed(); }
      } else if (lvl > 0.01) reel.draw(time);
      // Only the reel flickers: a shared picture is shown steady.
      const flicker = share ? 1 : 0.94 + 0.06 * Math.sin(time * 71) * Math.sin(time * 13);
      // Enough to pick the audience out of the dark, not enough to light the room.
      set(1.05 * lvl * flicker, 0.62 * (1 - lvl), 6 * lvl * flicker, lvl > 0.005);
    },
  };
}
