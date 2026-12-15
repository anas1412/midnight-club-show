import { Session } from '../src/net/session';
import { pickFree, type GuestState } from '../src/net/protocol';

/**
 * Drives the real Session in a page with no house: see net-harness.html.
 * `?want=i` is the guest this tab asks for. Everything is on `window.net`.
 */
const CAST = 9;
const want = Number(new URLSearchParams(location.search).get('want') ?? 0);
const out = document.getElementById('out')!;
const log: string[] = [];
const note = (line: string): void => {
  log.push(`${new Date().toISOString().slice(11, 23)} ${line}`);
  out.textContent = log.slice(-60).join('\n');
};

/** The last position heard from each other guest, and when. */
const heard = new Map<number, { x: number; at: number }>();
let roster: number[] = [];

const session = new Session(CAST, {
  door: (taken, refused) => { note(`door taken=${taken} refused=${refused}`); session.pick(taken.includes(want) ? pickFree(taken, CAST) : want); },
  assigned: (i) => note(`assigned ${i}`),
  roster: (g) => { roster = [...g].sort((a, b) => a - b); note(`roster ${roster}`); },
  state: (s) => heard.set(s.i, { x: s.x, at: Date.now() }),
  screen: () => {}, voice: () => {}, show: () => {}, channel: () => {}, chat: (by, text) => note(`chat ${by}: ${text}`),
  swapped: (from, to) => note(`swapped ${from}->${to}`),
  unshare: () => {},
  changed: () => note(`changed host=${session.hostIndex} isHost=${session.isHost} broker=${session.brokerName}`),
  note: (t) => { if (t) note(`note ${t}`); },
  closed: (why) => note(`closed ${why}`),
});

// Each guest walks slowly along x, starting at its own number: a position others can check is live.
const start = Date.now();
setInterval(() => {
  if (session.me < 0) return;
  const s: GuestState = { i: session.me, x: session.me + ((Date.now() - start) / 1000) * 0.01, z: 0, yaw: 0, seat: -1, speed: 0, gy: 0, gp: 0, y: 0 };
  session.sendState(s);
}, 66);

const inner = session as unknown as { peer: { disconnected: boolean; id: string } | null; links: Map<number, { peerConnection?: RTCPeerConnection }> };

Object.assign(window, {
  net: {
    session, log, note,
    host: (): Promise<string> => session.host(want).then((code) => { note(`hosting ${code} on ${session.brokerName}`); return code; }),
    join: (code: string): void => { note(`joining ${code}`); session.join(code); },
    /** Who this tab is, who it sees, and how fresh each other guest's position is. */
    status: () => ({
      me: session.me, isHost: session.isHost, host: session.hostIndex, code: session.code, broker: session.brokerName, roster,
      line: inner.peer ? (inner.peer.disconnected ? 'lost' : 'up') : 'none', peerId: inner.peer?.id ?? null,
      heard: Object.fromEntries([...heard].map(([i, h]) => [i, { x: Number(h.x.toFixed(3)), ageMs: Date.now() - h.at }])),
    }),
    /** Kills this tab's link to the host at the WebRTC level, as a network failure would. */
    dropHostLink: (): boolean => { const pc = inner.links.get(-1)?.peerConnection; pc?.close(); return !!pc; },
  },
});
note(`ready, wants guest ${want}`);
