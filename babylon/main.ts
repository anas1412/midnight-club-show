// The Babylon build (docs/BABYLON_PLAN.md): the cinema on Babylon.js, WebGPU with fast snapshot
// rendering, Havok with a character controller on real stairs. Separate from the game.
// URL options: ?engine=webgl (force WebGL2)  ?snapshot=standard|fast|0  ?asyncPipelines=0  ?shadows=0
// ?pad=N (extra draws, to match the three.js build's draw count)  ?cell=0.02 (body detail; 0.02 is
// High)  ?walker=<species>  ?camera=follow  ?quality=low|medium|high  ?look=0  ?speed=N
import './measure.js';
import HavokPhysics from '@babylonjs/havok';
import havokWasm from '@babylonjs/havok/lib/esm/HavokPhysics.wasm?url';
import {
  KeyboardEventTypes, Constants, EasingFunction, SineEase,
  CharacterSupportedState, Color4, MultiMaterial, Engine, FreeCamera, MeshBuilder, HavokPlugin, PBRMaterial, PhysicsCharacterController, Quaternion, Scene,
  PhysicsRaycastResult, RegisterMaterialPlugin, StandardMaterial, SnapshotRenderingHelper, WebGPUCacheRenderPipeline, type Material, Tools, Vector3, WebGPUEngine, type AbstractMesh,
} from '@babylonjs/core';
import { buildColliders, buildStreetColliders, FILTER } from './colliders';
import { arrival } from './player/arrival';
import { buildGuest, idle, SPECIES, Workshop, type Guest, type SpeciesId } from './characters';
import { CAST, Hold, type PlayerBody } from './player/body';
import { ThirdPerson } from './player/thirdPerson';
import { Zones } from './player/zones';
import { Dressing } from './player/dressing';
import { Interact, type Spot } from './player/interact';
import { Props } from './player/props';
import { Seating } from './player/seats';
import { buildHouse } from './world';
import { Curtain } from './ui/curtain';
import { Lean, THEATRE_LAYER } from './show/lean';
import { Sound } from './show/sound';
import { Television } from './show/television';
import { ScreenShare } from '../src/show/share';
import { angleDelta, damp, lerp } from '../src/core/math';
import { createMaterials } from './render/materials';
import { SteadyDefinesPlugin } from './plugins';
import { loadSettings, saveSettings } from '../src/core/settings';
import { qualityFor } from '../src/render/quality';
import { applyLook } from './look';
import { mountUI } from './ui';
import { mountNetwork, type Network } from './net';
import { DOOR, HALL, STAIR_PATH, STANDING, UP } from '../src/world/layout';
import { INNER } from '../src/world/street';
import { LENS, RUN, WALK } from '../src/player/tuning';
import type { Action } from '../src/core/bindings';

const params = new URLSearchParams(location.search);
// Each line carries the milliseconds since the page started, to place every step of the loading.
const log = (...a: unknown[]): void => { console.info('[babylon]', ...a); report.log.push(`${Math.round(performance.now())} ms  ` + a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')); };
const report: { log: string[]; engine?: string; gpu?: unknown } = { log: [] };
// Anything that goes wrong while loading is shown on the page, not only in the console.
addEventListener('error', (e) => { document.getElementById('hud')!.textContent = `error: ${e.message}`; });
addEventListener('unhandledrejection', (e) => { document.getElementById('hud')!.textContent = `error: ${e.reason?.stack ?? e.reason}`; });

// --- Engine: WebGPU when the browser offers it, WebGL2 otherwise. What was asked for and what was made are both logged.
const canvas = document.getElementById('view') as HTMLCanvasElement;
const hasGpu = 'gpu' in navigator && !!(navigator as Navigator & { gpu?: unknown }).gpu;
log('navigator.gpu present:', hasGpu);
let adapterInfo: unknown = null;
if (hasGpu) {
  const adapter = await (navigator as unknown as { gpu: { requestAdapter(o?: object): Promise<{ info?: Record<string, string> } | null> } }).gpu.requestAdapter({ powerPreference: 'high-performance' });
  adapterInfo = adapter?.info ? { vendor: adapter.info.vendor, architecture: adapter.info.architecture, device: adapter.info.device, description: adapter.info.description } : adapter ? 'adapter, no info' : 'no adapter';
  log('WebGPU adapter:', adapterInfo);
}
// Babylon's own assets (the area lights' LTC table) come from the game's server, not Babylon's CDN:
// babylon/public/babylon mirrors https://assets.babylonjs.com/core.
Tools.AssetBaseUrl = new URL(`${import.meta.env.BASE_URL}babylon`, location.href).href;
const wantWebGL = params.get('engine') === 'webgl';
// Babylon's deterministic lockstep: physics (and the character controller with it) advances in fixed
// 1/60 s steps, at most four a frame, so a slow or stalled frame never moves anyone in one leap.
const LOCKSTEP = { deterministicLockstep: true, lockstepMaxSteps: 4, timeStep: 1 / 60 };
let engine: Engine | WebGPUEngine;
if (!wantWebGL && hasGpu && (await WebGPUEngine.IsSupportedAsync)) {
  const gpuEngine = new WebGPUEngine(canvas, { antialias: true, powerPreference: 'high-performance', adaptToDeviceRatio: true, ...LOCKSTEP });
  await gpuEngine.initAsync();
  // Compiling a render pipeline is what holds the first frames back (measured, Phase 0: 68 pipelines,
  // 7.7 s of shader compiling on one thread of the GPU process). With asynchronous creation a mesh
  // whose pipeline is not ready yet is left out of the frame while it compiles off that thread
  // (Babylon 9.40); post-processes and procedural textures still compile in the frame.
  gpuEngine.asynchronousPipelineCreation = params.get('asyncPipelines') !== '0';
  engine = gpuEngine;
} else {
  engine = new Engine(canvas, true, { powerPreference: 'high-performance', adaptToDeviceRatio: true, ...LOCKSTEP });
}
report.engine = engine.isWebGPU ? 'WebGPU' : `WebGL${(engine as Engine).webGLVersion ?? ''}`;
report.gpu = adapterInfo ?? (engine as Engine).getGlInfo?.();
log('Engine created:', report.engine, engine.description, 'Babylon', Engine.Version);
// Babylon's loading screen from the first moment: over building the house and the guests, then
// compiling every pipeline (below), until there is a whole picture to show.
const curtain = new Curtain();
engine.loadingScreen = curtain;
// The canvas's size, followed from the start (the window resized while loading too): the engine is
// resized once the size has held still for SETTLE ms. A resize rebuilds every render target at the
// new size and, under snapshot rendering, records every draw again (SnapshotRenderingHelper's own
// onResize); a window being dragged fires dozens a second, and each was a full resize and a new
// recording, so the picture stalled and swung between sizes while the window moved. Until it
// settles the browser shows the last frame scaled to the canvas.
const SETTLE = 200;
let settling = 0;
new ResizeObserver(() => {
  clearTimeout(settling);
  settling = window.setTimeout(() => { fitPixels(); engine.resize(); }, SETTLE);
}).observe(canvas);
engine.displayLoadingUI();
curtain.progress(0.08, 'Lighting the lamps');
// Picture quality as the game chooses it: the player's saved setting, or ?quality= (src/main.ts).
const settings = loadSettings();
const asked = params.get('quality');
if (asked === 'low' || asked === 'medium' || asked === 'high') settings.quality = asked;
const QUALITY = qualityFor(settings.quality);
/**
 * The most pixels each quality draws: 720p, 1080p and 1440p (Anas, 2026-12-17). The house's shading costs the GPU per pixel (measured on a
 * GTX 1650, the hall: 29.6 ms a frame at 2400x1350, a full-screen window at 125 % scaling, against
 * 17.9 ms, CPU-bound, at 1132x857), so a pixel ratio alone let a big window ask for more than a
 * frame's worth. Up to the budget the picture is drawn at the screen's own pixels; past it, scaled.
 */
const PIXEL_BUDGET = { low: 1280 * 720, medium: 1920 * 1080, high: 2560 * 1440 } as const;
/** The hardware scaling for the canvas's size now: the quality's pixel ratio, held to its budget. */
function fitPixels(): void {
  const css = canvas.clientWidth * canvas.clientHeight;
  engine.setHardwareScalingLevel(Math.max(1 / QUALITY.pixelRatio, Math.sqrt(css / PIXEL_BUDGET[settings.quality])));
}
fitPixels();

// --- Scene.
// Before any material exists: every lit material writes its shader the same way for the same defines (plugins.ts).
RegisterMaterialPlugin('SteadyDefines', (material) => (material instanceof PBRMaterial || material instanceof StandardMaterial ? new SteadyDefinesPlugin(material) : null));
const scene = new Scene(engine);
scene.useRightHandedSystem = true; // the game's data is three.js's right-handed space
scene.clearColor = new Color4(0.02, 0.015, 0.01, 1);
scene.skipPointerMovePicking = true;
const hk = await HavokPhysics({ locateFile: () => havokWasm });
log('Havok ready');
const gravity = new Vector3(0, -9.81, 0);
// As Babylon's character controller sample creates it: a fixed world step.
const havok = new HavokPlugin(false, hk);
scene.enablePhysics(gravity, havok);

const camera = new FreeCamera('camera', new Vector3(0, UP + 1.6, 3.6), scene);
// The game's lens (src/player/tuning.ts LENS): both engines take a vertical field of view.
camera.fov = Tools.ToRadians(LENS.fov);
camera.minZ = LENS.near; camera.maxZ = LENS.far;
camera.setTarget(new Vector3(0, UP + 1.5, -4));
camera.inputs.clear();

// --- House and guests, built natively in Babylon (babylon/world, babylon/characters). The guests' SDF
// bodies and garments are meshed in the wardrobe's own workers while the house is built.
const t0 = performance.now();
const workshop = new Workshop();
// ?walker=<species> walks; otherwise the guest last chosen at the mirror (settings.guest, by name), in
// what they last wore there (settings.outfit); the first time, the fox. Another species stands by:
// the rat beside the fox, the fox beside anyone else.
const chosen = CAST.find((s) => SPECIES[s]().name === settings.guest);
const walkerId = (params.get('walker') ?? chosen ?? 'fox') as SpeciesId;
const walkerOutfit = !params.get('walker') && chosen && settings.outfit ? settings.outfit : SPECIES[walkerId]().outfit;
if (!(walkerId in SPECIES)) throw new Error(`No species ${walkerId}: ${Object.keys(SPECIES).join(', ')}`);
const standerId: SpeciesId = walkerId === 'fox' ? 'rat' : 'fox';
const tailor = (species: SpeciesId, garments = SPECIES[species]().outfit.garments) => workshop.make({ species, garments, cell: QUALITY.bodyCell });
const walkerCut = tailor(walkerId, walkerOutfit.garments), standerCut = tailor(standerId);
// The bounce is baked (babylon/public/bounce/*.env, loaded below); ?bake=1 captures it
// here under the dev server, which writes the files (vite.babylon.config.ts).
const baking = params.get('bake') === '1';
const house = await buildHouse(scene, QUALITY, baking ? { kind: 'bake' } : { kind: 'baked', url: (room) => `${import.meta.env.BASE_URL}bounce/${room}.env` });
// The house's light, baked (render/lightmap.ts): babylon/public/lightmaps/*.bin, made by ?bakeLight=1
// under the dev server. A room without a good file is lit live, as before.
const bakingLight = params.get('bakeLight') === '1';
const bakedRooms = bakingLight ? [] : await house.useBakedLight((room) => `${import.meta.env.BASE_URL}lightmaps/${room}.bin`, log);
const allBaked = bakedRooms.length === 3;
log('Lightmaps:', bakingLight ? 'baking' : bakedRooms.length ? `baked light in ${bakedRooms.join(', ')}` : 'none, lit live');
curtain.progress(0.35, 'Dressing the guests');
// Each guest its own materials (on the house's textures): it carries the light of the room it is in (world/bounce.ts).
// `let`: the mirror changes who the player is (player/dressing.ts, become() below).
let walker = await buildGuest(scene, { species: walkerId, outfit: walkerOutfit, quality: QUALITY, mats: createMaterials(scene, house.textures), workshop, tailored: walkerCut });
const stander = await buildGuest(scene, { species: standerId, quality: QUALITY, mats: createMaterials(scene, house.textures), workshop, tailored: standerCut });
curtain.progress(0.55, 'Setting the rooms');
// The workshop stays open: the mirror builds guests and tailors clothes in its workers, not on the page.
buildColliders(scene, house.room.boxes, house.hall.boxes);
buildStreetColliders(scene, house.door);
// The way in and out (player/arrival.ts): the page opens on the street, the title, with the walker
// waiting on the step; stepping inside walks them in through the front door, leaving walks them out.
const way = arrival(scene, camera, house.doorway);
/** The materials of `meshes`, once each. */
/** Every material on `meshes`, a multi-material's parts included. */
const materialsOf = (meshes: AbstractMesh[]): Material[] => [...new Set(meshes.flatMap((m) => (m.material instanceof MultiMaterial ? m.material.subMaterials : [m.material])).filter((m): m is Material => !!m))];
// A guest dressed anew has new materials: they take its room's light at once.
for (const g of [walker, stander]) g.onMeshesChanged.add(() => { if (house.enter(g, g.meshes, materialsOf(g.meshes), house.bounce.roomAt(g.root.position), true)) rerecord(`${g.name} dressed`); });
const castFrom = (g: Guest): void => { for (const gen of house.shadows) for (const m of g.casters) gen.addShadowCaster(m, false); };
castFrom(walker); castFrom(stander);
log('Built in', Math.round(performance.now() - t0), 'ms:', house.statics.length, 'house meshes,', house.lights.length, 'lights,', house.casters.length, 'house shadow casters');
const standAt = STANDING[1];
stander.root.position.set(standAt.x, UP, standAt.z);
stander.root.rotationQuaternion = Quaternion.FromEulerAngles(0, Math.PI, 0);
// ?stander=0: only the walker, as the game shows only the player's own guest when playing alone.
if (params.get('stander') === '0') for (const m of stander.meshes) m.setEnabled(false);
log('Guests:', ...[walker, stander].flatMap((g, i) => [i ? '|' : '', g.name, g.meshes.length, 'meshes, radius', g.radius.toFixed(3), 'height', g.height.toFixed(3)]));

// --- Padding: extra separate meshes, so the scene's draw count can be matched to the three.js build's.
const pad = Number(params.get('pad') ?? 0);
if (pad > 0) {
  const padMats = Array.from({ length: 8 }, (_, i) => { const m = new PBRMaterial(`pad${i}`, scene); m.albedoColor.set(0.3 + i * 0.05, 0.2, 0.15); m.metallic = 0; m.roughness = 0.8; return m; });
  for (let i = 0; i < pad; i++) {
    // Rows of small books along the top of the back wall, out of the way.
    const b = MeshBuilder.CreateBox(`pad${i}`, { width: 0.03, height: 0.2, depth: 0.15 }, scene);
    b.position.set(-4.3 + (i % 250) * 0.034, UP + 2.62 + Math.floor(i / 250) * 0.22, 3.9);
    b.material = padMats[i % 8];
    b.freezeWorldMatrix();
  }
  log('Padding meshes added:', pad);
}

// --- Havok character controller, set up and driven as Babylon's own sample does it
// (doc.babylonjs.com "Character Controller", playground WO0H1U#13): a capsule, a state machine
// IN_AIR / ON_GROUND / START_JUMP, calculateMovement for the velocity, ticked in
// onAfterPhysicsObservable (once per lockstep physics step, with that step's length). Our only settings: the capsule's size from the
// built body and the game's walking speed. Every other controller
// property is left at Babylon's default. Nothing here knows about stairs.
// Sized from the guest built; the mirror resizes it with setShapeOptions. Past this point the feet
// are found from the controller's own foot offset (half the capsule), which follows that.
const capsuleHeight = walker.height, capsuleRadius = walker.radius;
// On the step beside the front door, where the title finds them (arrival.ts porch).
const spawn = new Vector3(way.porch.x, way.porch.y + capsuleHeight / 2 + 0.02, way.porch.z);
const controller = new PhysicsCharacterController(spawn, { capsuleHeight, capsuleRadius }, scene);
// The stairs collide as ramps (colliders.ts), so no step height is needed: Babylon's default of 0 stands.
// The game's walking and running speeds (src/player/tuning.ts). ?speed= sets the walk, for measuring.
const walkSpeed = Number(params.get('speed') ?? WALK);
let onGroundSpeed = walkSpeed;
const inAirSpeed = walkSpeed;
const jumpHeight = 0.5;
const characterGravity = gravity;
log('Controller: capsule height', capsuleHeight.toFixed(3), 'radius', capsuleRadius.toFixed(3), 'maxStepHeight', controller.maxStepHeight, 'maxSlopeCosine', controller.maxSlopeCosine, 'keepDistance', controller.keepDistance, '(default)', 'speed', onGroundSpeed);
let yaw = 0; // turned to the street's camera by arrival.ts facing
// The player's guest as the seats, the mirror and the props see it (player/body.ts), and the one
// Hold that moves it when it is not walking: easing onto a seat, to the mirror or a prop.
const body: PlayerBody = { controller, get guest() { return walker; }, get yaw() { return yaw; }, set yaw(v) { yaw = v; } };
const hold = new Hold(body);
// Where the guest can use something (player/zones.ts): Havok triggers, the feet looked up among them each frame.
const zones = new Zones(scene, body);
const up = new Vector3(0, 1, 0);
const forwardLocalSpace = new Vector3(0, 0, 1);
const characterOrientation = Quaternion.Identity();
const inputDirection = new Vector3(0, 0, 0);
let state: 'IN_AIR' | 'ON_GROUND' | 'START_JUMP' = 'IN_AIR';
let wantJump = false;

// Keys through the scene's own keyboard observable (Babylon input), not window listeners.
const keys = new Set<string>();
scene.onKeyboardObservable.add(({ type, event }) => {
  if (type === KeyboardEventTypes.KEYUP) { keys.delete(event.code); return; }
  if (event.repeat) return;
  keys.add(event.code);
  // On the street Space steps inside (ui), and the arrival chooses the camera.
  if (way.stage !== 'house') return;
  if (event.code === 'Space') wantJump = true;
  if (event.code === 'KeyC') useCamera(cameraMode === 'view' ? 'follow' : 'view');
});
// One camera, placed two ways: by a shot (the street's, the props', the measuring view: cameraMode
// 'view'), or by the game's third-person camera on the walker (player/thirdPerson.ts: exactly on its
// orbit round a focus that eases after the head, turned by the mouse, its spring arm cut short by the
// house's colliders: 'follow'). One camera, so changing hands records nothing again (snapshot).
const armRay = new PhysicsRaycastResult();
// Only the house cuts the arm: a ray with no query hits every group (Havok's membership and
// collideWith default to all), the walker's own capsule and the trigger zones with them.
const armQuery = { membership: FILTER.HOUSE, collideWith: FILTER.HOUSE };
const view = new ThirdPerson(scene, camera, (from, to) => { havok.raycast(from, to, armRay, armQuery); return armRay.hasHit ? armRay.hitDistance : null; });
/** The walker's head as drawn this frame: what the camera orbits. */
function eyeNow(): Vector3 {
  const f = drawnNow().feet;
  return new Vector3(f.x, f.y + walker.eye, f.z);
}
// Babylon updates the active camera after the frame's physics steps and before onBeforeRender: the
// walker is drawn where drawnNow() says, which is already known then.
camera.onAfterCheckInputsObservable.add(() => { if (cameraMode === 'follow') view.update(engine.getDeltaTime() / 1000, eyeNow()); });
// The three.js build's look: environment light, ACES tone mapping, bloom and grade (look.ts). ?look=0 leaves it off.
// Leaning in to watch (show/lean.ts): its gliding camera takes the look with the others.
const lean = new Lean({ scene, screen: house.screen, canvas, rerecord: (why, change) => rerecord(why, change) });
const look = params.get('look') !== '0' ? applyLook(scene, [camera, lean.camera], { ...QUALITY, ambientOcclusion: QUALITY.ambientOcclusion && !allBaked }) : null;
let cameraMode: 'view' | 'follow' = 'view';
/** `snap`: the follow camera straight to its place; false lets it ease on from where it is (view.glideFrom). */
function useCamera(mode: 'view' | 'follow', snap = true): void {
  cameraMode = mode;
  // Only following does the mouse and wheel turn the view.
  view.enabled = mode === 'follow' && !lean.leaning;
  if (mode === 'follow' && snap) view.snap(eyeNow());
}

// A scripted walker steers like a player holding a key toward the next point of STAIR_PATH: it
// only chooses the direction. Heights come from the controller and the step blocks alone.
let route: { x: number; z: number }[] = [];
let routeDone: ((r: unknown) => void) | null = null;
let routeStart = 0;
const heights: { t: number; y: number; x: number; z: number; state: number }[] = [];
let logging = false;

/** Where the walker's feet are, from the controller's capsule. */
function feetNow(): Vector3 {
  const p = controller.getPosition();
  return new Vector3(p.x, p.y - controller.footOffset, p.z);
}
/** The direction asked for, in world space: the route's next point, or WASD relative to the camera. */
function wantedDirection(): Vector3 {
  // Paused, or leaning in to watch: the walk keys do nothing until the view is left.
  if (ui.paused || (lean.leaning && way.stage === 'house')) return Vector3.Zero();
  if (route.length) {
    const p = controller.getPosition();
    const to = new Vector3(route[0].x - p.x, 0, route[0].z - p.z);
    if (to.length() < 0.12) { route.shift(); if (!route.length) finishRoute(true); return Vector3.Zero(); }
    return to.normalize();
  }
  // Walking in or out, or waiting on the street: the arrival steers, at a walk.
  if (way.stage !== 'house') {
    onGroundSpeed = way.pace;
    return way.steer(feetNow()) ?? Vector3.Zero();
  }
  const f = scene.activeCamera!.getDirection(new Vector3(0, 0, -1)); f.y = 0; f.normalize();
  const r = Vector3.Cross(f, up).normalize();
  const d = Vector3.Zero();
  // The game's bindings, as the legend shows them: the keys at W A S D's places and the arrows, rebindable.
  const held = (a: Action): boolean => ui.bindings.codesFor(a).some((c) => keys.has(c));
  if (held('forward')) d.addInPlace(f);
  if (held('back')) d.subtractInPlace(f);
  if (held('right')) d.addInPlace(r);
  if (held('left')) d.subtractInPlace(r);
  onGroundSpeed = held('run') ? RUN : walkSpeed;
  return d.lengthSquared() > 0 ? d.normalize() : d;
}

type Support = ReturnType<PhysicsCharacterController['checkSupport']>;
// From the sample, unchanged.
function getNextState(supportInfo: Support): typeof state {
  if (state === 'IN_AIR') return supportInfo.supportedState === CharacterSupportedState.SUPPORTED ? 'ON_GROUND' : 'IN_AIR';
  if (state === 'ON_GROUND') {
    if (supportInfo.supportedState !== CharacterSupportedState.SUPPORTED) return 'IN_AIR';
    return wantJump ? 'START_JUMP' : 'ON_GROUND';
  }
  return 'IN_AIR';
}
// From the sample, but for types and gravity on the ground (see ON_GROUND).
function getDesiredVelocity(deltaTime: number, supportInfo: Support, orientation: Quaternion, currentVelocity: Vector3): Vector3 {
  state = getNextState(supportInfo);
  wantJump = false;
  const upWorld = characterGravity.normalizeToNew().scaleInPlace(-1);
  const forwardWorld = forwardLocalSpace.applyRotationQuaternion(orientation);
  if (state === 'IN_AIR') {
    const desiredVelocity = inputDirection.scale(inAirSpeed).applyRotationQuaternion(orientation);
    const outputVelocity = controller.calculateMovement(deltaTime, forwardWorld, upWorld, currentVelocity, Vector3.ZeroReadOnly, desiredVelocity, upWorld);
    outputVelocity.addInPlace(upWorld.scale(-outputVelocity.dot(upWorld)));
    outputVelocity.addInPlace(upWorld.scale(currentVelocity.dot(upWorld)));
    outputVelocity.addInPlace(characterGravity.scale(deltaTime));
    return outputVelocity;
  }
  if (state === 'ON_GROUND') {
    const desiredVelocity = inputDirection.scale(onGroundSpeed).applyRotationQuaternion(orientation);
    let outputVelocity = controller.calculateMovement(deltaTime, forwardWorld, supportInfo.averageSurfaceNormal, currentVelocity, supportInfo.averageSurfaceVelocity, desiredVelocity, upWorld);
    outputVelocity.subtractInPlace(supportInfo.averageSurfaceVelocity);
    if (outputVelocity.dot(upWorld) > 1e-3) {
      const velLen = outputVelocity.length();
      outputVelocity.normalizeFromLength(velLen);
      const horizLen = velLen / supportInfo.averageSurfaceNormal.dot(upWorld);
      const c = supportInfo.averageSurfaceNormal.cross(outputVelocity);
      outputVelocity = c.cross(upWorld);
      outputVelocity.scaleInPlace(horizLen);
    }
    outputVelocity.addInPlace(supportInfo.averageSurfaceVelocity);
    // Gravity on the ground too (not in the sample), toward the surface only: its part across the
    // support normal, so it never slows a walk up or down a slope. The controller counts the
    // character supported up to keepDistance + keepContactTolerance (0.15 m) above a surface, so with
    // no pull a walker coming off a slope onto flat ground stays up to 0.15 m in the air (measured,
    // Phase 0: the Fox at 0.147 m over the landing, its head then caught under the floor above).
    // The solver stops the pull at the surface, so it only closes that gap.
    const n = supportInfo.averageSurfaceNormal;
    outputVelocity.addInPlace(n.scale(characterGravity.dot(n) * deltaTime));
    return outputVelocity;
  }
  const u = Math.sqrt(2 * characterGravity.length() * jumpHeight);
  const curRelVel = currentVelocity.dot(upWorld);
  return currentVelocity.add(upWorld.scale(u - curRelVel));
}

let speedNow = 0, lastYaw = yaw;
scene.onAfterPhysicsObservable.add(() => {
  // Under lockstep this runs once per fixed physics step: the step's own length is the delta.
  const dt = scene.getPhysicsEngine()!.getTimeStep();
  if (!dt) return;
  // Held (seated, at the mirror or a prop, easing onto or off a seat): the Hold places the controller, nothing walks it.
  if (hold.active) { speedNow = 0; steppedTo(); return; }
  const down = new Vector3(0, -1, 0);
  const support = controller.checkSupport(dt, down);
  // The sample turns the character with the camera; here it walks the way asked for at once, and
  // turns to face it at the game's rate (src/player/controller.ts: damp 11), never in one jump.
  const dir = wantedDirection();
  const heading = dir.lengthSquared() > 0 ? Math.atan2(dir.x, dir.z) : yaw;
  if (dir.lengthSquared() > 0) yaw += angleDelta(yaw, heading) * damp(11, dt);
  // Standing, the arrival may turn them: to the street's camera, down the hall, back to the camera.
  else if (way.facing !== null) yaw += angleDelta(yaw, way.facing) * damp(6, dt);
  Quaternion.FromEulerAnglesToRef(0, heading, 0, characterOrientation);
  inputDirection.set(0, 0, dir.lengthSquared() > 0 ? 1 : 0);
  const desiredLinearVelocity = getDesiredVelocity(dt, support, characterOrientation, controller.getVelocity());
  controller.setVelocity(desiredLinearVelocity);
  controller.integrate(dt, support, characterGravity);
  const p = controller.getPosition();
  if (logging) heights.push({ t: performance.now(), y: p.y - controller.footOffset, x: p.x, z: p.z, state: support.supportedState });
  if (route.length && performance.now() - routeStart > 30000) finishRoute(false);
  const v = controller.getVelocity();
  speedNow = Math.hypot(v.x, v.z);
  steppedTo();
});

// Where the walker is drawn. Physics moves them in fixed 1/60 s steps (LOCKSTEP), as many a frame as
// the frame's time holds: 0, 1 or 2 at frame rates other than 60, so drawn where the last step left
// them they stood still one frame and leapt the next. They are drawn between the last two steps
// instead, as far on as the frame is into the next one: a step's time later, always moving evenly.
// What moves them outside a step (a seat, a prop, a place()) is drawn where it put them, at once.
const drawn = { feet: new Vector3(), yaw: 0 };
const step = { from: new Vector3(), to: new Vector3(), fromYaw: 0, toYaw: 0 };
/** Physics time left over after this frame's steps, ms: how far the frame is into the next step. */
let leftover = 0;
let stepsAhead = 0, stepsTaken = 0, stepsMiscounted = false;
function steppedTo(): void {
  step.from.copyFrom(step.to); step.fromYaw = step.toYaw;
  step.to.copyFrom(controller.getPosition()); step.toYaw = yaw;
}
// Babylon's lockstep (Scene.animate) keeps its leftover to itself: the same sums, before it does them.
scene.onBeforeAnimationsObservable.add(() => {
  const each = engine.getTimeStep();
  let t = Math.max(Scene.MinDeltaTime, Math.min(engine.getDeltaTime(), Scene.MaxDeltaTime)) + leftover;
  stepsAhead = Math.min(Math.floor(t / each), engine.getLockstepMaxSteps());
  t -= stepsAhead * each;
  leftover = Math.max(0, t);
  stepsTaken = 0;
});
scene.onAfterStepObservable.add(() => stepsTaken++);
/** The walker's feet and turn as drawn this frame. */
function drawnNow(): { feet: Vector3; yaw: number } {
  // The sums above and Babylon's disagreed: drawn at the last step until they agree again.
  if (stepsTaken !== stepsAhead) { if (!stepsMiscounted) log('Drawn between steps: the steps were miscounted; drawn at the last step'); stepsMiscounted = true; leftover = 0; }
  const p = controller.getPosition();
  if (!p.equals(step.to) || yaw !== step.toYaw) { step.from.copyFrom(p); step.to.copyFrom(p); step.fromYaw = step.toYaw = yaw; }
  const k = Math.min(1, leftover / engine.getTimeStep());
  Vector3.LerpToRef(step.from, step.to, k, drawn.feet);
  drawn.feet.y -= controller.footOffset;
  drawn.yaw = step.fromYaw + angleDelta(step.fromYaw, step.toYaw) * k;
  return drawn;
}

// --- Snapshot rendering (fast mode) through the helper, on WebGPU. The guest's world matrix and
// bones change every frame: the helper pushes those to the GPU without re-recording.
// ?snapshot=standard (default): recorded draws, with every uniform buffer still updated each frame, so
// the house's flickering lamps and the guests' cloth keep moving. ?snapshot=fast: only the scene's
// buffer is updated (Babylon docs), so per-frame light and material changes need a new recording each
// time: the measured alternative. ?snapshot=0: off.
const snapshotAsked = params.get('snapshot') ?? 'standard';
const snapshotWanted = snapshotAsked !== '0' && engine.isWebGPU;
const snapshot = engine.isWebGPU ? new SnapshotRenderingHelper(scene) : null;
if (snapshot && snapshotAsked !== 'fast') engine.snapshotRenderingMode = Constants.SNAPSHOTRENDERING_STANDARD;
let rerecords = 0;
/**
 * Recorded draws are replayed whatever the camera sees: the meshes drawn are the ones the frustum
 * held when the recording was made (measured: from a corner of the cinema the paintings on the far
 * walls were never drawn, while one in the hall below was; a prop out of view at the last recording
 * stayed missing until the next). So while recording, every shown mesh is drawn: culling saves
 * nothing under a replay, and a room's meshes are kept out by hiding the room (house.atmosphere).
 */
const cullWhileDrawing = (): void => { scene.skipFrustumClipping = !!engine.snapshotRendering || (snapshotWanted && !!snapshot); };
/**
 * Records the draws again around `change` (meshes shown or hidden, another camera, fewer fur layers):
 * recorded draws keep the meshes they were recorded with. Each is logged, to see what costs a recording.
 */
function rerecord(why: string, change?: () => void): void {
  const recording = engine.snapshotRendering && snapshot;
  if (recording) snapshot.disableSnapshotRendering(why);
  change?.();
  if (recording) { snapshot.enableSnapshotRendering(why); log('Recorded again:', why, `(${++rerecords})`); }
}
/** What moves each frame, for the snapshot: the player's guest is whoever it is now. */
const moving = (): AbstractMesh[] => [...walker.meshes, ...stander.meshes, ...house.moving, ...net.guests.flatMap((g) => g.meshes)];
// The street's camera is the measuring FreeCamera (cameraMode 'view'), which the arrival frames.
if (params.get('camera') === 'follow') useCamera('follow');
// The show, as the game runs it (src/main.ts): a screen shared goes up on the big screen and starts
// the show; the show key hides and shows it again. The cinema's lamps dim as it comes up. The network
// (babylon/net, made below) runs the share: it sends ours to the room and puts theirs up here.
const share = new ScreenShare();
// The house's sound (show/sound.ts): Babylon's audio engine, unlocked by the title's click or key.
const sound = await Sound.create(settings, share);
let showLevel = 0;
/** The view key: lean in or sit back. The follow camera does not take the mouse while leaning, as the game ignores it then. */
function toggleLean(): void {
  lean.toggle();
  if (cameraMode !== 'follow') return;
  view.enabled = !lean.leaning;
}
// The game's UI in Babylon GUI (babylon/ui): HUD, pause screen, talkers, plates on the props.
const ui = await mountUI(scene, engine, {
  rerecord: snapshot ? (why) => rerecord(why) : null,
  quality: settings.quality,
  // Everything is built once at load, the guests' bodies included: a new level is saved and the page built again at it.
  onQuality: (level) => { settings.quality = level; saveSettings(settings); location.reload(); },
  position: () => controller.getPosition(),
  faces: house.hall.faces,
  looking: () => cameraMode === 'follow',
  taught: settings.taught,
  onTaught: () => { settings.taught = true; saveSettings(settings); },
  onShow: () => net.show(),
  onShare: () => net.share(),
  onKey: (action) => net.key(action),
  // Opened from an invite link, the house rings that room as the guest walks in (src/main.ts stepInside).
  onStepInside: () => { sound.unlock(); if (way.stage === 'street') { way.enter(); net.invite(); } },
  sound: { volume: settings.volume, muted: settings.muted },
  onSound: (volume, muted) => sound.set(volume, muted),
  onView: toggleLean,
  onMusic: () => { sound.toggleMusic(); },
  // Out of the house, as the game's leave: the show stops, and the walker goes down and out to the step.
  onLeave: () => {
    if (way.stage !== 'house') return;
    // Nothing is held on the way out: off any seat, away from the mirror (as you were) and the props.
    seating.leave(); dressing.cancel(); props.reset(); tv.stop();
    if (lean.leaning) toggleLean();
    if (share.active) share.stop();
    // Out of the room, if in one: the others see this guest go.
    net.leave();
    showLevel = 0;
    way.leave(feetNow());
  },
});
sound.showOn(ui.hud);
// While the picture alone is shown, the theatre camera draws the HUD's layer and nothing else (show/lean.ts).
ui.adt.layer!.layerMask |= THEATRE_LAYER;
// The props' plates stand where their props do: lit by that room's bounce.
for (const p of Object.values(ui.plates)) if (p) house.enter(p, [p.mesh], [p.material], house.bounce.roomAt(p.mesh.getAbsolutePosition()));

// --- Seats, the mirror and the props (player/). They reach the shared room through the network's
// RoomLink (babylon/net, made below), which hands the room's answers back to them.
const seating = new Seating(body, hold, house.room.seats, UP, zones);
/** Makes `g` the player's guest: shown where the walker stands, carried by a capsule of its size, lit and shadowed; the one left is hidden. */
function become(g: Guest): void {
  const was = walker, p = controller.getPosition();
  g.root.position.set(p.x, p.y - controller.footOffset, p.z);
  g.root.rotationQuaternion = Quaternion.FromEulerAngles(0, yaw, 0);
  rerecord(`became ${g.name}`, () => {
    was.root.setEnabled(false);
    g.root.setEnabled(true);
    walker = g;
    // Babylon's own resize of the controller's capsule; the feet stay where they are.
    controller.setShapeOptions({ capsuleHeight: g.height, capsuleRadius: g.radius });
  });
  house.enter(g, g.meshes, materialsOf(g.meshes), house.bounce.roomAt(g.root.position), true);
  seating.rename();
}
/**
 * A guest built hidden, lit by its room and casting shadows, its new clothes taking that light at
 * once: one the mirror turns to, or someone's in another browser.
 */
async function buildHidden(species: SpeciesId): Promise<Guest> {
  const g = await buildGuest(scene, { species, quality: QUALITY, mats: createMaterials(scene, house.textures), workshop });
  g.root.setEnabled(false);
  g.onMeshesChanged.add(() => { if (house.enter(g, g.meshes, materialsOf(g.meshes), house.bounce.roomAt(g.root.position), true)) rerecord(`${g.name} dressed`); });
  castFrom(g);
  return g;
}
const dressing = new Dressing({
  body, hold, zones, hud: ui.hud, link: () => net.link,
  build: (species) => buildHidden(species),
  become,
  remember: (g, outfit) => { settings.guest = g.name; settings.outfit = outfit; saveSettings(settings); },
});
const props = new Props({
  body, hold, zones, ui, faces: house.hall.faces, dressing, link: () => net.link,
  // Room codes are upper case (src/net/protocol.ts validCode); an invite link may carry it either way.
  invited: (params.get('room') ?? '').toUpperCase(),
  armVoice: () => net.armVoice(),
  leave: () => ui.leave(),
});
ui.setMenu(props.actions);
// The front door from inside: the interact key leaves (the street's arrival.ts). Its zone is the
// floor just inside the door, as wide as the doorway's reach (src/main.ts atDoor).
zones.box('door', null, new Vector3(-DOOR.w * 0.8, -0.5, INNER - 0.95), new Vector3(DOOR.w * 0.8, 0.5, INNER));
const door: Spot = {
  here: () => way.stage === 'house' && !hold.active && zones.in('door'),
  prompt: () => ({ text: 'Leave', at: way.prompts.leave }),
  use: () => ui.leave(),
};
// The television (show/television.ts): its knobs are one of the things interact uses, and its chooser holds the keys while tuning.
// Anyone in the room may turn the set, and it turns for everyone; off the air, the host's word (or yours alone) moves it on.
const tv = new Television({
  tv: house.room.tv, hud: ui.hud, canvas, body, hold, zones,
  onTurn: (channel) => net.session.setChannel(channel),
  leads: () => !net.session.online || net.session.isHost,
}, sound);
const interact = new Interact({ scene, ui, props, dressing, seating, door, tv, leaning: () => lean.leaning, floor: UP });

// --- The shared room (babylon/net): the session, the other guests, voices, chat and the people.
const net: Network = mountNetwork({
  scene, engine, hud: ui.hud, cards: ui.hud.cards,
  onStreet: () => ui.state.current === 'title',
  props, dressing, sound, share, screen: house.screen, seats: house.room.seats,
  settings, save: () => saveSettings(settings),
  local: () => {
    const f = feetNow();
    // No gaze is worked out for the walker in this build: the head looks ahead (0, 0).
    return { x: f.x, z: f.z, yaw, seat: seating.index, speed: hold.active ? hold.speed : speedNow, gy: 0, gp: 0, y: f.y };
  },
  spawn: (species) => buildHidden(species),
  despawn: (g) => rerecord(`${g.name} left`, () => g.dispose()),
  rerecord: (why) => rerecord(why),
  // The stander keeps the player company alone; in a shared room the others do.
  online: (on) => { if (params.get('stander') !== '0') rerecord(on ? 'stander away' : 'stander back', () => stander.root.setEnabled(!on)); },
  // While the chat's line has the keys the scene hears no key going up: nothing is left held.
  typing: (on) => { if (on) keys.clear(); },
  channel: (i) => tv.tuneTo(i, false),
});
// At a prop the camera comes round from behind the guest to face it square on (src/main.ts
// usingView): the camera is taken from the third-person camera where it is and eased to the
// prop's shot, and back again, then handed back.
let propView = 0, propCamera = false;
const propShot = { from: new Vector3(), at: new Vector3() };
const propFrom = { from: new Vector3(), at: new Vector3() };
const PROP_EASE = new SineEase();
PROP_EASE.setEasingMode(EasingFunction.EASINGMODE_EASEINOUT);
function propCameraUpdate(dt: number): void {
  const shot = props.shot(camera.fov, engine.getAspectRatio(camera));
  if (shot) { propShot.from.copyFrom(shot.from); propShot.at.copyFrom(shot.at); }
  if (shot && !propCamera && cameraMode === 'follow') {
    propCamera = true;
    propFrom.from.copyFrom(camera.position); propFrom.at.copyFrom(view.focus);
    camera.setTarget(view.focus);
    useCamera('view');
  }
  if (!propCamera) return;
  propView = lerp(propView, shot ? 1 : 0, damp(4, dt));
  if (!shot && propView < 0.002) { propCamera = false; propView = 0; useCamera('follow', false); return; }
  const k = PROP_EASE.ease(propView);
  camera.position.copyFrom(Vector3.Lerp(propFrom.from, propShot.from, k));
  camera.setTarget(Vector3.Lerp(propFrom.at, propShot.at, k));
}

let time = 0;
/** True while loading dresses the guests for every room or draws each room in turn (dressForEveryRoom, drawEveryRoom). */
let warming = false;
/** The camera the arrival last asked for: the follow camera is taken up when it asks for it, and C still switches in the house. */
let wayCamera: 'street' | 'follow' = 'street';
scene.onBeforeRenderObservable.add(() => {
  // While loading draws each room in turn (drawEveryRoom), the rooms shown and the guests' light are its own.
  if (warming) return;
  const dt = engine.getDeltaTime() / 1000;
  time += dt;
  // The show comes up and goes down over about a second, as the game eases it, and the cinema's dimmer with it.
  showLevel = lerp(showLevel, net.showOn ? 1 : 0, damp(2.2, dt));
  ui.setShow(net.showOn, share.own && share.active, share.active);
  // The other guests eased to where their browsers put them, before they are lit and drawn.
  net.update(dt);
  // The arrival: the street's camera, the door, the walks in and out (player/arrival.ts).
  const feet = feetNow();
  const head = new Vector3(feet.x, feet.y + walker.eye, feet.z);
  const ended = way.update(dt, time, { feet, head, eye: scene.activeCamera!.globalPosition, armed: cameraMode === 'follow' });
  // Its camera: the FreeCamera on the street and going out; walking in, the follow camera takes over
  // from where the street's camera is and glides in behind (arrival.ts bearing).
  if (way.bearing !== null) view.yaw = way.bearing;
  if (way.camera === 'street' && cameraMode !== 'view') useCamera('view');
  else if (way.camera === 'follow' && wayCamera === 'street' && cameraMode !== 'follow') {
    view.glideFrom(camera.position);
    useCamera('follow');
  }
  wayCamera = way.camera;
  if (ended === 'inside') ui.state.go('room');
  else if (ended === 'outside') ui.state.go('title');
  // The prompts: 'Step inside' on the street; in the house, whatever the interact key would use (player/interact.ts).
  if (way.stage === 'street' && ui.state.current === 'title') ui.hud.setPrompt('Step inside', way.prompts.stepInside);
  else if (way.stage !== 'house') ui.hud.setPrompt(null, null);
  const shownChanged = house.atmosphere.update({ eye: scene.activeCamera!.globalPosition, doorOpen: house.doorway.progress, showLevel });
  if (shownChanged) rerecord('shown');
  // The player's own guest is not drawn while the camera is at their eyes (the game's
  // controller.ts: character.group.visible = !view.inside), squeezed in a stairwell or zoomed in.
  const atEyes = cameraMode === 'follow' && view.inside;
  if (walker.root.isEnabled(false) === atEyes) rerecord('own guest at the eyes', () => walker.root.setEnabled(!atEyes));
  house.bounce.update();
  // Each guest lit by the bounce of the room it stands in; a new texture bound is a new recording.
  for (const g of [walker, stander, ...net.guests]) if (house.enter(g, g.meshes, materialsOf(g.meshes), house.bounce.roomAt(g.root.position))) rerecord(`${g.name} in another room`);
  house.screen.update(time, showLevel);
  house.sync();
  ui.update(dt, net.voices());
  // Held, the guest is placed by the Hold (it moves the controller with it); then the seat, the prompt and the prop's camera.
  hold.update(dt);
  zones.update();
  seating.update(dt);
  if (way.stage === 'house') interact.update();
  propCameraUpdate(dt);
  // Leaning in: the camera glides to the screen, then the picture alone is shown (show/lean.ts). It
  // chooses the camera drawn with, which the listener and the television's player then follow.
  lean.update(dt, camera, showLevel);
  ui.hud.setWatching(lean.amount > 0.5);
  sound.listenFrom(scene.activeCamera!);
  tv.update({ dt, time, inRoom: ui.state.current === 'room' || ui.state.current === 'paused', showLevel, camera: scene.activeCamera!, bare: lean.bare });
  const shown = drawnNow();
  walker.root.position.copyFrom(shown.feet);
  walker.root.rotationQuaternion = Quaternion.FromEulerAngles(0, shown.yaw, 0);
  walker.root.computeWorldMatrix(true);
  // The game's Animator, fed what the game's Player feeds it: ground speed and turning rate.
  let turn = yaw - lastYaw;
  turn = Math.atan2(Math.sin(turn), Math.cos(turn));
  lastYaw = yaw;
  walker.update(dt, seating.pose({ ...idle(), speed: hold.active ? hold.speed : speedNow, turn: dt > 0 ? turn / dt : 0, talking: net.myLevel() }));
  stander.update(dt, idle());
  const eye = scene.activeCamera!.globalPosition;
  // The fur's level of detail changes how many layers are drawn: in fast snapshot mode that is a
  // different recording (SnapshotRenderingHelper.updateMesh's docs), so the draws are recorded again.
  // The player's own guest is as far as the arm they chose with the wheel (view.zoom): the arm's
  // length now, cut short by walls and furniture, and the camera's sway, moved it across the band
  // where the detail changes (guest.ts THIN_BAND) at every turn by a wall, each time a dropped frame.
  let layersChanged = false;
  for (const g of [walker, stander, ...net.guests]) {
    const far = g === walker && cameraMode === 'follow' ? view.zoom : Vector3.Distance(eye, g.root.position);
    layersChanged = g.setDistance(far) || layersChanged;
  }
  if (layersChanged) rerecord('fur detail');
  if (snapshot && engine.snapshotRendering) snapshot.updateMesh(moving());
});

// The loop runs first: readiness (shaders, shadow maps) is reached by rendering, behind Babylon's
// loading screen (up since the engine was made), which stays up until every pipeline has been compiled (see below).
// Each guest's shaders for every room, behind the loading screen. A room lights a guest with its own
// lights only (world/index.ts enter(): includeRoom/excludeRoom), and a PBR material compiles a
// shader for each set of lights reaching it, so a guest walking into a room it had never stood in
// had its shaders compiled there and then, the frame waiting on them (measured: 36 new shaders and
// a 4.9 s frame on stepping inside). Babylon keeps every compiled effect by its code and defines,
// so the guests' shaders built here are found again when they walk in; forceCompilationAsync
// compiles on its own timer, before the render loop runs. Then each goes back where it stands.
const ROOMS = ['street', 'hall', 'cinema'] as const;
async function dressForEveryRoom(guests: Guest[]): Promise<void> {
  for (const room of ROOMS) {
    for (const g of guests) house.enter(g, g.meshes, materialsOf(g.meshes), room, true);
    await Promise.all(guests.flatMap((g) => g.meshes.filter((m) => m.material && m.subMeshes?.length).map((m) => m.material!.forceCompilationAsync(m, { useInstances: m.hasThinInstances || m.hasInstances }))));
    if (room === 'hall' && house.hall.mirror.reflects) await mirrorReady();
  }
  for (const g of guests) house.enter(g, g.meshes, materialsOf(g.meshes), house.bounce.roomAt(g.root.position), true);
}
/**
 * The pier glass draws what it faces with its own shaders (a reflected camera and a clip plane are
 * defines), the guests standing in the hall's light among it: compiled the first time the glass was
 * seen (measured: most of the 86 shaders built on stepping inside). Babylon's readiness check skips
 * meshes not enabled, so every room is shown, the door open, from the glass, until the reflection is
 * ready; the first frame's atmosphere.update shows the rooms again as the camera has them.
 */
async function mirrorReady(): Promise<void> {
  const reflection = house.hall.mirror.reflection;
  house.atmosphere.update({ eye: house.hall.mirror.glass.getAbsolutePosition(), doorOpen: 1, showLevel: 0 });
  while (!reflection.isReadyForRendering()) await new Promise((r) => setTimeout(r, 16));
}
/** Resolves once `frames` more frames have been drawn. */
function framesDrawn(frames: number): Promise<void> {
  return new Promise<void>((done) => {
    let n = 0;
    const watch = scene.onAfterRenderObservable.add(() => { if (++n >= frames) { scene.onAfterRenderObservable.remove(watch); done(); } });
  });
}
/** Resolves once no WebGPU pipeline has been pending for `frames` frames in a row (at once on WebGL). */
function pipelinesSettled(frames: number): Promise<void> {
  return new Promise<void>((done) => {
    let quiet = 0;
    const watch = scene.onAfterRenderObservable.add(() => {
      quiet = engine.isWebGPU && WebGPUCacheRenderPipeline.NumPendingPipelines > 0 ? 0 : quiet + 1;
      if (quiet >= frames) { scene.onAfterRenderObservable.remove(watch); done(); }
    });
  });
}
/**
 * A shader is not all a draw needs: WebGPU also builds a render pipeline for each mesh in each pass
 * it is drawn in, and on Windows the browser compiles each into Direct3D in its GPU process.
 * Babylon builds them asynchronously and skips a draw until its pipeline is ready. Loading only drew
 * what the street's camera saw, so on stepping inside the hall and the cinema had theirs built then:
 * the picture went black for a second and frames of 0.8 to 2.4 s waited on the GPU process
 * (measured, no shader compiled). So each room is drawn once from inside, nothing culled for being
 * off-screen, every room it shows drawn with it, the guests lit as they are standing there, until
 * no pipeline is pending; then everything goes back as it was.
 */
async function drawEveryRoom(guests: Guest[]): Promise<void> {
  const eyes: Record<(typeof ROOMS)[number], Vector3> = {
    street: camera.position.clone(),
    hall: new Vector3((HALL.x0 + HALL.x1) / 2, 1.6, (HALL.z0 + HALL.z1) / 2),
    cinema: new Vector3(0, UP + 1.6, 0),
  };
  const from = camera.position.clone(), target = camera.getTarget().clone(), active = scene.activeCamera;
  warming = true;
  scene.activeCamera = camera;
  scene.skipFrustumClipping = true;
  for (const room of ROOMS) {
    camera.position.copyFrom(eyes[room]);
    house.atmosphere.update({ eye: eyes[room], doorOpen: 1, showLevel: 0 });
    for (const g of guests) house.enter(g, g.meshes, materialsOf(g.meshes), room, true);
    // Drawn long enough to ask for its pipelines (every shader is compiled already: whenReadyAsync),
    // not until they are built: the GPU process builds the three rooms' together, not one room's
    // after another's (measured: 3.2 s of loading waiting room by room).
    await framesDrawn(3);
  }
  cullWhileDrawing();
  camera.position.copyFrom(from);
  camera.setTarget(target);
  scene.activeCamera = active;
  for (const g of guests) house.enter(g, g.meshes, materialsOf(g.meshes), house.bounce.roomAt(g.root.position), true);
  house.atmosphere.update({ eye: from, doorOpen: house.doorway.progress, showLevel: 0 });
  warming = false;
  await pipelinesSettled(10);
}
// The baked bounce first: every shader below is compiled once, with its room's light.
if (!baking) { curtain.progress(0.5, 'Catching the light'); await house.bounce.ready; }
// The loop first: the browser builds the pipelines of what is drawn in its GPU process, one after
// another (measured: about 0.4 s each, 42 of them, the most of loading), and the main thread has
// nothing to do meanwhile. Drawing from here sets that going while the guests' shaders for every
// room are made below (their light is laid out alike in every room: one shader each, world/index.ts enter()).
engine.runRenderLoop(() => scene.render());
log('Render loop started; waiting for the scene to be ready');
curtain.progress(0.6, 'Dressing for every room');
// The frame's own update stands aside meanwhile: the rooms shown and the guests' light are the dressing's.
warming = true;
await dressForEveryRoom([walker, stander]);
warming = false;
await scene.whenReadyAsync();
curtain.progress(0.7, 'Lighting the house');
await look?.ready;
await house.bounce.ready;
log('Bounce:', baking ? 'each room captured and filtered' : 'baked, loaded');
if (house.bounce.baked) {
  const files = await house.bounce.baked;
  // Written to babylon/public/bounce/ by the dev server (vite.babylon.config.ts bounceBake).
  for (const [room, b] of Object.entries(files)) {
    const res = await fetch(`/__bake/${room}`, { method: 'POST', body: b });
    if (!res.ok) throw new Error(`The ${room}'s bounce was not saved (${res.status}): bake under the dev server, npm run babylon`);
  }
  log('Bounce baked:', Object.entries(files).map(([room, b]) => `${room} ${Math.round(b.byteLength / 1024)} KB`).join(', '));
}
if (bakingLight) {
  // The bake page: the switches are the bake's own from here, and the page stops once the files are written.
  warming = true;
  curtain.progress(0.85, 'Baking the light');
  const files = await house.bakeLight();
  for (const [room, b] of Object.entries(files)) {
    const res = await fetch(`/__bakeLight/${room}`, { method: 'POST', body: b });
    if (!res.ok) throw new Error(`The ${room}'s light was not saved (${res.status}): bake under the dev server, npm run babylon`);
  }
  log('Light baked:', Object.entries(files).map(([room, b]) => `${room} ${Math.round(b.byteLength / 1024)} KB`).join(', '));
  curtain.progress(1, 'Light baked: open the page without ?bakeLight=1');
  await new Promise<never>(() => {});
}
curtain.progress(0.85, 'Warming the projector');
// Frozen only now: a PBR material frozen before the environment is set keeps its first shader.
house.freeze();
log('Look:', look ? 'environment, ACES, bloom and grade on' : 'off (?look=0)');
log('Scene ready');
curtain.progress(0.9, 'Opening every room');
await drawEveryRoom([walker, stander]);
log('Every room drawn once: pipelines built');
if (snapshot && snapshotWanted) {
  cullWhileDrawing();
  snapshot.enableSnapshotRendering('start');
  log('Snapshot rendering: on,', engine.snapshotRenderingMode === Constants.SNAPSHOTRENDERING_FAST ? 'FAST' : 'STANDARD', 'mode, via SnapshotRenderingHelper');
} else log('Snapshot rendering: off', engine.isWebGPU ? '(asked off)' : '(WebGL: not available)');
// The room is shown once nothing is left to compile (WebGPU; WebGL compiles its programs while the scene gets ready).
await pipelinesSettled(30);
engine.hideLoadingUI();
// Babylon takes the keys from its canvas only (InputManager): the canvas has the focus from the first
// frame shown, so E steps inside without a click first (a click on the street does nothing).
engine.getRenderingCanvas()?.focus({ preventScroll: true });
log('Loading screen hidden: every pipeline compiled');
// The camera comes up the garden path from the gate now that there is something to see.
way.restart();


function finishRoute(ok: boolean): void {
  const done = routeDone;
  route = []; routeDone = null;
  logging = false;
  done?.(summariseHeights(ok));
}
function summariseHeights(arrived: boolean): unknown {
  const jumps: { i: number; dy: number; y: number; x: number; z: number }[] = [];
  let maxUp = 0, maxDown = 0;
  for (let i = 1; i < heights.length; i++) {
    const dy = heights[i].y - heights[i - 1].y;
    maxUp = Math.max(maxUp, dy); maxDown = Math.min(maxDown, dy);
    if (Math.abs(dy) > 0.1) jumps.push({ i, dy: +dy.toFixed(4), y: +heights[i].y.toFixed(3), x: +heights[i].x.toFixed(2), z: +heights[i].z.toFixed(2) });
  }
  const last = heights[heights.length - 1];
  // Diagnostics only: when a walk does not arrive, what the controller is touching (its private contact list).
  const manifold = (controller as unknown as { _manifold: { position: Vector3; normal: Vector3; distance: number; bodyB: { body: { transformNode: { name: string } } } }[] })._manifold;
  const contacts = arrived ? undefined : manifold.map((c) => ({ body: c.bodyB?.body?.transformNode?.name, at: [+c.position.x.toFixed(3), +c.position.y.toFixed(3), +c.position.z.toFixed(3)], normal: [+c.normal.x.toFixed(2), +c.normal.y.toFixed(2), +c.normal.z.toFixed(2)], distance: +c.distance.toFixed(4) }));
  return { contacts, state, arrived, frames: heights.length, seconds: heights.length ? +((last.t - heights[0].t) / 1000).toFixed(2) : 0, startY: heights[0]?.y, endY: last?.y, end: last && { x: +last.x.toFixed(2), z: +last.z.toFixed(2) }, maxRisePerFrame: +maxUp.toFixed(4), maxDropPerFrame: +maxDown.toFixed(4), jumpsOver10cm: jumps, unsupportedFrames: heights.filter((h) => h.state !== CharacterSupportedState.SUPPORTED).length };
}

/** Walks the stairs from the hall's foot to the cinema ('up') or back ('down'), logging the height every physics frame. */
function walkStairs(way: 'up' | 'down'): Promise<unknown> {
  const path = way === 'up' ? STAIR_PATH : [...STAIR_PATH].reverse();
  const start = path[0];
  controller.setPosition(new Vector3(start.x, start.y + controller.footOffset + 0.02, start.z));
  controller.setVelocity(Vector3.Zero());
  heights.length = 0;
  return new Promise((done) => {
    // Let it settle on the floor for half a second before setting off.
    setTimeout(() => {
      heights.length = 0;
      logging = true;
      routeStart = performance.now();
      route = path.slice(1).map((p) => ({ x: p.x, z: p.z }));
      routeDone = done;
    }, 500);
  });
}

Object.assign(window, {
  game: {
    report, engine, scene, controller, stander, heights, walkStairs, ui, house, seating, dressing, props, hold, net, view,
    get walker() { return walker; },
    /** Every guest the Babylon build can build (?walker=<id>), so checks cover all of them without listing any. */
    guests: Object.keys(SPECIES),
    get snapshot() { return engine.snapshotRendering; },
    setSnapshot(on: boolean) { if (!snapshot) return false; if (on && !engine.snapshotRendering) { scene.skipFrustumClipping = true; snapshot.enableSnapshotRendering('api'); } if (!on && engine.snapshotRendering) { snapshot.disableSnapshotRendering('api'); scene.skipFrustumClipping = false; } return engine.snapshotRendering; },
    camera: (mode: 'view' | 'follow') => useCamera(mode),
    /** Fixes the measuring camera at `from` looking at `at`, as the game's game.shot() does. On the street (the title, and walking out) the arrival frames that camera every frame, over this shot. */
    shot(from: [number, number, number], at: [number, number, number]) { camera.position.set(...from); camera.setTarget(new Vector3(...at)); useCamera('view'); },
    /** Stands the walker with its feet at (x, y, z), turned to `yaw`: where the game's player stands. */
    place(x: number, y: number, z: number, at: number) {
      seating.leave(); dressing.cancel(); props.stop(); hold.release();
      controller.setPosition(new Vector3(x, y + controller.footOffset + 0.02, z));
      controller.setVelocity(Vector3.Zero());
      yaw = lastYaw = at;
      if (cameraMode === 'follow') view.snap(eyeNow());
      return { x, y, z, yaw: at };
    },
    measure: (seconds = 10) => (window as unknown as { __measure(s: number): Promise<unknown> }).__measure(seconds),
  },
});

// A small readout, top left.
const hud = document.getElementById('hud')!;
setInterval(() => {
  const f = (window as unknown as { __frameLog: { interval: number; cpu: number; draws: number; bundleReplays: number }[] }).__frameLog.slice(-30);
  if (!f.length) return;
  const avg = (k: 'interval' | 'cpu' | 'draws' | 'bundleReplays'): number => f.reduce((a, x) => a + x[k], 0) / f.length;
  const p = controller.getPosition();
  hud.textContent = `${report.engine}${engine.snapshotRendering ? (engine.snapshotRenderingMode === Constants.SNAPSHOTRENDERING_FAST ? ' + fast snapshot' : ' + standard snapshot') : ''}  Babylon ${Engine.Version}\nframe ${avg('interval').toFixed(1)} ms  cpu ${avg('cpu').toFixed(2)} ms\njs draws ${avg('draws').toFixed(0)}  bundles ${avg('bundleReplays').toFixed(0)}\nfoot y ${(p.y - controller.footOffset).toFixed(3)}  [WASD walk, C camera]`;
}, 500);
