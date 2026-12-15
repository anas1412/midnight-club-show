// The game's house built natively in Babylon (no three.js): the hall, the stairs, the cinema and all
// they hold, the front door, the screen and every light, set the way the game sets them with the
// player up in the cinema and no film playing (src main.ts lightTheNight() and frame() with
// indoors = upstairs = house = 1), as spike/house.ts sets the three.js house before converting it.
// The street outside is left out: the game hides it too while the front door is shut.
import { atmosphere, type Atmosphere } from './atmosphere';
import {
  Constants, Vector3, WebGPUEngine, type AbstractMesh, type Light, type Material, type Mesh, type Node, type Scene, type ShadowGenerator, TransformNode,
} from '@babylonjs/core';
import type { Quality } from '../../src/render/quality';
import { HALL, UP } from '../../src/world/layout';
import { Shapes, data, euler, type PartData } from '../render/geometry';
import { createMaterials, type Materials } from '../render/materials';
import { frontDoor, type FrontDoor } from './fixtures';
import { buildHall, type Hall } from './hall';
import type { Kit } from './kit';
import { houseLights, type HouseLights } from './lights';
import { buildRoom, ROOM, type Room } from './room';
import { SCREEN, showScreen, type ShowScreen } from './screen';

export { HALL_BOUNDS, PHONE, PROPS } from './hall';
export { ROOM } from './room';
export { SCREEN } from './screen';


export interface House {
  mats: Materials;
  /** Every mesh of the house: walls, furniture and fixtures, merged by material, and the parts that move or change. */
  statics: AbstractMesh[];
  /** Every light of the house, made now and kept: the screen's spill is among them, disabled while the screen is dark. */
  lights: Light[];
  /** The lamps' shadow generators. Every caster of the house is already in them. */
  shadows: ShadowGenerator[];
  /** The house's shadow casters (already added to `shadows`; adding them again is harmless). */
  casters: AbstractMesh[];
  /**
   * The meshes that move (door leaf, record, knobs, reels, screen picture, plate faces): under fast
   * snapshot rendering, pass them to SnapshotRenderingHelper.updateMesh() when they have moved.
   * The rest have frozen world matrices.
   */
  moving: AbstractMesh[];
  screen: ShowScreen;
  room: Room;
  hall: Hall;
  door: FrontDoor;
  houseLights: HouseLights;
  /** How the house is lit this moment: call update() every frame. */
  atmosphere: Atmosphere;
  screenSize: typeof SCREEN;
  /** The test scene.pick needs for the house's pick targets, which are unseen (default pick skips those): scene.pick(x, y, house.pickable). */
  pickable(mesh: AbstractMesh): boolean;
  /**
   * Call once a frame after changing anything (screen.update(), a lamp's level, the TV): when a light
   * or material changed since the last call, and the engine renders from a snapshot, the snapshot is
   * recorded again, so the change is seen (a recorded draw keeps the uniforms it was recorded with).
   */
  sync(): void;
  /**
   * Freezes the materials that never change (Kit.still()). The house's PBR materials are never
   * frozen: each binds scene.environmentIntensity, which the lighting moves (atmosphere.ts); measured,
   * freezing them and forcing a rebind on each change cost more than leaving them be. Call once the
   * lights and environment are final: a frozen material keeps the shader it was first built with.
   */
  freeze(): void;
}

/** Whether `node` or anything above it moves (is marked dynamic). */
function moves(node: Node | null): boolean {
  for (let n = node; n; n = n.parent) if ((n.metadata as PartData | null)?.dynamic) return true;
  return false;
}

/** Every node under `root`, parents before children. */
function under(root: Node): Node[] {
  const out: Node[] = [];
  const walk = (n: Node): void => { for (const c of n.getChildren()) { out.push(c); walk(c); } };
  walk(root);
  return out;
}

export async function buildHouse(scene: Scene, quality: Quality): Promise<House> {
  // The worker's baked textures are not used: the surfaces are drawn on the GPU (render/textures.ts).
  const mats = createMaterials(scene);
  const still: Material[] = [];
  let dirty = false;
  const kit: Kit = { scene, s: new Shapes(scene), mats, changed: () => { dirty = true; }, still: (m) => { still.push(m); } };

  const lights = houseLights(scene, quality.shadowSize);
  const hall = buildHall(kit, quality.mirror);
  const room = buildRoom(kit, lights);
  const screen = showScreen(kit, new Vector3(0, UP, -ROOM.halfDepth), 0);
  const door = frontDoor(kit);
  door.object.position.set(0, 0, HALL.z1);
  door.object.rotationQuaternion = euler(0, Math.PI, 0);

  // Lit moment by moment from where the camera is, as the game's frame loop does (atmosphere.ts).
  const air = atmosphere(scene, lights, room, hall);
  door.setOpen(0);

  // Every mesh: shadows as each part asked, still ones frozen in place.
  const roots: TransformNode[] = [hall.group, room.group, screen.object, door.object];
  const statics: AbstractMesh[] = [], casters: AbstractMesh[] = [], moving: AbstractMesh[] = [];
  for (const root of roots) {
    root.computeWorldMatrix(true);
    for (const n of under(root)) {
      if (!(n instanceof TransformNode)) continue;
      n.computeWorldMatrix(true);
      if (!('getTotalVertices' in n)) continue;
      const m = n as Mesh;
      const d = data(m);
      statics.push(m);
      m.receiveShadows = d.receive ?? true;
      if ((d.cast ?? true) && m.isVisible) casters.push(m);
      if (moves(m)) moving.push(m);
      else {
        m.freezeWorldMatrix();
        m.doNotSyncBoundingInfo = true;
      }
    }
  }
  hall.mirror.place();
  for (const gen of lights.shadows) for (const m of casters) gen.addShadowCaster(m, false);

  const engine = scene.getEngine();
  return {
    mats, statics, casters, moving, screen, room, hall, door, houseLights: lights,
    lights: [...lights.all, screen.spill],
    shadows: lights.shadows,
    atmosphere: air,
    screenSize: SCREEN,
    pickable: (m) => m.isPickable && m.isEnabled(),
    sync() {
      if (!dirty) return;
      dirty = false;
      // Only FAST snapshot mode needs a new recording for a light or material change: STANDARD mode
      // still updates every uniform buffer (Babylon docs, WebGPU snapshot rendering). WebGPU only.
      if (engine instanceof WebGPUEngine && engine.snapshotRendering && engine.snapshotRenderingMode === Constants.SNAPSHOTRENDERING_FAST) engine.snapshotRenderingReset();
    },
    freeze() {
      for (const m of still) m.freeze();
    },
  };
}
