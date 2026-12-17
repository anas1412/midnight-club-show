/**
 * A pretend PeerJS for tests: brokers that hand out names, and data links between
 * peers, all in memory and driven by Vitest's fake timers. It behaves like PeerJS 1.5.5
 * and the `peer` 1.0.2 server where the session depends on it (read from their source):
 *
 * - A name already held gives the newcomer an 'unavailable-id' error and destroys it.
 * - A link to a name nobody holds gives the caller a 'peer-unavailable' error after the
 *   broker's expire timeout (5 s).
 * - A name whose holder crashed stays held until the broker misses its heartbeats
 *   (`linger`); links to it never open.
 * - A peer whose line to the broker drops keeps its links and emits 'disconnected';
 *   `reconnect` takes the same name back unless someone else holds it now.
 * - A link closed on one side closes on the other, unless the network between them is cut.
 */

type Handler = (...args: unknown[]) => void;

class Emitter {
  private handlers = new Map<string, Handler[]>();
  on(event: string, f: Handler): this {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), f]);
    return this;
  }
  emit(event: string, ...args: unknown[]): void {
    for (const f of this.handlers.get(event) ?? []) f(...args);
  }
}

const HOP = 10, EXPIRE = 5000;

export class FakeConn extends Emitter {
  open = false;
  other: FakeConn | null = null;
  /** True while the network between the two ends carries nothing. */
  cut = false;
  constructor(public owner: FakePeer, public peer: string) { super(); }

  send(data: unknown): void {
    const other = this.other;
    if (!this.open || !other || this.cut || other.cut) return;
    const copy = structuredClone(data);
    setTimeout(() => { if (other.open && !this.cut && !other.cut) other.emit('data', copy); }, HOP);
  }

  close(): void {
    if (!this.open && !this.other) return;
    const other = this.other, cut = this.cut || (other?.cut ?? false);
    this.open = false; this.other = null;
    this.emit('close');
    if (other && !cut) setTimeout(() => other.close(), HOP);
  }
}

export class FakeNet {
  /** Names held on each broker. */
  names = new Map<string, Map<string, FakePeer>>([['own', new Map()], ['public', new Map()]]);
  /** Brokers that answer. */
  up = new Set(['own', 'public']);
  /** How long a crashed holder keeps its name. */
  linger = 75000;
  peers: FakePeer[] = [];
  private next = 0;

  freshId(): string { return `guest-${++this.next}`; }

  holder(broker: string, id: string): FakePeer | undefined { return this.names.get(broker)?.get(id); }

  /** The browser running `peer` crashed: its links fall silent, and its name stays taken for `linger`. */
  crash(peer: FakePeer): void {
    peer.crashed = true;
    for (const c of peer.conns) c.cut = true;
    const broker = peer.broker, id = peer.id;
    setTimeout(() => { if (this.holder(broker, id) === peer) this.names.get(broker)!.delete(id); }, this.linger);
  }

  /** The network under `browser` goes (`true`) or comes back: its links fall silent and its lines to the broker drop. */
  cut(browser: Browser, on: boolean): void {
    browser.offline = on;
    for (const peer of this.peers) {
      if (peer.browser !== browser) continue;
      for (const c of peer.conns) { c.cut = on; if (c.other) c.other.cut = on; }
      if (on) peer.dropLine();
    }
  }

  /** A PeerJS class for one browser: every peer it makes shares that browser's network. */
  peerClass(browser: Browser): typeof FakePeer {
    return class extends FakePeer { constructor(a?: string | { host?: string }, b?: { host?: string }) { super(a, b, browser); } };
  }
}

/** One browser: its peers share its network. */
export interface Browser { offline: boolean }

export class FakePeer extends Emitter {
  static net: FakeNet;
  id: string;
  broker: string;
  open = false;
  disconnected = false;
  destroyed = false;
  crashed = false;
  conns: FakeConn[] = [];

  get offline(): boolean { return this.browser.offline; }

  constructor(a?: string | { host?: string }, b?: { host?: string }, public browser: Browser = { offline: false }) {
    super();
    const net = FakePeer.net, opts = (typeof a === 'string' ? b : a) ?? {};
    this.id = typeof a === 'string' ? a : net.freshId();
    this.broker = opts.host ?? 'public';
    net.peers.push(this);
    setTimeout(() => this.register(false), HOP);
  }

  private register(again: boolean): void {
    if (this.destroyed) return;
    const net = FakePeer.net, names = net.names.get(this.broker)!;
    if (!net.up.has(this.broker) || this.offline) {
      this.emit('error', { type: 'network' });
      if (again) { this.disconnected = true; this.emit('disconnected', this.id); } else this.destroy();
      return;
    }
    const held = names.get(this.id);
    if (held && held !== this) {
      this.emit('error', { type: 'unavailable-id' });
      if (again) this.disconnected = true; else this.destroy();
      return;
    }
    names.set(this.id, this);
    this.open = true; this.disconnected = false;
    this.emit('open', this.id);
  }

  /** The line to the broker drops; links stay. The broker forgets the name at once, as `peer` does on a closed socket. */
  dropLine(): void {
    if (this.disconnected || this.destroyed) return;
    const names = FakePeer.net.names.get(this.broker)!;
    if (names.get(this.id) === this) names.delete(this.id);
    this.open = false; this.disconnected = true;
    this.emit('error', { type: 'network' });
    this.emit('disconnected', this.id);
  }

  reconnect(): void {
    if (!this.disconnected || this.destroyed) throw new Error('cannot reconnect');
    this.disconnected = false;
    setTimeout(() => this.register(true), HOP);
  }

  connect(dst: string): FakeConn {
    const conn = new FakeConn(this, dst);
    this.conns.push(conn);
    setTimeout(() => {
      if (this.destroyed || this.offline) return;
      const there = FakePeer.net.holder(this.broker, dst);
      if (!there) { setTimeout(() => { if (!this.destroyed) this.emit('error', { type: 'peer-unavailable' }); }, EXPIRE); return; }
      if (there.crashed || there.offline || there.destroyed) return;
      const back = new FakeConn(there, this.id);
      there.conns.push(back);
      conn.other = back; back.other = conn;
      there.emit('connection', back);
      setTimeout(() => {
        if (conn.other !== back) return;
        conn.open = true; back.open = true;
        back.emit('open'); conn.emit('open');
      }, HOP);
    }, HOP);
    return conn;
  }

  call(): undefined { return undefined; }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true; this.open = false; this.disconnected = true;
    const names = FakePeer.net.names.get(this.broker)!;
    if (names.get(this.id) === this) names.delete(this.id);
    for (const c of this.conns) c.close();
    this.emit('close');
  }
}
