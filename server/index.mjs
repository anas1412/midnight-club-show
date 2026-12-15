// The game's own PeerJS broker: browsers register a name here and pass each other the
// few messages that set up a direct link. After that they talk browser to browser and
// this server carries nothing. The client falls back to PeerJS's public broker when
// this one does not answer (src/net/broker.ts).
//
// Settings, all from the environment:
//   PORT             where to listen (default 9000)
//   ALLOWED_ORIGINS  comma-separated page origins allowed to use it, such as
//                    https://midnight-movie-club.vercel.app. Unset: any origin (local use only).
//   LOG              set to 1 to log every register and leave (names only, never messages)

import http from 'node:http';
import express from 'express';
import { ExpressPeerServer } from 'peer';
import { WebSocketServer } from 'ws';

const port = Number(process.env.PORT ?? 9000);
const allowed = (process.env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const log = process.env.LOG === '1';
const allows = (origin) => allowed.length === 0 || (typeof origin === 'string' && allowed.includes(origin));

const app = express();
const server = http.createServer(app);

// For the host's health check and a person with a browser. Says nothing about who is connected.
app.get('/health', (_req, res) => { res.set('Cache-Control', 'no-store').json({ ok: true, sockets: wss?.clients.size ?? 0 }); });

/** The broker's WebSocket server, kept to count and close its sockets. */
let wss = null;

const broker = ExpressPeerServer(server, {
  path: '/',
  key: 'peerjs',
  // A browser sends a heartbeat every 5 s. A hidden tab's timers can be slowed to one a
  // minute when it has no WebRTC link open (a host alone in a room), so a name is kept for
  // 75 s of silence. That is also how long a crashed host's room name stays taken before
  // the next guest in line can reopen the room (src/net/rejoin.ts).
  alive_timeout: 75000,
  // A message for a name nobody holds is answered with "unavailable" after this long:
  // how quickly a knock at a room that does not exist comes back.
  expire_timeout: 5000,
  allow_discovery: false,
  // Behind the host's proxy: take the client's address from X-Forwarded-For.
  proxied: true,
  corsOptions: { origin: (origin, done) => done(null, origin === undefined || allows(origin)) },
  // Pages from other sites may not register here; the browser sends Origin and a page cannot change it.
  createWebSocketServer: (options) => (wss = new WebSocketServer({ ...options, verifyClient: ({ origin }) => allows(origin) })),
});
broker.on('connection', (client) => { if (log) console.log('open ', client.getId()); });
broker.on('disconnect', (client) => { if (log) console.log('leave', client.getId()); });
broker.on('error', (e) => console.error('broker error:', e?.message ?? e));
app.use('/', broker);

server.listen(port, () => {
  console.log(`signalling on :${port}, origins: ${allowed.length ? allowed.join(' ') : 'any'}`);
});

// The host stops the machine with SIGTERM: close the sockets so browsers notice at once and move on.
process.on('SIGTERM', () => {
  for (const socket of wss?.clients ?? []) socket.close(1001, 'server going away');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
});
