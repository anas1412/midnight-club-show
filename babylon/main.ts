// The Babylon build (docs/BABYLON_PLAN.md): the cinema on Babylon.js, WebGPU with fast snapshot
// rendering, Havok with a character controller on real stairs. Separate from the game.
// URL options: ?engine=webgl (force WebGL2)  ?snapshot=standard|fast|0  ?asyncPipelines=0  ?shadows=0
// ?pad=N (extra draws, to match the three.js build's draw count)  ?cell=0.02 (body detail; 0.02 is
// High)  ?walker=<species>  ?camera=follow  ?quality=low|medium|high  ?look=0  ?speed=N
import './measure.js';
import HavokPhysics from '@babylonjs/havok';
import havokWasm from '@babylonjs/havok/lib/esm/HavokPhysics.wasm?url';
import {
  KeyboardEventTypes, Constants,
  CharacterSupportedState, Color4, MultiMaterial, Engine, FollowCamera, FreeCamera, MeshBuilder, HavokPlugin, PBRMaterial, PhysicsCharacterController, Quaternion, Scene,
  PhysicsRaycastResult, SnapshotRenderingHelper, WebGPUCacheRenderPipeline, type Material, Tools, Vector3, WebGPUEngine, type AbstractMesh, type FollowCameraMouseWheelInput, type FollowCameraPointersInput,
} from '@babylonjs/core';
import { buildColliders } from './colliders';
import { buildGuest, idle, SPECIES, Workshop, type Guest, type SpeciesId } from './characters';
import { buildHouse } from './world';
import { ScreenShare } from '../src/show/share';
import { damp, lerp } from '../src/core/math';
import { createMaterials } from './render/materials';
import { loadSettings, saveSettings } from '../src/core/settings';
import { qualityFor } from '../src/render/quality';
import { applyLook } from './look';
import { mountUI } from './ui';
import { STAIR_PATH, STANDING, SPAWN, UP } from '../src/world/layout';
import { LENS, RUN, VIEW, WALK } from '../src/player/tuning';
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
// Picture quality as the game chooses it: the player's saved setting, or ?quality= (src/main.ts).
const settings = loadSettings();
const asked = params.get('quality');
if (asked === 'low' || asked === 'medium' || asked === 'high') settings.quality = asked;
const QUALITY = qualityFor(settings.quality);
engine.setHardwareScalingLevel(1 / QUALITY.pixelRatio);

// --- Scene.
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
// ?walker=<species> walks (the fox when not given); another species stands by: the rat beside the fox, the fox beside anyone else.
const walkerId = (params.get('walker') ?? 'fox') as SpeciesId;
if (!(walkerId in SPECIES)) throw new Error(`No species ${walkerId}: ${Object.keys(SPECIES).join(', ')}`);
const standerId: SpeciesId = walkerId === 'fox' ? 'rat' : 'fox';
const tailor = (species: SpeciesId) => workshop.make({ species, garments: SPECIES[species]().outfit.garments, cell: QUALITY.bodyCell });
const walkerCut = tailor(walkerId), standerCut = tailor(standerId);
const house = await buildHouse(scene, QUALITY);
// Each guest its own materials (on the house's textures): it carries the light of the room it is in (world/bounce.ts).
const walker = await buildGuest(scene, { species: walkerId, quality: QUALITY, mats: createMaterials(scene, house.textures), workshop, tailored: walkerCut });
const stander = await buildGuest(scene, { species: standerId, quality: QUALITY, mats: createMaterials(scene, house.textures), workshop, tailored: standerCut });
workshop.close();
buildColliders(scene, house.room.boxes, house.hall.boxes);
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
const capsuleHeight = walker.height, capsuleRadius = walker.radius;
const spawn = new Vector3(SPAWN.x, UP + capsuleHeight / 2 + 0.02, SPAWN.z);
const controller = new PhysicsCharacterController(spawn, { capsuleHeight, capsuleRadius }, scene);
// The stairs collide as ramps (colliders.ts), so no step height is needed: Babylon's default of 0 stands.
// The game's walking and running speeds (src/player/tuning.ts). ?speed= sets the walk, for measuring.
const walkSpeed = Number(params.get('speed') ?? WALK);
let onGroundSpeed = walkSpeed;
const inAirSpeed = walkSpeed;
const jumpHeight = 0.5;
const characterGravity = gravity;
log('Controller: capsule height', capsuleHeight.toFixed(3), 'radius', capsuleRadius.toFixed(3), 'maxStepHeight', controller.maxStepHeight, 'maxSlopeCosine', controller.maxSlopeCosine, 'keepDistance', controller.keepDistance, '(default)', 'speed', onGroundSpeed);
let yaw = SPAWN.yaw;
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
  if (event.code === 'Space') wantJump = true;
  if (event.code === 'KeyC') useCamera(cameraMode === 'view' ? 'follow' : 'view');
});
// Two cameras: the fixed measuring view (the same shot as the three.js build), and Babylon's
// FollowCamera on the walker, which eases after it on its own and takes the mouse and wheel through
// its own inputs, set from the game's camera (src/player/tuning.ts VIEW):
// - the anchor is where the game's arm is fixed, over the head; it follows the walker's place but not
//   their turning, so the mouse sets the camera's world bearing as in the game (FollowCamera measures
//   rotationOffset from its target's heading, and the walker turns to where the camera looks);
// - mouse across: VIEW.yawPerPixel radians per pixel, the game's way round;
// - mouse up and down: FollowCamera raises the camera by a height, not an angle. The game's pitch
//   rate and limits are turned into heights at the game's starting arm length;
// - wheel: one step is VIEW.zoomStep metres, between VIEW.nearest and VIEW.zoomMax. FollowCamera has
//   no first person: the arm stops at VIEW.nearest;
// - the game's spring arm: the camera never ends up behind a wall. Each frame a Havok ray goes from
//   the head toward where the camera wants to be, against the house's colliders, and the arm is cut
//   short VIEW.armMargin before the first hit, eased in and out at the game's rates (below).
const anchor = MeshBuilder.CreateBox('followAnchor', { size: 0.01 }, scene);
anchor.isVisible = false; anchor.isPickable = false;
// Where it starts does not matter: arm() snaps it to its place before it is first used.
const follow = new FollowCamera('follow', Vector3.Zero(), scene, anchor);
follow.inputs.removeByType('FollowCameraKeyboardMoveInput'); // the arrow keys walk, as in the game
// What the player asks for with the mouse and wheel; follow.radius and heightOffset are that, cut short by the arm.
const wanted = { radius: VIEW.zoom, height: VIEW.zoom * Math.sin(VIEW.pitch) };
const HEIGHT = { min: VIEW.zoom * Math.sin(VIEW.pitchMin), max: VIEW.zoom * Math.sin(VIEW.pitchMax) };
follow.radius = wanted.radius; follow.heightOffset = wanted.height;
// Behind the guest as they arrive, as the game starts.
follow.rotationOffset = Tools.ToDegrees(SPAWN.yaw + Math.PI);
const pointers = follow.inputs.attached.pointers as FollowCameraPointersInput;
pointers.angularSensibilityX = -1 / Tools.ToDegrees(VIEW.yawPerPixel);
pointers.axisYControlHeight = true;
pointers.angularSensibilityY = 1 / (VIEW.pitchPerPixel * VIEW.zoom * Math.cos(VIEW.pitch));
(follow.inputs.attached.mousewheel as FollowCameraMouseWheelInput).wheelPrecision = VIEW.zoomStep;
follow.fov = camera.fov; follow.minZ = camera.minZ; follow.maxZ = camera.maxZ;
let armLength = 1, set = { radius: follow.radius, height: follow.heightOffset };
const armRay = new PhysicsRaycastResult(), armTo = new Vector3();
/**
 * The game's spring arm on Babylon's FollowCamera. FollowCamera reads its inputs, tells
 * onAfterCheckInputsObservable, then moves toward its target: the arm goes in between, so the
 * player's change and the cut are in the same frame.
 */
/** `snap`: straight to its place instead of gliding there, as the game's FollowCamera.snap(). */
function arm(dt: number, snap: boolean): void {
  // The arm's fixed point, over the walker's head; the hidden anchor is never drawn, so nothing else
  // computes its world matrix.
  const p = controller.getPosition();
  anchor.position.set(p.x, p.y - capsuleHeight / 2 + walker.eye, p.z);
  anchor.computeWorldMatrix(true);
  // The inputs changed follow.radius and heightOffset since the last frame: those changes are the player's.
  wanted.radius = Math.min(VIEW.zoomMax, Math.max(VIEW.nearest, wanted.radius + follow.radius - set.radius));
  wanted.height = Math.min(HEIGHT.max, Math.max(HEIGHT.min, wanted.height + follow.heightOffset - set.height));
  const bearing = Tools.ToRadians(follow.rotationOffset), from = anchor.position;
  armTo.set(from.x + Math.sin(bearing) * wanted.radius, from.y + wanted.height, from.z + Math.cos(bearing) * wanted.radius);
  const length = Vector3.Distance(from, armTo);
  havok.raycast(from, armTo, armRay);
  const reach = armRay.hasHit ? Math.max(0, armRay.hitDistance - VIEW.armMargin) / length : 1;
  armLength = snap ? reach : armLength + (reach - armLength) * (1 - Math.exp(-(reach < armLength ? VIEW.armIn : VIEW.armOut) * dt));
  follow.radius = wanted.radius * armLength; follow.heightOffset = wanted.height * armLength;
  set = { radius: follow.radius, height: follow.heightOffset };
  if (snap) {
    follow.position.set(from.x + Math.sin(bearing) * follow.radius, from.y + follow.heightOffset, from.z + Math.cos(bearing) * follow.radius);
    follow.setTarget(from);
  }
}
follow.onAfterCheckInputsObservable.add(() => arm(engine.getDeltaTime() / 1000, false));
// The three.js build's look: environment light, ACES tone mapping, bloom and grade (look.ts). ?look=0 leaves it off.
const look = params.get('look') !== '0' ? applyLook(scene, [camera, follow], QUALITY) : null;
let cameraMode: 'view' | 'follow' = 'view';
function useCamera(mode: 'view' | 'follow'): void {
  cameraMode = mode;
  // A different camera means different recorded draws.
  rerecord('camera', () => {
    scene.activeCamera = mode === 'view' ? camera : follow;
    // Only the camera in use takes the mouse and wheel; the measuring view takes neither.
    if (mode === 'follow') { follow.attachControl(true); arm(0, true); } else follow.detachControl();
  });
}

// A scripted walker steers like a player holding a key toward the next point of STAIR_PATH: it
// only chooses the direction. Heights come from the controller and the step blocks alone.
let route: { x: number; z: number }[] = [];
let routeDone: ((r: unknown) => void) | null = null;
let routeStart = 0;
const heights: { t: number; y: number; x: number; z: number; state: number }[] = [];
let logging = false;

/** The direction asked for, in world space: the route's next point, or WASD relative to the camera. */
function wantedDirection(): Vector3 {
  if (ui.paused) return Vector3.Zero();
  if (route.length) {
    const p = controller.getPosition();
    const to = new Vector3(route[0].x - p.x, 0, route[0].z - p.z);
    if (to.length() < 0.12) { route.shift(); if (!route.length) finishRoute(true); return Vector3.Zero(); }
    return to.normalize();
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

let speedNow = 0, lastYaw = SPAWN.yaw;
scene.onAfterPhysicsObservable.add(() => {
  // Under lockstep this runs once per fixed physics step: the step's own length is the delta.
  const dt = scene.getPhysicsEngine()!.getTimeStep();
  if (!dt) return;
  const down = new Vector3(0, -1, 0);
  const support = controller.checkSupport(dt, down);
  // The sample turns the character with the camera; here it turns to the direction asked for.
  const dir = wantedDirection();
  if (dir.lengthSquared() > 0) yaw = Math.atan2(dir.x, dir.z);
  Quaternion.FromEulerAnglesToRef(0, yaw, 0, characterOrientation);
  inputDirection.set(0, 0, dir.lengthSquared() > 0 ? 1 : 0);
  const desiredLinearVelocity = getDesiredVelocity(dt, support, characterOrientation, controller.getVelocity());
  controller.setVelocity(desiredLinearVelocity);
  controller.integrate(dt, support, characterGravity);
  const p = controller.getPosition();
  if (logging) heights.push({ t: performance.now(), y: p.y - capsuleHeight / 2, x: p.x, z: p.z, state: support.supportedState });
  if (route.length && performance.now() - routeStart > 30000) finishRoute(false);
  const v = controller.getVelocity();
  speedNow = Math.hypot(v.x, v.z);
});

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
 * Records the draws again around `change` (meshes shown or hidden, another camera, fewer fur layers):
 * recorded draws keep the meshes they were recorded with. Each is logged, to see what costs a recording.
 */
function rerecord(why: string, change?: () => void): void {
  const recording = engine.snapshotRendering && snapshot;
  if (recording) snapshot.disableSnapshotRendering(why);
  change?.();
  if (recording) { snapshot.enableSnapshotRendering(why); log('Recorded again:', why, `(${++rerecords})`); }
}
const moving: AbstractMesh[] = [...walker.meshes, ...stander.meshes, ...house.moving];
if (params.get('camera') === 'follow') useCamera('follow');
// The show, as the game runs it (src/main.ts): a screen shared from this browser goes up on the big
// screen and starts the show; the show key hides and shows it again. The cinema's lamps dim as it comes up. The network half (other guests seeing it) is not in the Babylon build.
const share = new ScreenShare();
let showOn = false, showLevel = 0;
share.onChange = (active) => {
  house.screen.setSource(active ? share : null);
  showOn = active;
};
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
  onShow: () => { if (!share.active) return false; showOn = !showOn; return true; },
  onShare: () => { if (share.own && share.active) share.stop(); else void share.start(); },
});
// The props' plates stand where their props do: lit by that room's bounce.
for (const p of Object.values(ui.plates)) if (p) house.enter(p, [p.mesh], [p.material], house.bounce.roomAt(p.mesh.getAbsolutePosition()));

let time = 0;
scene.onBeforeRenderObservable.add(() => {
  const dt = engine.getDeltaTime() / 1000;
  time += dt;
  // The show comes up and goes down over about a second, as the game eases it, and the cinema's dimmer with it. The front door stays shut in the Babylon build.
  showLevel = lerp(showLevel, showOn ? 1 : 0, damp(2.2, dt));
  ui.setShow(showOn, share.own && share.active, share.active);
  const shownChanged = house.atmosphere.update({ eye: scene.activeCamera!.globalPosition, doorOpen: 0, showLevel });
  if (shownChanged) rerecord('shown');
  house.bounce.update();
  // Each guest lit by the bounce of the room it stands in; a new texture bound is a new recording.
  for (const g of [walker, stander]) if (house.enter(g, g.meshes, materialsOf(g.meshes), house.bounce.roomAt(g.root.position))) rerecord(`${g.name} in another room`);
  house.screen.update(time, showLevel);
  house.sync();
  ui.update(dt);
  const p = controller.getPosition();
  walker.root.position.set(p.x, p.y - capsuleHeight / 2, p.z);
  walker.root.rotationQuaternion = Quaternion.FromEulerAngles(0, yaw, 0);
  walker.root.computeWorldMatrix(true);
  // The game's Animator, fed what the game's Player feeds it: ground speed and turning rate.
  let turn = yaw - lastYaw;
  turn = Math.atan2(Math.sin(turn), Math.cos(turn));
  lastYaw = yaw;
  walker.update(dt, { ...idle(), speed: speedNow, turn: dt > 0 ? turn / dt : 0 });
  stander.update(dt, idle());
  const eye = scene.activeCamera!.globalPosition;
  // The fur's level of detail changes how many layers are drawn: in fast snapshot mode that is a
  // different recording (SnapshotRenderingHelper.updateMesh's docs), so the draws are recorded again.
  let layersChanged = false;
  for (const g of [walker, stander]) layersChanged = g.setDistance(Vector3.Distance(eye, g.root.position)) || layersChanged;
  if (layersChanged) rerecord('fur detail');
  if (snapshot && engine.snapshotRendering) snapshot.updateMesh([...moving, anchor]);
});

// The loop runs first: readiness (shaders, shadow maps) is reached by rendering, behind Babylon's
// loading screen, which stays up until every pipeline has been compiled (see below).
engine.loadingUIText = 'Opening the house';
engine.displayLoadingUI();
engine.runRenderLoop(() => scene.render());
log('Render loop started; waiting for the scene to be ready');
await scene.whenReadyAsync();
await look?.ready;
await house.bounce.ready;
log('Bounce: each room captured and filtered');
// Frozen only now: a PBR material frozen before the environment is set keeps its first shader.
house.freeze();
log('Look:', look ? 'environment, ACES, bloom and grade on' : 'off (?look=0)');
log('Scene ready');
if (snapshot && snapshotWanted) {
  snapshot.enableSnapshotRendering('start');
  log('Snapshot rendering: on,', engine.snapshotRenderingMode === Constants.SNAPSHOTRENDERING_FAST ? 'FAST' : 'STANDARD', 'mode, via SnapshotRenderingHelper');
} else log('Snapshot rendering: off', engine.isWebGPU ? '(asked off)' : '(WebGL: not available)');
// The room is shown once nothing is left to compile: no pipeline pending for 30 frames in a row
// (WebGPU; WebGL compiles its programs while the scene gets ready).
await new Promise<void>((done) => {
  let quiet = 0;
  const watch = scene.onAfterRenderObservable.add(() => {
    quiet = engine.isWebGPU && WebGPUCacheRenderPipeline.NumPendingPipelines > 0 ? 0 : quiet + 1;
    if (quiet >= 30) { scene.onAfterRenderObservable.remove(watch); done(); }
  });
});
engine.hideLoadingUI();
log('Loading screen hidden: every pipeline compiled');

addEventListener('resize', () => engine.resize());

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
  controller.setPosition(new Vector3(start.x, start.y + capsuleHeight / 2 + 0.02, start.z));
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
    report, engine, scene, controller, walker, stander, heights, walkStairs, ui, house,
    /** Every guest the Babylon build can build (?walker=<id>), so checks cover all of them without listing any. */
    guests: Object.keys(SPECIES),
    get snapshot() { return engine.snapshotRendering; },
    setSnapshot(on: boolean) { if (!snapshot) return false; if (on && !engine.snapshotRendering) snapshot.enableSnapshotRendering('api'); if (!on && engine.snapshotRendering) snapshot.disableSnapshotRendering('api'); return engine.snapshotRendering; },
    camera: (mode: 'view' | 'follow') => useCamera(mode),
    /** Fixes the measuring camera at `from` looking at `at`, as the game's game.shot() does. */
    shot(from: [number, number, number], at: [number, number, number]) { camera.position.set(...from); camera.setTarget(new Vector3(...at)); useCamera('view'); },
    /** Stands the walker with its feet at (x, y, z), turned to `yaw`: where the game's player stands. */
    place(x: number, y: number, z: number, at: number) {
      controller.setPosition(new Vector3(x, y + capsuleHeight / 2 + 0.02, z));
      controller.setVelocity(Vector3.Zero());
      yaw = lastYaw = at;
      if (cameraMode === 'follow') arm(0, true);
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
  hud.textContent = `${report.engine}${engine.snapshotRendering ? (engine.snapshotRenderingMode === Constants.SNAPSHOTRENDERING_FAST ? ' + fast snapshot' : ' + standard snapshot') : ''}  Babylon ${Engine.Version}\nframe ${avg('interval').toFixed(1)} ms  cpu ${avg('cpu').toFixed(2)} ms\njs draws ${avg('draws').toFixed(0)}  bundles ${avg('bundleReplays').toFixed(0)}\nfoot y ${(p.y - capsuleHeight / 2).toFixed(3)}  [WASD walk, C camera]`;
}, 500);
