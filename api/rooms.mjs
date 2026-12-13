// The notice board in the hall: the rooms open to all tonight. A public room's host puts it up
// and says every 20 seconds that it is still open; a room not heard from for 45 seconds drops off.
// Rooms by invitation are never sent here.
//
// Kept in Upstash Redis, as one hash from room code to what the board shows. Needs the two
// environment variables the Upstash integration on Vercel creates: KV_REST_API_URL and
// KV_REST_API_TOKEN.

/** How long a room stays up without word from its host, in milliseconds. */
export const STALE = 45000;
/** At most this many rooms on the board at once, so nobody can fill the store. */
const MOST = 200;
const KEY = 'rooms';
/** The guests in the cast: a room is up under the name of the guest its host plays. */
const GUESTS = new Set(['Fox', 'Bear', 'Rabbit', 'Raccoon', 'Cat', 'Rat', 'Crow', 'Owl', 'Dragon']);

/** One Redis command over Upstash's REST interface. */
async function redis(command) {
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) throw Object.assign(new Error('room list not configured'), { status: 503 });
  const answer = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(command) });
  const data = await answer.json().catch(() => ({}));
  if (!answer.ok || data.error) throw Object.assign(new Error(data.error ?? `store answered ${answer.status}`), { status: 502 });
  return data.result;
}

/** A room as the board shows it, checked; null when anything about it is wrong. */
export function checkRoom(body) {
  if (typeof body !== 'object' || body === null) return null;
  const { code, guest, people, full, gone } = body;
  if (typeof code !== 'string' || !/^[A-Z2-9]{6}$/.test(code)) return null;
  if (gone === true) return { code, gone: true };
  if (typeof guest !== 'string' || !GUESTS.has(guest)) return null;
  if (!Number.isInteger(people) || people < 1 || people > 9 || typeof full !== 'boolean') return null;
  return { code, guest, people, full };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') {
      const flat = (await redis(['HGETALL', KEY])) ?? [];
      const now = Date.now(), rooms = [], stale = [];
      for (let i = 0; i + 1 < flat.length; i += 2) {
        let room = null;
        try { room = JSON.parse(flat[i + 1]); } catch { /* dropped below */ }
        if (room && now - room.at < STALE) rooms.push({ code: flat[i], guest: room.guest, people: room.people, full: room.full, at: room.at });
        else stale.push(flat[i]);
      }
      if (stale.length) await redis(['HDEL', KEY, ...stale]);
      rooms.sort((a, b) => b.at - a.at);
      res.status(200).json({ rooms: rooms.map(({ at, ...r }) => r) });
      return;
    }
    if (req.method !== 'POST') { res.status(405).json({ error: 'GET or POST only' }); return; }
    // Only pages of this site put rooms up or take them down. A browser sends Origin itself.
    let from = '';
    try { from = new URL(req.headers.origin ?? '').host; } catch { /* no origin */ }
    if (!from || from !== req.headers.host) { res.status(403).json({ error: 'not from this site' }); return; }
    const body = typeof req.body === 'string' ? JSON.parse(req.body || 'null') : req.body;
    const room = checkRoom(body);
    if (!room) { res.status(400).json({ error: 'not a room' }); return; }
    if (room.gone) { await redis(['HDEL', KEY, room.code]); res.status(200).json({ ok: true }); return; }
    if ((await redis(['HLEN', KEY])) >= MOST && !(await redis(['HEXISTS', KEY, room.code]))) { res.status(429).json({ error: 'the board is full' }); return; }
    await redis(['HSET', KEY, room.code, JSON.stringify({ guest: room.guest, people: room.people, full: room.full, at: Date.now() })]);
    res.status(200).json({ ok: true });
  } catch (e) {
    res.status(e.status ?? 500).json({ error: e.message });
  }
}
