// A room shared with other browsers, for the Babylon build: the session (host, join, invite link,
// codes, lock, host hand-over), the other guests walking in it, voice chat, text chat, the list of
// people, and the screen share and show seen by everyone. The network itself is the game's own,
// engine-free and used as it is (src/net/session.ts, voice.ts, protocol.ts, peer-loader.ts,
// src/show/share.ts); what is here is src/main.ts's wiring of it, on Babylon and its GUI.
import { PointerEventTypes, type AbstractEngine, type Scene, type TransformNode } from '@babylonjs/core';
import type { Container } from '@babylonjs/gui';
import type { Action } from '../../src/core/bindings';
import type { Settings } from '../../src/core/settings';
import { CAST_ORDER } from '../../src/characters/order';
import { loadPeer } from '../../src/net/peer-loader';
import { validCode, type GuestState } from '../../src/net/protocol';
import { inviteLink, Session } from '../../src/net/session';
import { Voice, type VoiceSetting } from '../../src/net/voice';
import type { Seat } from '../../src/player/seats';
import type { ScreenShare } from '../../src/show/share';
import type { MenuActions, MenuStep } from '../../src/ui/menu';
import { SPECIES, type Guest, type SpeciesId } from '../characters';
import { Chat } from '../ui/chat';
import type { SpikeUI, Voiced } from '../ui';
import { People } from '../ui/people';
import { RESTING, type PropName } from '../ui/props';
import { Metrics } from '../ui/style';
import { inHall, Remotes } from './remote';

export { inHall } from './remote';

/** Every guest's name, by their number in the room. */
const NAMES = CAST_ORDER.map((id) => SPECIES[id]().name);

/** Where this browser's guest is, as the room is told it (GuestState without the number, which the session knows). */
export type LocalState = Omit<GuestState, 'i'>;

export interface NetworkContext {
  scene: Scene;
  engine: AbstractEngine;
  /** The mounted UI: its HUD (toasts, room line, legend), its fullscreen texture, the props' plates and the key bindings. */
  ui: SpikeUI;
  /** The pause screen's row of cards, where the list of people goes beside Sound and picture. */
  cards: Container;
  /** The prop the player has in hand, or null. */
  using(): PropName | null;
  /** The screen share, whoever's it is: this module runs its onChange. */
  share: ScreenShare;
  /** The cinema's screen, which shows a share. */
  screen: { setSource(share: ScreenShare | null): void };
  /** The cinema's seats, in the game's order (house.room.seats). */
  seats: Seat[];
  /** The player's settings (each other person's voice is kept in settings.voices), and how to keep them. */
  settings: Settings;
  save(): void;
  /** The species this browser's player is. */
  species(): SpeciesId;
  /** Where this browser's guest is right now: feet, heading, walking speed, seat (-1 standing), head. */
  local(): LocalState;
  /** Builds a guest of this species in the scene, lit and casting shadows, for someone in another browser. */
  spawn(species: SpeciesId): Promise<Guest>;
  /** Takes a guest made by spawn() out of the scene and disposes of it (recording the snapshot's draws again around that). */
  despawn(guest: Guest): void;
  /**
   * Makes this browser's player another guest. Called when the room gave this browser a different
   * guest than the one it is (theirs was taken). Without it, a room where someone already plays this
   * browser's guest cannot be joined.
   */
  become?(species: SpeciesId): Promise<void>;
  /** A node at the top of a guest's head, for the speaker mark over them; null for none. */
  head?(guest: Guest): TransformNode | null;
  /** Records the snapshot's draws again (a guest shown or hidden). */
  rerecord(why: string): void;
  /** The chat's line to type in opened (true) or closed (false). While it is open the scene hears no keys. */
  typing?(on: boolean): void;
  /** Someone turned the television to channel `i`. */
  channel?(i: number): void;
}

export interface Network {
  readonly session: Session;
  readonly voice: Voice;
  readonly chat: Chat;
  readonly people: People;
  /** The other guests, built and in the room now: give them the room's light, shadows and fur detail as the local ones. */
  readonly guests: readonly Guest[];
  /** Whether the show is running: the screen up and the cinema dimmed. */
  readonly showOn: boolean;
  /** The hall's props' actions: host, join, choose a guest, copy the invite link, hand the room over, leave. */
  readonly menu: MenuActions;
  /** What a prop shows when the player takes it up, given how things stand with the room (src/main.ts propStep). */
  propStep(name: PropName): MenuStep;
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

export function mountNetwork(ctx: NetworkContext): Network {
  const { ui, share, settings } = ctx;
  const hud = ui.hud;
  const plates = ui.plates;
  const params = new URLSearchParams(location.search);
  const roomParam = (params.get('room') ?? '').toUpperCase();

  /** This browser's guest's number in the room. */
  const mine = (): number => CAST_ORDER.indexOf(ctx.species());
  /** Guests somebody in the room plays, this browser's included. */
  const taken = new Set<number>();
  /** The prop that rang a room, while the call is under way: it shows how the call goes. */
  let calling: PropName | null = null;
  /** The guest shown on the prop's pick step: who will be asked for. */
  let picking = -1;
  /** Why the room gave you another guest, said once you are in. */
  let cameAs = '';
  let invitedOnce = false;
  let showOn = false;

  const plate = (name: PropName) => plates[name];
  const rest = (name: PropName): void => plate(name)?.show(RESTING[name]);

  // --- Voice chat. Links carry silence until the microphone is switched on.
  const voice = new Voice();
  const voiceOf = (i: number): VoiceSetting => settings.voices[NAMES[i]] ?? { volume: 1, muted: false };

  // --- The other guests.
  const remotes = new Remotes({ spawn: (s) => ctx.spawn(s), despawn: (g) => ctx.despawn(g), seats: ctx.seats, rerecord: (why) => ctx.rerecord(why) });

  // --- Chat, under the talkers bottom left; the people, on the pause screen.
  const metrics = new Metrics(ctx.engine);
  // Your own words show at once; the room gets them over the link.
  const chat = new Chat(hud, metrics, (text) => { chat.add(NAMES[session.me], text); session.say(text); }, ctx.typing);
  const people = new People(ctx.cards, new Metrics(ctx.engine), ctx.engine, (i, volume, muted) => {
    // One person's voice, for this listener only, remembered by the guest they play.
    const setting = { volume, muted };
    settings.voices[NAMES[i]] = setting;
    ctx.save();
    voice.set(i, setting);
  }, (i) => session.giveHost(i));

  const setOnline = (on: boolean): void => { hud.setOnline(on); chat.setOnline(on); };
  /** Says a line on the prop in use, or on screen when no prop is. */
  const tell = (text: string): void => { const u = ctx.using(); if (u) plate(u)?.say(text); else hud.say(text); };
  /** How a call is going: on the prop that rang, if it is in hand; on screen if the house rang by itself. */
  const callSays = (text: string, important = false): void => {
    if (calling && ctx.using() === calling) plate(calling)?.say(text);
    else if (text) hud.say(text, important);
  };
  /** The nearest guest nobody else plays, starting at `from` and stepping `by`. */
  const free = (from: number, by: number): number => {
    const n = CAST_ORDER.length;
    for (let k = 0, i = from; k < n; k++, i = (i + by + n) % n) if (!taken.has(i)) return i;
    return -1;
  };
  /** Starts sound for a shared room. Called from the click or key that hosts or joins. */
  const armVoice = (): void => { voice.arm(); session.setVoice(voice.out); };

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
  /** What a prop shows when the player steps up to it, given how things stand with the room. */
  const propStep = (name: PropName): MenuStep => {
    const invited = validCode(roomParam) ? roomParam : '';
    // In a room already: the host's book shows its code to share; otherwise either prop shows the way up.
    if (session.online && session.me >= 0) return name === 'book' && session.isHost ? { step: 'invite', code: session.code } : { step: 'inside', code: session.code };
    return name === 'book' ? { step: 'host' } : { step: 'code', code: invited };
  };

  const session: Session = new Session(CAST_ORDER.length, {
    door: (now, refused) => {
      // The room answered: ask for the guest you are, or, if someone there plays them, choose another.
      taken.clear();
      for (const i of now) taken.add(i);
      attend();
      const where = plate(calling ?? 'phone'), me = mine();
      if (!refused && !taken.has(me)) {
        picking = me;
        where?.show({ step: 'busy', text: `Asking for the ${NAMES[me]}` });
        session.pick(me);
        return;
      }
      const other = free(me, 1);
      if (other < 0) { callSays('That room is full', true); session.close(); return; }
      const was = NAMES[me];
      if (!ctx.become) {
        // This build cannot change who the player is, so it cannot come in as anyone else.
        callSays(`Someone there is already the ${was}, and changing guest is not in the Babylon build yet`, true);
        session.close();
        if (calling) { const c = calling; calling = null; if (ctx.using() === c) plate(c)?.show(propStep(c)); else rest(c); }
        return;
      }
      picking = other;
      if (ctx.using() !== calling) {
        // Rung by the house, with no prop in hand to choose on: ask for the next free guest.
        cameAs = `Someone there was already the ${was}, so you came as the ${NAMES[other]}. `;
        where?.show({ step: 'busy', text: `Asking for the ${NAMES[other]}` });
        session.pick(other);
        return;
      }
      where?.say(refused ? 'Someone just took that guest. Choose another.' : `Someone there is the ${was}. Choose another guest.`);
      where?.show({ step: 'pick', name: NAMES[other], go: 'Ask for them' });
    },
    assigned: (i) => {
      // The room gave another guest than the one this browser is: it becomes them.
      if (i !== mine()) void ctx.become?.(CAST_ORDER[i]);
      setOnline(true);
      attend();
      // Through on the telephone: you are in the room, and they see you once you go up.
      if (calling) {
        // The prop that rang stays in hand, now showing the way up to the room.
        const was = calling;
        calling = null;
        plate(was)?.say('');
        if (ctx.using() === was) plate(was)?.show({ step: 'inside', code: session.code });
        else { rest(was); hud.say(`You are in room ${session.code}. ${cameAs}The others are upstairs: take the stairs in the corner.`); }
        cameAs = '';
      }
    },
    closed: (reason) => {
      taken.clear();
      cameAs = '';
      attend();
      if (!share.own && share.active) share.stop();
      setOnline(false);
      const using = ctx.using();
      if (calling) {
        const was = calling;
        calling = null;
        if (using === was) plate(was)?.say(reason); else hud.say(reason, true);
        if (using === was) plate(was)?.show(propStep(was)); else rest(was);
      } else hud.say(reason, true);
      if (using === 'book') plate('book')?.show(propStep('book'));
      hud.setHost(false, false);
      voice.detachAll();
      netLine();
      listPeople();
    },
    roster: (guests) => {
      taken.clear();
      for (const i of guests) taken.add(i);
      attend();
      netLine();
      listPeople();
    },
    // The host's key shows and hides the shared screen for everyone; with nothing shared there is no show.
    show: (on) => { showOn = on && share.active; },
    channel: (i) => ctx.channel?.(i),
    swapped: (from, to) => {
      if (to === from) return;
      // Someone else changed: the new guest stands where the old one stood, with the same voice.
      remotes.move(from, to);
      voice.move(from, to);
      voice.set(to, voiceOf(to));
    },
    voice: (i, stream) => { if (stream) voice.attach(i, stream, voiceOf(i)); else voice.detach(i); },
    chat: (by, text) => chat.add(NAMES[by] ?? 'Guest', text),
    unshare: () => { if (share.own) share.stop(); hud.say('The host ended your screen share'); },
    // A new host carries on with the show as this browser last saw it.
    changed: () => { netLine(); listPeople(); session.setShow(showOn); },
    state: (s) => { if (s.i !== session.me) remotes.state(s); },
    screen: (stream) => { if (stream) share.watch(stream); else if (!share.own) share.stop(); },
    note: (text) => { hud.say(text, true); netLine(); },
  });

  // --- The screen share: up on the cinema's screen here, and sent to everyone in the room.
  share.onChange = (active) => {
    ctx.screen.setSource(active ? share : null);
    showOn = active;
    session.setShow(showOn);
    if (share.own && share.source) session.startShare(share.source);
    else if (!active) session.stopShare();
  };

  // --- Where this guest is, told to the room. A timer, not the frame loop: a browser in the background
  // stops drawing but should still be seen.
  window.setInterval(() => {
    if (session.online && session.me >= 0) session.sendState({ i: session.me, ...ctx.local() });
  }, 66);

  // --- Every press is a chance to let sound play (browsers hold it back until one), and the first one
  // rings the room an invite link names, once.
  ctx.scene.onPrePointerObservable.add(() => {
    share.resume();
    voice.resume();
    if (invitedOnce || !validCode(roomParam) || session.online) return;
    invitedOnce = true;
    hud.say(`Joining room ${roomParam}`);
    menu.join(roomParam);
  }, PointerEventTypes.POINTERDOWN);

  const menu: MenuActions = {
    host: () => {
      if (session.online) return;
      const book = plate('book');
      armVoice();
      book?.say('');
      book?.show({ step: 'busy', text: 'Opening the room' });
      session.host(mine()).then(
        (code) => {
          setOnline(true); netLine();
          if (ctx.using() === 'book') book?.show({ step: 'invite', code });
          hud.say(`Room ${code} is open`);
        },
        () => { book?.say('Could not open the room. Check the connection and try again.'); book?.show({ step: 'host' }); },
      );
    },
    join: (code: string) => {
      const from = ctx.using() ?? 'phone', where = plate(from);
      if (!validCode(code)) { where?.say('A room code is six letters and numbers'); return; }
      if (session.online) { where?.say(`You are in room ${session.code} already`); return; }
      calling = from;
      taken.clear();
      armVoice();
      where?.say('');
      where?.show({ step: 'busy', text: `Ringing room ${code}` });
      session.join(code);
    },
    turn: (by: -1 | 1) => {
      if (!calling) return;
      const n = CAST_ORDER.length;
      const i = free((picking + by + n) % n, by);
      if (i < 0) return;
      picking = i;
      plate(calling)?.show({ step: 'pick', name: NAMES[i], go: 'Ask for them' });
    },
    confirm: () => {
      if (!calling || picking < 0) return;
      plate(calling)?.show({ step: 'busy', text: `Asking for the ${NAMES[picking]}` });
      session.pick(picking);
    },
    copyLink: () => {
      if (!session.code) return;
      void navigator.clipboard.writeText(inviteLink(session.code)).then(() => tell('Invite link copied'), () => tell('Could not copy the link'));
    },
    giveHost: (i: number) => session.giveHost(i),
    leave: () => leave(),
    back: () => {
      // Stepping away from a call that has not got through yet hangs it up.
      const using = ctx.using();
      if (calling && calling === using && session.me < 0) { session.close(); calling = null; }
    },
  };

  /** Out of the room: the others see this guest go, and everything about the room is let go of (src/main.ts finishWalk 'out'). */
  const leave = (): void => {
    if (share.active && share.own) share.stop();
    showOn = false;
    if (session.online) session.close();
    calling = null;
    for (const name of Object.keys(RESTING) as PropName[]) rest(name);
    setOnline(false);
    hud.setHost(false, false);
    voice.detachAll();
    taken.clear();
    remotes.clear();
    netLine();
    listPeople();
  };

  // The link for shared rooms comes in the background, once the house is up and the network is quiet.
  const whenIdle = window.requestIdleCallback ?? ((f: () => void) => window.setTimeout(f, 1500));
  whenIdle(() => void loadPeer().catch(() => { /* fetched again when a room is opened or joined */ }));

  return {
    session, voice, chat, people, menu, propStep,
    get guests() { return remotes.guests; },
    get showOn() { return showOn; },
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
        if (session.online) {
          void voice.toggleMic().then((on) => {
            hud.setMic(on);
            if (!on && !voice.micOn) hud.say(voice.armed ? 'Microphone is off' : 'Join a room to use the microphone');
          });
        }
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
        out.push({ i, name: NAMES[i], level: voice.level(i), head: g && ctx.head ? ctx.head(g) : null, visible: remotes.shown(i) });
      }
      return out;
    },
    update(dt: number): void {
      const p = ctx.local();
      remotes.update(dt, !inHall(p.x, p.y, p.z), (i) => voice.level(i));
      // Whoever is speaking lights up in the list of people.
      for (const i of taken) if (i !== session.me) people.speaking(i, voice.level(i) > 0.15);
      chat.update(dt);
    },
    leave,
  };
}

