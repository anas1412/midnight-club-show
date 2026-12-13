import type { DataConnection, MediaConnection, Peer } from 'peerjs';
import { loadPeer } from './peer-loader';
import { hasRelay, iceServers } from './relay';
import { isMessage, pickFree, PROTOCOL, roomCode, successors, type GuestState, type Message } from './protocol';

const MISMATCH = 'This room is running a different version of the game. Everyone should refresh the page, the host first.';

export const inviteLink = (code: string): string => `${location.origin}${location.pathname}?room=${code}`;

/** Names on the broker are shared by everyone who uses it, so ours carry a prefix. */
const PREFIX = 'midnight-movie-club-';
/** Milliseconds without a word before a link is taken for dead. */
const SILENCE = 10000;
/** How long the next in line may take to reopen a room whose host left, and how long the rest wait for them. */
const CLAIM = 20000, FOLLOW = 30000;
/** How long a knock at a room may go unanswered. */
const KNOCK = 12000;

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
 * Browsers find each other through a PeerJS broker; after that they talk directly.
 * If the host goes, the guest next in line reopens the room under the same code
 * and the others walk back in.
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
  /** True when the room is up on the notice board for anyone to join; false when it is by invitation only. */
  listed = false;
  /** Whether the show is running, as the host last said. */
  private showing = false;
  /** The television's channel, as last agreed. */
  private tuned = 0;
  private peer: Peer | null = null;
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
  /** Walking back in after the host changed: take the same guest without asking the player. */
  private returning = false;
  /** Goes up with every connection made, so a dropped one's late events are ignored. */
  private epoch = 0;
  private timer = 0;

  constructor(private castSize: number, private on: SessionEvents) {
    // Leaving the page says goodbye at once, so nobody is left standing in the room.
    addEventListener('pagehide', () => this.close());
    // A browser that crashed or lost its network says nothing. Everyone reports several
    // times a second, so a long silence means they are gone.
    setInterval(() => {
      const now = Date.now();
      for (const [i, at] of this.heard) {
        if (now - at < SILENCE) continue;
        if (this.isHost) { this.links.get(i)?.close(); this.dismiss(i); }
        // At the door the host has nothing to say yet; silence there means nothing.
        else if (this.me >= 0 && !this.returning) this.hostLost();
      }
    }, 2000);
  }

  get online(): boolean {
    return this.peer !== null;
  }

  /** Whether this browser may share its screen right now. */
  get mayShare(): boolean {
    return !this.online || this.isHost || !this.locked;
  }

  /** Opens a room with this browser as host playing guest `me`, `listed` on the notice board or not. Resolves with the room code. */
  host(me: number, listed: boolean): Promise<string> {
    this.me = me; this.code = roomCode(); this.listed = listed;
    return this.open(CLAIM).then(() => this.code);
  }

  /** Takes the room's name on the broker and starts admitting guests. Retries while the name is still held. */
  private open(patience: number): Promise<void> {
    const epoch = ++this.epoch, until = Date.now() + patience;
    return new Promise((resolve, reject) => {
      // The relay pass is fetched first, so the link can fall back on the relay if a direct one fails.
      const attempt = (): void => void Promise.all([iceServers(), loadPeer()]).then(([servers, Peer]) => {
        if (epoch !== this.epoch) return;
        const peer = this.peer = new Peer(PREFIX + this.code, { config: { iceServers: servers } });
        peer.on('open', () => {
          if (epoch !== this.epoch) return;
          this.isHost = true; this.hostIndex = this.me; this.locked = false; this.showing = false;
          this.everyone = new Set([this.me]);
          this.ids = new Map([[this.me, peer.id]]);
          this.on.roster([...this.everyone]);
          this.on.changed();
          resolve();
        });
        peer.on('error', (e) => {
          if (epoch !== this.epoch || peer.open) return;
          peer.destroy();
          // The last host's name can linger on the broker for a moment after they go.
          if (e.type === 'unavailable-id' && Date.now() < until) this.timer = window.setTimeout(attempt, 1500);
          else { this.peer = null; reject(e); }
        });
        peer.on('connection', (conn) => { if (epoch === this.epoch) this.admit(conn); });
        peer.on('call', (call) => this.receive(call));
      }, (e: unknown) => { if (epoch === this.epoch) reject(e); });
      attempt();
    });
  }

  /** Joins the room with this code. */
  join(code: string): void {
    this.isHost = false; this.code = code; this.returning = false;
    this.connect(0, (reason) => this.fail(reason));
  }

  /** Connects to the room's host. `patience` keeps trying for that long when nobody answers. */
  private connect(patience: number, failed: (reason: string) => void): void {
    const epoch = ++this.epoch, until = Date.now() + patience;
    const attempt = (): void => void Promise.all([iceServers(), loadPeer()]).then(([servers, Peer]) => {
      if (epoch !== this.epoch) return;
      const peer = this.peer = new Peer({ config: { iceServers: servers } });
      const again = (reason: string): void => {
        if (epoch !== this.epoch) return;
        peer.destroy();
        if (Date.now() < until) this.timer = window.setTimeout(attempt, 2000);
        else { this.peer = null; failed(reason); }
      };
      peer.on('open', () => {
        if (epoch !== this.epoch) return;
        const conn = peer.connect(PREFIX + this.code, { reliable: true });
        this.links.set(-1, conn);
        // A room whose host vanished, or a network that blocks direct links, gives no error at all:
        // the knock just goes unanswered. So it is given a time limit.
        let answered = false;
        window.setTimeout(() => { if (!answered) again(`Nobody answered at room ${this.code}. It may have closed, or ${hasRelay() ? 'a network is blocking the connection' : 'your network and the host\'s cannot reach each other directly'}.`); }, KNOCK);
        conn.on('open', () => { if (epoch === this.epoch) this.heard.set(-1, Date.now()); });
        conn.on('data', (d) => { if (epoch === this.epoch) { answered = true; this.heard.set(-1, Date.now()); this.fromHost(d); } });
        conn.on('close', () => { if (epoch === this.epoch) this.hostLost(); });
      });
      peer.on('call', (call) => this.receive(call));
      peer.on('error', (e) => again(e.type === 'peer-unavailable' ? `There is no room ${this.code}` : 'The connection was lost'));
    }, () => { if (epoch === this.epoch) failed('Could not load the connection. Check the network and try again.'); });
    attempt();
  }

  /** Guest side: asks the host for guest `i`. The answer is `assigned`, or `door` again if it was just taken. */
  pick(i: number): void {
    this.asked = true;
    this.send({ t: 'pick', v: PROTOCOL, i });
    // An answer always comes, yes or no. None at all means the two ends cannot understand each other.
    const epoch = this.epoch;
    window.setTimeout(() => { if (epoch === this.epoch && this.asked) this.fail(MISMATCH); }, 8000);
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

  close(): void {
    this.epoch++;
    clearTimeout(this.timer);
    this.endCalls();
    this.endVoices();
    this.ids.clear();
    this.peer?.destroy();
    this.peer = null;
    this.links.clear(); this.atDoor.clear(); this.heard.clear(); this.everyone.clear();
    if (this.stream && this.sharer !== this.me) this.on.screen(null);
    this.stream = null; this.sharer = -1;
    this.isHost = false; this.me = -1; this.hostIndex = -1; this.locked = false; this.listed = false;
    this.asked = false; this.returning = false;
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
    for (const [i, call] of this.voices) if (!this.ids.has(i)) { call.close(); this.voices.delete(i); this.on.voice(i, null); }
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
    if (!this.online || !this.mayShare) return;
    this.endCalls();
    this.stream = stream; this.sharer = this.me;
    this.send({ t: 'share', on: true, by: this.me });
    if (this.isHost) for (const conn of this.links.values()) this.call(conn.peer, stream);
    else this.call(PREFIX + this.code, stream);
  }

  stopShare(): void {
    if (!this.online || this.sharer !== this.me) return;
    this.send({ t: 'share', on: false, by: this.me });
    this.endCalls();
    this.stream = null; this.sharer = -1;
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
        if (!isMessage(d) || d.t !== 'pick') return;
        if (d.v !== PROTOCOL) { void conn.send({ t: 'mismatch' } satisfies Message); return; }
        if (d.i >= this.castSize || this.everyone.has(d.i)) { void conn.send({ t: 'hello', v: PROTOCOL, taken: taken() } satisfies Message); return; }
        mine = d.i;
        const others = taken();
        this.atDoor.delete(conn);
        this.links.set(mine, conn);
        this.heard.set(mine, Date.now());
        this.everyone.add(mine);
        void conn.send({ t: 'welcome', you: mine, taken: others, sharing: this.sharer, host: this.me, lock: this.locked, listed: this.listed, show: this.showing, channel: this.tuned, ids: [...this.ids] } satisfies Message);
        this.ids.set(mine, conn.peer);
        this.relay({ t: 'join', i: mine, id: conn.peer }, mine);
        this.linkVoices();
        this.on.roster(taken());
        // A latecomer gets the screen that is already playing.
        if (this.stream) this.call(conn.peer, this.stream);
      });
      conn.on('close', () => { this.atDoor.delete(conn); const now = this.guestOf(conn); if (now >= 0) this.dismiss(now); });
    });
  }

  /** Which guest the browser on this link plays, or -1. */
  private guestOf(conn: DataConnection): number {
    for (const [i, c] of this.links) if (c === conn) return i;
    return -1;
  }

  /** Asks to play guest `to` from now on. The answer arrives as `swapped`. */
  change(to: number): void {
    if (!this.online || this.me < 0) return;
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
    move(this.links); move(this.heard); move(this.ids); move(this.voices);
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

  // Guest side.

  private fromHost(data: unknown): void {
    if (!isMessage(data)) return;
    if (data.t === 'mismatch' || (data.t === 'hello' && data.v !== PROTOCOL)) { this.fail(MISMATCH); return; }
    if (data.t === 'hello') {
      this.everyone = new Set(data.taken);
      if (this.returning) {
        // Refused on the way back in: someone else has our guest, which should not happen.
        if (this.asked) { this.fail('Could not get back into the room'); return; }
        this.pick(this.me);
      } else { this.on.door(data.taken, this.asked); this.asked = false; }
    } else if (data.t === 'welcome') {
      this.me = data.you; this.hostIndex = data.host; this.locked = data.lock; this.listed = data.listed;
      this.asked = false; this.returning = false;
      this.everyone = new Set([...data.taken, data.you]);
      this.ids = new Map(data.ids);
      this.on.note('');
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

  /** The host is gone. Whoever is next in line reopens the room; everyone else walks back in. */
  private hostLost(): void {
    if (this.isHost || !this.peer) return;
    if (this.me < 0) { this.fail('The host left'); return; }
    if (this.heir >= 0 && this.everyone.has(this.heir)) this.rehome([this.heir, ...successors(this.everyone, this.heir)], 'Changing host');
    else this.rehome(successors(this.everyone, this.hostIndex), 'The host left · finding a new host');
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
   * The room moves to a new host. `line` is who reopens it, in order: the first
   * takes the room's name, everyone else walks back in as the guest they were.
   */
  private rehome(line: number[], note: string): void {
    if (!this.peer) return;
    const me = this.me, wasSharing = this.sharer === me;
    this.isHost = false;
    this.heir = -1;
    this.asked = false;
    this.atDoor.clear();
    this.epoch++;
    this.endCalls();
    this.endVoices();
    this.ids.clear();
    this.peer.destroy();
    this.links.clear(); this.heard.clear();
    if (this.stream && !wasSharing) this.on.screen(null);
    this.stream = null; this.sharer = -1;
    if (wasSharing) this.on.unshare();
    this.everyone = new Set([me]);
    this.on.roster([me]);
    this.on.note(note);
    this.returning = true;
    const next = (k: number): void => {
      if (k >= line.length) { this.fail('The room closed'); return; }
      if (line[k] === me) {
        this.open(CLAIM).then(
          () => { this.returning = false; this.on.note(''); },
          () => next(k + 1),
        );
      } else this.connect(FOLLOW, () => next(k + 1));
    };
    next(0);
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
