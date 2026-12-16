import type { DataConnection, MediaConnection, Peer } from 'peerjs';
import { brokers, type Broker } from './broker';
import { loadPeer } from './peer-loader';
import { hasRelay, iceServers } from './relay';
import { reportVisit } from './visits';
import { Rejoin, type Outcome, type Step } from './rejoin';
import { isMessage, newKey, pickFree, PROTOCOL, roomCode, successors, type GuestState, type Message } from './protocol';

const MISMATCH = 'This room is running a different version of the game. Everyone should refresh the page, the host first.';

export const inviteLink = (code: string): string => `${location.origin}${location.pathname}?room=${code}`;

/** Names on the broker are shared by everyone who uses it, so ours carry a prefix. */
const PREFIX = 'midnight-movie-club-';
/** Milliseconds without a word before a link is taken for dead. */
const SILENCE = 10000;
/** How often links are checked, and the broker's line mended. */
const WATCH = 2000;
/** How long a knock at a room may go unanswered. */
const KNOCK = 12000;
/** How long a broker may take to give this browser its name. */
const OPEN_LIMIT = 8000;
/** How many fresh codes a new room tries if its code is already in use. */
const CODE_TRIES = 3;

/** A knock that got an answer: the peer, its link to the host and the broker it went through. */
interface Answer { peer: Peer; conn: DataConnection; broker: Broker; first: unknown }

export interface SessionEvents {
  /** Guest side: connected and at the door; `taken` are the guests already played. Sent again if a pick was refused. */
  door(taken: number[], refused: boolean): void;
  /** This browser now plays guest `i`. */
  assigned(i: number): void;
  /** Everyone in the room right now, this browser's guest included. */
  roster(guests: number[]): void;
  state(s: GuestState): void;
  /** Someone else's shared screen arrived, or stopped (`null`). */
  screen(stream: MediaStream | null): void;
  /** Guest `i`'s voice arrived, or went (`null`). */
  voice(i: number, stream: MediaStream | null): void;
  /** The host started or stopped the show. */
  show(on: boolean): void;
  /** Someone turned the television to channel `i`. */
  channel(i: number): void;
  /** Whoever played guest `from` plays `to` now. Equal numbers: this browser asked and was refused. */
  swapped(from: number, to: number): void;
  /** Guest `by` said something in the room. */
  chat(by: number, text: string): void;
  /** The host ended this browser's own screen share. */
  unshare(): void;
  /** Who hosts, or whether sharing is locked, has changed. */
  changed(): void;
  /** Something worth a line on screen while it lasts; empty clears it. */
  note(text: string): void;
  /** The room is gone or could not be reached. */
  closed(reason: string): void;
}

/**
 * One room shared between browsers. The host's browser is the hub: every guest
 * connects to it and it passes messages and the shared screen on to the rest.
 * Browsers find each other through a PeerJS broker (ours, or the public one when
 * ours does not answer); after that they talk directly.
 *
 * A browser that loses its link to the host knocks at the room again and walks back
 * in as the guest it was; if the host itself is gone, the guests reopen the room
 * under the same code in a fixed order (see `rejoin.ts`). A lost line to the broker
 * is mended without touching the links between browsers.
 */
export class Session {
  code = '';
  isHost = false;
  /** The guest this browser plays. */
  me = -1;
  /** The guest the host plays. */
  hostIndex = -1;
  /** True when only the host may share a screen. */
  locked = false;
  /** Whether the show is running, as the host last said. */
  private showing = false;
  /** The television's channel, as last agreed. */
  private tuned = 0;
  private peer: Peer | null = null;
  /** The broker the room lives on. */
  private broker: Broker | null = null;
  /** Host: every guest's connection, by the guest they play. Guest: the host under key -1. */
  private links = new Map<number, DataConnection>();
  /** Host: people connected but still choosing a guest. */
  private atDoor = new Set<DataConnection>();
  /** When each link last said anything, by the same keys as `links`. */
  private heard = new Map<number, number>();
  private everyone = new Set<number>();
  private calls: MediaConnection[] = [];
  /** Everyone's address on the broker, by the guest they play. */
  private ids = new Map<number, string>();
  /** Host: each guest's returning secret, by the guest they play. */
  private keys = new Map<number, string>();
  /** This browser's returning secret, for as long as the page is open. */
  private readonly key = newKey();
  /** One voice link per other guest. */
  private voices = new Map<number, MediaConnection>();
  /** What this browser says to the room: its microphone, or silence. */
  private mouth: MediaStream | null = null;
  /** The screen being shown in this room right now, ours or someone else's. */
  private stream: MediaStream | null = null;
  private sharer = -1;
  private asked = false;
  /** The guest the host has named to take the room over, or -1. */
  private heir = -1;
  /** Walking back in after a lost link: take the same guest without asking the player. */
  private returning = false;
  /** The way back in while `returning`. */
  private plan: Rejoin | null = null;
  /** Goes up with every connection made, so a dropped one's late events are ignored. */
  private epoch = 0;
  private timer = 0;

  /** `load` fetches PeerJS; tests pass a pretend one. */
  constructor(private castSize: number, private on: SessionEvents, private load: () => Promise<typeof Peer> = loadPeer) {
    // Leaving the page says goodbye at once, so nobody is left standing in the room.
    addEventListener('pagehide', () => this.close());
    // A browser that crashed or lost its network says nothing. Everyone reports several
    // times a second, so a long silence means they are gone.
    setInterval(() => this.watch(), WATCH);
    // Coming back from sleep, from a hidden tab or onto the network: look at once.
    addEventListener('online', () => this.watch());
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') this.watch(); });
    document.addEventListener('resume', () => this.watch());
  }

  get online(): boolean {
    return this.peer !== null || this.returning;
  }

  /** Whether this browser may share its screen right now. */
  get mayShare(): boolean {
    return !this.online || this.isHost || !this.locked;
  }

  /** Which broker the room is on: 'own', 'public', or '' when not in a room. For testing and the console. */
  get brokerName(): string {
    return this.broker?.name ?? '';
  }

  /** Opens a room with this browser as host playing guest `me`. Resolves with the room code. */
  async host(me: number): Promise<string> {
    this.me = me;
    const epoch = ++this.epoch;
    let why: unknown = 'held';
    for (let k = 0; k < CODE_TRIES && why === 'held'; k++) {
      this.code = roomCode();
      try {
        await this.claim(epoch);
        this.noteIn();
        return this.code;
      } catch (e) {
        // 'held': someone holds this code already, so another is made.
        why = e;
      }
    }
    if (epoch === this.epoch) this.close();
    throw new Error(why === 'unreachable' ? 'Could not reach the connection server' : why === 'held' ? 'Could not find a free room code' : 'Cancelled');
  }

  /** Joins the room with this code. */
  join(code: string): void {
    this.isHost = false; this.code = code; this.returning = false; this.plan = null;
    const epoch = ++this.epoch;
    void brokers(null).then((list) => this.knock(epoch, list)).then(
      (answer) => this.enter(epoch, answer),
      (why: unknown) => {
        if (epoch !== this.epoch) return;
        this.fail(why === 'no-room' ? `There is no room ${code}`
          : why === 'no-answer' ? `Nobody answered at room ${code}. It may have closed, or ${hasRelay() ? 'a network is blocking the connection' : 'your network and the host\'s cannot reach each other directly'}.`
          : 'Could not reach the connection server. Check the network and try again.');
      },
    );
  }

  /** Guest side: asks the host for guest `i`. The answer is `assigned`, or `door` again if it was just taken. */
  pick(i: number): void {
    this.asked = true;
    this.send({ t: 'pick', v: PROTOCOL, i, k: this.key });
    // An answer always comes, yes or no. None at all means the two ends cannot understand each other.
    const epoch = this.epoch;
    // On the way back in, though, the host may simply have gone again.
    window.setTimeout(() => { if (epoch === this.epoch && this.asked) { if (this.returning) this.hostLost(); else this.fail(MISMATCH); } }, 8000);
  }

  /** Host only: starts or stops the show for the whole room. */
  setShow(on: boolean): void {
    if (!this.isHost || this.showing === on) return;
    this.showing = on;
    this.send({ t: 'show', on });
  }

  /** Turns the television for the whole room. The host tells everyone; a guest tells the host, who passes it on. */
  setChannel(i: number): void {
    this.tuned = i;
    if (this.online) this.send({ t: 'channel', i });
  }

  /** Host only: whether guests may share their screens. */
  setLock(locked: boolean): void {
    if (!this.isHost || this.locked === locked) return;
    this.locked = locked;
    this.send({ t: 'lock', on: locked });
    if (locked && this.sharer >= 0 && this.sharer !== this.me) this.shareEnded(this.sharer);
    this.on.changed();
  }

  private fail(reason: string): void {
    this.close();
    this.on.note('');
    this.on.closed(reason);
  }

  /** The room this browser has told our server it is in, or '' (see `reportVisit`). */
  private reported = '';
  private noteIn(): void {
    if (this.reported === this.code) return;
    this.noteOut();
    this.reported = this.code;
    reportVisit('join', this.code, this.isHost);
  }
  private noteOut(): void {
    if (this.reported) reportVisit('leave', this.reported, this.isHost);
    this.reported = '';
  }

  close(): void {
    this.noteOut();
    this.epoch++;
    clearTimeout(this.timer);
    this.endCalls();
    this.endVoices();
    this.ids.clear(); this.keys.clear();
    this.peer?.destroy();
    this.peer = null; this.broker = null;
    this.links.clear(); this.atDoor.clear(); this.heard.clear(); this.everyone.clear();
    if (this.stream && this.sharer !== this.me) this.on.screen(null);
    this.stream = null; this.sharer = -1;
    this.isHost = false; this.me = -1; this.hostIndex = -1; this.locked = false;
    this.asked = false; this.returning = false; this.plan = null; this.heir = -1;
  }

  /** Tells the room where this browser's guest is. */
  sendState(s: GuestState): void {
    this.send({ t: 'state', s });
  }

  /** Gives the session this browser's voice. Links to the other guests open as soon as it has one. */
  setVoice(stream: MediaStream): void {
    this.mouth = stream;
    this.linkVoices();
  }

  /** The microphone was switched for another track: links already open send the new one. */
  swapVoice(track: MediaStreamTrack): void {
    for (const call of this.voices.values()) void call.peerConnection?.getSenders().find((x) => x.track?.kind === 'audio')?.replaceTrack(track);
  }

  /**
   * Opens a voice link to every guest that lacks one. Of any two guests the one
   * with the lower number calls, so a pair never ends up with two links.
   */
  private linkVoices(): void {
    if (!this.peer || !this.mouth || this.me < 0) return;
    // A link to someone who left, or who came back under a new address, is dead.
    for (const [i, call] of this.voices) if (this.ids.get(i) !== call.peer) { call.close(); this.voices.delete(i); this.on.voice(i, null); }
    for (const [i, id] of this.ids) {
      if (i <= this.me || this.voices.has(i)) continue;
      const call = this.peer.call(id, this.mouth, { metadata: { kind: 'voice', from: this.me } });
      if (call) this.hear(i, call);
    }
  }

  private hear(i: number, call: MediaConnection): void {
    this.voices.set(i, call);
    call.on('stream', (stream) => { if (this.voices.get(i) === call) this.on.voice(i, stream); });
    call.on('close', () => { if (this.voices.get(i) === call) { this.voices.delete(i); this.on.voice(i, null); } });
  }

  private endVoices(): void {
    for (const [i, call] of this.voices) { call.close(); this.on.voice(i, null); }
    this.voices.clear();
  }

  /** Says something to the whole room. */
  say(text: string): void {
    if (this.me >= 0) this.send({ t: 'chat', by: this.me, text });
  }

  /** Shows this browser's captured screen to the whole room. */
  startShare(stream: MediaStream): void {
    if (!this.peer || !this.mayShare) return;
    this.endCalls();
    this.stream = stream; this.sharer = this.me;
    this.send({ t: 'share', on: true, by: this.me });
    if (this.isHost) for (const conn of this.links.values()) this.call(conn.peer, stream);
    else this.call(PREFIX + this.code, stream);
  }

  stopShare(): void {
    if (!this.peer || this.sharer !== this.me) return;
    this.send({ t: 'share', on: false, by: this.me });
    this.endCalls();
    this.stream = null; this.sharer = -1;
  }

  // The broker.

  /**
   * A new peer on broker `b`, named `id`, or given a name by the broker when `id` is null.
   * Resolves once the broker has it; rejects with 'held' when the name is taken and
   * 'unreachable' when the broker cannot be reached.
   */
  private start(epoch: number, b: Broker, id: string | null): Promise<Peer> {
    return Promise.all([iceServers(), this.load()]).then(([servers, Peer]) => new Promise<Peer>((resolve, reject) => {
      if (epoch !== this.epoch) { reject('cancelled'); return; }
      const options = { ...b.options, config: { iceServers: servers } };
      const peer = id ? new Peer(id, options) : new Peer(options);
      let opened = false;
      const limit = window.setTimeout(() => { if (!opened) { peer.destroy(); reject('unreachable'); } }, OPEN_LIMIT);
      peer.on('open', () => { opened = true; clearTimeout(limit); resolve(peer); });
      peer.on('error', (e) => {
        if (!opened) { clearTimeout(limit); peer.destroy(); reject(e.type === 'unavailable-id' ? 'held' : 'unreachable'); return; }
        // Once open, a lost name matters only to the host of the room; every other error
        // is about one call or one line to the broker, mended by `watch`, never a reason to leave.
        if (e.type === 'unavailable-id' && peer === this.peer && this.isHost) this.nameLost();
      });
      peer.on('call', (call) => { if (peer === this.peer) this.receive(call); else call.close(); });
      peer.on('connection', (conn) => { if (peer === this.peer && this.isHost) this.admit(conn); else conn.close(); });
    }), () => Promise.reject<Peer>('unreachable'));
  }

  /** Takes the room's name on the first broker that has it free, and starts admitting guests. */
  private async claim(epoch: number): Promise<void> {
    const list = await brokers(this.broker);
    if (list.length === 0) throw 'unreachable';
    let why: Outcome = 'unreachable';
    for (const b of list) {
      try {
        const peer = await this.start(epoch, b, PREFIX + this.code);
        if (epoch !== this.epoch) { peer.destroy(); throw 'cancelled'; }
        this.peer = peer; this.broker = b;
        this.isHost = true; this.hostIndex = this.me; this.locked = false; this.showing = false;
        this.everyone = new Set([this.me]);
        this.ids = new Map([[this.me, peer.id]]);
        this.keys = new Map([[this.me, this.key]]);
        this.on.roster([...this.everyone]);
        this.on.changed();
        return;
      } catch (e) {
        if (e === 'cancelled') throw e;
        // The name is held on this broker: the room is open there, or about to be.
        if (e === 'held') throw e;
        why = 'unreachable';
      }
    }
    throw why;
  }

  /**
   * Knocks at the room on each broker in turn, until its host answers. Resolves with the
   * answer; rejects with the most hopeful outcome: someone holding the name but silent,
   * then no room, then no broker at all.
   */
  private async knock(epoch: number, list: Broker[]): Promise<Answer> {
    let best: Outcome = 'unreachable';
    const rank: Record<Outcome, number> = { unreachable: 0, 'no-room': 1, held: 2, 'no-answer': 3 };
    for (const b of list) {
      if (epoch !== this.epoch) throw 'cancelled';
      let peer: Peer;
      try { peer = await this.start(epoch, b, null); } catch (e) { if (e === 'cancelled') throw e; continue; }
      try {
        return await this.ask(epoch, peer, b);
      } catch (e) {
        peer.destroy();
        if (e === 'cancelled') throw e;
        if (rank[e as Outcome] > rank[best]) best = e as Outcome;
      }
    }
    throw best;
  }

  /** Opens a link from `peer` to the room's host and waits for its first word. */
  private ask(epoch: number, peer: Peer, broker: Broker): Promise<Answer> {
    return new Promise((resolve, reject) => {
      const conn = peer.connect(PREFIX + this.code, { reliable: true });
      let done = false;
      const end = (f: () => void): void => { if (!done) { done = true; clearTimeout(limit); f(); } };
      // A room whose host vanished, or a network that blocks direct links, gives no error at all:
      // the knock just goes unanswered. So it is given a time limit.
      const limit = window.setTimeout(() => end(() => reject('no-answer')), KNOCK);
      peer.on('error', (e) => { if (e.type === 'peer-unavailable') end(() => reject('no-room')); });
      conn.on('data', (d) => end(() => (epoch === this.epoch ? resolve({ peer, conn, broker, first: d }) : reject('cancelled'))));
      conn.on('close', () => end(() => reject('no-answer')));
    });
  }

  /** The host answered a knock: this browser's line to the room is `answer.conn` from now on. */
  private enter(epoch: number, answer: Answer): void {
    if (epoch !== this.epoch) { answer.peer.destroy(); return; }
    const { peer, conn, broker } = answer;
    this.peer = peer; this.broker = broker;
    this.links.set(-1, conn);
    this.heard.set(-1, Date.now());
    conn.on('data', (d) => { if (epoch === this.epoch) { this.heard.set(-1, Date.now()); this.fromHost(d); } });
    conn.on('close', () => { if (epoch === this.epoch) this.hostLost(); });
    this.fromHost(answer.first);
  }

  /**
   * Checks every link and the line to the broker. Runs every few seconds, and at once when
   * the tab wakes or the network comes back.
   */
  private watch(): void {
    const now = Date.now();
    // Mend the line to the broker. Links between browsers do not need it; new arrivals and calls do.
    const peer = this.peer;
    if (peer && peer.disconnected && !peer.destroyed && navigator.onLine !== false) {
      try { peer.reconnect(); } catch { /* still connecting from the last try */ }
    }
    // A tab that slept measured the same silence as the browsers it talks to, so the judgement
    // is the same on both sides: past SILENCE, the host has let this guest go and it walks back in.
    for (const [i, at] of this.heard) {
      const conn = this.links.get(i);
      if (now - at < SILENCE && conn?.open !== false) continue;
      if (this.isHost) { this.dismiss(i); conn?.close(); }
      // At the door the host has nothing to say yet; silence there means nothing.
      else if (this.me >= 0 && !this.returning) this.hostLost();
    }
  }

  // Host side.

  private admit(conn: DataConnection): void {
    conn.on('open', () => {
      const taken = (): number[] => [...this.everyone];
      if (pickFree(taken(), this.castSize) < 0) { void conn.send({ t: 'full' } satisfies Message); setTimeout(() => conn.close(), 500); return; }
      // They wait at the door until they have chosen a guest nobody else plays.
      this.atDoor.add(conn);
      void conn.send({ t: 'hello', v: PROTOCOL, taken: taken() } satisfies Message);
      let mine = -1;
      conn.on('data', (d) => {
        // Looked up each time: a guest can change who they play at the mirror.
        const now = mine >= 0 ? this.guestOf(conn) : -1;
        if (now >= 0) { this.heard.set(now, Date.now()); this.fromGuest(now, d); return; }
        if (mine >= 0) return;
        if (!isMessage(d) || d.t !== 'pick') {
          // An older copy of the game asks without a returning secret.
          if ((d as { t?: unknown } | null)?.t === 'pick' && (d as { v?: unknown }).v !== PROTOCOL) void conn.send({ t: 'mismatch' } satisfies Message);
          return;
        }
        if (d.v !== PROTOCOL) { void conn.send({ t: 'mismatch' } satisfies Message); return; }
        if (d.i >= this.castSize) { void conn.send({ t: 'hello', v: PROTOCOL, taken: taken() } satisfies Message); return; }
        const back = this.everyone.has(d.i) && d.i !== this.me && this.keys.get(d.i) === d.k;
        if (this.everyone.has(d.i) && !back) { void conn.send({ t: 'hello', v: PROTOCOL, taken: taken() } satisfies Message); return; }
        mine = d.i;
        this.atDoor.delete(conn);
        if (back) this.readmit(mine, conn); else this.seat(mine, conn, d.k);
      });
      conn.on('close', () => { this.atDoor.delete(conn); const now = this.guestOf(conn); if (now >= 0) this.dismiss(now); });
    });
  }

  /** A newcomer becomes guest `i`. */
  private seat(i: number, conn: DataConnection, key: string): void {
    const others = [...this.everyone];
    this.links.set(i, conn);
    this.heard.set(i, Date.now());
    this.everyone.add(i);
    this.keys.set(i, key);
    this.welcome(i, conn, others);
    this.ids.set(i, conn.peer);
    this.relay({ t: 'join', i, id: conn.peer }, i);
    this.linkVoices();
    this.on.roster([...this.everyone]);
    // A latecomer gets the screen that is already playing.
    if (this.stream) this.call(conn.peer, this.stream);
  }

  /**
   * Guest `i` lost their link and is back on a new one, before this host noticed they had gone.
   * Nobody else sees them leave: the old link is dropped and the others learn the new address.
   */
  private readmit(i: number, conn: DataConnection): void {
    const old = this.links.get(i);
    this.links.set(i, conn);
    this.heard.set(i, Date.now());
    old?.close();
    // Their own share ended with their old link.
    if (this.sharer === i) this.shareEnded(i);
    this.welcome(i, conn, [...this.everyone].filter((g) => g !== i));
    this.ids.set(i, conn.peer);
    this.relay({ t: 'join', i, id: conn.peer }, i);
    this.linkVoices();
    if (this.stream) this.call(conn.peer, this.stream);
  }

  private welcome(i: number, conn: DataConnection, others: number[]): void {
    void conn.send({ t: 'welcome', you: i, taken: others, sharing: this.sharer, host: this.me, lock: this.locked, show: this.showing, channel: this.tuned, ids: [...this.ids].filter(([g]) => g !== i) } satisfies Message);
  }

  /** Which guest the browser on this link plays, or -1. */
  private guestOf(conn: DataConnection): number {
    for (const [i, c] of this.links) if (c === conn) return i;
    return -1;
  }

  /** Asks to play guest `to` from now on. The answer arrives as `swapped`. */
  change(to: number): void {
    if (!this.peer || this.me < 0) return;
    if (this.isHost) this.grant(this.me, to);
    else this.send({ t: 'swap', from: this.me, to });
  }

  /** Host: lets guest `from` become `to` if nobody plays `to`, and tells the whole room. */
  private grant(from: number, to: number): void {
    if (to >= this.castSize || to === from || this.everyone.has(to) || !this.everyone.has(from)) {
      if (from === this.me) this.on.swapped(from, from);
      else void this.links.get(from)?.send({ t: 'swap', from, to: from } satisfies Message);
      return;
    }
    const m = { t: 'swap', from, to } satisfies Message;
    for (const conn of [...this.links.values(), ...this.atDoor]) if (conn.open) void conn.send(m);
    this.rename(from, to);
  }

  /** Everything kept by guest number moves from `from` to `to`: the same person, the same links, a new face. */
  private rename(from: number, to: number): void {
    const move = <T>(map: Map<number, T>): void => {
      const v = map.get(from);
      if (v === undefined) return;
      map.delete(from); map.set(to, v);
    };
    move(this.links); move(this.heard); move(this.ids); move(this.voices); move(this.keys);
    if (this.everyone.delete(from)) this.everyone.add(to);
    if (this.sharer === from) this.sharer = to;
    if (this.hostIndex === from) this.hostIndex = to;
    const wasMe = this.me === from;
    if (wasMe) this.me = to;
    if (this.me >= 0) {
      this.on.swapped(from, to);
      this.on.roster([...this.everyone]);
      this.on.changed();
    } else if (!this.returning) this.on.door([...this.everyone], false);
  }

  private dismiss(i: number): void {
    this.heard.delete(i);
    if (!this.links.delete(i)) return;
    this.everyone.delete(i);
    this.ids.delete(i);
    this.keys.delete(i);
    this.linkVoices();
    this.relay({ t: 'leave', i }, i);
    this.on.roster([...this.everyone]);
    if (this.sharer === i) this.shareEnded(i);
  }

  private fromGuest(i: number, data: unknown): void {
    if (!isMessage(data)) return;
    // A guest speaks only for the guest they were given.
    if (data.t === 'state' && data.s.i === i) { this.on.state(data.s); this.relay(data, i); }
    else if (data.t === 'chat' && data.by === i) { this.on.chat(i, data.text); this.relay(data, i); }
    else if (data.t === 'swap' && data.from === i) this.grant(i, data.to);
    else if (data.t === 'channel') { this.tuned = data.i; this.on.channel(data.i); this.relay(data, i); }
    else if (data.t === 'share' && data.by === i) {
      if (data.on && this.locked) void this.links.get(i)?.send({ t: 'share', on: false, by: i } satisfies Message);
      else if (data.on) { this.sharer = i; this.relay(data, i); }
      else if (this.sharer === i) this.shareEnded(i);
    }
  }

  /** Ends guest `by`'s share for everyone, the sharer included. */
  private shareEnded(by: number): void {
    for (const conn of this.links.values()) if (conn.open) void conn.send({ t: 'share', on: false, by } satisfies Message);
    this.endCalls();
    this.stream = null; this.sharer = -1;
    this.on.screen(null);
  }

  private relay(m: Message, except: number): void {
    for (const [i, conn] of this.links) if (i !== except && conn.open) void conn.send(m);
    // People still choosing need to see guests come and go.
    if (m.t === 'join' || m.t === 'leave') for (const conn of this.atDoor) if (conn.open) void conn.send(m);
  }

  /**
   * Host: the broker gave this room's name to someone else while this browser was away
   * from it (asleep, or off the network long enough to be taken for gone). The room
   * carries on under them; this browser walks back in as a guest.
   */
  private nameLost(): void {
    if (!this.isHost) return;
    this.rehome([], 'The room moved while you were away · walking back in');
  }

  // Guest side.

  private fromHost(data: unknown): void {
    if (!isMessage(data)) return;
    if (data.t === 'mismatch' || (data.t === 'hello' && data.v !== PROTOCOL)) { this.fail(MISMATCH); return; }
    if (data.t === 'hello') {
      this.everyone = new Set(data.taken);
      if (this.returning && !this.asked) { this.pick(this.me); return; }
      if (this.returning) {
        // Someone else has our guest now: choose another, like anyone at the door.
        this.returning = false; this.plan = null; this.me = -1;
        this.on.note('');
      }
      this.on.door(data.taken, this.asked); this.asked = false;
    } else if (data.t === 'welcome') {
      this.me = data.you; this.hostIndex = data.host; this.locked = data.lock;
      this.asked = false; this.returning = false; this.plan = null;
      this.everyone = new Set([...data.taken, data.you]);
      this.ids = new Map(data.ids);
      this.on.note('');
      this.noteIn();
      this.on.assigned(data.you);
      this.on.show(data.show);
      this.tuned = data.channel;
      this.on.channel(data.channel);
      this.on.roster([...this.everyone]);
      this.on.changed();
      this.linkVoices();
    } else if (data.t === 'full') this.fail('The house is full');
    else if (data.t === 'state') { if (data.s.i !== this.me) this.on.state(data.s); }
    else if (data.t === 'chat') { if (data.by !== this.me) this.on.chat(data.by, data.text); }
    else if (data.t === 'join' || data.t === 'leave') {
      if (data.t === 'join') { this.everyone.add(data.i); this.ids.set(data.i, data.id); } else { this.everyone.delete(data.i); this.ids.delete(data.i); }
      this.linkVoices();
      if (this.me >= 0) this.on.roster([...this.everyone]);
      else if (!this.returning) this.on.door([...this.everyone], false);
    } else if (data.t === 'swap') {
      if (data.to === data.from) this.on.swapped(data.from, data.from); else this.rename(data.from, data.to);
    } else if (data.t === 'show') { this.on.show(data.on); }
    else if (data.t === 'channel') { this.tuned = data.i; this.on.channel(data.i); }
    else if (data.t === 'handover') {
      // Remembered, not acted on: the old host still holds the room's name for a moment.
      // When its link closes, this is who everyone turns to.
      this.heir = data.to;
    } else if (data.t === 'lock') { this.locked = data.on; this.on.changed(); }
    else if (data.t === 'share' && !data.on) {
      this.endCalls();
      this.stream = null; this.sharer = -1;
      if (data.by === this.me) this.on.unshare(); else this.on.screen(null);
    }
  }

  /**
   * The link to the host is gone: the host left, or this browser's own link dropped.
   * Either way, knock again; if the host is gone, whoever is next in line reopens the room.
   */
  private hostLost(): void {
    if (this.isHost) return;
    // Already on the way back in: that knock failed, the plan says what next.
    if (this.returning && this.plan) {
      const plan = this.plan, epoch = ++this.epoch;
      this.peer?.destroy(); this.peer = null;
      this.links.delete(-1); this.heard.delete(-1); this.asked = false;
      this.follow(epoch, plan.after('no-answer', Date.now()));
      return;
    }
    if (!this.peer) return;
    if (this.me < 0) { this.fail('The host left'); return; }
    if (this.heir >= 0 && this.everyone.has(this.heir)) this.rehome([this.heir, ...successors(this.everyone, this.heir)], 'Changing host');
    else this.rehome(successors(this.everyone, this.hostIndex), 'Lost the room · getting back in');
  }

  /** Host only: hands the room to guest `to`. Everyone, this browser included, walks back in under them. */
  giveHost(to: number): void {
    if (!this.isHost || !this.peer || to === this.me || !this.links.has(to)) return;
    this.send({ t: 'handover', to });
    const line = [to, ...successors(this.everyone, to)], epoch = this.epoch;
    // A moment for the word to go out before this browser lets go of the room's name.
    window.setTimeout(() => { if (epoch === this.epoch && this.isHost) this.rehome(line, 'Changing host'); }, 400);
  }

  /**
   * Everything this browser held in the room is let go, and it finds its way back in:
   * `line` is who may reopen the room, in order (see `Rejoin`).
   */
  private rehome(line: number[], note: string): void {
    const me = this.me, wasSharing = this.sharer === me;
    this.isHost = false;
    this.heir = -1;
    this.asked = false;
    this.atDoor.clear();
    const epoch = ++this.epoch;
    clearTimeout(this.timer);
    this.endCalls();
    this.endVoices();
    this.ids.clear(); this.keys.clear();
    this.peer?.destroy();
    this.peer = null;
    this.links.clear(); this.heard.clear();
    if (this.stream && !wasSharing) this.on.screen(null);
    this.stream = null; this.sharer = -1;
    if (wasSharing) this.on.unshare();
    this.everyone = new Set([me]);
    this.on.roster([me]);
    this.on.note(note);
    this.returning = true;
    this.plan = new Rejoin(line, me, Date.now());
    this.follow(epoch, this.plan.next(Date.now()));
  }

  /** Carries out one step of the way back in, and the next when it is known. */
  private follow(epoch: number, step: Step): void {
    const plan = this.plan;
    if (epoch !== this.epoch || !plan) return;
    if (step.act === 'stop') { this.fail('The room closed'); return; }
    if (step.act === 'wait') { this.timer = window.setTimeout(() => this.follow(epoch, plan.next(Date.now())), step.ms); return; }
    if (step.act === 'claim') {
      this.claim(epoch).then(
        () => { if (epoch === this.epoch) { this.returning = false; this.plan = null; this.on.note(''); } },
        (why: unknown) => { if (why !== 'cancelled') this.follow(epoch, plan.after(why as Outcome, Date.now())); },
      );
      return;
    }
    void brokers(this.broker).then((list) => this.knock(epoch, list)).then(
      (answer) => this.enter(epoch, answer),
      (why: unknown) => { if (why !== 'cancelled') this.follow(epoch, plan.after(why as Outcome, Date.now())); },
    );
  }

  // Both sides.

  private send(m: Message): void {
    for (const conn of this.links.values()) if (conn.open) void conn.send(m);
  }

  private call(id: string, stream: MediaStream): void {
    const call = this.peer?.call(id, stream);
    if (call) this.calls.push(call);
  }

  /** A shared screen is arriving. */
  private receive(call: MediaConnection): void {
    const meta = call.metadata as { kind?: unknown; from?: unknown } | undefined;
    if (meta?.kind === 'voice') { this.receiveVoice(call, meta.from, 0); return; }
    // Guests only ever take calls from the host; the host only from guests it admitted, and none while locked.
    const known = this.isHost ? !this.locked && [...this.links.values()].some((c) => c.peer === call.peer) : call.peer === PREFIX + this.code;
    if (!known) { call.close(); return; }
    this.calls.push(call);
    call.answer();
    call.on('stream', (stream) => {
      if (this.stream === stream) return;
      // Someone has taken over from us: our own share is finished, but this new link must stay.
      if (this.sharer === this.me) {
        for (const c of this.calls) if (c !== call) c.close();
        this.calls = [call];
        this.sharer = -1;
      }
      this.stream = stream;
      this.on.screen(stream);
      // The host passes a guest's screen on to everyone else.
      if (this.isHost) for (const conn of this.links.values()) if (conn.peer !== call.peer) this.call(conn.peer, stream);
    });
  }

  /** Another guest is opening a voice link. Only someone the host has named may, and only as the guest they play. */
  private receiveVoice(call: MediaConnection, from: unknown, waited: number): void {
    const i = typeof from === 'number' ? from : -1;
    if (this.ids.get(i) === call.peer && this.mouth && this.me >= 0) {
      this.voices.get(i)?.close();
      call.answer(this.mouth);
      this.hear(i, call);
    } else if (waited < 4000) {
      // Their call can arrive a moment before the host's word that they joined.
      window.setTimeout(() => this.receiveVoice(call, from, waited + 500), 500);
    } else call.close();
  }

  private endCalls(): void {
    for (const call of this.calls) call.close();
    this.calls = [];
  }
}
