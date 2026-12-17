// A pier glass: a tall arched dressing mirror on a panelled plinth (src/world/props/mirror.ts).
// Origin on the floor at the wall face; faces +Z into the room.
//
// The glass is a Babylon MirrorTexture on a PBR material: the scene drawn again, reflected in the
// glass's plane. three's Reflector redrew it on request when the glass was in view; Babylon draws
// a material's render targets only while a mesh using it is in view (it is a render target of the
// active meshes), which is the same saving. Old silvering: three's Reflector tinted the reflection
// with 0x8f8a80 by an overlay blend, which for the room's darks is the reflection times twice the
// tint; here the mirror is a perfect metal with that colour and no lighting of its own.
import { MirrorTexture, Plane, Vector2, Vector3, type AbstractMesh, type Mesh, type TransformNode } from '@babylonjs/core';
import { data } from '../render/geometry';
import { lin, pbr } from '../render/materials';
import { PALETTE, type Kit } from './kit';

/**
 * Whether the glass draws the scene reflected. Off for now (Anas, 2026-12-17): the reflection draws
 * the hall again with its own shaders (a reflected camera and a clip plane are defines), 10 of the
 * 39 compiled on stepping inside. Off, the glass is plain silver lit by the hall's baked light, and
 * the reflection is never drawn or compiled.
 */
const REFLECTS = false;

export interface MirrorProp {
  object: TransformNode;
  /** The glass, kept out of the merge: it carries the reflection. */
  glass: Mesh;
  /** Whether the glass shows the reflection (REFLECTS). */
  reflects: boolean;
  /** The reflection: every mesh of the scene but the glass itself, until the house narrows it to what the glass faces (world/index.ts). */
  reflection: MirrorTexture;
  /** Leaves these meshes out of the reflection (the room upstairs, which is behind the glass). */
  exclude(meshes: Iterable<AbstractMesh>): void;
  /**
   * Draws the reflection when `on`, or leaves the last one in the glass without drawing (as three's
   * Reflector does while it does not refresh). Returns whether that changed.
   */
  setActive(on: boolean): boolean;
  /** Sets the height of the reflected picture, in pixels. */
  setPixels(pixels: number): void;
  /** Sets the reflection's plane from where the glass now is: call once the glass is placed (buildHouse does). */
  place(): void;
}

export function pierGlass(k: Kit, pixels: number): MirrorProp {
  const { s, mats, scene } = k;
  const g = s.group(null, {}, 'pierGlass');
  const walnut = mats.wood(PALETTE.walnut), mahogany = mats.wood(PALETTE.mahogany, 0.8);
  // The glass: 0.56 wide, straight sides from `foot` to `spring`, then a round arch.
  const R = 0.28, foot = 0.47, spring = 1.66;

  // Plinth, panelled like the wall below the rail.
  s.add(g, s.rbox(0.9, 0.32, 0.17, 0.012), walnut, { y: 0.16, z: 0.085 });
  s.add(g, s.rbox(0.95, 0.07, 0.19, 0.014), mahogany, { y: 0.035, z: 0.095 });
  s.add(g, s.rbox(0.62, 0.16, 0.014, 0.008), mahogany, { y: 0.185, z: 0.173, cast: false });
  s.add(g, s.rbox(0.5, 0.09, 0.012, 0.006), walnut, { y: 0.185, z: 0.182, cast: false });
  s.add(g, s.rbox(0.98, 0.045, 0.21, 0.014), mahogany, { y: 0.34, z: 0.105 });

  // Back board, standing proud of the wall's own panelling and rail.
  s.add(g, s.rbox(0.84, 1.74, 0.05, 0.012), walnut, { y: 1.23, z: 0.085 });
  // The frame round the glass: two stiles, a bottom rail and a moulded arch.
  for (const side of [-1, 1]) s.add(g, s.rbox(0.09, spring - foot + 0.09, 0.05, 0.012), mahogany, { x: side * (R + 0.045), y: (spring + foot - 0.09) / 2, z: 0.135 });
  s.add(g, s.rbox(R * 2, 0.09, 0.05, 0.012), mahogany, { y: foot - 0.045, z: 0.135 });
  s.add(g, s.archRing(R, 0.09, 0.034, 0.008, 28), mahogany, { y: spring, z: 0.118 });
  // A gilt bead where the wood meets the glass.
  s.add(g, s.torus(R, 0.009, 8, 32, Math.PI), mats.brass, { y: spring, z: 0.166, cast: false });
  for (const side of [-1, 1]) s.add(g, s.cylinder(0.009, 0.009, spring - foot, 8), mats.brass, { x: side * R, y: (spring + foot) / 2, z: 0.166, cast: false });
  s.add(g, s.cylinder(0.009, 0.009, R * 2, 8), mats.brass, { y: foot, z: 0.166, rz: Math.PI / 2, cast: false });
  // Keystone, and a brass rosette in each corner above the arch.
  s.add(g, s.rbox(0.09, 0.14, 0.07, 0.014), mahogany, { y: spring + R + 0.06, z: 0.14 });
  const rosette = s.turned([[0, 0], [0.036, 0], [0.04, 0.006], [0.026, 0.012], [0.02, 0.02], [0.008, 0.026], [0, 0.026]], 16);
  for (const side of [-1, 1]) s.add(g, rosette, mats.brass, { x: side * 0.335, y: spring + R + 0.045, z: 0.11, rx: Math.PI / 2, cast: false });

  // Head: the same two stacked mouldings as the door's, and an urn on top.
  s.add(g, s.rbox(0.94, 0.075, 0.13, 0.015), walnut, { y: 2.135, z: 0.085 });
  s.add(g, s.rbox(1.04, 0.04, 0.17, 0.012), mahogany, { y: 2.19, z: 0.095 });
  s.add(g, s.turned([[0, 0], [0.05, 0], [0.036, 0.018], [0.018, 0.034], [0.052, 0.075], [0.044, 0.108], [0.014, 0.126], [0.02, 0.14], [0, 0.168]], 18), mats.brass, { y: 2.21, z: 0.095 });

  // A candle arm on each stile.
  const pan = s.turned([[0, 0], [0.012, 0], [0.034, 0.012], [0.036, 0.018], [0.014, 0.018], [0.014, 0.03], [0, 0.03]], 14);
  for (const side of [-1, 1]) {
    const x = side * (R + 0.045);
    s.add(g, s.rbox(0.05, 0.15, 0.012, 0.005), mats.brass, { x, y: 1.22, z: 0.164, cast: false });
    s.add(g, s.torus(0.05, 0.007, 8, 14, Math.PI / 2), mats.brass, { x, y: 1.235, z: 0.17, ry: -Math.PI / 2, rz: -Math.PI / 2, cast: false });
    s.add(g, pan, mats.brass, { x, y: 1.185, z: 0.22, cast: false });
    s.add(g, s.cylinder(0.0095, 0.0105, 0.1, 10), mats.paper, { x, y: 1.265, z: 0.22, cast: false });
    s.add(g, s.cylinder(0.0015, 0.0015, 0.012, 5), mats.iron, { x, y: 1.32, z: 0.22, cast: false });
  }

  // The glass: straight sides from the foot to the spring, then the arch (28 steps, as src's ShapeGeometry).
  const right: Vector2[] = [new Vector2(R, foot)];
  for (let i = 0; i <= 14; i++) { const a = (i / 14) * (Math.PI / 2); right.push(new Vector2(Math.cos(a) * R, spring + Math.sin(a) * R)); }
  right[right.length - 1].x = 0;
  const height = spring + R - foot;
  const widthFor = (tall: number): number => Math.round(tall * (R * 2) / height);
  const reflection = new MirrorTexture('pierGlass', { width: widthFor(pixels), height: pixels }, scene, false);
  const silver = pbr(scene, 'pierGlass', { color: lin(0x8f8a80).scale(2), metalness: 1, roughness: 0 });
  // Without it the hall's baked light (world/bounce.ts) is the silver's reflection, as for any metal.
  if (REFLECTS) silver.reflectionTexture = reflection;
  silver.disableLighting = true;
  silver.environmentIntensity = 1;
  const glass = s.add(g, s.pane(right), silver, { z: 0.121, cast: false });
  data(glass).dynamic = true;
  // Under snapshot rendering the frame's render passes must be the same in every frame as in the
  // recorded one (Babylon's ObjectRenderer renders every listed target then for that reason). The
  // reflection is listed only while the glass is an active mesh (Scene._evaluateSubMesh gathers a
  // material's render targets), so a glass leaving or entering the view added or dropped a pass and
  // the recorded bundles were replayed into the wrong passes (WebGPU: renderBundles not compatible
  // with the pierGlass and TileMaskTexture passes). Always selected, it is listed in every frame;
  // the room hidden (show) disables it, and that change records again.
  glass.alwaysSelectAsActiveMesh = true;
  // three's Reflector drew the whole scene but itself. Babylon's default (no list) is the meshes the
  // main camera sees, which misses what is behind it. The list is chosen per render, as with
  // renderListPredicate, but without that property's bug: Babylon 9.40's ObjectRenderer.prepareRenderList
  // clears renderList and repushes it on every predicate render, and the observed push from length 0
  // fires _renderListHasChanged, which marks every submesh in the scene light-dirty (measured: all
  // materials rebuilt their defines and looked up their effects every frame, ~9,000 createEffect
  // calls in 3 s and 10-15 ms CPU a frame). getCustomRenderList is read per render and touches nothing.
  const leftOut = new Set<AbstractMesh>([glass]);
  const none: AbstractMesh[] = [];
  let active = true;
  reflection.forceLayerMaskCheck = true;
  reflection.getCustomRenderList = () => {
    if (!active) return none;
    const out: AbstractMesh[] = [];
    for (const m of scene.meshes) if (!leftOut.has(m)) out.push(m);
    return out;
  };
  // An empty list still runs the reflection's pass, so under snapshot rendering its place in the
  // frame stays as recorded; do not clear the target then, so the glass keeps the last picture (as
  // three's Reflector leaves its target alone while it does not refresh) instead of going black.
  reflection.onClearObservable.add((engine) => {
    if (active) engine.clear(reflection.clearColor ?? scene.clearColor, true, true, true);
  });

  return {
    object: g,
    glass,
    reflects: REFLECTS,
    reflection,
    exclude(meshes) { for (const m of meshes) leftOut.add(m); },
    setActive(on) {
      if (on === active) return false;
      active = on;
      return true;
    },
    setPixels(tall) { reflection.resize({ width: widthFor(tall), height: tall }); },
    place() {
      const world = glass.computeWorldMatrix(true);
      const normal = Vector3.TransformNormal(new Vector3(0, 0, 1), world).normalize();
      // three's clipBias 0.003: the clipping plane a few millimetres behind the glass. Babylon keeps
      // what lies on the plane's negative side, so its normal points into the wall.
      const at = glass.getAbsolutePosition().subtract(normal.scale(0.003));
      reflection.mirrorPlane = Plane.FromPositionAndNormal(at, normal.negate());
    },
  };
}
