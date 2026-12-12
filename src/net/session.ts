import { Peer, type DataConnection, type MediaConnection } from 'peerjs';
import { isMessage, pickFree, roomCode, type GuestState, type Message } from './protocol';

export const inviteLink = (code: string): string => `${location.origin}${location.pathname}?room=${code}`;

/** Names on the broker are shared by everyone who uses it, so ours carry a prefix. */
const PREFIX = 'midnight-club-show-';

export interface SessionEvents {
  /** Guest side: connected and at the door; `taken` are the guests already played. Sent again if a pick was refused. */
  door(taken: number[], refused: boolean): void;
  /** This browser now plays guest `i`. */
  assigned(i: number): void;
  /** The room is gone or could not be reached. */
  closed(reason: string): void;
  joined(i: number): void;
  left(i: number): void;
  state(s: GuestState): void;
  /** Someone else's shared screen arrived, or stopped (`null`). */
  screen(stream: MediaStream | null): void;
  status(text: string): void;
}

/**
 * One room shared between browsers. The host's browser is the hub: every guest
 * connects to it and it passes messages and the shared screen on to the rest.
 * Browsers find each other through a PeerJS broker; after that they talk directly.
 */
export class Session {
  code = '';
  isHost = false;
  /** The guest this browser plays. */
  me = -1;
  private peer: Peer | null = null;
  /** Host: every guest's connection, by the guest they play. Guest: the host under key -1. */
  private links = new Map<number, DataConnection>();
  /** Host: people connected but still choosing a guest. */
  private door = new Set<DataConnection>();
  private asked = false;
  private calls: MediaConnection[] = [];
  /** The screen being shown in this room right now, ours or someone else's. */
  private stream: MediaStream | null = null;
  private sharer = -1;

  constructor(private castSize: number, private on: SessionEvents) {}

  get online(): boolean {
    return this.peer !== null;
  }

  get guests(): number {
    return this.isHost ? this.links.size + 1 : 0;
  }

  /** Opens a room with this browser as host playing guest `me`. Resolves with the room code. */
  host(me: number): Promise<string> {
    this.isHost = true; this.me = me; this.code = roomCode();
    this.on.status('Opening the room');
    return new Promise((resolve, reject) => {
      const peer = this.peer = new Peer(PREFIX + this.code);
      peer.on('open', () => { this.on.status(`Room ${this.code}`); resolve(this.code); });
      peer.on('error', (e) => { if (!peer.open) { this.close(); this.on.status(''); reject(e); } });
      peer.on('connection', (conn) => this.admit(conn));
      peer.on('call', (call) => this.receive(call));
    });
  }

  /** Joins the room with this code. */
  join(code: string): void {
    this.isHost = false; this.code = code;
    this.on.status(`Joining room ${code}`);
    const peer = this.peer = new Peer();
    peer.on('open', () => {
      const conn = peer.connect(PREFIX + code, { reliable: true });
      this.links.set(-1, conn);
      conn.on('data', (d) => this.fromHost(d));
      conn.on('close', () => this.fail('The host closed the room'));
    });
    peer.on('call', (call) => this.receive(call));
    peer.on('error', (e) => this.fail(e.type === 'peer-unavailable' ? `There is no room ${code}` : 'The connection was lost'));
  }

  /** Guest side: asks the host for guest `i`. The answer is `assigned`, or `door` again if it was just taken. */
  pick(i: number): void {
    this.asked = true;
    this.send({ t: 'pick', i });
  }

  private fail(reason: string): void {
    if (!this.peer) return;
    this.close();
    this.on.status('');
    this.on.closed(reason);
  }

  close(): void {
    this.endCalls();
    this.door.clear(); this.me = this.isHost ? this.me : -1; this.asked = false;
    this.peer?.destroy();
    this.peer = null;
    this.links.clear();
    if (this.stream && this.sharer !== this.me) this.on.screen(null);
    this.stream = null; this.sharer = -1;
  }

  /** Tells the room where this browser's guest is. */
  sendState(s: GuestState): void {
    this.send({ t: 'state', s });
  }

  /** Shows this browser's captured screen to the whole room. */
  startShare(stream: MediaStream): void {
    if (!this.online) return;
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
      const taken = (): number[] => [this.me, ...this.links.keys()];
      if (pickFree(taken(), this.castSize) < 0) { void conn.send({ t: 'full' } satisfies Message); setTimeout(() => conn.close(), 500); return; }
      // They wait at the door until they have chosen a guest nobody else plays.
      this.door.add(conn);
      void conn.send({ t: 'hello', taken: taken() } satisfies Message);
      let mine = -1;
      conn.on('data', (d) => {
        if (mine >= 0) { this.fromGuest(mine, d); return; }
        if (!isMessage(d) || d.t !== 'pick') return;
        if (d.i >= this.castSize || taken().includes(d.i)) { void conn.send({ t: 'hello', taken: taken() } satisfies Message); return; }
        mine = d.i;
        const others = taken();
        this.door.delete(conn);
        this.links.set(mine, conn);
        void conn.send({ t: 'welcome', you: mine, taken: others, sharing: this.sharer } satisfies Message);
        this.relay({ t: 'join', i: mine }, mine);
        this.on.joined(mine);
        this.on.status(`Room ${this.code} · ${this.guests} here`);
        // A latecomer gets the screen that is already playing.
        if (this.stream) this.call(conn.peer, this.stream);
      });
      conn.on('close', () => { this.door.delete(conn); if (mine >= 0) this.dismiss(mine); });
    });
  }

  private dismiss(i: number): void {
    if (!this.links.delete(i)) return;
    this.relay({ t: 'leave', i }, i);
    this.on.left(i);
    this.on.status(`Room ${this.code} · ${this.guests} here`);
    if (this.sharer === i) this.shareEnded(i);
  }

  private fromGuest(i: number, data: unknown): void {
    if (!isMessage(data)) return;
    // A guest speaks only for the guest they were given.
    if (data.t === 'state' && data.s.i === i) { this.on.state(data.s); this.relay(data, i); }
    else if (data.t === 'share' && data.by === i) {
      if (data.on) { this.sharer = i; this.relay(data, i); }
      else if (this.sharer === i) this.shareEnded(i);
    }
  }

  private shareEnded(by: number): void {
    this.relay({ t: 'share', on: false, by }, by);
    this.endCalls();
    this.stream = null; this.sharer = -1;
    this.on.screen(null);
  }

  private relay(m: Message, except: number): void {
    for (const [i, conn] of this.links) if (i !== except && conn.open) void conn.send(m);
    // People still choosing need to see guests come and go.
    if (m.t === 'join' || m.t === 'leave') for (const conn of this.door) if (conn.open) void conn.send(m);
  }

  // Guest side.

  private fromHost(data: unknown): void {
    if (!isMessage(data)) return;
    if (data.t === 'hello') { this.on.door(data.taken, this.asked); this.asked = false; }
    else if (data.t === 'welcome') {
      this.me = data.you;
      this.on.assigned(data.you);
      for (const i of data.taken) this.on.joined(i);
      this.on.status(`Room ${this.code}`);
    } else if (data.t === 'full') this.fail('The house is full');
    else if (data.t === 'state') { if (data.s.i !== this.me) this.on.state(data.s); }
    else if (data.t === 'join') this.on.joined(data.i);
    else if (data.t === 'leave') this.on.left(data.i);
    else if (data.t === 'share' && !data.on && data.by !== this.me) {
      this.endCalls();
      this.stream = null; this.sharer = -1;
      this.on.screen(null);
    }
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
    // Guests only ever take calls from the host; the host only from guests it admitted.
    const known = this.isHost ? [...this.links.values()].some((c) => c.peer === call.peer) : call.peer === PREFIX + this.code;
    if (!known) { call.close(); return; }
    this.calls.push(call);
    call.answer();
    call.on('stream', (stream) => {
      if (this.stream === stream) return;
      this.stream = stream;
      this.on.screen(stream);
      // The host passes a guest's screen on to everyone else.
      if (this.isHost) for (const conn of this.links.values()) if (conn.peer !== call.peer) this.call(conn.peer, stream);
    });
  }

  private endCalls(): void {
    for (const call of this.calls) call.close();
    this.calls = [];
  }
}
