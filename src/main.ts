import { PerspectiveCamera, Quaternion, Scene, Vector3 } from 'three';
import { CAST } from './characters/cast';
import { Character } from './characters/character';
import { Engine } from './core/engine';
import { toggleFullscreen } from './core/fullscreen';
import { Input } from './core/input';
import { detectLayout, type Layout } from './core/keyboard-layout';
import { damp, lerp } from './core/math';
import { loadSettings, saveSettings, type QualityLevel } from './core/settings';
import { StateMachine } from './core/state';
import { FollowCamera } from './player/camera';
import { Player } from './player/controller';
import { createMaterials } from './render/materials/library';
import { Post } from './render/post';
import { GpuTimer } from './render/gpu-timer';
import { qualityFor } from './render/quality';
import { applyEnvironment, createRenderer, gpuName } from './render/renderer';
import { SCREEN, showScreen } from './show/screen';
import { ScreenShare } from './show/share';
import { CHANNELS } from './show/channels';
import { loudnessAt, Tube } from './show/tube';
import { Chat } from './ui/chat';
import { Voice } from './net/voice';
import { inviteLink, Session } from './net/session';
import { validCode, type GuestState } from './net/protocol';
import { Hud } from './ui/hud';
import './ui/hud.css';
import { LAYOUT, MIRROR, STANDING } from './world/layout';
import { buildRoom, ROOM } from './world/room';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const settings = loadSettings();
const params = new URLSearchParams(location.search);
const asked = params.get('quality');
if (asked === 'low' || asked === 'medium' || asked === 'high') settings.quality = asked;
let quality = qualityFor(settings.quality);
/** The quality the guests were built at: their fur and body detail only change when the page loads again. */
const builtAt = quality;

const renderer = createRenderer(canvas, quality);
const scene = new Scene();
const camera = new PerspectiveCamera(52, innerWidth / innerHeight, 0.08, 60);
applyEnvironment(renderer, scene);

const mats = createMaterials();
const room = buildRoom(mats, quality);
scene.add(room.group);

const screen = showScreen(mats);
screen.object.position.set(0, 0, -ROOM.halfDepth);
scene.add(screen.object);

const input = new Input(canvas);
const view = new FollowCamera(camera, room.boxes, ROOM);
// The guests built so far. Each starts somewhere of their own; you play one and can swap.
// `?guests=6` limits how many are built, to measure a full house of six.
const guestCount = Math.max(1, Math.min(CAST.length, Number(params.get('guests')) || CAST.length));
const players = CAST.slice(0, guestCount).map((make, i) => {
  const spec = make();
  const guest = new Character(spec, mats, quality);
  guest.stepped = settings.stepped;
  scene.add(guest.group);
  const one = new Player(guest, input, view, room.boxes, ROOM, room.seats, STANDING[i % STANDING.length]);
  return one;
});
for (const one of players) one.others = players.filter((p) => p !== one);
let player = players[0];
player.takeControl();
const guest = player.character;
const gpu = new GpuTimer(renderer);
let post = new Post(renderer, scene, camera, quality, gpu);
// The home screen: play alone, host or join, then choose a guest.
let mode: 'solo' | 'host' | 'join' = 'solo';
const home = (): void => hud.menu.show({ step: 'home', invitedTo: validCode(roomParam) ? roomParam : '' });
const choose = (i: number): void => {
  player.active = false;
  player = players[i];
  player.takeControl();
  attend();
};
/** Only guests somebody is playing are in the room: you, and whoever has joined. */
const attend = (): void => players.forEach((p, i) => p.setPresent(p === player || (taken.has(i) && i !== dressing?.from)));
const showPick = (): void => hud.menu.show({ step: 'pick', name: player.character.name, go: mode === 'host' ? 'Open the room' : 'Step inside' });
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
const stopDressing = (): void => { dressing = null; hud.setDressing(null); attend(); };
const atMirror = (): boolean => !player.seat && Math.hypot(player.x - MIRROR.x, player.z - MIRROR.standZ) < MIRROR.reach;
const startDressing = (): void => {
  dressing = { from: players.indexOf(player), asked: false };
  player.standAt(MIRROR.x, MIRROR.standZ, 0);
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
const stepInside = (): void => { hud.menu.say(''); state.go('room'); input.lock(); };
const copyLink = (): void => {
  if (!session.code) return;
  void navigator.clipboard.writeText(inviteLink(session.code)).then(
    () => (state.current === 'title' ? hud.menu.say('Invite link copied') : hud.say('Invite link copied')),
    () => (state.current === 'title' ? hud.menu.say('Could not copy; select the link above') : hud.say('Could not copy the link')),
  );
};
const hud = new Hud(document.body, input.bindings, {
  solo: () => { mode = 'solo'; hud.menu.say(''); showPick(); },
  host: () => { mode = 'host'; hud.menu.say(''); showPick(); },
  join: (code) => {
    if (!validCode(code)) { hud.menu.say('A room code is six letters and numbers'); return; }
    mode = 'join'; taken.clear();
    hud.menu.say('');
    hud.menu.show({ step: 'busy', text: `Knocking at room ${code}` });
    session.join(code);
  },
  turn: (by) => { const i = free((players.indexOf(player) + by + players.length) % players.length, by); if (i >= 0) { choose(i); showPick(); } },
  confirm: () => {
    if (mode === 'solo') stepInside();
    else if (mode === 'host') {
      armVoice();
      hud.menu.show({ step: 'busy', text: 'Opening the room' });
      session.host(players.indexOf(player)).then(
        (code) => { hud.setOnline(true); netLine(); hud.menu.show({ step: 'invite', code, link: inviteLink(code) }); },
        () => { hud.menu.say('Could not open the room. Check the connection and try again.'); showPick(); },
      );
    } else {
      // The pointer is taken now, while this is still a click; the door opens when the host answers.
      input.lock();
      armVoice();
      hud.menu.show({ step: 'busy', text: 'Stepping inside' });
      session.pick(players.indexOf(player));
    }
  },
  copyLink,
  enter: stepInside,
  giveHost: (i) => session.giveHost(i),
  leave: () => {
    // Out of the room and back to the home screen. In a shared room the others stay;
    // if this was the host, the next guest in line takes the room over.
    cancelDressing();
    stopTuning();
    if (share.active) share.stop();
    showOn = false; leanIn = false;
    if (session.online) session.close();
    hud.setOnline(false); hud.setHost(false, false); hud.setRoom(null);
    voice.detachAll();
    taken.clear();
    for (const p of players) p.setPresent(false);
    attend();
    listPeople();
    input.unlock();
    state.go('title');
    hud.menu.say('');
    home();
  },
  back: () => { if (session.online) session.close(); hud.setOnline(false); hud.setHost(false, false); hud.setRoom(null); taken.clear(); attend(); hud.menu.say(''); home(); },
}, (volume, muted) => {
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
const session = new Session(players.length, {
  door: (now, refused) => {
    taken.clear();
    for (const i of now) taken.add(i);
    attend();
    if (taken.has(players.indexOf(player))) choose(free(players.indexOf(player), 1));
    if (refused) input.unlock();
    hud.menu.say(refused ? 'Someone just took that guest. Choose another.' : '');
    showPick();
  },
  assigned: (i) => {
    if (players[i] !== player) choose(i);
    player.remote = null;
    hud.setOnline(true);
    hud.menu.say('');
    state.go('room');
  },
  closed: (reason) => {
    taken.clear();
    attend();
    if (!share.own && share.active) share.stop();
    hud.setOnline(false);
    if (state.current === 'title') { input.unlock(); hud.menu.say(reason); home(); }
    else hud.say(reason, true);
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
    p.remote = { x: s.x, z: s.z, yaw: s.yaw, speed: s.speed, gazeYaw: s.gy, gazePitch: s.gp };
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
  return { i: players.indexOf(player), x: player.x, z: player.z, yaw: player.yaw, seat: player.seat ? room.seats.indexOf(player.seat) : -1, speed: player.pace, gy: g.yaw, gp: g.pitch };
};
// A timer, not the frame loop: a browser in the background stops drawing but should still be seen.
// Nothing is sent while a guest is only being tried on: the room still knows you as who you were.
setInterval(() => { if (session.online && session.me >= 0 && !dressing) session.sendState(snapshot()); }, 66);
const roomParam = (params.get('room') ?? '').toUpperCase();
// Chat: Enter opens the line, Enter sends it. Your own words show at once; the room gets them over the link.
const chat = new Chat(hud.element, (text) => { chat.add(player.character.name, text); session.say(text); }, () => canvas.focus());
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
const atTv = (): boolean => CHANNELS.length > 0 && !player.seat && Math.hypot(player.x - TV_STAND.x, player.z - TV_STAND.z) < TV_STAND.reach;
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
home();
let wasBare = false;
// Watching: the picture itself laid over the window, pixel for pixel. Nothing of the 3D room touches it.
const theatre = document.createElement('div');
theatre.className = 'theatre';
document.body.insertBefore(theatre, document.body.querySelector('.hud'));
const learnt = { look: 0, walk: 0, x: 0, z: 0 };
let showOn = false, showLevel = 0, leanIn = false, lean = 0, fade = 0, readout = params.has('stats');
// The resolution only changes with the window: resizing rebuilds every render buffer, and doing it during play shows as a stutter.
const resize = (): void => {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  post.setSize(innerWidth, innerHeight, quality.pixelRatio);
};
addEventListener('resize', resize);
resize();

state.on((to) => {
  hud.setState(to);
  input.enabled = to === 'room';
});
input.enabled = false;

canvas.addEventListener('click', () => {
  // Some browsers only answer the keyboard-layout question once the page has been clicked.
  if (!layoutKnown && settings.layout === 'auto') void detectLayout().then((l) => { if (l && !layoutKnown) useLayout(l); });
  // The home screen has its own buttons; a click on the picture behind them does nothing.
  if (state.current === 'paused') { state.go('room'); input.lock(); }
  else if (state.current === 'room' && !input.locked) input.lock();
  share.resume();
  voice.resume();
});
document.addEventListener('pointerlockchange', () => {
  if (!input.locked && state.current === 'room') { cancelDressing(); stopTuning(); state.go('paused'); }
});
input.onAction((action) => {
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
  if (action === 'interact') { if (leanIn) return; if (atMirror()) startDressing(); else if (atTv()) startTuning(); else player.interact(); }
  else if (action === 'show') {
    // In a shared room the show is the host's to start and stop, and it starts and stops for everyone.
    if (session.online && !session.isHost) hud.say('Only the host starts and stops the show');
    else { showOn = !showOn; session.setShow(showOn); }
  }
  else if (action === 'share') {
    if (share.own && share.active) share.stop();
    else if (!session.mayShare) hud.say('Only the host can share the screen in this room');
    else void share.start();
  } else if (action === 'lock') session.setLock(!session.locked);
  else if (action === 'mic') { if (session.online) void voice.toggleMic().then((on) => { hud.setMic(on); if (!on && !voice.micOn) hud.say(voice.armed ? 'Microphone is off' : 'Join a room to use the microphone'); }); }
  else if (action === 'chat') { if (session.online) chat.open(); }
  else if (action === 'music') { settings.music = !settings.music; saveSettings(settings); }
  else if (action === 'view') leanIn = !leanIn;
});
addEventListener('keydown', (e) => { if (e.code === 'F3') { readout = !readout; e.preventDefault(); } });

const leanFromQ = new Quaternion(), leanToQ = new Quaternion();
const focus = new Vector3();
const seatAt = new Vector3(), leanFrom = new Vector3(), leanAt = new Vector3(0, SCREEN.y, -ROOM.halfDepth);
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
const frame = (dt: number, time: number): void => {
  countFrame();
  fade = Math.min(1, fade + dt * 0.9);
  showLevel = lerp(showLevel, showOn ? 1 : 0, damp(2.2, dt));
  const house = 1 - showLevel * 0.985;
  room.lamps.forEach((l, i) => l.setLevel(house * (0.96 + 0.04 * Math.sin(time * 9 + i * 2))));
  glowsFor(house);
  room.fill.intensity = 0.015 + 0.855 * house;
  // The soft light from all around goes down with the lamps, or the room never gets dark.
  scene.environmentIntensity = 0.02 + 0.28 * house;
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

  if (state.current === 'title') {
    // A slow drift across the room behind the title.
    // The guest stands to the right of frame; the lettering takes the left.
    const a = Math.sin(time * 0.11);
    camera.position.set(-0.75 + a * 0.25, 1.32, 2.15);
    camera.lookAt(-0.35, 1.08, 0);
    player.character.place(0.62, 0.1, -0.55);
    player.character.update(dt, { speed: 0, turn: 0, seated: false, seatHeight: 0, tailCurl: 1, gazeYaw: -0.2 + a * 0.2, gazePitch: 0, talking: 0 });
    // Only the guest being chosen stands on the title stage; the house behind is empty.
    for (const other of players) if (other !== player) other.character.group.visible = false;
  } else if (state.current !== 'paused') {
    // Watching the film: the mouse and the walk keys do nothing until the view is left.
    const look = input.consumeLook();
    player.still = leanIn || dressing !== null || tuning;
    if (!leanIn) view.look(look.dx, look.dy, look.wheel);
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
      other.character.group.visible = other.present;
      other.update(dt, focus);
    }
    // Lean in: the camera glides to a spot that frames the screen edge to edge.
    lean = lerp(lean, leanIn ? 1 : 0, damp(4, dt));
    if (lean > 0.002) {
      // Far enough back that the whole picture just fits the window, edge to edge.
      const pic = screen.pictureSize(), half = Math.tan((camera.fov * Math.PI) / 360);
      leanFrom.set(0, SCREEN.y, -ROOM.halfDepth + 0.056 + Math.max(pic.h / 2 / half, pic.w / 2 / (half * camera.aspect)));
      camera.position.lerp(leanFrom, lean);
      leanFromQ.copy(camera.quaternion);
      camera.lookAt(leanAt);
      leanToQ.copy(camera.quaternion);
      camera.quaternion.slerpQuaternions(leanFromQ, leanToQ, lean);
    }
  }

  // Watching: once the camera has arrived, nothing but the picture is drawn. No guests, no frame, no room.
  const bare = lean > 0.93 && showLevel > 0.5 && state.current !== 'title';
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

  const idle = state.current === 'room' && !leanIn && !dressing && !tuning;
  const seat = idle ? player.seatInReach() : null;
  hud.setSeated(player.seat !== null);
  hud.setShow(showOn, share.own && share.active);
  hud.setWatching(lean > 0.5);
  if (idle && atMirror()) hud.setPrompt('Change guest', seatAt.set(MIRROR.x, 1.25, MIRROR.z - 0.15), camera);
  else if (idle && atTv()) hud.setPrompt('Change channel', seatAt.set(tvAt.x + Math.cos(tvAt.yaw) * 0.4 + Math.sin(tvAt.yaw) * 0.25, 0.8, tvAt.z - Math.sin(tvAt.yaw) * 0.4 + Math.cos(tvAt.yaw) * 0.25), camera);
  else if (seat) hud.setPrompt('Sit', seatAt.set(seat.x, seat.y + 0.55, seat.z), camera);
  else hud.setPrompt(null, null, camera);

  // While the film covers the window the room is not drawn at all: the graphics card rests.
  if (tvPower > 0.01 && !wasBare) { camera.updateMatrixWorld(); tube.place(tvCorners, camera, innerWidth, innerHeight); }
  gpu.active = readout;
  gpu.collect();
  if (!wasBare) { gpu.time('mirror', () => room.mirror.refresh(renderer, scene, camera)); post.render(dt, time, 1 - 0.5 * lean, fade); }
  if (readout) {
    const i = renderer.info;
    hud.setReadout(`${engine.frameMs.toFixed(1)} ms  ${(1000 / engine.frameMs).toFixed(0)} fps\n${i.render.calls} calls  ${(i.render.triangles / 1000).toFixed(0)}k tris\n${settings.quality}  ${renderer.domElement.width}x${renderer.domElement.height}\n${gpuName(renderer)}\n${gpu.report()}`);
  } else hud.setReadout(null);
};
const engine = new Engine(frame);
renderer.info.autoReset = false;
const reset = (): void => { renderer.info.reset(); requestAnimationFrame(reset); };
requestAnimationFrame(reset);
// Lights that come and go (the screen's spill, the lamps' glow) change which shader every
// material needs, and so does each pass that redraws the scene its own way (shadows, occlusion).
// A shader built mid-game stops the frame for as long as it takes, which is the stutter when a
// show starts. So the room is drawn for real at load, once lit, once mid-fade and once dark with
// the film running, with nothing left out for being off-camera: every shader play will need is built now.
/**
 * Every light in the scene is paid for by every lit pixel, whatever its brightness, so the lamps'
 * glow is taken out of the scene with the house lights down, where it is not seen. Both lamps
 * switch together: one on and one off would be one more set of shaders to build.
 */
const glowsFor = (house: number): void => { for (const l of room.lamps) l.glow.visible = house > 0.03; };
const warmLights = (): void => {
  const skipped: { frustumCulled: boolean }[] = [];
  scene.traverse((o) => { if (o.frustumCulled) { o.frustumCulled = false; skipped.push(o); } });
  for (const level of [0, 0.5, 1]) {
    room.lamps.forEach((l) => l.setLevel(1 - level * 0.985));
    glowsFor(1 - level * 0.985);
    screen.update(0, level);
    room.projector.run(level, 0);
    room.mirror.refresh(renderer, scene, camera);
    post.render(0, 0, 1, 1);
  }
  room.lamps.forEach((l) => l.setLevel(1));
  glowsFor(1);
  screen.update(0, 0);
  room.projector.run(0, 0);
  for (const o of skipped) o.frustumCulled = true;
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
  post = new Post(renderer, scene, camera, quality, gpu);
  post.setSize(innerWidth, innerHeight, quality.pixelRatio);
  post.setGlow(!wasBare);
  room.lamps.forEach((l) => l.setShadowSize(quality.shadowSize));
  room.mirror.setPixels(quality.mirror);
  // The new chain draws into different buffers, which want their own shaders: build them now, not when the show starts.
  warmLights();
  hud.setQuality(level, quality.furShells !== builtAt.furShells || quality.bodyCell !== builtAt.bodyCell);
};
hud.setQuality(settings.quality, false);
warmLights();
engine.start();

// Handles for testing from the console.
Object.assign(window, {
  game: {
    state, players, get player() { return player; }, view, camera, renderer, room, guest, engine, settings, get post() { return post; }, scene,
    setLayout: (l: Layout) => { settings.layout = l; saveSettings(settings); useLayout(l); },
    setShow: (on: boolean) => (showOn = on), share, screen, session, hud, tube,
    setLean: (on: boolean) => (leanIn = on),
    enter: () => state.go('room'),
    /** Renders `n` frames back to back and returns the average milliseconds each took, GPU included. */
    bench: (n = 30) => {
      const gl = renderer.getContext(), px = new Uint8Array(4);
      frame(1 / 60, engine.time);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const start = performance.now();
      for (let i = 0; i < n; i++) frame(1 / 60, engine.time + i / 60);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return (performance.now() - start) / n;
    },
    /** Fixes the camera for screenshots; pass null to release it. */
    shot: (from: [number, number, number] | null, at: [number, number, number] = [0, 1, 0]) => (testCamera = from ? { from, at } : null),
  },
});
