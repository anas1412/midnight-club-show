/** Finds a browser's public address so two players can try a direct link. Free, and enough on most home networks. */
const DIRECT: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];

/**
 * Checks the relay pass a server sent before it is used: a list of servers,
 * each with at least one stun:, turn: or turns: address. Anything else gives null.
 */
export function usable(data: unknown): RTCIceServer[] | null {
  const list = (data as { iceServers?: unknown } | null)?.iceServers;
  if (!Array.isArray(list) || list.length === 0 || list.length > 8) return null;
  const out: RTCIceServer[] = [];
  for (const item of list as Record<string, unknown>[]) {
    const urls = (Array.isArray(item?.urls) ? item.urls : [item?.urls]).filter((u): u is string => typeof u === 'string' && /^(stun|turns?):/.test(u));
    if (urls.length === 0) return null;
    const server: RTCIceServer = { urls };
    if (typeof item.username === 'string') server.username = item.username;
    if (typeof item.credential === 'string') server.credential = item.credential;
    out.push(server);
  }
  return out;
}

let held: { servers: RTCIceServer[]; until: number; relayed: boolean } | null = null;

/** Whether the last connection was set up with a relay to fall back on. */
export const hasRelay = (): boolean => held?.relayed ?? false;

/**
 * The servers a connection should use: the relay when this site has one set up,
 * and always a way to try a direct link. Never fails; without a relay, players
 * whose networks block direct links cannot reach each other.
 */
export async function iceServers(): Promise<RTCIceServer[]> {
  if (held && Date.now() < held.until) return held.servers;
  try {
    const stop = new AbortController(), timer = setTimeout(() => stop.abort(), 4000);
    const answer = await fetch('/api/turn', { method: 'POST', signal: stop.signal });
    clearTimeout(timer);
    if (answer.ok) {
      const data = await answer.json() as { ttl?: unknown };
      const servers = usable(data);
      if (servers) {
        const ttl = typeof data.ttl === 'number' ? data.ttl : 3600;
        // Asked for again well before it runs out.
        held = { servers, until: Date.now() + ttl * 500, relayed: true };
        return servers;
      }
    }
  } catch { /* no relay: carry on with direct links only */ }
  held = { servers: DIRECT, until: Date.now() + 60000, relayed: false };
  return DIRECT;
}
