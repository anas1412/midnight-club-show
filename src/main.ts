import { CatmullRomCurve3, Color, PerspectiveCamera, Quaternion, Scene, Vector3, type Mesh, type Object3D, type Texture } from 'three';
import { CAST } from './characters/cast';
import { Character } from './characters/character';
import { Builder } from './core/builder';
import { Engine } from './core/engine';
import { toggleFullscreen } from './core/fullscreen';
import { Input } from './core/input';
import { detectLayout, type Layout } from './core/keyboard-layout';
import { angleDelta, clamp, damp, lerp, smoothstep } from './core/math';
import { loadSettings, saveSettings, type QualityLevel } from './core/settings';
import { StateMachine } from './core/state';
import { FollowCamera } from './player/camera';
import { Player, type Level } from './player/controller';
import { along, pathLength, wayIn, type Point } from './player/doorway';
import { createMaterials } from './render/materials/library';
import { Post } from './render/post';
import { GpuTimer } from './render/gpu-timer';
import { qualityFor } from './render/quality';
import { applyEnvironment, createRenderer, gpuName } from './render/renderer';
import { seeAll } from './render/layers';
import { bakeRoom, dimmer, prepareRoom, useBakedLight, type BakeLight, type BakeLights, type RoomName } from './render/lightmap';
import type { Fittings } from './world/props/fittings';
import { SCREEN, showScreen } from './show/screen';
import { ScreenShare } from './show/share';
import { CHANNELS } from './show/channels';
import { loudnessAt, Tube } from './show/tube';
import { warm } from './net/broker';
import { loadPeer } from './net/peer-loader';
import { Chat } from './ui/chat';
import { Talkers } from './ui/talkers';
import { Voice } from './net/voice';
import { inviteLink, Session } from './net/session';
import { validCode, type GuestState } from './net/protocol';
import { Plates } from './ui/plates';
import { Hud } from './ui/hud';
import type { MenuActions, MenuStep } from './ui/menu';
import type { PropName } from './world/hall';
import './ui/hud.css';
import { buildExterior, STREET } from './world/exterior';
import { boxAt, PANELLING, type Box } from './world/colliders';
import { buildHall, HALL_BOUNDS, PROPS } from './world/hall';
import { DOOR, HALL, LAYOUT, MIRROR, PORCH, STAIR_PATH, STAIRS, UP } from './world/layout';
import { houseLights } from './world/lights';
import { frontDoor, loadPaintings } from './world/props/fixtures';
import { loadCarpets } from './world/props/carpets';
import { LAMP_INTENSITY } from './world/props/lamp';
import type { MirrorProp } from './world/props/mirror';
import { buildRoom, ROOM } from './world/room';

// ---------------------------------------------------------------------------------------------
// First, the street: the house front, the door and the sky. It is all the first picture needs,
// and it is on screen in a moment. Everything inside is made after, behind it.
// ---------------------------------------------------------------------------------------------

const canvas = document.getElementById('game') as HTMLCanvasElement;
const settings = loadSettings();
const params = new URLSearchParams(location.search);
const asked = params.get('quality');
if (asked === 'low' || asked === 'medium' || asked === 'high') settings.quality = asked;
let quality = qualityFor(settings.quality);
/** The quality the guests were built at: their fur and body detail only change when the page loads again. */
const builtAt = quality;
const started = performance.now();
// The loading screen, from index.html: it covers everything until the first frames run smoothly.
const curtain = document.getElementById('loading');
const progress = (done: number, what: string): void => {
  const fill = curtain?.querySelector<HTMLElement>('.fill'), text = curtain?.querySelector('.what');
  if (fill) fill.style.transform = `scaleX(${Math.max(0.04, done)})`;
  if (text) text.textContent = what;
};
/** How long loading took, in milliseconds from the script starting: for the console's `game.loaded`. */
const loaded: Record<string, number> = { street: 0, house: 0, lastShaders: 0, shown: 0 };
const mark = (what: string): void => { loaded[what] = Math.round(performance.now() - started); };

const renderer = createRenderer(canvas, quality, params.get('gpu') === '1');
// WebGL 2, or WebGPU with ?gpu=1: chosen and started here, before anything is drawn or compiled.
await renderer.init();
const scene = new Scene();
const camera = new PerspectiveCamera(52, innerWidth / innerHeight, 0.08, 120);
seeAll(camera);
applyEnvironment(renderer, scene);

// The workers start on the guests and the room's textures at once, while the street is put up here.
const builder = new Builder();
const roomTextures = (['planks', 'damask', 'pile', 'woven'] as const).map((name) => builder.texture(name).then((b) => ({ name, b })));
// The paintings on the walls come over the network meanwhile, decoded off this thread.
const paintingImages = loadPaintings(import.meta.env.BASE_URL);
const carpetImages = loadCarpets(import.meta.env.BASE_URL);
// `?guests=6` limits how many are built, to measure a full house of six.
const guestCount = Math.max(1, Math.min(CAST.length, Number(params.get('guests')) || CAST.length));
const meshed = CAST.slice(0, guestCount).map((_, i) => builder.guest(i, quality.bodyCell));

const mats = createMaterials();
const lights = houseLights(scene, quality.shadowSize);
/** The inside face of the front wall, with the front door in it. */
const INNER = HALL.z1;
/** Where the front door hangs: on the mirror's side, which is -x. */
const HINGE_X = -DOOR.w / 2;
const door = frontDoor(mats);
door.object.position.set(0, 0, INNER);
door.object.rotation.y = Math.PI;
scene.add(door.object);
const outside = buildExterior(mats, lights.porch);
scene.add(outside.group);

const input = new Input(canvas);
const gpu = new GpuTimer(renderer);
let post = new Post(renderer, scene, camera, quality);

// What the hall's props and the pause screen do; filled in once the house is ready.
const menuActions: MenuActions = {
  host: () => {}, join: () => {}, turn: () => {}, confirm: () => {}, copyLink: () => {}, back: () => {}, leave: () => {}, giveHost: () => {},
};

// The resolution only changes with the window: resizing rebuilds every render buffer, and doing it during play shows as a stutter.
const resize = (): void => {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  post.setSize(innerWidth, innerHeight);
};
addEventListener('resize', resize);
resize();

// ---------------------------------------------------------------------------------------------
// The camera on the street: it comes up the path from the gate on arrival, then waits at the
// door, framing the plates and the name plate, or the guest on the step beside them.
// ---------------------------------------------------------------------------------------------

const FRONT = STREET.front;
const HALF_FOV = Math.tan((52 * Math.PI) / 360);
/** A camera position and the point it looks at. */
interface Shot { from: Vector3; at: Vector3 }
/** Far enough back that a `w` by `h` metre stretch of the house front fills the view, whatever the window's shape. */
const backFor = (w: number, h: number): number => Math.max(h / 2 / HALF_FOV, w / 2 / (HALF_FOV * camera.aspect));
const shotAtDoor = (out: Shot): Shot => {
  // The door and the name plate beside it, with a margin round both.
  const back = backFor(3.6, 2.3);
  out.from.set(-0.3, 1.3, FRONT + back);
  out.at.set(-0.36, 1.18, FRONT);
  return out;
};
const shotOfGuest = (out: Shot): Shot => {
  // The name plate, the door and the guest beside it, all in.
  const back = backFor(3.3, 2.2);
  out.from.set(0.0, 1.3, FRONT + back + 0.3);
  out.at.set(0.05, 1.15, FRONT + 0.2);
  return out;
};
/** On arrival: out on the pavement by the gate, looking up at the house. */
const ARRIVE: Shot = { from: new Vector3(0.8, 1.75, STREET.gate.z + 4.2), at: new Vector3(-0.1, 3.0, FRONT) };
const shot: Shot = { from: new Vector3(), at: new Vector3() }, wanted: Shot = { from: new Vector3(), at: new Vector3() };
let arrival = 0, shotReady = false;
const lookAt = new Vector3();
/** Moves the street camera toward the framing for the menu step showing, with a slow breathing drift. */
const streetCamera = (dt: number, time: number): void => {
  shotOfGuest(wanted);
  if (!shotReady) { shot.from.copy(wanted.from); shot.at.copy(wanted.at); shotReady = true; }
  const k = damp(2.2, dt);
  shot.from.lerp(wanted.from, k);
  shot.at.lerp(wanted.at, k);
  arrival = Math.min(1, arrival + dt / 6.5);
  const a = smoothstep(0, 1, arrival);
  camera.position.lerpVectors(ARRIVE.from, shot.from, a);
  lookAt.lerpVectors(ARRIVE.at, shot.at, a);
  camera.position.x += Math.sin(time * 0.21) * 0.05;
  camera.position.y += Math.sin(time * 0.17 + 1) * 0.025;
  camera.lookAt(lookAt);
};

// ---------------------------------------------------------------------------------------------
// The night and the house's light. Indoors the lamps and the warm fill; on the street the moon,
// the porch lamp and a cool fill. Which one is showing goes by where the camera is.
// ---------------------------------------------------------------------------------------------

const WARM_SKY = new Color(0xffe2bd), WARM_GROUND = new Color(0x3a261a), MOON_SKY = new Color(0x6f86b8), MOON_GROUND = new Color(0x10140f);
/** 0 shut, 1 wide open; eased when drawn. */
let doorOpen = 0, doorWanted = false;
/** 0 with the camera out on the street, 1 with it indoors; and 0 with it down in the hall, 1 up in the cinema. */
let indoors = 0, upstairs = 0;
const ease = (t: number): number => t * t * (3 - 2 * t);
const lightTheNight = (dt: number, house: number): void => {
  doorOpen = clamp(doorOpen + (doorWanted ? dt / 1.1 : -dt / 1.3), 0, 1);
  door.setOpen(ease(doorOpen));
  indoors = smoothstep(FRONT + 0.4, INNER - 0.3, camera.position.z);
  upstairs = smoothstep(UP + 0.3, UP + 1.4, camera.position.y);
  // The hall's lantern, seen from the hall and from the street through the open door; dimmer from up the stairs.
  lights.hall.intensity = 7 * Math.max(indoors, ease(doorOpen)) * (1 - 0.7 * upstairs);
  lights.fill.color.lerpColors(MOON_SKY, WARM_SKY, indoors);
  lights.fill.groundColor.lerpColors(MOON_GROUND, WARM_GROUND, indoors);
  lights.fill.intensity = lerp(0.32, 0.015 + 0.855 * house, indoors);
  lights.moon.intensity = 0.55 * (1 - indoors);
  lights.porch.intensity = 3.2 * (1 - indoors * 0.85);
  // The soft light from all around goes down with the lamps, or the room never gets dark.
  scene.environmentIntensity = lerp(0.14, lerp(0.3, 0.02 + 0.28 * house, upstairs), indoors);
  outside.show(indoors < 0.999 || doorOpen > 0.001);
};

// While the house is still being made, the street is all there is to draw.
const streetFrame = (dt: number, time: number): void => {
  lightTheNight(dt, 1);
  streetCamera(dt, time);
  post.render(time, 1, Math.min(1, time * 0.9));
};
let step: (dt: number, time: number) => void = streetFrame;
const engine = new Engine((dt, time) => step(dt, time));
renderer.info.autoReset = false;
const resetInfo = (): void => { renderer.info.reset(); requestAnimationFrame(resetInfo); };
requestAnimationFrame(resetInfo);

/**
 * Builds the shaders for everything in the scene in the background, as the post chain's passes
 * and the hall's mirror draw it: three's WebGPU
 * renderer makes their pipelines asynchronously, so the frame never waits on one. The chain's own
 * full-screen shaders are built when it first draws, behind the loading screen (warmLights).
 */
const prepareShaders = async (mirror?: MirrorProp): Promise<void> => {
  // The textures go up to the card first: compiling yields to this thread, but uploading would not.
  uploadTextures();
  // Everything, hidden or not: a compile passes over what is hidden (the cinema until you climb, the
  // guests until they are played), and its shaders would be built mid-frame, the page frozen meanwhile.
  // Nothing is drawn while loading (the engine starts at the end), so nothing shows meanwhile.
  const hide = revealAll();
  try {
    let t0 = performance.now();
    await post.compileAsync(renderer);
    loaded.sceneShaders = (loaded.sceneShaders ?? 0) + Math.round(performance.now() - t0);
    // The hall's mirror draws the house again into its own picture: its shaders too.
    t0 = performance.now();
    await mirror?.compileAsync(renderer, scene, camera);
    if (mirror) loaded.mirrorShaders = Math.round(performance.now() - t0);
  } finally {
    hide();
  }
};
/**
 * Shows everything in the scene but the lights, and stops it being left out for being off-camera.
 * Returns what puts it all back as it was.
 */
const revealAll = (): (() => void) => {
  const shown: Object3D[] = [];
  const unculled: Object3D[] = [];
  scene.traverse((o) => {
    if ((o as { isLight?: boolean }).isLight) return;
    // What draws a scene of its own when drawn (the mirror's glass) stays as it is: shown, it would
    // draw that scene for real, mid-compile, with every shader of it built there. Its own compile builds them.
    if (o.userData.drawsAScene) return;
    if (!o.visible) { o.visible = true; shown.push(o); }
    if (o.frustumCulled) { o.frustumCulled = false; unculled.push(o); }
  });
  return () => {
    for (const o of shown) o.visible = false;
    for (const o of unculled) o.frustumCulled = true;
  };
};
/** Sends every texture in the scene to the graphics card that is not there yet. */
const uploaded = new WeakSet<Texture>();
const uploadTextures = (): void => {
  scene.traverse((o) => {
    const m = (o as Mesh).material;
    if (!m) return;
    for (const material of Array.isArray(m) ? m : [m]) {
      for (const value of Object.values(material)) {
        if ((value as Texture | null)?.isTexture && !uploaded.has(value as Texture)) { uploaded.add(value as Texture); renderer.initTexture(value as Texture); }
      }
    }
  });
};

// The street's shaders are built before its first picture, so the picture does not wait on them frame by frame.
lightTheNight(0, 1);
streetCamera(0, 0);
await prepareShaders();
loaded.street = Math.round(performance.now() - started);
progress(0.12, 'Unlocking the house');

// ---------------------------------------------------------------------------------------------
// The house, made while the street is showing: the room's textures and the guests come from the
// workers; the room, the screen and each guest are put together here, one piece per frame.
// ---------------------------------------------------------------------------------------------

/** Waits until the next picture has been drawn, so each piece of work here lands between two frames. */
const nextFrame = (): Promise<void> => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 0)));

for (const { name, b } of await Promise.all(roomTextures)) mats.provide(name, b);
mark('textures');
progress(0.2, 'Sweeping the hall');
await nextFrame();
const [paintings, carpets] = await Promise.all([paintingImages, carpetImages]);
const hall = buildHall(mats, quality, lights.hall, paintings, carpets);
scene.add(hall.group);
mark('hall');
progress(0.25, 'Dusting the cinema');
await nextFrame();
const room = buildRoom(mats, quality, lights, paintings, carpets);
room.show(false);
scene.add(room.group);
await nextFrame();
const screen = showScreen(mats);
screen.object.position.set(0, UP, -ROOM.halfDepth);
scene.add(screen.object);
scene.updateMatrixWorld();
mark('room');

// The house's light, baked into each room's still surfaces (render/lightmap.ts): read from a
// texture in play, not worked out frame after frame. `?bakeLight=1` on the dev server bakes it again.
const lightRooms = [prepareRoom('hall', [hall.group]), prepareRoom('cinema', [room.group, screen.object]), prepareRoom('street', [outside.group])];
mark('unwrap');
if (params.get('bakeLight') === '1') {
  // The fittings' bulbs are lights only for the bake (world/props/fittings.ts), shadowless as their shades shape them.
  hall.fittings.attachBulbs();
  room.fittings.attachBulbs();
  scene.updateMatrixWorld();
  const bulbs = (f: Fittings): BakeLight[] => f.bulbs.map((b) => ({ ...b, shadow: false }));
  const all = [lights.fill, ...lights.lamps, lights.porch, lights.moon, lights.hall, screen.spill, ...[...hall.fittings.bulbs, ...room.fittings.bulbs].map((b) => b.light)];
  // Each room by its own lights, at the strength they have there in play.
  const sets: Record<RoomName, BakeLights> = {
    hall: { all, fixed: [{ light: lights.hall, intensity: 7 }, ...bulbs(hall.fittings)], dimmable: [] },
    street: { all, fixed: [{ light: lights.moon, intensity: 0.55 }, { light: lights.porch, intensity: 3.2 }], dimmable: [] },
    // The fittings are as warm as the lamps and dim with them: one dimmable light.
    cinema: { all, fixed: [], dimmable: [...lights.lamps.map((light) => ({ light, intensity: LAMP_INTENSITY })), ...bulbs(room.fittings)] },
  };
  for (const show of [hall.show, room.show, outside.show]) show(true);
  for (const r of lightRooms) {
    const file = await bakeRoom(renderer, scene, r, sets[r.name]);
    const res = await fetch(`/__bakeLight/${r.name}`, { method: 'POST', body: file });
    console.info('[bake]', r.name, `${r.atlas.width}x${r.atlas.height}`, `${Math.round(file.byteLength / 1024)} KB`, res.ok ? 'saved' : `not saved (${res.status})`);
  }
  room.show(false);
  console.info('[bake] done: reload without ?bakeLight=1 to play by it');
} else {
  const lit = await Promise.all(lightRooms.map((r) =>
    useBakedLight(renderer, r, `${import.meta.env.BASE_URL}lightmaps/${r.name}.bin`, r.name === 'cinema' ? [lights.fill, screen.spill] : [lights.fill])));
  console.info('Baked light:', lightRooms.map((r, i) => `${r.name} ${lit[i] ? 'baked' : 'live (no bake for this layout)'}`).join(', '));
}
mark('light');
progress(0.38, 'Waiting for the guests');

/** The two floors: the hall, and the cinema over it. */
const hallLevel: Level = { boxes: hall.boxes, bounds: HALL_BOUNDS, seats: [] };
const roomLevel: Level = { boxes: room.boxes, bounds: ROOM, seats: room.seats };
// (Both are opened up where the stairs meet them, below, once the stairs are laid out.)
/**
 * The stairs, walked like a floor of their own: the first flight up along the right wall, the
 * landing, and the second flight back to the cinema, each step's height underfoot. Past the bottom
 * step is the hall and past the top one the cinema: a little of each is kept, to step off onto.
 */
const { first: FLIGHT1, second: FLIGHT2 } = STAIRS;
const stairHeight = (x: number, z: number): number => {
  if (x >= FLIGHT1.x0) return z < FLIGHT1.z1 ? (UP / 2) * clamp((z - FLIGHT1.z0) / (FLIGHT1.z1 - FLIGHT1.z0), 0, 1) : UP / 2;
  return UP / 2 + (UP / 2) * clamp((FLIGHT2.x0 - x) / (FLIGHT2.x0 - FLIGHT2.x1), 0, 1);
};
/** Where a guest walks while on the stairs: the flights, and a little past each end to step off onto. */
const STAIR_AREA = { x0: -0.2, x1: HALL.x1, z0: -1, z1: HALL.z1 };
/**
 * The ground anywhere, for someone on `floor`: the steps on the stairs and just past either end
 * of them, where the hall's floor is below the bottom step and the cinema's past the top one;
 * elsewhere, the floor they are on.
 */
const groundAt = (x: number, z: number, floor: number): number => {
  const flight = x >= FLIGHT1.x0 && x <= FLIGHT1.x1 && z >= STAIR_AREA.z0 && z <= FLIGHT2.z1;
  const top = z >= FLIGHT2.z0 && z <= FLIGHT2.z1 && x >= STAIR_AREA.x0 && x <= FLIGHT1.x0;
  return flight || top ? stairHeight(x, z) : floor;
};
/** How far to lift a tail of this reach, held at this yaw, over the ground behind it. */
const tailLiftAt = (x: number, z: number, yaw: number, floor: number, reach: number): number => {
  let lift = 0;
  for (const f of [0.35, 0.65, 0.95]) {
    const d = reach * f, rise = groundAt(x - Math.sin(yaw) * d, z - Math.cos(yaw) * d, floor) - floor;
    if (rise > 0.02) lift = Math.max(lift, Math.atan2(rise + 0.1, d));
  }
  return Math.min(1.2, lift);
};
const overlapsArea = (b: Box, x0: number, x1: number, z0: number, z1: number): boolean => b.maxX > x0 && b.minX < x1 && b.maxZ > z0 && b.minZ < z1;
/**
 * What a tail or snout meets on a floor, where that differs from what the body does. In the hall,
 * the first steps are low enough for a tail to lie over, lifted; from about knee height the
 * stairs are a solid side. In the cinema, the rail round the stairwell is solid along the room,
 * but where the stairs come up through it there is only the drop.
 */
const KNEE = 0.45;
const isFlight1 = (b: Box): boolean => overlapsArea(b, FLIGHT1.x0, FLIGHT1.x1, FLIGHT1.z0, FLIGHT1.z0 + 0.01);
const isWellRail = (b: Box): boolean => overlapsArea(b, FLIGHT2.x1, FLIGHT2.x0, FLIGHT2.z0, FLIGHT2.z1);
hallLevel.tailBoxes = hall.boxes.map((b) => (isFlight1(b) ? { ...b, minZ: FLIGHT1.z0 + (KNEE / (UP / 2)) * (FLIGHT1.z1 - FLIGHT1.z0) } : b));
roomLevel.tailBoxes = room.boxes.flatMap((b) => (isWellRail(b) ? [{ ...b, maxZ: FLIGHT2.z0 }] : [b]));
/**
 * The ends of the stairs are open on the floor they lead to: a walker steps onto the bottom step
 * from the hall, and off the top one into the cinema, and is on the stairs from its edge on. So
 * that nothing on the floor pushes them back at that edge, the floor's block for the stairs leaves
 * the end open, as deep as anyone is wide; a newel post at the banister's side keeps the way in
 * square to the step.
 */
const OPEN = 0.5;
hallLevel.boxes = hall.boxes.flatMap((b) => (isFlight1(b) ? [
  { ...b, minZ: FLIGHT1.z0 + OPEN },
  { minX: FLIGHT1.x0, maxX: FLIGHT1.x0 + PANELLING, minZ: FLIGHT1.z0, maxZ: FLIGHT1.z0 + OPEN, height: 1 },
] : [b]));
roomLevel.boxes = room.boxes.flatMap((b) => (isWellRail(b) ? [
  { ...b, maxZ: FLIGHT2.z0 + PANELLING },
  { ...b, minX: FLIGHT2.x1 + OPEN, minZ: FLIGHT2.z0 + PANELLING },
] : [b]));
const stairsLevel: Level = {
  // Inside the turn of the stairs, beside the first flight and under the second, is not stairs;
  // the banister along that side stands a little in from its edge.
  boxes: [boxAt((STAIR_AREA.x0 + FLIGHT1.x0 + PANELLING) / 2, (STAIR_AREA.z0 + FLIGHT2.z0 + PANELLING) / 2, FLIGHT1.x0 + PANELLING - STAIR_AREA.x0, FLIGHT2.z0 + PANELLING - STAIR_AREA.z0, UP + ROOM.height)],
  bounds: { x: (STAIR_AREA.x0 + STAIR_AREA.x1) / 2, halfWidth: (STAIR_AREA.x1 - STAIR_AREA.x0) / 2, z: (STAIR_AREA.z0 + STAIR_AREA.z1) / 2, halfDepth: (STAIR_AREA.z1 - STAIR_AREA.z0) / 2, height: UP + ROOM.height },
  seats: [],
  height: stairHeight,
  // The camera has the whole stairwell to move in, from the hall's floor to the cinema's ceiling.
  view: { boxes: [], bounds: { ...HALL_BOUNDS, height: UP + ROOM.height } },
};
const view = new FollowCamera(camera, hall.boxes, HALL_BOUNDS);
/** The floor the player is on. Everyone else is upstairs, or not seen. */
let level = hallLevel;
const goLevel = (to: Level): void => { level = to; player.setLevel(to); view.setLevel(to.view?.boxes ?? to.boxes, to.view?.bounds ?? to.bounds); };
/**
 * Onto the stairs from the hall at the bottom step, or from the cinema at the top one, and off them
 * again. Stepping back off takes a little more than stepping on, so the floor never flickers
 * between the two at the edge.
 */
const crossStairs = (from: { x: number; z: number }, to: { x: number; z: number }): void => {
  if (walk) return;
  // The edge of the end step is the line: past it, the stairs; short of it, the floor.
  if (level === hallLevel) {
    if (to.z > FLIGHT1.z0 && to.x > FLIGHT1.x0 && to.x < FLIGHT1.x1) goLevel(stairsLevel);
  } else if (level === roomLevel) {
    if (to.x > FLIGHT2.x1 && to.z > FLIGHT2.z0 && to.z < FLIGHT2.z1) goLevel(stairsLevel);
  } else if (level === stairsLevel) {
    if (to.z < FLIGHT1.z0) goLevel(hallLevel);
    else if (to.x < FLIGHT2.x1) goLevel(roomLevel);
  }
};
// Every guest waits outside the door until they are played; whoever comes in walks in through it.
const OUTSIDE = { x: 0, z: FRONT + 0.6, yaw: Math.PI };
const players: Player[] = [];
for (let i = 0; i < guestCount; i++) {
  const built = await meshed[i];
  if (i === 0) mark('firstGuestMesh');
  if (i === guestCount - 1) mark('lastGuestMesh');
  await nextFrame();
  const guest = new Character(CAST[i](), mats, quality, built);
  guest.stepped = settings.stepped;
  guest.group.visible = false;
  scene.add(guest.group);
  players.push(new Player(guest, input, view, room.boxes, ROOM, room.seats, OUTSIDE));
  progress(0.38 + 0.45 * ((i + 1) / guestCount), `${guest.name} has arrived`);
}
builder.close();
mark('guests');
for (const one of players) {
  one.others = players.filter((p) => p !== one);
  one.crossing = (from, to) => { if (one === player) crossStairs(from, to); };
  one.tailOver = (x, z, yaw, floor) => tailLiftAt(x, z, yaw, floor, one.character.tailReach);
}
// The guest last chosen at the mirror waits at the door; the first time, the first guest does.
let player = players.find((p) => p.character.name === settings.guest) ?? players[0];
player.takeControl();
const guest = player.character;
// Each of the hall's props has its brass plates; only the one the player is at takes clicks and keys.
const plates: Record<PropName, Plates> = {
  book: new Plates(hall.faces.book, 'book', camera, canvas, input.bindings, menuActions),
  phone: new Plates(hall.faces.phone, 'card', camera, canvas, input.bindings, menuActions),
};
const RESTING: Record<PropName, MenuStep> = {
  book: { step: 'rest', title: 'Guest book', hint: 'Sign it to open a room' },
  phone: { step: 'rest', title: 'Telephone', hint: 'Ring a room by its code' },
};
for (const name of Object.keys(plates) as PropName[]) plates[name].show(RESTING[name]);
progress(0.88, 'Warming up the projector');
await prepareShaders(hall.mirror);
loaded.house = Math.round(performance.now() - started);

// ---------------------------------------------------------------------------------------------
// The game: menus, the shared room, and the frame loop.
// ---------------------------------------------------------------------------------------------

const choose = (i: number): void => {
  player.active = false;
  player = players[i];
  player.setLevel(level);
  player.takeControl();
  attend();
};
/** Only guests somebody is playing are in the room: you, and whoever has joined. */
const attend = (): void => players.forEach((p, i) => p.setPresent(p === player || (taken.has(i) && i !== dressing?.from)));
/** The nearest guest nobody else plays, starting at `from` and stepping `by`. */
const free = (from: number, by: number): number => {
  for (let n = 0, i = from; n < players.length; n++, i = (i + by + players.length) % players.length) if (!taken.has(i)) return i;
  return -1;
};

// The dressing mirror by the door: stand before it and turn through the guests nobody else plays.
// `from` is who you were when you stepped up; the room is told only once you choose to wear another.
let dressing: { from: number; asked: boolean } | null = null;
/** Becomes guest `i` on the spot, without moving. */
const wear = (i: number): void => {
  const was = player;
  if (players[i] === was) return;
  players[i].standAt(was.x, was.z, was.yaw);
  choose(i);
};
const showDressing = (note = ''): void => hud.setDressing(player.character.name, note);
const stopDressing = (): void => {
  dressing = null; hud.setDressing(null); attend();
  // Whoever you wear when you step away is who waits at the door next time.
  if (settings.guest !== player.character.name) { settings.guest = player.character.name; saveSettings(settings); }
};
/** Inside the hall, at the front door: E leaves, as Leave on the pause screen does. */
const atDoor = (): boolean => level === hallLevel && Math.abs(player.x) < DOOR.w * 0.8 && player.z > INNER - 0.95;
const atMirror = (): boolean => level === hallLevel && Math.hypot(player.x - MIRROR.stand.x, player.z - MIRROR.stand.z) < MIRROR.reach;
const startDressing = (): void => {
  dressing = { from: players.indexOf(player), asked: false };
  player.standAt(MIRROR.stand.x, MIRROR.stand.z, MIRROR.stand.yaw);
  player.takeControl();
  showDressing();
};
const turnDressing = (by: -1 | 1): void => {
  if (!dressing || dressing.asked) return;
  const n = players.length, from = dressing.from;
  for (let k = 1, i = players.indexOf(player); k <= n; k++) {
    i = (i + by + n) % n;
    if (i === from || !taken.has(i)) { wear(i); break; }
  }
  showDressing();
};
const confirmDressing = (): void => {
  if (!dressing || dressing.asked) return;
  const to = players.indexOf(player);
  if (to === dressing.from || !session.online) { stopDressing(); return; }
  // In a shared room the host says yes or no, so two people never end up as one guest.
  dressing.asked = true;
  showDressing('One moment');
  session.change(to);
};
const cancelDressing = (): void => {
  if (!dressing) return;
  wear(dressing.from);
  stopDressing();
};

// ---------------------------------------------------------------------------------------------
// Through the front door. Coming in, the door swings open, your guest walks from the step to their
// place in the room with the camera behind, and the door shuts after. Leaving, the guest walks back
// out onto the step and the camera comes out after them to the door.
// ---------------------------------------------------------------------------------------------

const WALK_PACE = 1.15, STAIR_PACE = 0.85;
/** In through the front door, out through it, or up and down the stairs. */
type Way = 'in' | 'out' | 'up' | 'down';
interface Walk {
  way: Way;
  t: number;
  /** The way taken, with the height of the floor or step at each point. */
  path: Point[];
  covered: number;
  speed: number;
  yaw: number;
  /** Height of the walker's feet right now. */
  y: number;
  /** Walking out: the camera's way out through the doorway to the step, once the walker nears the door. */
  camera?: CatmullRomCurve3;
  cameraT: number;
  /** Seconds since the walker arrived, turning to face where they will stand. */
  arrived: number;
  /** What happens once the walk is over. */
  then?: () => void;
}
let walk: Walk | null = null;
const camAhead = new Vector3(), camBehind = new Vector3(), headAt = new Vector3(), fromPos = new Vector3(), chase = new Vector3(), fromQ = new Quaternion(), toQ = new Quaternion();
/** Where a guest walking in stops: inside the door, on the hall's runner, clear of the door's swing. */
const INSIDE_DOOR = { x: 0.3, z: INNER - 1.75 };
const startWalk = (way: Way, path: Point[], then?: () => void): void => {
  walk = { way, t: 0, path, covered: 0, speed: 0, yaw: player.character.group.rotation.y, y: path[0].y ?? 0, cameraT: 0, arrived: 0, then };
};
const enterHouse = (): void => {
  player.standAt(PORCH.x, PORCH.z, player.character.group.rotation.y);
  goLevel(hallLevel);
  startWalk('in', wayIn({ x: PORCH.x, z: PORCH.z }, INSIDE_DOOR, INNER));
};
/** Up the stairs from the hall, or down them from the cinema, from wherever the player stands near them. */
const climb = (way: 'up' | 'down', then?: () => void): void => {
  let path: Point[] = way === 'up' ? STAIR_PATH.map((p) => ({ ...p })) : STAIR_PATH.map((p) => ({ ...p })).reverse();
  // From part way up, only the steps still to go.
  const y = level === stairsLevel ? stairHeight(player.x, player.z) : way === 'up' ? 0 : UP;
  if (level === stairsLevel) path = path.filter((p) => (way === 'up' ? (p.y ?? 0) > y + 0.01 : (p.y ?? 0) < y - 0.01));
  path.unshift({ x: player.x, z: player.z, y });
  goLevel(stairsLevel);
  startWalk(way, path, then);
};
const leaveHouse = (): void => {
  // From the cinema, down the stairs first; then across the hall and out of the front door.
  const out = (): void => {
    const from = { x: player.x, z: player.z };
    // From the foot of the stairs, round the end of the first flight before heading for the door.
    const round: Point[] = from.x > STAIRS.first.x0 - 0.6 && from.z < STAIRS.first.z0 + 0.4 ? [{ x: STAIRS.first.x0 - 0.6, z: STAIRS.first.z0 - 0.3 }] : [];
    startWalk('out', [from, ...round, { x: 0, z: INNER - 0.6 }, { x: 0, z: INNER + 0.9 }, { x: PORCH.x, z: PORCH.z }]);
  };
  if (level === roomLevel || level === stairsLevel) climb('down', out);
  else out();
};
/** Steps the walk on: the guest along their way, the door, and the camera with them. */
const walkOn = (dt: number): void => {
  const w = walk!;
  w.t += dt;
  const length = pathLength(w.path);
  const stairs = w.way === 'up' || w.way === 'down';
  const going = w.t > (w.way === 'in' ? 0.45 : stairs ? 0.15 : 0.3) && w.covered < length;
  w.speed = lerp(w.speed, going ? (stairs ? STAIR_PACE : WALK_PACE) : 0, damp(going ? 5 : 9, dt));
  w.covered = Math.min(length, w.covered + w.speed * dt);
  const at = along(w.path, w.covered);
  w.y = at.y;
  // The door opens ahead of whoever goes through it, and shuts once they are clear.
  const last = w.path[w.path.length - 1], before = w.path[w.path.length - 2];
  if (w.way === 'in') doorWanted = w.covered < length - Math.hypot(last.x - before.x, last.z - before.z) + 0.35;
  else if (w.way === 'out') doorWanted = at.z > INNER - 2 && w.covered < length - 0.6;
  // Turned smoothly onto each new leg; at the end, round to face down the hall, the screen, or back toward the street.
  if (w.covered >= length) w.arrived += dt;
  const facing = w.arrived > 0
    ? (w.way === 'in' || w.way === 'up' ? Math.PI : w.way === 'out' ? Math.atan2(camera.position.x - at.x, camera.position.z - at.z) : at.yaw)
    : at.yaw;
  w.yaw += angleDelta(w.yaw, facing) * damp(6, dt);
  player.x = at.x; player.z = at.z; player.yaw = w.yaw;
  player.character.place(at.x, at.z, w.yaw, at.y);
  // As when walking by hand, the tail is lifted over the steps behind.
  const tailLift = tailLiftAt(at.x, at.z, w.yaw, at.y ?? 0, player.character.tailReach);
  player.character.update(dt, { speed: w.speed, turn: 0, seated: false, seatHeight: 0, tailCurl: 1, gazeYaw: 0, gazePitch: 0, talking: voice.myLevel(), tailLift });
  player.character.group.visible = true;
  player.character.anchor(headAt);

  if (w.way === 'in') {
    // Behind the guest on the street; the hall's own camera from the doorway on, blended between.
    const sy = Math.sin(w.yaw), cy = Math.cos(w.yaw);
    camBehind.set(headAt.x - sy * 2.3, headAt.y + 0.4, headAt.z - cy * 2.3);
    camAhead.set(headAt.x + sy * 1.4, headAt.y - 0.15, headAt.z + cy * 1.4);
    const inside = smoothstep(INNER + 0.5, INNER - 0.7, at.z);
    const start = smoothstep(0, 1.6, w.t);
    fromPos.copy(camera.position);
    fromQ.copy(camera.quaternion);
    // The chase position, through the doorway's middle.
    camera.position.copy(camBehind);
    camera.lookAt(camAhead);
    if (inside > 0) {
      view.yaw = lerp(view.yaw, w.yaw + Math.PI, inside > 0.999 ? 1 : damp(3, dt));
      chase.copy(camera.position);
      toQ.copy(camera.quaternion);
      view.update(dt, headAt);
      camera.position.lerpVectors(chase, camera.position, inside);
      camera.quaternion.slerpQuaternions(toQ, camera.quaternion, inside);
    } else { view.yaw = w.yaw + Math.PI; view.pitch = 0.22; view.snap(); }
    // From wherever the street camera was, into the chase.
    if (start < 1) {
      toQ.copy(camera.quaternion);
      camera.position.lerpVectors(fromPos, camera.position, start);
      camera.quaternion.slerpQuaternions(fromQ, toQ, start);
    }
    if (w.arrived > 0.6) finishWalk();
    return;
  }
  if (!w.camera) {
    // The room's camera, swinging round behind the walker as they turn.
    view.yaw += angleDelta(view.yaw, w.yaw + Math.PI) * damp(stairs ? 2.2 : 3, dt);
    view.pitch = lerp(view.pitch, stairs ? 0.32 : 0.22, damp(2, dt));
    view.update(dt, headAt);
    lookAt.copy(headAt);
  }
  if (stairs) {
    if (w.arrived > 0.4) finishWalk();
    return;
  }
  // Out: near the door the camera leaves the guest's back and goes out ahead through the doorway, to the step.
  if (!w.camera && at.z > INNER - 1.1) {
    const end = shotAtDoor({ from: new Vector3(), at: new Vector3() });
    w.camera = new CatmullRomCurve3([camera.position.clone(), new Vector3(0, 1.6, INNER - 0.2), new Vector3(0.2, 1.5, FRONT + 1.2), end.from]);
  }
  if (w.camera) {
    w.cameraT = Math.min(1, w.cameraT + dt / 3);
    const u = smoothstep(0, 1, w.cameraT);
    camera.position.copy(w.camera.getPoint(u));
    shotAtDoor(wanted);
    lookAt.lerpVectors(headAt, wanted.at, smoothstep(0.55, 1, u));
    camera.lookAt(lookAt);
    if (u >= 1 && w.arrived > 0.5 && doorOpen === 0) finishWalk();
  }
};
const finishWalk = (): void => {
  const w = walk!;
  walk = null;
  if (w.way === 'in') {
    player.standAt(player.x, player.z, w.yaw);
    view.yaw = w.yaw + Math.PI; view.pitch = 0.22;
    // Into play straight away. The mouse is taken for looking about if the browser allowed it at
    // the key or click that opened the door; if not, the keys play and the mouse looks by dragging,
    // and the first click in the game takes it. Nobody is stopped at a pause screen for it.
    state.go('room');
  } else if (w.way === 'up' || w.way === 'down') {
    goLevel(w.way === 'up' ? roomLevel : hallLevel);
    player.standAt(player.x, player.z, w.yaw);
    w.then?.();
  } else {
    // Out on the step, with the door shut behind: the room is let go of now, after the others saw you leave.
    shot.from.copy(camera.position); shot.at.copy(lookAt); arrival = 1;
    if (session.online) session.close();
    for (const name of Object.keys(plates) as PropName[]) plates[name].show(RESTING[name]);
    hud.setOnline(false); hud.setHost(false, false); hud.setRoom(null);
    voice.detachAll();
    taken.clear();
    for (const p of players) p.setPresent(false);
    attend();
    listPeople();
  }
};

// ---------------------------------------------------------------------------------------------
// The hall's props. Step up to one and press E: the camera comes round to face it, the mouse is
// let go so its plates can be clicked, and the guest stands still until you step away.
// ---------------------------------------------------------------------------------------------

/** The prop the player is using, if any. */
let using: PropName | null = null;
/** The prop that rang a room, while the call is under way: it shows how the call goes. */
let calling: PropName | null = null;
/** How far the camera has come round to the prop: 0 behind the guest, 1 facing the prop. */
let usingView = 0;
const propShot: Shot = { from: new Vector3(), at: new Vector3() };
const PROP_PROMPTS: Record<PropName, string> = { book: 'Sign the guest book', phone: 'Use the telephone' };
const atProp = (): PropName | null => {
  if (level !== hallLevel || player.seat) return null;
  for (const name of Object.keys(PROPS) as PropName[]) {
    const s = PROPS[name].stand;
    if (Math.hypot(player.x - s.x, player.z - s.z) < 0.7) return name;
  }
  return null;
};
/** What a prop shows when the player steps up to it, given how things stand with the room. */
const propStep = (name: PropName): MenuStep => {
  const invited = validCode(roomParam) ? roomParam : '';
  // In a room already: the host's book shows its code to share; otherwise either prop shows the way up.
  if (session.online && session.me >= 0) return name === 'book' && session.isHost ? { step: 'invite', code: session.code } : { step: 'inside', code: session.code };
  return name === 'book' ? { step: 'host' } : { step: 'code', code: invited };
};
const startUsing = (name: PropName): void => {
  using = name;
  const s = PROPS[name].stand;
  player.standAt(s.x, s.z, s.yaw);
  player.still = true;
  const p = plates[name];
  p.active = true;
  hud.setUsing(true);
  p.say('');
  p.show(propStep(name));
  // Framed square on: the plates (door-sized, scaled down to the prop) with the prop round them.
  const face = hall.faces[name];
  face.updateWorldMatrix(true, false);
  face.getWorldPosition(propShot.at);
  const out = new Vector3(0, 0, 1).transformDirection(face.matrixWorld);
  const span = 0.75 * face.scale.x;
  propShot.from.copy(propShot.at).addScaledVector(out, Math.max(0.6, backFor(span * 2.1, span * 1.8)));
  input.unlock();
};
const stopUsing = (): void => {
  if (!using) return;
  const p = plates[using];
  p.active = false;
  p.say('');
  if (calling !== using) p.show(RESTING[using]);
  using = null;
  hud.setUsing(false);
  player.still = false;
  canvas.style.cursor = '';
  input.lock();
};
/** Says a line on the prop in use, or on screen when no prop is. */
const tell = (text: string): void => { if (using) plates[using].say(text); else hud.say(text); };

const stepInside = (): void => {
  if (walk || state.current !== 'title' || step !== frame) return;
  input.lock();
  enterHouse();
  // Opened from an invite link: the house rings that room straight away, once, while the guest walks in.
  if (invitedOnce || !validCode(roomParam) || session.online) return;
  invitedOnce = true;
  hud.say(`Joining room ${roomParam}`);
  menuActions.join(roomParam);
};
let invitedOnce = false;
/** Why the house chose another guest for you, said once you are in. */
let cameAs = '';
/** How a call is going: on the prop that rang, if it is in hand; on screen if the house rang by itself. */
const callSays = (text: string, important = false): void => {
  if (calling && using === calling) plates[calling].say(text);
  else if (text) hud.say(text, important);
};
const copyLink = (): void => {
  if (!session.code) return;
  void navigator.clipboard.writeText(inviteLink(session.code)).then(() => tell('Invite link copied'), () => tell('Could not copy the link'));
};
Object.assign(menuActions, {
  host: () => {
    if (session.online) return;
    const book = plates.book;
    armVoice();
    book.say('');
    book.show({ step: 'busy', text: 'Opening the room' });
    session.host(players.indexOf(player)).then(
      (code) => {
        hud.setOnline(true); netLine();
        if (using === 'book') book.show({ step: 'invite', code });
        hud.say(`Room ${code} is open`);
      },
      () => { book.say('Could not open the room. Check the connection and try again.'); book.show({ step: 'host' }); },
    );
  },
  join: (code: string) => {
    const from = using ?? 'phone', where = plates[from];
    if (!validCode(code)) { where.say('A room code is six letters and numbers'); return; }
    if (session.online) { where.say(`You are in room ${session.code} already`); return; }
    calling = from;
    taken.clear();
    armVoice();
    where.say('');
    where.show({ step: 'busy', text: `Ringing room ${code}` });
    session.join(code);
  },
  turn: (by: -1 | 1) => {
    const i = free((players.indexOf(player) + by + players.length) % players.length, by);
    if (i < 0 || !calling) return;
    wear(i);
    plates[calling].show({ step: 'pick', name: player.character.name, go: 'Ask for them' });
  },
  confirm: () => {
    if (!calling) return;
    plates[calling].show({ step: 'busy', text: `Asking for the ${player.character.name}` });
    session.pick(players.indexOf(player));
  },
  copyLink,
  giveHost: (i: number) => session.giveHost(i),
  leave: () => {
    // Out of the room and back to the street. In a shared room the others stay, and see you go;
    // if this was the host, the next guest in line takes the room over once you are out.
    stopUsing();
    cancelDressing();
    stopTuning();
    if (share.active) share.stop();
    showOn = false; leanIn = false; lean = 0; showLevel = 0;
    input.unlock();
    state.go('title');
    leaveHouse();
  },
  back: () => {
    // Stepping away from a call that has not got through yet hangs it up.
    if (calling && calling === using && session.me < 0) { session.close(); calling = null; }
    stopUsing();
  },
} satisfies MenuActions);
const hud = new Hud(document.body, input.bindings, menuActions, (volume, muted) => {
  settings.volume = volume; settings.muted = muted;
  saveSettings(settings);
  applySound();
}, (i, volume, muted) => {
  // One person's voice, for this listener only, remembered by the guest they play.
  const setting = { volume, muted };
  settings.voices[players[i].character.name] = setting;
  saveSettings(settings);
  voice.set(i, setting);
}, (level) => setQuality(level));
// Voice chat. Links carry silence until the microphone is switched on.
const voice = new Voice();
voice.onTrack = (track) => session.swapVoice(track);
const voiceOf = (i: number): { volume: number; muted: boolean } => settings.voices[players[i].character.name] ?? { volume: 1, muted: false };
/** Starts sound for a shared room. Called from the click that hosts or joins. */
const armVoice = (): void => { voice.arm(); session.setVoice(voice.out); };
const listPeople = (): void => hud.people.show(session.online && session.me >= 0 ? [...taken].sort((a, b) => a - b).map((i) => ({ i, name: players[i].character.name, host: i === session.hostIndex, you: players[i] === player, ...voiceOf(i) })) : [], session.isHost);
const state = new StateMachine('title');
hud.setState('title');
hud.setTaught(settings.taught);

// Keyboard layout: ask the browser, fall back to what the first keys reveal.
let layoutKnown = false;
const useLayout = (layout: Layout): void => { layoutKnown = true; hud.setLayout(layout); };
if (settings.layout !== 'auto') useLayout(settings.layout);
else void detectLayout().then((l) => { if (l) useLayout(l); });
input.onLayoutHint((l) => { if (!layoutKnown && settings.layout === 'auto') useLayout(l); });

let testCamera: { from: [number, number, number]; at: [number, number, number] } | null = null;
const share = new ScreenShare();
share.onChange = (active) => {
  screen.setSource(active ? share : null);
  showOn = active;
  session.setShow(showOn);
  if (share.own && share.source) session.startShare(share.source);
  else if (!active) session.stopShare();
};

// A room shared with other browsers. Each person plays one guest; the rest stand as they are.
const taken = new Set<number>();
/**
 * Whether another guest is seen from here. The hall is each player's own, so nobody is seen in it,
 * and nobody is seen from it: the others are upstairs, or on the top half of the stairs.
 */
const seen = (other: Player): boolean => other.present && level !== hallLevel && !!other.remote && other.remote.y > UP / 2;
const session = new Session(players.length, {
  door: (now, refused) => {
    // The room answered: ask for the guest you are wearing, or, if someone there plays them, choose another.
    taken.clear();
    for (const i of now) taken.add(i);
    attend();
    const where = plates[calling ?? 'phone'], mine = players.indexOf(player);
    if (!refused && !taken.has(mine)) {
      where.show({ step: 'busy', text: `Asking for the ${player.character.name}` });
      session.pick(mine);
      return;
    }
    const other = free(mine, 1);
    if (other < 0) { callSays('That room is full', true); session.close(); return; }
    const was = player.character.name;
    wear(other);
    if (using !== calling) {
      // Rung by the house, with no prop in hand to choose on: ask for the next free guest. The mirror changes it later.
      cameAs = `Someone there was already the ${was}, so you came as the ${player.character.name}: the mirror in the hall changes that. `;
      where.show({ step: 'busy', text: `Asking for the ${player.character.name}` });
      session.pick(other);
      return;
    }
    where.say(refused ? 'Someone just took that guest. Choose another.' : `Someone there is the ${was}. Choose another guest.`);
    where.show({ step: 'pick', name: player.character.name, go: 'Ask for them' });
  },
  assigned: (i) => {
    if (players[i] !== player) wear(i);
    player.remote = null;
    hud.setOnline(true);
    // Through on the telephone: you are in the room, and they see you once you go up.
    if (calling) {
      // The prop that rang stays in hand, now showing the way up to the room.
      const was = calling;
      calling = null;
      plates[was].say('');
      if (using === was) plates[was].show({ step: 'inside', code: session.code });
      else { plates[was].show(RESTING[was]); hud.say(`You are in room ${session.code}. ${cameAs}The others are upstairs: take the stairs in the corner.`); }
      cameAs = '';
    }
  },
  closed: (reason) => {
    taken.clear();
    cameAs = '';
    attend();
    if (!share.own && share.active) share.stop();
    hud.setOnline(false);
    if (calling) {
      const was = calling;
      calling = null;
      if (using === was) plates[was].say(reason); else hud.say(reason, true);
      plates[was].show(using === was ? propStep(was) : RESTING[was]);
    } else if (state.current !== 'title') hud.say(reason, true);
    if (using === 'book') plates.book.show(propStep('book'));
    hud.setHost(false, false);
    voice.detachAll();
    listPeople();
  },
  roster: (guests) => {
    taken.clear();
    for (const i of guests) taken.add(i);
    attend();
    netLine();
    listPeople();
  },
  show: (on) => { showOn = on || share.active; },
  channel: (i) => { offAir = 0; tuneTo(i, false); },
  swapped: (from, to) => {
    if (dressing?.asked && from === dressing.from) {
      if (to === from) { dressing.asked = false; wear(from); showDressing('Someone just took that guest'); }
      else stopDressing();
      return;
    }
    if (to === from) return;
    // Someone else changed: the new guest stands where the old one stood, with the same voice.
    players[to].standAt(players[from].x, players[from].z, players[from].yaw);
    voice.move(from, to);
    voice.set(to, voiceOf(to));
    // If that was the guest being tried on at the mirror, step on to the next one.
    if (dressing && players[to] === player) { taken.add(to); turnDressing(1); }
  },
  voice: (i, stream) => { if (stream) voice.attach(i, stream, voiceOf(i)); else voice.detach(i); },
  chat: (by, text) => chat.add(players[by]?.character.name ?? 'Guest', text),
  unshare: () => { if (share.own) share.stop(); hud.say('The host ended your screen share'); },
  // A new host carries on with the show as this browser last saw it.
  changed: () => { netLine(); listPeople(); session.setShow(showOn); },
  state: (s) => {
    const p = players[s.i];
    if (!p || p === player) return;
    p.remote = { x: s.x, z: s.z, yaw: s.yaw, speed: s.speed, gazeYaw: s.gy, gazePitch: s.gp, y: s.y };
    p.setSeat(s.seat >= 0 ? room.seats[s.seat] ?? null : null);
  },
  screen: (stream) => { if (stream) share.watch(stream); else if (!share.own) share.stop(); },
  note: (text) => { hud.say(text, true); netLine(); },
});
/** The room's standing status: its code, how many are here, who hosts, who may share. */
const netLine = (): void => {
  if (!session.online || session.me < 0) { hud.setRoom(null); return; }
  const host = session.isHost ? 'you host' : `${players[session.hostIndex]?.character.name ?? 'someone'} hosts`;
  hud.setRoom({ code: session.code, detail: `${taken.size} here · ${host}${session.locked ? ' · only the host shares' : ''}` });
  hud.setHost(session.isHost, session.locked);
};
const snapshot = (): GuestState => {
  const g = player.gaze;
  return { i: players.indexOf(player), x: player.x, z: player.z, yaw: player.yaw, seat: player.seat ? room.seats.indexOf(player.seat) : -1, speed: walk ? walk.speed : player.pace, gy: g.yaw, gp: g.pitch, y: walk ? walk.y : player.floor };
};
// A timer, not the frame loop: a browser in the background stops drawing but should still be seen.
// Nothing is sent while a guest is only being tried on: the room still knows you as who you were.
setInterval(() => { if (session.online && session.me >= 0 && !dressing) session.sendState(snapshot()); }, 66);
const roomParam = (params.get('room') ?? '').toUpperCase();
// Chat: Enter opens the line, Enter sends it. Your own words show at once; the room gets them over the link.
const talkers = new Talkers(hud.corner, hud.element);
const chat = new Chat(hud.corner, (text) => { chat.add(player.character.name, text); session.say(text); }, () => canvas.focus());
// The television plays when the big screen is dark.
const tvAt = LAYOUT.find((p) => p.prop === 'tv')!;
const tube = new Tube(document.body, canvas, CHANNELS[0]?.id ?? '');
const tvCorners = room.tv.corners();

// The television's channels: the list in show/channels.json. Anyone in the room may turn the set,
// and it turns for everyone. Stand before it and use the knobs: top forward, bottom back.
let channel = 0;
/** Channels found off the air in a row; once every one has been, the set stops looking. */
let offAir = 0;
// Where to stand to turn the knobs: in front of the set and off to the knobs' side, so the picture is not hidden behind you.
const TV_SIDE = 0.75, TV_FRONT = 0.85;
const TV_STAND = {
  x: tvAt.x + Math.cos(tvAt.yaw) * TV_SIDE + Math.sin(tvAt.yaw) * TV_FRONT,
  z: tvAt.z - Math.sin(tvAt.yaw) * TV_SIDE + Math.cos(tvAt.yaw) * TV_FRONT,
  reach: 0.9,
};
const tuneTo = (i: number, tell: boolean): void => {
  if (!CHANNELS.length) return;
  channel = ((i % CHANNELS.length) + CHANNELS.length) % CHANNELS.length;
  tube.tune(CHANNELS[channel].id);
  if (tell) session.setChannel(channel);
  if (tuning) showTuning();
};
tube.onDead = () => {
  if (++offAir >= CHANNELS.length) { hud.say('None of the television\'s channels is on the air'); return; }
  hud.say(`${CHANNELS[channel].name} is off the air`);
  // The host moves the whole room on; a guest moves on alone, and the host's word follows if it differs.
  tuneTo(channel + 1, !session.online || session.isHost);
};
let tuning = false;
const atTv = (): boolean => CHANNELS.length > 0 && level === roomLevel && !player.seat && Math.hypot(player.x - TV_STAND.x, player.z - TV_STAND.z) < TV_STAND.reach;
const showTuning = (): void => hud.setChooser({ label: `Channel ${channel + 1} of ${CHANNELS.length}`, name: CHANNELS[channel].name, confirm: 'Done' });
const startTuning = (): void => {
  tuning = true;
  player.standAt(TV_STAND.x, TV_STAND.z, tvAt.yaw + Math.PI);
  player.takeControl();
  showTuning();
};
const stopTuning = (): void => { tuning = false; hud.setChooser(null); };
const turnChannel = (by: -1 | 1): void => {
  offAir = 0;
  room.tv.turnKnob(by > 0 ? 0 : 1);
  tuneTo(channel + by, true);
};
/** 0 when the set is off, 1 when its picture is fully up. */
let tvPower = 0;
const applySound = (): void => { share.setSound(settings.volume, settings.muted); hud.setSound(settings.volume, settings.muted); };
applySound();
attend();
let wasBare = false;
// Watching: the picture itself laid over the window, pixel for pixel. Nothing of the 3D room touches it.
const theatre = document.createElement('div');
theatre.className = 'theatre';
document.body.insertBefore(theatre, document.body.querySelector('.hud'));
const learnt = { look: 0, walk: 0, x: 0, z: 0 };
let showOn = false, showLevel = 0, leanIn = false, lean = 0, fade = 1, readout = params.has('stats');

state.on((to) => {
  hud.setState(to);
  input.enabled = to === 'room';
});
input.enabled = false;

/** Back to the room from the paused screen: the mouse is taken again for looking about. */
const carryOn = (): void => { state.go('room'); input.lock(); };
hud.onCarryOn = () => { carryOn(); share.resume(); voice.resume(); };
canvas.addEventListener('click', () => {
  // Some browsers only answer the keyboard-layout question once the page has been clicked.
  if (!layoutKnown && settings.layout === 'auto') void detectLayout().then((l) => { if (l && !layoutKnown) useLayout(l); });
  // On the street a click opens the door; at a prop in the hall, clicks are for its plates.
  if (state.current === 'title') stepInside();
  else if (state.current === 'paused') carryOn();
  else if (state.current === 'room' && !input.locked && !using) input.lock();
  share.resume();
  voice.resume();
});
document.addEventListener('pointerlockchange', () => {
  // Letting the mouse go to use a prop is not a pause.
  if (input.locked || state.current !== 'room' || using) return;
  // The browser lets the mouse go for Escape, and also when another window or screen is used. Only
  // Escape pauses: the page still has the focus then. Away in another app, the show and the room
  // carry on, and a click back in the game takes the mouse again. The focus moves just after the
  // mouse is let go, so it is looked at a moment later.
  window.setTimeout(() => {
    if (input.locked || state.current !== 'room' || using || !document.hasFocus() || document.hidden) return;
    cancelDressing(); stopTuning(); state.go('paused');
  }, 120);
});
input.onAction((action) => {
  // At a prop its plates take the keys, Escape included.
  if (using) return;
  if (action === 'fullscreen') { void toggleFullscreen(); return; }
  if (action === 'pause') {
    cancelDressing();
    stopTuning();
    if (state.current === 'room') { state.go('paused'); input.unlock(); }
    else if (state.current === 'paused') state.go('room');
    return;
  }
  if (state.current !== 'room') return;
  if (tuning) {
    if (action === 'left') turnChannel(-1);
    else if (action === 'right') turnChannel(1);
    else if (action === 'interact' || action === 'back') stopTuning();
    return;
  }
  if (dressing) {
    if (action === 'left') turnDressing(-1);
    else if (action === 'right') turnDressing(1);
    else if (action === 'interact') confirmDressing();
    else if (action === 'back') cancelDressing();
    return;
  }
  if (action === 'interact') {
    if (leanIn) return;
    const prop = atProp();
    if (prop) startUsing(prop);
    else if (atMirror()) startDressing();
    else if (atDoor()) menuActions.leave();
    else if (atTv()) startTuning();
    else player.interact();
  }
  else if (action === 'share') toggleShow(); else if (action === 'lock') session.setLock(!session.locked);
  else if (action === 'mic') { if (session.online) void voice.toggleMic().then((on) => { hud.setMic(on); if (!on && !voice.micOn) hud.say(voice.armed ? 'Microphone is off' : 'Join a room to use the microphone'); }); }
  else if (action === 'chat') { if (session.online) chat.open(); }
  else if (action === 'music') { settings.music = !settings.music; saveSettings(settings); }
  else if (action === 'view') leanIn = !leanIn;
});
/**
 * The show's one key. Running: sharing your screen, it stops the share and the show with it;
 * otherwise it stops the show. Not running: it asks for a screen to share, which starts the show;
 * if none is picked, the house reel plays. In a shared room starting and stopping the show is the
 * host's; anyone may share unless the host has locked sharing.
 */
const toggleShow = (): void => {
  if (share.own && share.active) { share.stop(); return; }
  const mayRun = !session.online || session.isHost;
  if (showOn) {
    if (!mayRun) { hud.say('Only the host stops the show'); return; }
    showOn = false;
    session.setShow(false);
    return;
  }
  // Only a guest, never the host, can be kept from sharing: the host has locked it.
  if (!session.mayShare) { hud.say('The host has locked sharing in this room'); return; }
  void share.start().then((result) => {
    if (result === 'shared' || showOn) return;
    if (result !== 'cancelled') { hud.say(`The browser would not share the screen (${result.failed})`, true); return; }
    if (!mayRun) { hud.say('Nothing picked to share'); return; }
    hud.say('Nothing picked to share: the house reel plays');
    showOn = true;
    session.setShow(true);
  });
};

addEventListener('keydown', (e) => {
  if (e.code === 'F3') { readout = !readout; e.preventDefault(); }
  // On the street the walking keys are off; the door opens to E, Enter or Space. On the pause
  // screen the same keys carry on, as a click does.
  else if (e.repeat) return;
  else if ((state.current === 'title' || state.current === 'paused') && (e.code === 'Enter' || e.code === 'Space' || input.bindings.actionFor(e.code) === 'interact')) {
    // Not while typing in a box on the pause screen, nor on one of its buttons, which the key presses.
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLButtonElement || e.target instanceof HTMLSelectElement) return;
    if (state.current === 'title') stepInside();
    else { carryOn(); share.resume(); voice.resume(); }
    e.preventDefault();
  }
});

const leanFromQ = new Quaternion(), leanToQ = new Quaternion();
const focus = new Vector3();
const seatAt = new Vector3(), leanFrom = new Vector3(), leanAt = new Vector3(0, UP + SCREEN.y, -ROOM.halfDepth);
// Frame rate for the counter: counted over half a second, with the slowest frame in that time, which is what a stutter looks like.
const counted = { frames: 0, since: performance.now(), last: performance.now(), worst: 0 };
const countFrame = (): void => {
  const now = performance.now();
  counted.worst = Math.max(counted.worst, now - counted.last);
  counted.last = now;
  counted.frames++;
  const span = now - counted.since;
  if (span < 500) return;
  hud.setFps((counted.frames * 1000) / span, counted.worst);
  counted.frames = 0; counted.since = now; counted.worst = 0;
};
const idleMotion = { speed: 0, turn: 0, seated: false, seatHeight: 0, tailCurl: 1, gazeYaw: 0, gazePitch: 0, talking: 0 };
const frame = (dt: number, time: number): void => {
  countFrame();
  showLevel = lerp(showLevel, showOn ? 1 : 0, damp(2.2, dt));
  const house = 1 - showLevel * 0.985;
  const street = state.current === 'title';
  // The door opens for you walking through; nobody else uses it, since each guest's hall is their own.
  if (!walk) doorWanted = false;
  // And it never shuts on the camera: it waits, open, until the camera is out of the leaf's way.
  const p = camera.position;
  if (doorOpen > 0 && p.z < INNER + 0.05 && Math.hypot(p.x - HINGE_X, p.z - INNER) < DOOR.w + 0.1) doorWanted = true;
  lightTheNight(dt, house);
  // The cinema's lamps glow down the stairwell into the hall, and are fully lit once you are up there.
  // From the street the cinema is out of sight, and the hall is too while the door is shut.
  const lamps = indoors * (0.35 + 0.65 * upstairs);
  room.lamps.forEach((l, i) => l.setLevel(lamps * house * (0.96 + 0.04 * Math.sin(time * 9 + i * 2))));
  // The baked lamplight follows them (render/lightmap.ts): their mean, as the bake holds them as one.
  dimmer.value = lights.lamps.reduce((sum, l) => sum + l.intensity, 0) / (LAMP_INTENSITY * lights.lamps.length);
  room.show(lamps > 0.001);
  hall.show(indoors > 0.001 || doorOpen > 0.001);
  // The set plays its channel while the big screen is dark, and plain snow once the film starts.
  // It is switched on only inside the room, after the click that let the player in: browsers keep a page silent until then.
  const inRoom = state.current === 'room' || state.current === 'paused';
  const live = settings.music && inRoom && showLevel < 0.5;
  tube.setOn(settings.music && inRoom);
  tvPower = lerp(tvPower, live ? 1 : 0, damp(live ? 3.2 : 6, dt));
  room.tv.setPower(tvPower, time);
  // Heard from where the guest stands, not from where the camera floats behind them.
  tube.setVolume(live && !settings.muted ? (1 - showLevel * 2) * settings.volume * loudnessAt(Math.hypot(player.x - tvAt.x, player.z - tvAt.z)) : 0);
  room.gramophone.record.rotation.y -= dt * 3.4 * house;
  room.projector.run(showLevel, dt);
  screen.update(time, showLevel);

  if (walk) {
    walkOn(dt);
    for (const other of players) if (other !== player) {
      other.character.group.visible = seen(other);
      other.update(dt, focus.set(player.x, UP + 1.4, player.z));
    }
  } else if (street) {
    streetCamera(dt, time);
    // Your guest waits on the step beside the door, turned to you; nobody else is out here.
    const p = player.character;
    p.group.visible = true;
    p.place(PORCH.x, PORCH.z, Math.atan2(camera.position.x - PORCH.x, camera.position.z - PORCH.z));
    player.x = PORCH.x; player.z = PORCH.z;
    p.update(dt, idleMotion);
    for (const other of players) if (other !== player) other.character.group.visible = false;
  } else if (state.current !== 'paused') {
    // Watching the film: the mouse and the walk keys do nothing until the view is left.
    const look = input.consumeLook();
    player.still = leanIn || dressing !== null || tuning || using !== null;
    if (!leanIn && !using) view.look(look.dx, look.dy, look.wheel);
    // First steps are learnt by doing them: once the player has walked and looked about, the hints go for good.
    if (!settings.taught) {
      learnt.look += Math.abs(look.dx) + Math.abs(look.dy);
      learnt.walk += Math.hypot(player.x - learnt.x, player.z - learnt.z);
      learnt.x = player.x; learnt.z = player.z;
      if (learnt.look > 600 && learnt.walk > 2.5) { settings.taught = true; saveSettings(settings); hud.setTaught(true); }
    }
    player.update(dt);
    player.eyes(focus);
    // Whoever is speaking nods along as they talk, and lights up in the list of people.
    player.talking = voice.myLevel();
    for (const other of players) if (other !== player) {
      const level = other.present ? voice.level(players.indexOf(other)) : 0;
      other.talking = level;
      hud.people.speaking(players.indexOf(other), level > 0.15);
      other.character.group.visible = seen(other);
      other.update(dt, focus);
    }
    // Lean in: the camera glides to a spot that frames the screen edge to edge.
    lean = lerp(lean, leanIn ? 1 : 0, damp(4, dt));
    if (lean > 0.002) {
      // Far enough back that the whole picture just fits the window, edge to edge.
      const pic = screen.pictureSize(), half = Math.tan((camera.fov * Math.PI) / 360);
      leanFrom.set(0, UP + SCREEN.y, -ROOM.halfDepth + 0.056 + Math.max(pic.h / 2 / half, pic.w / 2 / (half * camera.aspect)));
      camera.position.lerp(leanFrom, lean);
      leanFromQ.copy(camera.quaternion);
      camera.lookAt(leanAt);
      leanToQ.copy(camera.quaternion);
      camera.quaternion.slerpQuaternions(leanFromQ, leanToQ, lean);
    }
  }
  for (const name of Object.keys(plates) as PropName[]) plates[name].update(dt, time);
  // At a prop, the camera comes round from behind the guest to face it square on.
  usingView = lerp(usingView, using ? 1 : 0, damp(4, dt));
  if (usingView > 0.002 && !walk && !street) {
    const k = ease(usingView);
    fromPos.copy(camera.position); fromQ.copy(camera.quaternion);
    camera.position.copy(propShot.from); camera.lookAt(propShot.at); toQ.copy(camera.quaternion);
    camera.position.lerpVectors(fromPos, propShot.from, k);
    camera.quaternion.slerpQuaternions(fromQ, toQ, k);
  }

  // Watching: once the camera has arrived, nothing but the picture is drawn. No guests, no frame, no room.
  const bare = lean > 0.93 && showLevel > 0.5 && !street;
  if (bare !== wasBare) {
    wasBare = bare;
    room.group.visible = !bare;
    screen.setBare(bare);
    post.setGlow(!bare);
    theatre.classList.toggle('on', bare);
  }
  if (bare) {
    for (const p of players) p.character.group.visible = false;
    const media = screen.media();
    if (media.parentElement !== theatre) theatre.replaceChildren(media);
  }

  for (const p of players) p.character.setDistance(camera.position.distanceTo(p.character.group.position));

  if (testCamera) {
    camera.position.set(...testCamera.from);
    camera.lookAt(...testCamera.at);
  }

  const idle = state.current === 'room' && !leanIn && !dressing && !tuning && !using;
  const seat = idle ? player.seatInReach() : null;
  hud.setSeated(player.seat !== null);
  hud.setShow(showOn, share.own && share.active);
  hud.setWatching(lean > 0.5);
  const propHere = idle ? atProp() : null;
  if (street && !walk && step === frame) hud.setPrompt('Step inside', seatAt.set(0.33, 1.05, FRONT + 0.05), camera);
  else if (propHere) hud.setPrompt(PROP_PROMPTS[propHere], hall.faces[propHere].getWorldPosition(seatAt), camera);
  else if (idle && atDoor()) hud.setPrompt('Leave', seatAt.set(0.33, 1.05, INNER - 0.05), camera);
  else if (idle && atMirror()) hud.setPrompt('Change guest', seatAt.set(MIRROR.x + 0.15, 1.25, MIRROR.z), camera);
  else if (idle && atTv()) hud.setPrompt('Change channel', seatAt.set(tvAt.x + Math.cos(tvAt.yaw) * 0.4 + Math.sin(tvAt.yaw) * 0.25, UP + 0.8, tvAt.z - Math.sin(tvAt.yaw) * 0.4 + Math.cos(tvAt.yaw) * 0.25), camera);
  else if (seat) hud.setPrompt('Sit', seatAt.set(seat.x, UP + seat.y + 0.55, seat.z), camera);
  else hud.setPrompt(null, null, camera);
  // Who is talking, paused or not: listed bottom left, and a speaker over each talker's head.
  camera.updateMatrixWorld();
  talkers.update(session.online ? players.filter((p) => p === player || p.present).map((p) => (p === player
    ? { i: players.indexOf(p), name: `${p.character.name} (you)`, level: voice.myLevel(), character: null, visible: false }
    : { i: players.indexOf(p), name: p.character.name, level: voice.level(players.indexOf(p)), character: p.character, visible: p.character.group.visible })) : [], camera, performance.now());

  // While the film covers the window the room is not drawn at all: the graphics card rests.
  if (tvPower > 0.01 && !wasBare) { camera.updateMatrixWorld(); tube.place(tvCorners, camera, innerWidth, innerHeight); }
  gpu.active = readout;
  gpu.collect();
  if (!wasBare) {
    // The mirror is only worth drawing from inside the room.
    hall.mirror.setActive(indoors > 0.01 && upstairs < 0.99, camera);
    post.render(time, 1 - 0.5 * lean, fade);
  }
  if (readout) {
    const i = renderer.info;
    hud.setReadout(`${engine.frameMs.toFixed(1)} ms  ${(1000 / engine.frameMs).toFixed(0)} fps\n${i.render.drawCalls} calls  ${(i.render.triangles / 1000).toFixed(0)}k tris\n${settings.quality}  ${renderer.domElement.width}x${renderer.domElement.height}\n${gpuName(renderer)}\n${gpu.report()}`);
  } else hud.setReadout(null);
};

// Each pass that redraws the scene its own way (shadows, occlusion, the mirror) needs its own
// shader for every material. A shader built
// mid-game stops the frame for as long as it takes, which is the stutter when a show starts. Most
// were built in the background above; this draws everything once for real, lit, mid-fade and dark
// with the film running, with nothing left out for being hidden or off-camera, to build the rest.
const warmLights = (): void => {
  const hide = revealAll();
  for (const level of [0, 0.5, 1]) {
    room.lamps.forEach((l) => l.setLevel(1 - level * 0.985));
    dimmer.value = 1 - level * 0.985;
    screen.update(0, level);
    room.projector.run(level, 0);
    hall.mirror.setActive(true, camera);
    post.render(0, 1, 1);
  }
  screen.update(0, 0);
  room.projector.run(0, 0);
  hide();
};

/**
 * Changes the picture quality on the spot: the resolution, edge smoothing, shadows
 * in corners, shadow and mirror detail. The guests' fur and body detail were built
 * at load, so a level that changes those says they come with the next load.
 */
const setQuality = (level: QualityLevel): void => {
  settings.quality = level;
  saveSettings(settings);
  quality = qualityFor(level);
  renderer.setPixelRatio(quality.pixelRatio);
  renderer.setSize(innerWidth, innerHeight, false);
  post.dispose();
  post = new Post(renderer, scene, camera, quality);
  post.setSize(innerWidth, innerHeight);
  post.setGlow(!wasBare);
  room.lamps.forEach((l) => l.setShadowSize(quality.shadowSize));
  hall.mirror.setPixels(quality.mirror, innerHeight * quality.pixelRatio);
  // The new chain draws into different buffers, which want their own shaders: build them now, not when the show starts.
  warmLights();
  hud.setQuality(level, quality.furShells !== builtAt.furShells || quality.bodyCell !== builtAt.bodyCell);
};
hud.setQuality(settings.quality, false);
// The last of the shaders, inside the frame, so the picture the warming drew is drawn over before it is seen.
// Then frames are drawn behind the loading screen until they come steadily (the first few upload
// textures and settle the driver), and only then does it fade, with the camera starting up the path.
step = (dt, time) => {
  const t0 = performance.now();
  warmLights();
  loaded.lastShaders = Math.round(performance.now() - t0);
  progress(1, 'Doors open');
  let steady = 0, waited = 0;
  step = (dt, time) => {
    frame(dt, time);
    waited += dt;
    steady = dt < 1 / 40 ? steady + 1 : 0;
    // Twelve smooth frames in a row, or two seconds at most on a machine that never gets there.
    if (steady < 12 && waited < 2) return;
    step = frame;
    arrival = 0;
    curtain?.classList.add('gone');
    curtain?.addEventListener('transitionend', () => curtain.remove(), { once: true });
    loaded.shown = Math.round(performance.now() - started);
    console.info('Loaded (ms):', loaded);
  };
  frame(dt, time);
};
engine.start();
// The link for shared rooms comes in the background, once the house is up and the network is quiet.
const whenIdle = window.requestIdleCallback ?? ((f: () => void) => window.setTimeout(f, 1500));
// Our broker is asked whether it is up at the same time, so opening a room does not wait for the answer.
whenIdle(() => { warm(); void loadPeer().catch(() => { /* fetched again when a room is opened or joined */ }); });

// Handles for testing from the console.
Object.assign(window, {
  game: {
    loaded, state, players, get player() { return player; }, view, camera, renderer, room, guest, engine, settings, get post() { return post; }, scene,
    setLayout: (l: Layout) => { settings.layout = l; saveSettings(settings); useLayout(l); },
    setShow: (on: boolean) => (showOn = on), share, screen, session, voice, talkers, hud, tube, plates, door, outside, lights, hall,
    get using() { return using; },
    use: (name: PropName) => startUsing(name),
    setLean: (on: boolean) => (leanIn = on),
    enter: () => stepInside(),
    get walk() { return walk; },
    get level() { return level === hallLevel ? 'hall' : level === roomLevel ? 'cinema' : 'stairs'; },
    /** Climbs from wherever the player stands: test handle for the stairs. */
    climb: (way: 'up' | 'down') => climb(way),
    leave: () => menuActions.leave(),
    /** Renders `n` frames back to back and resolves the average milliseconds each took, GPU included (waits for the card to finish). */
    bench: async (n = 30) => {
      frame(1 / 60, engine.time);
      await renderer.waitForGPU();
      const start = performance.now();
      for (let i = 0; i < n; i++) frame(1 / 60, engine.time + i / 60);
      await renderer.waitForGPU();
      return (performance.now() - start) / n;
    },
    /** Fixes the camera for screenshots; pass null to release it. */
    shot: (from: [number, number, number] | null, at: [number, number, number] = [0, 1, 0]) => (testCamera = from ? { from, at } : null),
  },
});
