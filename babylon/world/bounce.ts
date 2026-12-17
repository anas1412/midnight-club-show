// The light the house throws back on itself: each room captured from its middle by a Babylon
// ReflectionProbe, lit by its own lamps, and used as the environment of that room's surfaces.
// This replaces a studio room transcribed from three.js (RoomEnvironment), whose glowing panels
// lit every room alike and lit ceilings as brightly as floors.
//
// - Diffuse: an irradiance cube computed on the GPU (HDRIrradianceFiltering), so a floor facing
//   the lamp-lit room is lit and a ceiling over a dark room is not. Babylon's spherical harmonics
//   come from reading the cube back to the CPU; that readback gave no direction here (measured,
//   Phase 0: every linear term 0), the irradiance cube needs no readback.
// - Specular: the same cube prefiltered by roughness (HDRFiltering), which keeps the irradiance cube.
// - Each room's PBR materials take their room's cube as reflectionTexture. The rooms must not
//   share a material (checked: an error names any that is shared).
// - Captured at load, with the room's lights at full (BOUNCES). How bright the bounce is
//   afterwards follows the lights that made it, on each room's own materials (update()).
// - Guests carry the cube of the room they stand in (follow()).
import {
  BaseTexture, Constants, CreateEnvTextureAsync, CubeTexture, HDRFiltering, PBRMaterial, RawCubeTexture, ReflectionProbe, Texture, type AbstractMesh, type Material, type Scene, type Vector3,
} from '@babylonjs/core';
import { settled } from '../render/lightmap';
import { DOORWAY, STAIRS } from '../../src/world/layout';
import { INNER } from '../../src/world/street';
// Babylon's own class, not re-exported from the package root (its shaders are).
import { HDRIrradianceFiltering } from '@babylonjs/core/Materials/Textures/Filtering/hdrIrradianceFiltering';

/** The house's rooms, and the street in front of it (world/exterior.ts): each lit by its own light, and its own bounce. */
export type RoomName = 'cinema' | 'hall' | 'street';

export interface RoomCapture {
  name: RoomName;
  /** Where the probe stands: the room's middle, at eye height. */
  at: Vector3;
  /** Everything of the room: lit by its bounce. */
  meshes: AbstractMesh[];
  /**
   * Everything seen from where the probe stands: the whole house, so light that comes in from the
   * other room (down or up the open stairwell) is part of this room's bounce, as it is in a house.
   */
  seen: AbstractMesh[];
  /** Sets the room's lights as they are at full, for the capture. */
  light(): void;
  /** How strong the room's lights are now, in any unit: its bounce scales with it against the capture. */
  level(): number;
}

/**
 * Where each room's bounce comes from. 'baked': the house's own .env files (babylon/public/bounce/,
 * written by the dev server: npm run babylon, then ?bake=1), loaded before anything is compiled. 'bake': captured and
 * filtered here, as those files are made; `baked` then holds each room's .env.
 */
export type BounceSource = { kind: 'baked'; url: (room: RoomName) => string } | { kind: 'bake' };

export interface Bounce {
  /** Resolves once every room has its bounce and its materials use it. */
  ready: Promise<void>;
  /** When baking: each room's bounce as a Babylon .env file, once captured. */
  baked: Promise<Record<RoomName, ArrayBuffer>> | null;
  /**
   * Brightens or dims each room's bounce with the lights that make it, as they are now against their
   * capture, on that room's materials and on those that follow it. Call every frame, after the
   * switches are set: it writes only when a room's lights have moved (a switch, not every frame).
   */
  update(): void;
  /**
   * Gives `materials` (a guest's, say) the bounce of `room`, and keeps their strength with it. A
   * no-op when `key` already has that room, unless `materials` changed (pass `force`). Returns
   * whether anything changed: a recorded snapshot must then be recorded again (new textures bound).
   */
  follow(key: object, materials: Material[], room: RoomName, force?: boolean): boolean;
  /** The room a point is in: out past the middle of the front door's wall is the street; up the stairs past the landing is the cinema. */
  roomAt(p: Vector3): RoomName;
}

const SIZE = 256;
/**
 * How many times the light bounces: each a capture of every room. One: a second round sees the first
 * bounce on the walls, but giving the rooms their bounce changes every room material's shader, so the
 * house is compiled again before the second round can draw (measured, Phase 0: about 6 s more load,
 * for a difference hard to see).
 */
const BOUNCES = 1;
/** The landing's height: above it is the cinema's light (src/world/layout.ts STAIRS.landing.y). */
const LANDING = STAIRS.landing.y;

/** The PBR materials of `meshes`. */
function pbrOf(meshes: AbstractMesh[]): Set<PBRMaterial> {
  const out = new Set<PBRMaterial>();
  for (const m of meshes) {
    const mat = m.material;
    // A material with a reflection of its own (the hall's mirror) keeps it.
    if (mat instanceof PBRMaterial && !mat.reflectionTexture) out.add(mat);
    for (const sub of mat?.getClassName() === 'MultiMaterial' ? (mat as unknown as { subMaterials: (Material | null)[] }).subMaterials : []) if (sub instanceof PBRMaterial && !sub.reflectionTexture) out.add(sub);
  }
  return out;
}

/** Where the street starts: the middle of the front wall's thickness, in the doorway (src/world/layout.ts DOORWAY). */
const STREET_Z = INNER + DOORWAY.depth / 2;

/** The room a point is in: out past the middle of the front door's wall is the street; up the stairs past the landing is the cinema. */
const roomAt = (p: Vector3): RoomName => (p.z > STREET_Z ? 'street' : p.y > LANDING ? 'cinema' : 'hall');

export function bounce(scene: Scene, rooms: RoomCapture[], source: BounceSource): Bounce {
  const baking = source.kind === 'bake';
  const engine = scene.getEngine();
  const materials = new Map<RoomName, Set<PBRMaterial>>(rooms.map((r) => [r.name, pbrOf(r.meshes)]));
  const shared = rooms.flatMap((r, i) => rooms.slice(i + 1).flatMap((o) => [...materials.get(r.name)!].filter((m) => materials.get(o.name)!.has(m))));
  if (shared.length) throw new Error(`Rooms share materials, so they cannot each have their own light: ${shared.map((m) => m.name).join(', ')}`);

  // Until its capture, each room is lit by no bounce: a black cube, made as the filtered cubes are
  // sampled (a cube, linear, with an irradiance cube). A PBR material compiles a shader for each set
  // of its defines, and a reflection cube with its irradiance is part of that set: a material that
  // got its bounce only after the capture had its shader built twice, once to be captured and once
  // to be played (measured: 43 of the house's 156 PBR shaders). With the black cube from the start
  // the capture draws with the shader the game plays with, and the real cube is only a new texture.
  const black = new RawCubeTexture(scene, Array.from({ length: 6 }, () => new Uint8Array(4)), 1, Constants.TEXTUREFORMAT_RGBA, Constants.TEXTURETYPE_UNSIGNED_BYTE, false);
  black.name = 'bounce:none';
  black.gammaSpace = false;
  black.irradianceTexture = black;
  // Turned as a probe's cube is (Babylon's ReflectionProbe: invertZ in a right-handed scene), which
  // the filtered cubes keep (capture()): the turn is a define (REFLECTIONMAP_OPPOSITEZ), and a black
  // cube turned the other way had every material compiled again when its room's light came (measured:
  // 74 shaders built on stepping inside).
  black.invertZ = scene.useRightHandedSystem;
  /** Each room's light: the filtered cube, as a plain texture (see capture()); black until captured. */
  const cubes = new Map<RoomName, BaseTexture>(baking ? rooms.map((r) => [r.name, black]) : []);
  /** Each room's light level when it was captured. */
  const base: Record<RoomName, number> = { cinema: 1, hall: 1, street: 1 };
  const followers = new Map<object, { materials: Material[]; room: RoomName | null }>();
  let ready = false;

  /** Each room's bounce strength now: its lights' level against their level at the capture. */
  const levels: Record<RoomName, number> = { cinema: 1, hall: 1, street: 1 };
  // A PBR material marks all its textures dirty on every change of its environmentIntensity, so it
  // is written only when a room's lights move (measured, Phase 0: written every frame, under a lamp
  // flicker, it cost 11 ms of CPU a frame).
  const apply = (mats: Iterable<Material>, room: RoomName): void => {
    const cube = cubes.get(room);
    if (!cube) return; // not loaded yet: the load gives every follower its room's cube
    for (const m of mats) if (m instanceof PBRMaterial) { m.reflectionTexture = cube; m.environmentIntensity = levels[room]; }
  };

  for (const room of rooms) apply(materials.get(room.name)!, room.name);

  /** Draws `room` into a new probe from its middle, lit as at full, and makes the filtered cube its light. */
  const capture = async (room: RoomCapture): Promise<BaseTexture> => {
    const probe = new ReflectionProbe(`bounce:${room.name}`, SIZE, scene, true, true, true);
    probe.position.copyFrom(room.at);
    probe.renderList!.push(...room.seen);
    // Drawn once, by hand, below, and never by the scene: a probe the scene lists is drawn in its
    // render-target pass, once (RENDER_ONCE) and, under snapshot rendering, every frame (Babylon's
    // ObjectRenderer: "When snapshot rendering is active, this always returns true"), so into the
    // cube while the room's materials sample it (a WebGPU validation error, measured). Taken off the
    // scene's list as its own dispose() does.
    const listed = scene.reflectionProbes.indexOf(probe);
    if (listed >= 0) scene.reflectionProbes.splice(listed, 1);
    // Drawn inside a frame of the scene, once its shaders for the probe's pass are built (a render
    // target skips a mesh whose material is not ready for it), with the room's lights at full and
    // the bounce it already has at full strength.
    const draw = (): Promise<void> => new Promise<void>((done) => {
      const tryCapture = scene.onBeforeRenderObservable.add(() => {
        room.light();
        if (!probe.cubeTexture.isReadyForRendering()) return;
        base[room.name] = room.level();
        probe.cubeTexture.render();
        scene.onBeforeRenderObservable.remove(tryCapture);
        done();
      });
    });
    // Ready is not built: on WebGPU a pipeline is built in the background the first time it is drawn,
    // and the draws whose pipeline is not built yet are left out of the cube without a word. Drawn
    // once for the probe's pipelines to be built, and again once none is pending (lightmap.ts
    // settled()). Measured: captured during the load's compile, the cinema, captured first, came out
    // 128 times darker than the hall (irradiance l00 0.0014 against 0.18), its walls missing.
    await draw();
    await settled(scene, 10);
    await draw();
    // The drawing reaches the GPU when the frame ends; filtering before that reads an empty cube.
    await new Promise<void>((done) => engine.onEndFrameObservable.addOnce(() => done()));
    // Offline quality, as Babylon's docs ask for prefiltering (the real-time default left blotches
    // and rings on matte surfaces).
    const quality = Constants.TEXTURE_FILTERING_QUALITY_OFFLINE;
    probe.cubeTexture.irradianceTexture = await new HDRIrradianceFiltering(engine, { quality }).prefilter(probe.cubeTexture);
    await new HDRFiltering(engine, { quality }).prefilter(probe.cubeTexture);
    const rt = probe.cubeTexture; // now holding the filtered cube (prefilter swaps it in)
    // The materials get the filtered cube as a plain texture, as HDRIrradianceFiltering gives its own:
    // a material whose reflectionTexture is a render target has it drawn again with every camera
    // (and, under snapshot rendering, every frame), over the filtered light, while it is sampled
    // (measured, Phase 0: both cubes redrawn every frame, a WebGPU validation error, black frames).
    const internal = rt.getInternalTexture()!;
    internal.incrementReferences(); // the plain texture's own hold on it: the probe goes below
    const cube = new BaseTexture(scene, internal);
    cube.name = `bounce:${room.name}`;
    cube.coordinatesMode = Texture.CUBIC_MODE;
    cube.gammaSpace = false;
    cube.invertZ = rt.invertZ; // the probe's, for a right-handed scene
    cube.lodGenerationOffset = rt.lodGenerationOffset;
    cube.lodGenerationScale = rt.lodGenerationScale;
    probe.dispose();
    return cube;
  };

  /**
   * The baked bounce: each room's .env, a prefiltered cube with its irradiance, as the capture made
   * it. Turned as the probe's cube was (invertZ in a right-handed scene), which a material's shader
   * carries as a define. Loaded before the game compiles a shader, so each is compiled once, lit.
   */
  const load = (room: RoomName, url: string): Promise<BaseTexture> => new Promise((done, fail) => {
    const cube: CubeTexture = new CubeTexture(url, scene, {
      prefiltered: true, forcedExtension: '.env',
      onLoad: () => done(cube),
      onError: (message) => fail(new Error(`The bounce of the ${room} did not load (${url}): ${message ?? 'no reason given'}. Bake it: npm run babylon, then open the page with ?bake=1`)),
    });
    cube.name = `bounce:${room}`;
    cube.gammaSpace = false;
    cube.invertZ = scene.useRightHandedSystem;
  });

  const done = source.kind === 'baked' ? (async () => {
    const loaded = await Promise.all(rooms.map(async (r) => [r.name, await load(r.name, source.url(r.name))] as const));
    for (const [name, cube] of loaded) cubes.set(name, cube);
    for (const room of rooms) apply(materials.get(room.name)!, room.name);
    for (const f of followers.values()) if (f.room) apply(f.materials, f.room);
    black.dispose();
    ready = true;
  })() : (async () => {
    // BOUNCES rounds. A probe is never drawn while its own cube is sampled: each round draws new
    // probes. One room at a time: each capture sets the lights its own way.
    for (let round = 0; round < BOUNCES; round++) {
      const next = new Map<RoomName, BaseTexture>();
      for (const room of rooms) next.set(room.name, await capture(room));
      // The rooms move to the new light together, and only then is the old one let go: a material
      // left sampling a freed cube binds nothing (measured: null irradianceSampler, WebGPU errors).
      const old = [...cubes.values()];
      for (const [name, cube] of next) cubes.set(name, cube);
      for (const room of rooms) apply(materials.get(room.name)!, room.name);
      for (const f of followers.values()) if (f.room) apply(f.materials, f.room);
      for (const cube of old) if (cube !== black) cube.dispose();
    }
    black.dispose();
    ready = true;
  })();

  return {
    ready: done,
    // Each room baked at its lights' full level (capture() turns them up), which `base` keeps as 1.
    baked: baking ? done.then(async () => {
      for (const room of rooms) if (base[room.name] !== 1) throw new Error(`The ${room.name} was captured at level ${base[room.name]}, not at full: its bake would be dimmed`);
      const out = {} as Record<RoomName, ArrayBuffer>;
      for (const room of rooms) out[room.name] = await CreateEnvTextureAsync(cubes.get(room.name)!);
      return out;
    }) : null,
    update() {
      if (!ready) return;
      for (const room of rooms) {
        const v = room.level() / base[room.name];
        if (v === levels[room.name]) continue;
        levels[room.name] = v;
        for (const m of materials.get(room.name)!) m.environmentIntensity = v;
        for (const f of followers.values()) if (f.room === room.name) for (const m of f.materials) if (m instanceof PBRMaterial) m.environmentIntensity = v;
      }
    },
    follow(key, mats, room, force = false) {
      const f = followers.get(key);
      if (f && f.room === room && !force) return false;
      followers.set(key, { materials: mats, room });
      apply(mats, room); // the black cube until the rooms are captured: the shader it plays with
      return ready;
    },
    roomAt,
  };
}
