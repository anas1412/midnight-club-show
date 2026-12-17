// A roll-down projection screen with a built-in test reel (src/show/screen.ts). Origin on the floor
// at the wall face; faces +Z.
//
// The picture is a matte white PBR screen whose emissive texture is the film: the test reel (a
// canvas, DynamicTexture) or a shared screen's video (Babylon VideoTexture), swapped by setSource().
//
// The screen is for watching: people share their screens on it. In the room it is part of the scene,
// under the room's look like everything else; to read it, a player watches (the game's lean-in),
// and the shared video itself is shown, untouched, in place of the room (src/main.ts, bare).
//
// It lights the room as what it is, a lit rectangle: Babylon's RectAreaLight, the picture's size and
// place, in the picture's average colour (a shared screen's tint), with the picture's brightness. It
// casts no shadow, so it is kept off the hall (lights.ts excludeRoom).
import { Color3, RectAreaLight, Texture, Vector3, VideoTexture, type Mesh, type TransformNode } from '@babylonjs/core';
import { contain, type ScreenShare } from '../../src/show/share';
import { data } from '../render/geometry';
import { lin, pbr } from '../render/materials';
import { mergeStatic } from '../render/merge';
import { Reel } from '../render/canvases';
import type { Kit } from './kit';
import { EXPOSURE } from '../look';
import type { HouseLights } from './lights';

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
  /** The light the picture throws on the room. */
  readonly glow: RectAreaLight;
}

/** The test reel's light: a projector lamp's cool white. */
const REEL_TINT = lin(0xdfe6ff);
/** How bright the picture is at full, as light on the room: a projected picture of about 60 nits. */
const NITS = 60;
/** The picture's white after exposure, in scene light (ACES maps 0.7 to a bright, unclipped white). */
const PAPER = 0.7;

/** The screen. `at` is where its origin goes in the world and `yaw` its turn. */
export function showScreen(k: Kit, lights: HouseLights, at: Vector3, yaw: number): ShowScreen {
  const { s, mats, scene } = k;
  const g = s.group(null, { x: at.x, y: at.y, z: at.z, ry: yaw }, 'screen');
  const { width: W, height: H, y: Y } = SCREEN;
  // The cloth hangs clear of the wall's panelling and rail, which stand up to 0.055 off the wall.
  s.add(g, s.rbox(W + 0.3, 0.12, 0.12, 0.03), mats.wood(0x1b1410, 0.6), { y: Y + H / 2 + 0.13, z: 0.07 });
  s.add(g, s.plane(W + 0.12, H + 0.14), mats.felt(0x12100e), { y: Y, z: 0.066, cast: false });
  s.add(g, s.cylinder(0.022, 0.022, W + 0.2, 12), mats.iron, { y: Y - H / 2 - 0.085, z: 0.072, rz: Math.PI / 2 });

  const reel = new Reel(scene);
  // A matte white screen: it shows the room's light when idle and the film when the projector runs.
  // The picture's brightness is emissiveIntensity (set() below), over a white emissive colour.
  const film = pbr(scene, 'film', { color: lin(0xcfcabd), roughness: 0.95, emissive: Color3.White(), emissiveMap: reel.texture, emissiveIntensity: 0 });

  // The picture's light: a rectangle the picture's size, just in front of it, facing the room.
  // Babylon's rectangle light shines along its own -Z (as the TV's, tv.ts): turned half round to face the seats.
  const glow = new RectAreaLight('screenGlow', Vector3.Zero(), W, H, scene);
  glow.parent = s.group(g, { y: Y, z: 0.075, ry: Math.PI }, 'screenGlowFacing');
  glow.diffuse = REEL_TINT.clone();
  glow.specular = REEL_TINT.clone();
  glow.intensity = 0;
  lights.shadowless.cinema.push(glow);

  mergeStatic(g);
  // Added after the merge: this one changes shape to fit whatever is shared.
  const picture = s.add(g, s.plane(W, H), film, { y: Y, z: 0.072, cast: false });
  data(picture).dynamic = true;
  // The light leaves the picture: it does not light the picture itself (3 mm away, it washed it white).
  glow.excludedMeshes.push(picture);
  let share: ScreenShare | null = null, live: VideoTexture | null = null;
  let level = -1, intensity = -1;

  // Material and light values are written only when they change: each change has a snapshot re-recorded (Kit.changed()).
  const set = (emissive: number, light: number): void => {
    if (emissive === intensity && light === level) return;
    intensity = emissive; level = light;
    film.emissiveIntensity = emissive;
    glow.intensity = light;
    k.changed();
  };

  return {
    object: g,
    picture,
    glow,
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
      if (!next) { picture.scaling.set(1, 1, 1); glow.diffuse.copyFrom(REEL_TINT); glow.specular.copyFrom(REEL_TINT); }
      k.changed();
    },
    update(time, lvl) {
      if (share) {
        share.update(time);
        // The whole picture, uncropped; the dark felt behind shows as the bars.
        const fit = contain(share.aspect || W / H, W / H);
        if (picture.scaling.x !== fit.x || picture.scaling.y !== fit.y) {
          picture.scaling.set(fit.x, fit.y, 1);
          // The light is the picture: as wide and high as it is shown.
          glow.width = W * fit.x; glow.height = H * fit.y;
          k.changed();
        }
        const t = share.tint;
        const tint = new Color3(t.r, t.g, t.b).toLinearSpace(); // the share averages its sRGB pixels
        if (!tint.equals(glow.diffuse)) { glow.diffuse.copyFrom(tint); glow.specular.copyFrom(tint); k.changed(); }
      } else if (lvl > 0.01) reel.draw(time);
      // Only the reel flickers: a shared picture is shown steady.
      const flicker = share ? 1 : 0.94 + 0.06 * Math.sin(time * 71) * Math.sin(time * 13);
      // The picture at full: white at PAPER after the house's exposure, so it reads bright against
      // the lit room without clipping to a blank glare; its light on the room the same picture's.
      set(lvl * flicker * PAPER / EXPOSURE, NITS * lvl * flicker);
    },
  };
}
