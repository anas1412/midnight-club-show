// A room shared with other browsers, for the Babylon build: the session (host, join, invite link,
// codes, lock, host hand-over), the other guests walking in it, voice chat, text chat, the list of
// people, and the screen share and show seen by everyone. The network itself is the game's own,
// engine-free and used as it is (src/net/session.ts, voice.ts, protocol.ts, peer-loader.ts,
// src/show/share.ts); what is here is src/main.ts's wiring of it, on Babylon and its GUI.
//
// The house's props and mirror (babylon/player/props.ts, dressing.ts) do the asking: they reach the
// room through `link`, a RoomLink (babylon/player/link.ts), and the room's answers are handed back
// to them here (door, assigned and closed to the props, swapped to the mirror).
//
// Voices are heard through Babylon's audio engine (babylon/show/sound.ts): each other person is a
// spatial source on the voices bus, at their guest's head, carrying that person's volume and mute.
// The game's Voice still receives each stream, for two things only: its meter (how loudly someone
// speaks, before this listener's own volume and mute, as the game measures it) and its <audio>
// element, kept muted, which keeps a remote WebRTC stream flowing into Web Audio in Chromium (the
// job Babylon's own media-stream sink does, so that sink is left off while Voice's is there).
import { PointerEventTypes, TransformNode, type AbstractEngine, type AbstractSoundSource, type Scene } from '@babylonjs/core';
import type { Container } from '@babylonjs/gui';
import type { Action } from '../../src/core/bindings';
import type { Settings } from '../../src/core/settings';
import { CAST_ORDER } from '../../src/characters/order';
import { loadPeer } from '../../src/net/peer-loader';
import { validCode, type GuestState } from '../../src/net/protocol';
import { Session } from '../../src/net/session';
import { Voice, type VoiceSetting } from '../../src/net/voice';
import type { Seat } from '../../src/player/seats';
import { VIEW } from '../../src/player/tuning';
import type { ScreenShare } from '../../src/show/share';
import { SPECIES, type Guest, type SpeciesId } from '../characters';
import type { Dressing } from '../player/dressing';
import type { RoomLink } from '../player/link';
import type { Props } from '../player/props';
import type { Sound } from '../show/sound';
import { Chat } from '../ui/chat';
import type { Hud } from '../ui/hud';
import { People } from '../ui/people';
import type { Voiced } from '../ui/talkers';
import { Metrics } from '../ui/style';
import { inHall, Remotes } from './remote';

export { inHall } from './remote';

/** Every guest's name, by their number in the room. */
const NAMES = CAST_ORDER.map((id) => SPECIES[id]().name);
/** Voice's own playback of a stream, kept silent: the stream is heard through Babylon's source instead. */
const SILENT: VoiceSetting = { volume: 0, muted: true };

/** Where this browser's guest is, as the room is told it (GuestState without the number, which the session knows). */
export type LocalState = Omit<GuestState, 'i'>;

export interface NetworkContext {
  scene: Scene;
  engine: AbstractEngine;
  hud: Hud;
  /** The pause screen's row of cards (hud.cards), where the list of people goes beside Sound and picture. */
  cards: Container;
  /** Whether the UI is on the street (the title): a room closing there says nothing. */
  onStreet(): boolean;
  /** The hall's props: the room's door, assigned and closed answers go to them. */
  props: Props;
  /** The mirror: the room's swapped answers go to it, and nothing is sent while a guest is only tried on. */
  dressing: Dressing;
  /** The house's sound: each voice is a source on its voices bus. */
  sound: Sound;
  /** The screen share, whoever's it is: this module runs its onChange. */
  share: ScreenShare;
  /** The cinema's screen, which shows a share, and where a received share is heard from (sound.screenChanged). */
  screen: { setSource(share: ScreenShare | null): void; readonly picture: TransformNode };
  /** The cinema's seats, in the game's order (house.room.seats). */
  seats: Seat[];
  /** The player's settings (each other person's voice is kept in settings.voices), and how to keep them. */
  settings: Settings;
  save(): void;
  /** Where this browser's guest is right now: feet, heading, walking speed, seat (-1 standing), head. */
  local(): LocalState;
  /** Builds a guest of this species in the scene, lit and casting shadows, for someone in another browser. */
  spawn(species: SpeciesId): Promise<Guest>;
  /** Takes a guest made by spawn() out of the scene and disposes of it (recording the snapshot's draws again around that). */
  despawn(guest: Guest): void;
  /** Records the snapshot's draws again (a guest shown or hidden). */
  rerecord(why: string): void;
  /** In a shared room (true) or alone (false): main hides what only shows alone (the stander). */
  online(on: boolean): void;
  /** The chat's line to type in opened (true) or closed (false). While it is open the scene hears no keys. */
  typing(on: boolean): void;
  /** Someone turned the television to channel `i`. */
  channel(i: number): void;
}

export interface Network {
  readonly session: Session;
  /** The room, for the props and the mirror. */
  readonly link: RoomLink;
  /** The other guests, built and in the room now: give them the room's light, shadows and fur detail as the local ones. */
  readonly guests: readonly Guest[];
  /** Whether the show is running: the screen up and the cinema dimmed. */
  readonly showOn: boolean;
  /** Starts sound for a shared room: call from the click or key that hosts or joins (Props armVoice). */
  armVoice(): void;
  /** Stepping inside from an invite link (?room=): the house rings that room, once. */
  invite(): void;
  /** The show key. False when nothing is shared, so there is no show. */
  show(): boolean;
  /** The share key: shares a screen, or stops sharing ours. Call it from the key press (the browser's picker needs one). */
  share(): void;
  /** The lock, mic and chat keys. True when the key was one of those. */
  key(action: Action): boolean;
  /** How loudly this browser's player is speaking, 0..1: for their own guest's motion. */
  myLevel(): number;
  /** Who is talking, for the UI's talkers (ui.update(dt, voices)). */
  voices(): Voiced[];
  /** Once a frame, before the guests are lit and drawn. */
  update(dt: number): void;
  /** Leaves the room, if in one: the others see this guest go. */
  leave(): void;
}

/** A guest's heads: where their voice comes from, and where the speaker mark sits. */
interface Heads { voice: TransformNode; top: TransformNode }

/** One other person's voice, heard through Babylon. */
interface Heard {
  stream: MediaStream;
  source: AbstractSoundSource | null;
  /** Being made: sound.stream is under way. */
  making: boolean;
  /** The guest whose head the source is attached to. */
  on: Guest | null;
}

export function mountNetwork(ctx: NetworkContext): Network {
  const { hud, share, settings, props, dressing, sound } = ctx;
  const roomParam = (new URLSearchParams(location.search).get('room') ?? '').toUpperCase();

  /** Guests somebody in the room plays, this browser's included (the RoomLink's `taken`). */
  const taken = new Set<number>();
  let invitedOnce = false;
  let showOn = false;
  let online = false;

  // --- Voice chat. Links carry silence until the microphone is switched on.
  const voice = new Voice();
  const voiceOf = (i: number): VoiceSetting => settings.voices[NAMES[i]] ?? { volume: 1, muted: false };
  const heard = new Map<number, Heard>();
  /** One person's loudness and mute, for this listener only, on their source. */
  const loudness = (i: number, source: AbstractSoundSource): void => {
    const s = voiceOf(i);
    source.volume = s.muted ? 0 : Math.min(1, Math.max(0, s.volume));
  };
  const unhear = (i: number): void => {
    const h = heard.get(i);
    heard.delete(i);
    h?.source?.dispose();
    // A source still being made is let go of when it arrives (it is no longer in `heard`).
    voice.detach(i);
  };
  const unhearAll = (): void => { for (const i of [...heard.keys()]) unhear(i); };

  // --- The other guests, and their heads (nodes on each guest's root, gone with it).
  const remotes = new Remotes({ spawn: (s) => ctx.spawn(s), despawn: (g) => ctx.despawn(g), seats: ctx.seats, rerecord: (why) => ctx.rerecord(why) });
  const heads = new WeakMap<Guest, Heads>();
  /**
   * Guest exposes no head node, so the heads hang from the guest's root: the voice at the head bone's
   * resting height (eye less VIEW.overHead, babylon/characters/guest.ts), the mark at the top (height).
   */
  const headsOf = (g: Guest): Heads => {
    let h = heads.get(g);
    if (!h) {
      const voiceAt = new TransformNode(`${g.name} voice`, ctx.scene);
      voiceAt.parent = g.root;
      voiceAt.position.set(0, g.eye - VIEW.overHead, 0);
      const top = new TransformNode(`${g.name} head top`, ctx.scene);
      top.parent = g.root;
      top.position.set(0, g.height, 0);
      h = { voice: voiceAt, top };
      heads.set(g, h);
    }
    return h;
  };

  // --- Chat, under the talkers bottom left; the people, on the pause screen.
  // Your own words show at once; the room gets them over the link.
  const chat = new Chat(hud, new Metrics(ctx.engine), (text) => { chat.add(NAMES[session.me] ?? 'Guest', text); session.say(text); }, (on) => ctx.typing(on));
  const people = new People(ctx.cards, new Metrics(ctx.engine), ctx.engine, (i, volume, muted) => {
    // One person's voice, for this listener only, remembered by the guest they play.
    settings.voices[NAMES[i]] = { volume, muted };
    ctx.save();
    const source = heard.get(i)?.source;
    if (source) loudness(i, source);
  }, (i) => session.giveHost(i));

  const setOnline = (on: boolean): void => {
    hud.setOnline(on);
    chat.setOnline(on);
    if (on !== online) { online = on; ctx.online(on); }
  };
  /** The room's standing status: its code, how many are here, who hosts, who may share. */
  const netLine = (): void => {
    if (!session.online || session.me < 0) { hud.setRoom(null); return; }
    const host = session.isHost ? 'you host' : `${NAMES[session.hostIndex] ?? 'someone'} hosts`;
    hud.setRoom({ code: session.code, detail: `${taken.size} here · ${host}${session.locked ? ' · only the host shares' : ''}` });
    hud.setHost(session.isHost, session.locked);
  };
  const listPeople = (): void => people.show(session.online && session.me >= 0
    ? [...taken].sort((a, b) => a - b).map((i) => ({ i, name: NAMES[i], host: i === session.hostIndex, you: i === session.me, ...voiceOf(i) }))
    : [], session.isHost);
  /** Only guests somebody is playing are in the room. */
  const attend = (): void => remotes.sync(taken, session.me);
  const setTaken = (now: Iterable<number>): void => { taken.clear(); for (const i of now) taken.add(i); };

  /** Out of the room, however it ended: everything about it is let go of (src/main.ts closed and finishWalk 'out'). */
  const dropRoom = (): void => {
    // A screen received from the room goes with it; one's own share stays up, alone.
    if (share.active && !share.own) share.stop();
    showOn = false;
    setTaken([]);
    remotes.clear();
    unhearAll();
    setOnline(false);
    hud.setHost(false, false);
    netLine();
    listPeople();
  };

  const session: Session = new Session(CAST_ORDER.length, {
    door: (now, refused) => {
      // At the room's door: the props ask for the guest worn, or turn to another one nobody plays.
      setTaken(now);
      attend();
      props.door(refused);
    },
    assigned: (i) => {
      setOnline(true);
      // The props make this browser that guest if it is not already, and show the way up.
      props.assigned(i);
      attend();
    },
    closed: (reason) => {
      dropRoom();
      props.closed(reason, ctx.onStreet());
    },
    roster: (guests) => {
      setTaken(guests);
      attend();
      netLine();
      listPeople();
    },
    // The host's key shows and hides the shared screen for everyone; with nothing shared there is no show.
    show: (on) => { showOn = on && share.active; },
    channel: (i) => ctx.channel(i),
    swapped: (from, to) => {
      // Called before the roster that follows it: `taken` is brought up to date here, as the mirror needs.
      if (to !== from) {
        if (taken.delete(from)) taken.add(to);
        // Someone changed guest: the new guest stands where the old one stood, with the same voice.
        remotes.move(from, to);
        voice.move(from, to);
        const h = heard.get(from);
        if (h) { heard.delete(from); heard.set(to, h); if (h.source) loudness(to, h.source); }
      }
      dressing.swapped(from, to);
    },
    voice: (i, stream) => {
      unhear(i);
      if (!stream) return;
      // Voice measures it and keeps it flowing, silently; Babylon plays it once the guest is there (update()).
      voice.attach(i, stream, SILENT);
      heard.set(i, { stream, source: null, making: false, on: null });
    },
    chat: (by, text) => chat.add(NAMES[by] ?? 'Guest', text),
    unshare: () => { if (share.own) share.stop(); hud.say('The host ended your screen share'); },
    // A new host carries on with the show as this browser last saw it.
    changed: () => { netLine(); listPeople(); session.setShow(showOn); },
    state: (s) => { if (s.i !== session.me) remotes.state(s); },
    screen: (stream) => { if (stream) share.watch(stream); else if (!share.own) share.stop(); },
    note: (text) => { hud.say(text, true); netLine(); },
  });
  // The microphone, once allowed, replaces the silent track on every open link.
  voice.onTrack = (track) => session.swapVoice(track);

  const link: RoomLink = {
    get online() { return session.online; },
    get code() { return session.code; },
    get isHost() { return session.isHost; },
    get me() { return session.me; },
    taken,
    host: (me) => session.host(me).then((code) => {
      setOnline(true);
      netLine();
      listPeople();
      return code;
    }),
    join: (code) => { setTaken([]); session.join(code); },
    pick: (i) => session.pick(i),
    change: (to) => session.change(to),
    giveHost: (i) => session.giveHost(i),
    // Session.close says nothing back: the room is let go of here.
    close: () => { session.close(); dropRoom(); },
  };

  // --- The screen share: up on the cinema's screen here, heard from it when it is someone else's
  // (Sound.screenChanged; the share's own element stays silent, share.soundElsewhere), and sent to everyone.
  share.onChange = (active) => {
    ctx.screen.setSource(active ? share : null);
    sound.screenChanged(ctx.screen.picture);
    showOn = active;
    session.setShow(showOn);
    if (share.own && share.source) session.startShare(share.source);
    else if (!active) session.stopShare();
  };

  // --- Where this guest is, told to the room. A timer, not the frame loop: a browser in the background
  // stops drawing but should still be seen. Nothing is sent while a guest is only being tried on at
  // the mirror: the room still knows this browser as who it was.
  window.setInterval(() => {
    if (session.online && session.me >= 0 && !dressing.trying) session.sendState({ i: session.me, ...ctx.local() });
  }, 66);

  // --- Every press is a chance to let sound play: browsers hold it back until one.
  ctx.scene.onPrePointerObservable.add(() => { share.resume(); voice.resume(); }, PointerEventTypes.POINTERDOWN);

  // The link for shared rooms comes in the background, once the house is up and the network is quiet.
  const whenIdle = window.requestIdleCallback ?? ((f: () => void) => window.setTimeout(f, 1500));
  whenIdle(() => void loadPeer().catch(() => { /* fetched again when a room is opened or joined */ }));

  /** Each voice on its guest's head: made once the guest is built, moved to the new guest when someone changes. */
  const placeVoices = (): void => {
    for (const [i, h] of heard) {
      const g = remotes.guest(i);
      if (!g) continue;
      const at = headsOf(g);
      // The head's world matrix is current even while the guest is hidden (Remotes places hidden guests too).
      at.voice.computeWorldMatrix(true);
      if (h.source) {
        if (h.on !== g) { h.source.spatial.attach(at.voice); h.on = g; }
        continue;
      }
      if (h.making) continue;
      h.making = true;
      void sound.stream(`voice ${NAMES[i]}`, h.stream, at.voice, sound.voices, { mediaStreamSinkEnabled: !voice.armed }).then((source) => {
        // Gone, or a new stream for this person, while it was made.
        const now = [...heard.entries()].find(([, x]) => x === h);
        if (!now) { source.dispose(); return; }
        h.source = source;
        h.making = false;
        h.on = g;
        loudness(now[0], source);
      }, (e: unknown) => { h.making = false; console.error(`[net] could not play ${NAMES[i]}'s voice`, e); });
    }
  };

  return {
    session, link,
    get guests() { return remotes.guests; },
    get showOn() { return showOn; },
    armVoice(): void { voice.arm(); session.setVoice(voice.out); },
    invite(): void {
      // Opened from an invite link: the house rings that room straight away, once, while the guest walks in.
      if (invitedOnce || !validCode(roomParam) || session.online) return;
      invitedOnce = true;
      hud.say(`Joining room ${roomParam}`);
      props.join(roomParam);
    },
    show(): boolean {
      // The show is a shared screen: sharing one starts it (share.onChange), and this key hides and shows it again.
      if (!share.active) return false;
      // In a shared room the show is the host's to start and stop, and it starts and stops for everyone.
      if (session.online && !session.isHost) hud.say('Only the host starts and stops the show');
      else { showOn = !showOn; session.setShow(showOn); }
      return true;
    },
    share(): void {
      if (share.own && share.active) share.stop();
      else if (!session.mayShare) hud.say('Only the host can share the screen in this room');
      else void share.start();
    },
    key(action: Action): boolean {
      if (action === 'lock') { session.setLock(!session.locked); return true; }
      if (action === 'mic') {
        if (!session.online) return true;
        void voice.toggleMic().then((on) => {
          hud.setMic(on);
          if (!on && !voice.micOn) hud.say(voice.armed ? 'Microphone is off' : 'Join a room to use the microphone');
        });
        return true;
      }
      if (action === 'chat') { if (session.online) chat.open(); return true; }
      return false;
    },
    myLevel: () => voice.myLevel(),
    voices(): Voiced[] {
      // Who is talking, paused or not: listed bottom left, and a speaker over each talker's head.
      if (!session.online || session.me < 0) return [];
      const out: Voiced[] = [];
      for (const i of [...taken].sort((a, b) => a - b)) {
        if (i === session.me) { out.push({ i, name: `${NAMES[i]} (you)`, level: voice.myLevel(), head: null, visible: false }); continue; }
        const g = remotes.guest(i);
        const top = g ? headsOf(g).top : null;
        top?.computeWorldMatrix(true);
        out.push({ i, name: NAMES[i], level: voice.level(i), head: top, visible: remotes.shown(i) });
      }
      return out;
    },
    update(dt: number): void {
      const p = ctx.local();
      remotes.update(dt, !inHall(p.x, p.y, p.z), (i) => voice.level(i));
      placeVoices();
      // Whoever is speaking lights up in the list of people.
      for (const i of taken) if (i !== session.me) people.speaking(i, voice.level(i) > 0.15);
      chat.update(dt);
    },
    leave(): void {
      // Out of the room: the others see this guest go (src/main.ts finishWalk 'out').
      if (session.online) session.close();
      dropRoom();
    },
  };
}
