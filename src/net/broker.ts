import type { PeerOptions } from 'peerjs';

/**
 * Brokers: the servers through which browsers find each other before they talk directly.
 * Ours comes first when this build names one (`VITE_PEER_SERVER`) and it answers;
 * PeerJS's free public server is the fallback. A room lives on one broker, so anyone
 * looking for a room looks on every broker that answers, the room's own first.
 */
export interface Broker {
  name: 'own' | 'public';
  /** What PeerJS needs to reach it. Empty for the public server, PeerJS's default. */
  options: PeerOptions;
  /** Where to ask whether it is up, or null when it is never asked. */
  probe: string | null;
}

export const PUBLIC: Broker = { name: 'public', options: {}, probe: null };

/** PeerJS's default key; our server keeps it (see `server/worker.js`). */
const KEY = 'peerjs';

/**
 * Reads a broker address such as `https://signal.example.com/` or `http://127.0.0.1:9000/`.
 * Anything that is not an http(s) address gives null, so a bad setting means the public server.
 */
export function parseServer(url: string | undefined): Broker | null {
  if (!url) return null;
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const secure = u.protocol === 'https:';
  const port = u.port ? Number(u.port) : secure ? 443 : 80;
  const path = u.pathname.endsWith('/') ? u.pathname : `${u.pathname}/`;
  return {
    name: 'own',
    options: { host: u.hostname, port, path, secure, key: KEY },
    probe: `${u.protocol}//${u.host}${path}${KEY}/id`,
  };
}

const OWN = parseServer(import.meta.env.VITE_PEER_SERVER as string | undefined);

/** How long a probe may take. A broker slower than this to say hello is no use for a live room. */
const PROBE_LIMIT = 4000;
/** How long a probe's answer is believed. */
const PROBE_KEEP = 20000;

let probed: { up: Promise<boolean>; at: number } | null = null;

/** Whether broker `b` answers. The public server is not asked: it is the last resort either way. */
export function reachable(b: Broker, now = Date.now()): Promise<boolean> {
  if (!b.probe) return Promise.resolve(true);
  if (probed && now - probed.at < PROBE_KEEP) return probed.up;
  const url = b.probe;
  const up = (async () => {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), PROBE_LIMIT);
    try { return (await fetch(url, { cache: 'no-store', signal: stop.signal })).ok; } catch { return false; } finally { clearTimeout(timer); }
  })();
  probed = { up, at: now };
  return up;
}

/** Orders brokers to try: `first` (the room's own broker) ahead, then ours, then the public one. */
export function order(own: Broker | null, first: Broker | null): Broker[] {
  const all = own ? [own, PUBLIC] : [PUBLIC];
  return first ? [first, ...all.filter((b) => b.name !== first.name)] : all;
}

/** The brokers to try right now, in order, leaving out ours if it does not answer. */
export async function brokers(first: Broker | null = null): Promise<Broker[]> {
  const list = order(OWN, first);
  const up = await Promise.all(list.map((b) => reachable(b)));
  return list.filter((_, k) => up[k]);
}

/** Asks our broker early, while the house loads, so the answer is ready when a room is opened. */
export function warm(): void {
  if (OWN) void reachable(OWN);
}
