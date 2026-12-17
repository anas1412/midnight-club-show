// A 1960s wood-cabinet television on splayed legs (src/world/props/tv.ts). Faces +Z.
//
// Its live picture is YouTube's own player behind the canvas, seen through the pane (babylon/show/tube.ts):
// a web page cannot read that picture, so it is not a texture here. The set lights the room as a
// lit tube does, the light leaving through the glass: a RectAreaLight the glass's size, just in front
// of it, facing the room, as bright as the set is on. It casts no shadow, so it is kept to the cinema
// with the room's other shadowless lights (lights.ts excludeRoom), as the screen's is (screen.ts).
import { Color3, RectAreaLight, Vector2, Vector3, type Mesh } from '@babylonjs/core';
import { data } from '../render/geometry';
import { lin, pbr } from '../render/materials';
import { TubePicture } from '../render/pictures';
import { tvPaneMaterial } from '../render/shaders';
import { PALETTE, type Kit, type Prop } from './kit';
import type { HouseLights } from './lights';

export interface TvProp extends Prop {
  /** Redraws the static. `level` 0..1 is the tube's brightness. */
  flicker(level: number): void;
  /** How far the set is switched on: 0 is a dark tube, 1 the full live picture. In between it opens or shuts like an old tube. */
  setPower(power: number, time: number): void;
  /** The screen's corners in the world: top-left, top-right, bottom-right, bottom-left as a viewer sees them. */
  corners(): Vector3[];
  /** Turns a channel knob one stop: 0 is the top knob (forward), 1 the bottom (back). */
  turnKnob(which: 0 | 1): void;
  /** Shows the music programme: bars that bounce with the tune. `pulse` 0..1 is how fresh the beat is. */
  programme(level: number, time: number, pulse: number): void;
  /** The pane over the picture, kept out of the merge: it carries its own shader. */
  pane: Mesh;
  /** The two channel knobs, kept out of the merge: they turn. */
  knobs: Mesh[];
  /** The light the picture throws on the room, through the glass. */
  readonly glow: RectAreaLight;
}

/**
 * The picture's light at full, cd/m², set against the room's own lamps (the picture itself cannot be
 * read, see the top). Measured in the cinema, linear light on the armchair 1.5 m from the set: the
 * lamps give 0.018; at 30 the set added 0.11 and washed the room phosphor-blue. At 5 it adds about
 * as much as the lamps on the nearest chair and floor, and a few percent on the far walls: a lit
 * set in a lamplit room, the lamps still the room's light.
 */
const NITS = 5;
/** The tube's white: a cool phosphor white, the same projector-lamp white as the screen's reel (screen.ts). */
const PHOSPHOR = lin(0xdfe6ff);

/** The set. Its light joins the cinema's shadowless lights in `lights`. */
export function tv(k: Kit, lights: HouseLights): TvProp {
  const { s, mats, scene } = k;
  const g = s.group(null, {}, 'tv');
  const wood = mats.wood(PALETTE.oak, 0.8);
  const leg = s.cylinder(0.03, 0.016, 0.34, 10);
  for (const x of [-1, 1]) for (const z of [-1, 1]) s.add(g, leg, mats.wood(PALETTE.walnut), { x: x * 0.48, y: 0.16, z: z * 0.16, rz: x * -0.16, rx: z * 0.16 });
  s.add(g, s.rbox(1.2, 0.62, 0.46, 0.04), wood, { y: 0.64 });
  s.add(g, s.rbox(0.7, 0.54, 0.03, 0.02), mats.bakelite, { x: -0.2, y: 0.64, z: 0.232 });

  const picture = new TubePicture(scene);
  const tube = pbr(scene, 'tvTube', { basic: true, map: picture.texture });
  // The picture: a 4:3 rectangle with the soft corners of an old tube (quadratic corners, 6 steps
  // each, as src's ShapeGeometry), stretched over the whole face corner to corner.
  const SW = 0.6, SH = 0.45, r = 0.045;
  const quad = (t: number, a: Vector2, b: Vector2, c: Vector2): Vector2 =>
    a.scale((1 - t) * (1 - t)).add(b.scale(2 * (1 - t) * t)).add(c.scale(t * t));
  const right: Vector2[] = [new Vector2(SW / 2 - r, -SH / 2)];
  for (let i = 1; i <= 6; i++) right.push(quad(i / 6, new Vector2(SW / 2 - r, -SH / 2), new Vector2(SW / 2, -SH / 2), new Vector2(SW / 2, -SH / 2 + r)));
  for (let i = 0; i <= 6; i++) right.push(quad(i / 6, new Vector2(SW / 2, SH / 2 - r), new Vector2(SW / 2, SH / 2), new Vector2(SW / 2 - r, SH / 2)));
  const glass = s.pane(right);
  s.add(g, glass, tube, { x: -0.2, y: 0.64, z: 0.249, cast: false });
  // The live picture is not drawn by the game: this pane leaves the canvas's alpha open where the
  // picture should be, and the player behind the canvas shows through. What the pane does draw is
  // the tube itself: scan lines, dark corners, and the way an old set opens and shuts.
  const paneMat = tvPaneMaterial(scene);
  const pane = s.add(g, glass, paneMat.material, { x: -0.2, y: 0.64, z: 0.2505, cast: false, receive: false });
  data(pane).dynamic = true;
  // The picture's light: a rectangle the glass's size, just in front of the pane, facing the room.
  // Babylon's rectangle light shines along its own -Z (ltcHelperFunctions: points on its +Z side get
  // nothing), so it hangs from a node turned half round, its -Z out of the glass.
  const glow = new RectAreaLight('tvGlow', Vector3.Zero(), SW, SH, scene);
  glow.parent = s.group(g, { x: -0.2, y: 0.64, z: 0.253, ry: Math.PI }, 'tvGlowFacing');
  glow.diffuse = PHOSPHOR.clone();
  glow.specular = PHOSPHOR.clone();
  glow.intensity = 0;
  lights.shadowless.cinema.push(glow);

  s.add(g, s.rbox(0.3, 0.5, 0.02, 0.01), mats.felt(PALETTE.cream), { x: 0.4, y: 0.64, z: 0.236 });
  const knob = s.turned([[0, 0], [0.04, 0], [0.042, 0.012], [0.03, 0.03], [0, 0.032]], 16);
  // The two knobs change channel: the top one forward, the bottom one back. They turn, so they stay out of the merge.
  const knobs = [0.76, 0.62].map((y) => {
    const kn = s.add(g, knob, mats.brass, { x: 0.4, y, z: 0.246, rx: Math.PI / 2 });
    data(kn).dynamic = true;
    // A pointer line across the face, so a turn can be seen on a round knob.
    s.add(kn, s.rbox(0.008, 0.004, 0.05, 0.002), mats.bakelite, { y: 0.033, cast: false });
    return kn;
  });
  s.add(g, s.turned([[0, 0], [0.05, 0], [0.04, 0.02], [0, 0.025]], 14), mats.bakelite, { y: 0.95 });
  for (const side of [-1, 1]) s.add(g, s.cylinder(0.004, 0.004, 0.5, 6), mats.brass, { x: side * 0.11, y: 1.18, rz: side * -0.42 });

  // Written only when the level changes: under fast snapshot rendering a material change means a
  // new recording (Kit.changed()), so writing it every frame would throw the recording away every frame.
  let lastLevel = -1;
  const brightness = (level: number): void => {
    if (level === lastLevel) return;
    lastLevel = level;
    tube.albedoColor = new Color3(1, 1, 1).scale(0.05 + 1.5 * level);
    k.changed();
  };
  return {
    object: g,
    pane,
    knobs,
    boxes: [{ x: 0, z: 0, w: 1.3, d: 0.6, h: 1.0 }],
    seats: [],
    turnKnob(which: 0 | 1) {
      // A click round to the next stop, an eighth of a turn, about the knob's own axis.
      const kn = knobs[which];
      kn.rotate(new Vector3(0, 1, 0), (which === 0 ? -1 : 1) * Math.PI / 4);
    },
    glow,
    setPower(power: number, time: number) {
      paneMat.set(power, time);
      // Written only when it changes: a light change has a fast snapshot recorded again (Kit.changed()).
      const light = NITS * power;
      if (light !== glow.intensity) { glow.intensity = light; k.changed(); }
    },
    corners: () => [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]) => Vector3.TransformCoordinates(new Vector3(x * SW / 2, y * SH / 2, 0), pane.computeWorldMatrix(true))),
    programme(level: number, time: number, pulse: number) { picture.programme(time, pulse); brightness(level); },
    flicker(level: number) { picture.static(); brightness(level); },
  };
}
