// The game's own PeerJS broker, as a Cloudflare Worker with one Durable Object.
//
// Browsers register a name here and pass each other the few messages that set up a
// direct link; after that they talk browser to browser and this carries nothing. It
// speaks the protocol of PeerJS's own server (`peer` 1.0.2, whose source this follows)
// so the unchanged PeerJS client talks to it. The client falls back to PeerJS's public
// broker when this one does not answer (src/net/broker.ts).
//
// Differences from `peer` 1.0.2, all deliberate:
// - A link offered to a name nobody holds is answered "unavailable" at once rather than
//   after 5 s, and messages for absent names are not queued. Knocking at a room that is
//   not there comes back sooner; nothing in the game connects to a name before it exists.
// - A browser that comes back with its own token while its old socket still lingers is
//   sent OPEN again, so its PeerJS client counts as connected.
//
// Settings (wrangler.jsonc "vars"): ALLOWED_ORIGINS, comma-separated page origins allowed
// to use it; empty means any origin (local use only).

import { DurableObject } from 'cloudflare:workers';

/** PeerJS's default key; the client sends it (src/net/broker.ts). */
const KEY = 'peerjs';
/**
 * How long a name is kept without a heartbeat. A browser sends one every 5 s; a hidden
 * tab with no WebRTC link open can be slowed to one a minute, so 75 s. Also how long a
 * crashed host's room name stays taken before the next guest can reopen the room.
 */
const ALIVE = 75000;
/** How often silent names are looked for while anyone is connected. */
const SWEEP = 30000;
/** What the PeerJS client sends to stay alive. Answered without waking the object. */
const HEARTBEAT = '{"type":"HEARTBEAT"}';
const RELAYED = new Set(['OFFER', 'ANSWER', 'CANDIDATE', 'LEAVE', 'EXPIRE']);
const INFO = { name: 'PeerJS Server', description: 'Midnight Movie Club signalling.', website: 'https://peerjs.com/' };

const origins = (env) => (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
/** Whether a page from `origin` may use this broker. Requests without one (curl, health checks) may read, not register. */
const allows = (env, origin) => { const list = origins(env); return list.length === 0 || (origin !== null && list.includes(origin)); };

/** The game's names for rooms on the broker: this prefix and the room code (src/net/session.ts). */
const ROOM = 'midnight-movie-club-';
/** The room code a broker name stands for, or null for a guest's own random name. */
const roomOf = (name) => (typeof name === 'string' && name.startsWith(ROOM) ? name.slice(ROOM.length) : null);

/**
 * Who uses the game, for Workers Logs (wrangler.jsonc "observability"): one line when a
 * browser connects, one when a guest knocks at a room. Where from comes from Cloudflare's
 * own request data, to a city and network; the IP address and the PeerJS token are left out.
 */
function logConnect(url, request) {
  const id = url.searchParams.get('id');
  const room = roomOf(id), cf = request.cf ?? {};
  console.log(JSON.stringify({
    event: room ? 'host' : 'connect',
    room,
    peer: room ? null : id,
    country: cf.country ?? null,
    city: cf.city ?? null,
    region: cf.region ?? null,
    network: cf.asOrganization ?? null,
    asn: cf.asn ?? null,
    browser: request.headers.get('User-Agent'),
  }));
}

function cors(env, origin) {
  if (!origin || !allows(env, origin)) return {};
  return { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url), origin = request.headers.get('Origin');
    const head = { 'Cache-Control': 'no-store', ...cors(env, origin) };
    if (url.pathname === '/peerjs') {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426, headers: head });
      if (!allows(env, origin)) return new Response('Origin not allowed', { status: 403, headers: head });
      logConnect(url, request);
      // One broker for everyone: every name lives in the same object.
      return env.BROKER.get(env.BROKER.idFromName('broker')).fetch(request);
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...head, 'Access-Control-Allow-Methods': 'GET' } });
    if (request.method !== 'GET') return new Response('GET only', { status: 405, headers: head });
    if (origin && !allows(env, origin)) return new Response('Origin not allowed', { status: 403, headers: head });
    if (url.pathname === '/' ) return Response.json(INFO, { headers: head });
    if (url.pathname === '/health') return Response.json({ ok: true }, { headers: head });
    if (url.pathname === `/${KEY}/id`) return new Response(crypto.randomUUID(), { headers: { ...head, 'Content-Type': 'text/html' } });
    if (url.pathname === `/${KEY}/peers`) return new Response('Unauthorized', { status: 401, headers: head });
    return new Response('Not found', { status: 404, headers: head });
  },
};

/**
 * Every registered name, one WebSocket each, tagged with the name. What is known about a
 * socket lives in its attachment ({ id, token, seen }), because the object forgets its
 * memory whenever it hibernates.
 */
export class Broker extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    // Heartbeats are answered by the runtime itself: the object stays asleep and is not billed.
    // The PeerJS client ignores the echo.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(HEARTBEAT, HEARTBEAT));
  }

  async fetch(request) {
    const q = new URL(request.url).searchParams;
    const id = q.get('id'), token = q.get('token'), key = q.get('key');
    const [client, server] = Object.values(new WebSocketPair());
    const refuse = (message) => {
      server.accept();
      server.send(JSON.stringify(message));
      server.close(1000, 'refused');
      return new Response(null, { status: 101, webSocket: client });
    };
    if (!id || !token || !key) return refuse({ type: 'ERROR', payload: { msg: 'No id, token, or key supplied to websocket server' } });
    if (key !== KEY) return refuse({ type: 'ERROR', payload: { msg: 'Invalid key provided' } });
    if (id.length > 128 || token.length > 128) return refuse({ type: 'ERROR', payload: { msg: 'Invalid id or token' } });

    const held = this.holder(id);
    if (held) {
      // Someone else's name: refused. Our own, from a socket that has not closed yet: the new one takes over.
      if (held.deserializeAttachment()?.token !== token) return refuse({ type: 'ID-TAKEN', payload: { msg: 'ID is taken' } });
      try { held.close(1000, 'replaced'); } catch { /* already closing */ }
    }
    this.ctx.acceptWebSocket(server, [id]);
    server.serializeAttachment({ id, token, seen: Date.now() });
    server.send(JSON.stringify({ type: 'OPEN' }));
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + SWEEP);
    return new Response(null, { status: 101, webSocket: client });
  }

  /** The open socket holding name `id`, if any. */
  holder(id) {
    return this.ctx.getWebSockets(id).find((ws) => ws.readyState === WebSocket.OPEN) ?? null;
  }

  async webSocketMessage(ws, data) {
    const me = ws.deserializeAttachment();
    if (!me || typeof data !== 'string' || data.length > 65536) return;
    let message;
    try { message = JSON.parse(data); } catch { return; }
    if (message?.type === 'HEARTBEAT') { ws.serializeAttachment({ ...me, seen: Date.now() }); return; }
    if (!RELAYED.has(message?.type)) return;
    const dst = typeof message.dst === 'string' ? message.dst : null;
    // A LEAVE addressed to nobody is a goodbye to the broker.
    if (!dst) { if (message.type === 'LEAVE') ws.close(1000, 'left'); return; }
    // A guest's first offer to a room is its knock (a data link, then voice: both are logged).
    if (message.type === 'OFFER' && roomOf(dst)) {
      console.log(JSON.stringify({ event: 'knock', room: roomOf(dst), peer: me.id, link: message.payload?.type ?? null }));
    }
    const out = { type: message.type, src: me.id, dst, payload: message.payload };
    const there = this.holder(dst);
    if (there) {
      try { there.send(JSON.stringify(out)); return; } catch {
        // A socket that died without closing. Tell the sender to stop trying.
        try { there.close(1011, 'dead'); } catch { /* gone */ }
        ws.send(JSON.stringify({ type: 'LEAVE', src: dst, dst: me.id }));
        return;
      }
    }
    // Nobody by that name: an offer is answered "unavailable", the rest are dropped.
    if (message.type === 'OFFER') ws.send(JSON.stringify({ type: 'EXPIRE', src: dst, dst: me.id }));
  }

  async webSocketClose(ws, code, reason) {
    // Closing our side completes the handshake on compatibility dates before 2026-04-07; harmless after.
    try { ws.close(code === 1005 ? 1000 : code, reason); } catch { /* already closed */ }
  }

  async webSocketError(ws) {
    try { ws.close(1011, 'error'); } catch { /* already closed */ }
  }

  /** Closes names silent for longer than ALIVE, and comes back while anyone is connected. */
  async alarm() {
    const now = Date.now(), sockets = this.ctx.getWebSockets();
    for (const ws of sockets) {
      const me = ws.deserializeAttachment();
      const echoed = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0;
      const seen = Math.max(me?.seen ?? 0, echoed);
      if (now - seen > ALIVE) { try { ws.close(1001, 'silent'); } catch { /* gone */ } }
    }
    if (this.ctx.getWebSockets().length > 0) await this.ctx.storage.setAlarm(now + SWEEP);
  }
}
