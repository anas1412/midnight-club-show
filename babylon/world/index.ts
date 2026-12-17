// The game's house built natively in Babylon (no three.js): the hall, the stairs, the cinema and all
// they hold, the front door, the screen and every light, set the way the game sets them with the
// player up in the cinema and no film playing (src main.ts lightTheNight() and frame() with
// indoors = upstairs = house = 1), as babylon/house.ts sets the three.js house before converting it.
// The street outside (exterior.ts) is built too, with the front door at work (door.ts): the street,
// the hall and the cinema each keep their own light, and each has its own bounce.
import { atmosphere, type Atmosphere } from './atmosphere';
import {
  ClusteredLightContainer, Constants, Mesh, PBRMaterial, Quaternion, Vector3, WebGPUEngine, type AbstractMesh, type Light, type Material, type Node, type Scene, type ShadowGenerator, TransformNode,
} from '@babylonjs/core';
import type { Quality } from '../../src/render/quality';
import { HALL, UP } from '../../src/world/layout';
import { FRONT, GATE_Z } from '../../src/world/street';
import { Shapes, data, euler, type PartData } from '../render/geometry';
import { DENSITY, bake, bakedLight, loadBaked, prepareAtlases, type LightAtlas } from '../render/lightmap';
import { createMaterials, lin, surfaces, type Materials, type Surfaces } from '../render/materials';
import { bounce, type Bounce, type RoomName, type BounceSource } from './bounce';
import { doorway, type Doorway } from './door';
import { buildExterior, type Exterior } from './exterior';
import { frontDoor, type FrontDoor } from './fixtures';
import { buildHall, type Hall } from './hall';
import type { Kit } from './kit';
import { RoomLightsPlugin } from '../plugins';
import { AMBER, houseLights, type HouseLights } from './lights';
import { buildRoom, ROOM, type Room } from './room';
import { SCREEN, showScreen, type ShowScreen } from './screen';

export { HALL_BOUNDS, PHONE, PROPS } from './hall';
export { ROOM } from './room';
export { SCREEN } from './screen';
export { STREET } from './exterior';


export interface House {
  mats: Materials;
  /** The generated surfaces, shared by every material library (render/materials.ts surfaces()). */
  textures: Surfaces;
  /** Every mesh of the house: walls, furniture and fixtures, merged by material, and the parts that move or change. */
  statics: AbstractMesh[];
  /** Every light of the house, made now and kept. */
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
  /** The street in front of the house, its lamps and the moon (exterior.ts). */
  street: Exterior;
  door: FrontDoor;
  /** The front door at work: wanted open or shut, swung by a Babylon Animation (door.ts). Its progress is the Moment's doorOpen. */
  doorway: Doorway;
  houseLights: HouseLights;
  /** How the house is lit this moment: call update() every frame. */
  atmosphere: Atmosphere;
  /** The light each room throws back on itself (bounce.ts): call update() every frame after atmosphere.update(). */
  bounce: Bounce;
  /**
   * Puts something that moves about the house (a guest, a plate) in `room`'s light: that room's bounce
   * on `materials`, and only that room's shadowless lights on `meshes`; on the street, out of the reach
   * of the cinema's floor lamps too (see buildHouse()). A no-op when `key` is already
   * there, unless its meshes or materials changed (`force`). Returns whether anything changed: a
   * recorded snapshot must then be recorded again.
   */
  enter(key: object, meshes: AbstractMesh[], materials: Material[], room: RoomName, force?: boolean): boolean;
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
  /** Each room's lightmap atlases (render/lightmap.ts). */
  lightmaps: Record<RoomName, LightAtlas[]>;
  /**
   * Bakes every room's light (render/lightmap.ts bake()): call once, from the bake page only. It
   * takes the bulbs out of their clusters and leaves the switches where the bake set them.
   */
  bakeLight(): Promise<Record<RoomName, ArrayBuffer>>;
  /**
   * Lights the house's still surfaces from their baked light, where each room's file is good: they
   * leave every live light but the screen's and the TV's glow. With every room baked the floor lamps
   * lose their shadow maps (nothing still is lit by them) and keep to the cinema as its other bulbs
   * do. Returns the rooms lit from their bake. Call before anything is compiled.
   */
  useBakedLight(url: (room: RoomName) => string, log: (...a: unknown[]) => void): Promise<RoomName[]>;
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

export async function buildHouse(scene: Scene, quality: Quality, bounceFrom: BounceSource): Promise<House> {
  // The worker's baked textures are not used: the surfaces are drawn on the GPU (render/textures.ts).
  // Each room its own materials (sharing the textures), so each can be lit by its own bounce.
  const tex = surfaces(scene);
  const mats = createMaterials(scene, tex), hallMats = createMaterials(scene, tex);
  const still: Material[] = [];
  let dirty = false, rebound = false;
  const kit: Kit = { scene, s: new Shapes(scene), mats, changed: () => { dirty = true; }, rebound: () => { rebound = true; }, still: (m) => { still.push(m); } };

  const lights = houseLights(scene, quality.shadowSize);
  const hallKit: Kit = { ...kit, mats: hallMats };
  const hall = buildHall(hallKit, lights, quality.mirror);
  const room = buildRoom(kit, lights);
  const screen = showScreen(kit, lights, new Vector3(0, UP, -ROOM.halfDepth), 0);
  const door = frontDoor(hallKit);
  door.object.position.set(0, 0, HALL.z1);
  door.object.rotationQuaternion = euler(0, Math.PI, 0);
  // The street, with materials of its own (lit by its own bounce, as each room is).
  const streetKit: Kit = { ...kit, mats: createMaterials(scene, tex) };
  const street = buildExterior(streetKit, lights);
  const opener = doorway(scene, door);

  // Which rooms are drawn, and what stands in each (enter()): whatever stands in a room is drawn with
  // it. A room out of sight has its lights off, so its cluster holds no lights; a guest or plate left
  // drawn there would be lit by an empty cluster (WebGPU: a bind group with no texture), and could
  // not be seen anyway. Hidden by layerMask 0, which no camera or render target draws and nothing
  // else here sets.
  const drawn: Record<RoomName, boolean> = { cinema: true, hall: true, street: true };
  const standing = new Map<object, { meshes: AbstractMesh[]; place: RoomName }>();
  const reveal = (meshes: AbstractMesh[], shown: boolean): void => { for (const m of meshes) m.layerMask = shown ? 0x0fffffff : 0; };
  const shows = (name: RoomName, show: (shown: boolean) => void) => (shown: boolean): void => {
    show(shown);
    drawn[name] = shown;
    for (const s of standing.values()) if (s.place === name) reveal(s.meshes, shown);
  };
  // The switches, and which rooms are drawn (atmosphere.ts).
  const air = atmosphere(scene, lights, { ...room, show: shows('cinema', room.show) }, { ...hall, show: shows('hall', hall.show) }, { ...street, show: shows('street', street.show) });

  // Every mesh: shadows as each part asked, still ones frozen in place. The street's meshes cast
  // into no shadow map: the only lights with shadows are the cinema's floor lamps, kept off the street (below).
  const roots: TransformNode[] = [hall.group, room.group, screen.object, door.object, street.group];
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
      if ((d.cast ?? true) && m.isVisible && root !== street.group) casters.push(m);
      if (moves(m)) moving.push(m);
      else {
        m.freezeWorldMatrix();
        m.doNotSyncBoundingInfo = true;
      }
    }
  }
  hall.mirror.place();
  // A room is hidden by disabling its group (show()), and Babylon counts a light under a disabled
  // node as disabled and leaves it out of every mesh's light list: shaders made while the room was
  // hidden had a light fewer, and the right ones were compiled mid-game (measured: the TV's glow,
  // under the cinema's group; the portraits and the tube compiled again on stepping inside, a 2.4 s
  // frame). So each light hangs from a still node of its own outside the rooms, where it was.
  for (const group of [room.group, hall.group, street.group]) {
    for (const light of scene.lights) {
      if (!light.parent || !light.isDescendantOf(group)) continue;
      const at = new TransformNode(`${light.name}:at`, scene);
      at.rotationQuaternion = new Quaternion();
      (light.parent as TransformNode).getWorldMatrix().decompose(at.scaling, at.rotationQuaternion, at.position);
      at.computeWorldMatrix(true);
      at.freezeWorldMatrix();
      light.parent = at;
    }
  }
  const meshesOf =(...nodes: TransformNode[]): AbstractMesh[] => nodes.flatMap((n) => under(n).filter((c): c is AbstractMesh => 'getTotalVertices' in c));
  // Each room's shadowless light kept to it: no light through the floor between them (lights.ts).
  const cinemaMeshes = meshesOf(room.group, screen.object), hallMeshes = meshesOf(hall.group, door.object), streetMeshes = meshesOf(street.group);
  // The baked light (render/lightmap.ts): every still, lit surface of each room gets lightmap
  // coordinates, one atlas per material. A material also worn by something that moves is copied for
  // it first, so the moving part keeps live light and the still ones share the atlas.
  const bakeable = (m: AbstractMesh): m is Mesh => m instanceof Mesh && !moves(m) && m.isVisible && m.material instanceof PBRMaterial && !m.material.unlit && !!m.getIndices()?.length;
  const lightmaps = {} as Record<RoomName, LightAtlas[]>;
  for (const [name, meshes] of [['cinema', cinemaMeshes], ['hall', hallMeshes], ['street', streetMeshes]] as const) {
    const byMaterial = new Map<PBRMaterial, Mesh[]>();
    for (const m of meshes) if (bakeable(m)) byMaterial.set(m.material as PBRMaterial, [...(byMaterial.get(m.material as PBRMaterial) ?? []), m]);
    for (const m of meshes) {
      if (bakeable(m) || !(m.material instanceof PBRMaterial) || !byMaterial.has(m.material)) continue;
      m.material = m.material.clone(`${m.material.name}:live`);
    }
    lightmaps[name] = prepareAtlases(byMaterial, DENSITY[name]);
  }
  bakedLight.tint = lin(AMBER);
  lights.excludeRoom('cinema', [...hallMeshes, ...streetMeshes]);
  lights.excludeRoom('hall', [...cinemaMeshes, ...streetMeshes]);
  // The street's moon and lamps stay out of the house: its walls are between, and none of these casts
  // a shadow. The front door is lit from both sides: the street's light on its outer face, the hall's
  // on its inner one (a face turned from a light takes none of it).
  lights.excludeRoom('street', [...cinemaMeshes, ...meshesOf(hall.group)]);
  // The cinema's floor lamps keep to it by their shadows, but their shadow maps end at shadowMaxZ
  // (lights.ts), short of the street: the street is kept out of their light.
  for (const lamp of lights.lamps) lamp.excludedMeshes.push(...streetMeshes);
  // Each room captured from its middle at eye height, with the house lights up, seeing the whole
  // house: the other room's light down or up the stairwell is in its bounce.
  const whole = [...cinemaMeshes, ...hallMeshes];
  // The pier glass hangs on the hall's wall, below the cinema's floor: it shows the hall, the street
  // through the front door, and whoever stands in them, never the room upstairs. A mesh it may draw
  // is compiled again for it (the reflected camera and its clip plane are shader defines: measured,
  // 36 of the house's 156 PBR shaders while it drew the whole scene), so the cinema is left out.
  const upstairs = new Set<AbstractMesh>(cinemaMeshes);
  hall.mirror.exclude(upstairs);
  const at = (eye: Vector3) => () => air.update({ eye, doorOpen: 0, showLevel: 0 });
  const cinemaEye = new Vector3(0, UP + 1.6, 0), hallEye = new Vector3((HALL.x0 + HALL.x1) / 2, 1.6, (HALL.z0 + HALL.z1) / 2);
  // The street is captured from the middle of the garden path at eye height, the door shut, seeing
  // the street, the house front and the sky: the night sky's own light is in its bounce, and the
  // porch lamp's light on the step is not all it sees. Its light is the moon's and the sky's, which
  // never change, and its lamps', which stay on: its bounce keeps the strength it was captured at.
  const streetEye = new Vector3(0, 1.6, (FRONT + GATE_Z) / 2);
  const light = bounce(scene, [
    { name: 'cinema', at: cinemaEye, meshes: cinemaMeshes, seen: whole, light: at(cinemaEye), level: () => room.fittings.level },
    { name: 'hall', at: hallEye, meshes: hallMeshes, seen: whole, light: at(hallEye), level: () => hall.lantern.level },
    { name: 'street', at: streetEye, meshes: streetMeshes, seen: [...streetMeshes, ...meshesOf(door.object)], light: at(streetEye), level: () => 1 },
  ], bounceFrom);
  for (const gen of lights.shadows) for (const m of casters) gen.addShadowCaster(m, false);

  const engine = scene.getEngine();
  /** The room each thing that moves about is in (enter()). */
  const rooms = new Map<object, RoomName>();
  const ROOMS = ['cinema', 'hall', 'street'] as const;
  return {
    lightmaps,
    async bakeLight() {
      // Bulbs out of their clusters: a cluster finds a pixel's lights by where it is on the screen,
      // and a bake draws in lightmap coordinates. As plain lights each keeps its room (excludedMeshes).
      for (const c of Object.values(lights.clusters)) {
        for (const l of [...c.lights]) { c.removeLight(l); l.excludedMeshes.push(...c.excludedMeshes); }
      }
      // Every room drawn: a hidden room's meshes are disabled, and a render target skips them.
      room.show(true); hall.show(true); street.show(true);
      const cinemaOn = (v: number): void => { for (const l of room.lamps) l.setLevel(v); room.fittings.setLevel(v); };
      const othersOn = (v: number): void => { hall.lantern.setLevel(v); street.lamps.setLevel(v); street.moon.intensity = v * moonlight; };
      const moonlight = street.moon.intensity;
      // Every light, now each a light of its own, but the screen's and the TV's glows: they follow the
      // picture, so they stay live on the baked surfaces (useBakedLight()).
      const glows = new Set<Light>([screen.glow, room.tv.glow]);
      const baked = scene.lights.filter((l) => !(l instanceof ClusteredLightContainer) && !glows.has(l));
      const out = {} as Record<RoomName, ArrayBuffer>;
      for (const r of ROOMS) {
        out[r] = await bake(scene, lightmaps[r], baked, () => { cinemaOn(1); othersOn(0); }, () => { cinemaOn(0); othersOn(1); }, bakedLight.tint);
      }
      return out;
    },
    async useBakedLight(url, log) {
      const done: RoomName[] = [];
      for (const r of ROOMS) if (await loadBaked(scene, url(r), lightmaps[r], log)) done.push(r);
      const glows = new Set<Light>([screen.glow, room.tv.glow]);
      for (const r of done) {
        const meshes = lightmaps[r].flatMap((a) => a.meshes);
        for (const l of [...lights.all, street.moon]) if (!glows.has(l)) l.excludedMeshes.push(...meshes);
        for (const m of meshes) m.receiveShadows = false;
      }
      if (done.length === ROOMS.length) {
        for (const gen of lights.shadows) gen.dispose();
        lights.shadows.length = 0;
        lights.clusterLamps();
      }
      return done;
    },
    mats, textures: tex, statics, casters, moving, screen, room, hall, street, door, doorway: opener, houseLights: lights,
    get lights() { return lights.all; },
    shadows: lights.shadows,
    atmosphere: air,
    bounce: light,
    enter(key, meshes, materials, place, force = false) {
      const was = rooms.get(key);
      let changed = light.follow(key, materials, place, force);
      if (was !== place || force) {
        // Its lights are laid out alike in every room, so it has one shader everywhere (each other
        // layout is a pipeline the GPU builds, about a second each on Windows): its room's cluster, and
        // every light a cluster cannot hold (the floor lamps while they cast shadows, the TV's and the
        // screen's area lights, the moon), those not of its room weighed 0 (plugins.ts RoomLightsPlugin).
        // The other rooms' clusters stay off it: three clusters compile in half a second more than one.
        // A mesh puts a light let back in at the end of its lights (AbstractMesh._resyncLightSource), so
        // every cluster leaves first and its room's comes back last: the same order whichever room it
        // was in. Each excludedMeshes set is one resync.
        const these = new Set<AbstractMesh>(meshes);
        const without = (l: Light): AbstractMesh[] => l.excludedMeshes.filter((m) => !these.has(m));
        for (const l of lights.all) l.excludedMeshes = l instanceof ClusteredLightContainer ? [...without(l), ...meshes] : without(l);
        lights.clusters[place].excludedMeshes = without(lights.clusters[place]);
        const mine = new Set<Light>([...lights.shadowless[place], ...(place === 'cinema' ? lights.lamps : [])]);
        for (const mat of materials) {
          if (!(mat instanceof PBRMaterial)) continue;
          const weigh = (mat.pluginManager?.getPlugin('RoomLights') as RoomLightsPlugin | null) ?? new RoomLightsPlugin(mat);
          weigh.reaches = (l) => mine.has(l);
        }
        rooms.set(key, place);
        changed = true;
      }
      // Drawn as its room is (see drawn, above); a guest dressed anew brings new meshes.
      const s = standing.get(key);
      if (!s || s.place !== place || s.meshes !== meshes) {
        standing.set(key, { meshes, place });
        reveal(meshes, drawn[place]);
      }
      return changed;
    },
    screenSize: SCREEN,
    pickable: (m) => m.isPickable && m.isEnabled(),
    sync() {
      if (!dirty && !rebound) return;
      // A value changed: only FAST snapshot mode needs a new recording, STANDARD still updates every
      // uniform buffer (Babylon docs, WebGPU snapshot rendering). A binding or a mesh changed
      // (Kit.rebound()): both modes do, the recorded bind groups and meshes are the old ones. WebGPU only.
      const record = rebound || engine.snapshotRenderingMode === Constants.SNAPSHOTRENDERING_FAST;
      dirty = rebound = false;
      if (engine instanceof WebGPUEngine && engine.snapshotRendering && record) engine.snapshotRenderingReset();
    },
    freeze() {
      for (const m of still) m.freeze();
    },
  };
}
