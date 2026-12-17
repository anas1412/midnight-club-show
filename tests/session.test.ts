import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeNet, FakePeer, type Browser, type FakeConn } from './fake-net';
import type { Session as SessionType, SessionEvents } from '../src/net/session';
import { pickFree } from '../src/net/protocol';

// The session finds the relay and the brokers through these modules; the tests give it pretend ones.
// PeerJS itself is handed to each session, one pretend copy per browser.
vi.mock('../src/net/relay', () => ({ iceServers: () => Promise.resolve([]), hasRelay: () => false }));
vi.mock('../src/net/broker', async () => {
  const { FakePeer } = await import('./fake-net');
  const OWN = { name: 'own', options: { host: 'own' }, probe: null }, PUBLIC = { name: 'public', options: {}, probe: null };
  return {
    brokers: (first: { name: string } | null) => {
      const all = first?.name === 'public' ? [PUBLIC, OWN] : [OWN, PUBLIC];
      return Promise.resolve(all.filter((b) => FakePeer.net.up.has(b.name)));
    },
  };
});

const { Session } = await import('../src/net/session');

const CAST = 9;

interface Player {
  name: string;
  s: SessionType;
  log: string[];
  closed: string;
  roster: number[];
  /** When this browser last heard each other guest's position, and the last position. */
  seen: Map<number, { at: number; x: number }>;
  /** Pauses this browser's own timers, as a sleeping tab does. */
  asleep: boolean;
  browser: Browser;
  x: number;
  peer(): FakePeer;
  link(): FakeConn;
}

let net: FakeNet;
let players: Player[];

function player(name: string, want: number): Player {
  const p = { name, log: [], closed: '', roster: [], seen: new Map(), asleep: false, browser: { offline: false }, x: want } as unknown as Player;
  const Peer = net.peerClass(p.browser);
  const ev: SessionEvents = {
    door: (taken, refused) => { p.log.push(`door ${taken.join(',')}${refused ? ' refused' : ''}`); p.s.pick(taken.includes(want) ? pickFree(taken, CAST) : want); },
    assigned: (i) => p.log.push(`assigned ${i}`),
    roster: (g) => { p.roster = [...g].sort((a, b) => a - b); p.log.push(`roster ${p.roster.join(',')}`); },
    state: (st) => p.seen.set(st.i, { at: Date.now(), x: st.x }),
    screen: () => {}, voice: () => {}, show: () => {}, channel: () => {}, swapped: () => {}, chat: () => {}, unshare: () => {},
    changed: () => {},
    note: (t) => { if (t) p.log.push(`note ${t}`); },
    closed: (why) => { p.closed = why; p.log.push(`closed ${why}`); },
  };
  // This browser's timers, paused while it sleeps.
  const real = globalThis.setInterval;
  globalThis.setInterval = ((f: () => void, ms: number) => real(() => { if (!p.asleep) f(); }, ms)) as typeof setInterval;
  try { p.s = new Session(CAST, ev, () => Promise.resolve(Peer as never)); } finally { globalThis.setInterval = real; }
  // Everyone reports where they stand fifteen times a second, as the game does.
  real(() => { if (!p.asleep && p.s.me >= 0) p.s.sendState({ i: p.s.me, x: p.x, z: 0, yaw: 0, seat: -1, speed: 0, gy: 0, gp: 0, y: 0 }); }, 66);
  const inner = p.s as unknown as { peer: FakePeer; links: Map<number, FakeConn> };
  p.peer = () => inner.peer;
  p.link = () => inner.links.get(-1)!;
  players.push(p);
  return p;
}

const run = async (ms: number): Promise<void> => { await vi.advanceTimersByTimeAsync(ms); };

/** Opens a room hosted by A (guest 0) with B (guest 1) and C (guest 2) in it. */
async function room(): Promise<[Player, Player, Player]> {
  const a = player('A', 0), b = player('B', 1), c = player('C', 2);
  const code = await new Promise<string>((resolve, reject) => { a.s.host(0).then(resolve, reject); void run(100); });
  b.s.join(code);
  c.s.join(code);
  await run(2000);
  return [a, b, c];
}

/** Everyone but `gone` agrees who is in the room and who hosts. */
function settled(list: Player[], host: number, roster: number[]): void {
  for (const p of list) {
    expect(p.closed, `${p.name} closed`).toBe('');
    expect(p.roster, `${p.name} roster`).toEqual(roster);
    expect(p.s.hostIndex, `${p.name} host`).toBe(host);
  }
}

/** Each of `list` heard each other one's position within the last second. */
function hearing(list: Player[]): void {
  const now = Date.now();
  for (const p of list) for (const q of list) if (p !== q) expect(now - (p.seen.get(q.s.me)?.at ?? 0), `${p.name} hears ${q.name}`).toBeLessThan(1000);
}

beforeEach(() => {
  vi.useFakeTimers();
  net = FakePeer.net = new FakeNet();
  players = [];
  Object.assign(globalThis, { window: globalThis, addEventListener: () => {}, document: { addEventListener: () => {}, visibilityState: 'visible' } });
});

afterEach(() => {
  for (const p of players) p.s.close();
  vi.useRealTimers();
});

describe('a room', () => {
  it('opens on our broker and lets two guests in, each as the guest they asked for', async () => {
    const [a, b, c] = await room();
    expect([a.s.me, b.s.me, c.s.me]).toEqual([0, 1, 2]);
    expect(a.s.isHost).toBe(true);
    expect(a.s.brokerName).toBe('own');
    expect(net.holder('own', `midnight-movie-club-${a.s.code}`)).toBe(a.peer());
    settled([a, b, c], 0, [0, 1, 2]);
    hearing([a, b, c]);
  });

  it('opens on the public broker when ours does not answer, and guests find it there', async () => {
    net.up.delete('own');
    const [a, b, c] = await room();
    expect(a.s.brokerName).toBe('public');
    expect(b.s.brokerName).toBe('public');
    settled([a, b, c], 0, [0, 1, 2]);
  });

  it('is found on the public broker by a guest whose own broker does answer', async () => {
    // The host could not reach ours when it opened the room; the guest can. The guest looks on both.
    net.up.delete('own');
    const a = player('A', 0);
    const code = await new Promise<string>((resolve) => { void a.s.host(0).then(resolve); void run(100); });
    net.up.add('own');
    const b = player('B', 1);
    b.s.join(code);
    await run(8000);
    expect(b.s.me).toBe(1);
    expect(b.s.brokerName).toBe('public');
  });
});

describe('a guest whose link drops', () => {
  it('walks back in as the same guest, unseen by the others, when only its own side saw the link fail', async () => {
    const [a, b, c] = await room();
    const before = c.log.length;
    // B's side of the link fails; the host's side has not noticed yet, and hears nothing more on it.
    const l = b.link();
    l.cut = true; l.other!.cut = true;
    l.close();
    await run(3000);
    expect(b.s.me).toBe(1);
    expect(b.log).toContain('note Lost the room · getting back in');
    settled([a, b, c], 0, [0, 1, 2]);
    // C never saw B leave: the host took B's new link in place of the old one.
    // (It hears B's new address, so it may hear the same roster again, but never one without B.)
    expect(c.log.slice(before).filter((l) => l.startsWith('roster') && l !== 'roster 0,1,2')).toEqual([]);
    hearing([a, b, c]);
  });

  it('walks back in as the same guest when both sides saw the link close', async () => {
    const [a, b, c] = await room();
    b.link().close();
    await run(3000);
    expect(b.s.me).toBe(1);
    settled([a, b, c], 0, [0, 1, 2]);
    hearing([a, b, c]);
  });

  it('walks back in as the same guest after its network was gone for 20 s', async () => {
    const [a, b, c] = await room();
    net.cut(b.browser, true);
    await run(20000);
    // Meanwhile the host noticed the silence and let B go.
    expect(a.roster).toEqual([0, 2]);
    net.cut(b.browser, false);
    // Back on the network: B is still knocking (its way back in lasts two minutes) and gets in.
    await run(10000);
    expect(b.s.me).toBe(1);
    settled([a, b, c], 0, [0, 1, 2]);
    hearing([a, b, c]);
  });

  it('stays in the room when only its line to the broker drops, and mends that line', async () => {
    const [a, b, c] = await room();
    const peer = b.peer();
    peer.dropLine();
    await run(5000);
    expect(b.peer()).toBe(peer);
    expect(peer.disconnected).toBe(false);
    expect(b.log.filter((l) => l.startsWith('note'))).toEqual([]);
    settled([a, b, c], 0, [0, 1, 2]);
    hearing([a, b, c]);
  });

  it('is not thrown out by a broker error about someone else', async () => {
    // PeerJS reports a voice call to a guest who just left as an error on the whole peer.
    const [a, b, c] = await room();
    b.peer().emit('error', { type: 'peer-unavailable' });
    b.peer().emit('error', { type: 'network' });
    await run(1000);
    settled([a, b, c], 0, [0, 1, 2]);
    hearing([a, b, c]);
  });
});

describe('a host who goes', () => {
  it('leaves the room to the next guest in line when it closes the page', async () => {
    const [a, b, c] = await room();
    a.s.close();
    await run(5000);
    expect(b.s.isHost).toBe(true);
    expect([b.s.me, c.s.me]).toEqual([1, 2]);
    expect(b.s.code).toBe(a.s.code || b.s.code);
    settled([b, c], 1, [1, 2]);
    hearing([b, c]);
  });

  it('leaves the room to the next guest in line when its browser crashes, once the broker lets go of its name', async () => {
    const [a, b, c] = await room();
    const code = b.s.code;
    net.crash(a.peer());
    let took = -1;
    const start = Date.now();
    for (let t = 0; t < 120000 && took < 0; t += 1000) { await run(1000); if (b.s.isHost) took = Date.now() - start; }
    expect(took).toBeGreaterThan(net.linger);
    // The broker holds a crashed host's name for 75 s; the room is back within 15 s of that.
    expect(took).toBeLessThan(net.linger + 15000);
    await run(15000);
    expect(b.s.code).toBe(code);
    settled([b, c], 1, [1, 2]);
    hearing([b, c]);
  });

  it('hands the room to the guest it names, and walks back in as itself', async () => {
    const [a, b, c] = await room();
    a.s.giveHost(2);
    await run(6000);
    expect(c.s.isHost).toBe(true);
    expect([a.s.me, b.s.me, c.s.me]).toEqual([0, 1, 2]);
    settled([a, b, c], 2, [0, 1, 2]);
    hearing([a, b, c]);
  });

  it('walks back in as a guest when it was away so long that the room moved on without it', async () => {
    const [a, b, c] = await room();
    net.cut(a.browser, true);
    await run(20000);
    // B, first in line, reopened the room; A's name went with its line to the broker.
    expect(b.s.isHost).toBe(true);
    net.cut(a.browser, false);
    await run(15000);
    expect(a.s.isHost).toBe(false);
    expect(a.s.me).toBe(0);
    settled([a, b, c], 1, [0, 1, 2]);
    hearing([a, b, c]);
  });
});

describe('a tab that slept', () => {
  it('walks back in as the same guest when it wakes, after the host let it go', async () => {
    const [a, b, c] = await room();
    b.asleep = true;
    net.cut(b.browser, true);
    await run(60000);
    expect(a.roster).toEqual([0, 2]);
    b.asleep = false;
    net.cut(b.browser, false);
    await run(15000);
    expect(b.s.me).toBe(1);
    settled([a, b, c], 0, [0, 1, 2]);
    hearing([a, b, c]);
  });

  it('carries on without a fuss after a short sleep the others did not notice', async () => {
    const [a, b, c] = await room();
    b.asleep = true;
    await run(7000);
    b.asleep = false;
    await run(5000);
    // Seven seconds is under the ten of silence that ends a link, on both sides.
    expect(b.log.filter((l) => l.startsWith('note'))).toEqual([]);
    settled([a, b, c], 0, [0, 1, 2]);
    hearing([a, b, c]);
  });

  it('as host, keeps its room when it wakes and nobody took it over', async () => {
    const [a, b, c] = await room();
    a.asleep = true;
    await run(7000);
    a.asleep = false;
    await run(5000);
    expect(a.s.isHost).toBe(true);
    settled([a, b, c], 0, [0, 1, 2]);
    hearing([a, b, c]);
  });
});
