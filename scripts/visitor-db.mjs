// Turns the visit lines from Vercel's runtime log (api/visit.mjs) into a visitor list.
// Pure functions: no files, no network. scripts/visitors.mjs does the fetching and saving.

/** Being away longer than this and coming back is a new visit. */
export const VISIT_GAP = 30 * 60 * 1000;

/**
 * The visit event in one line of `vercel logs --json` output, or null. Where Vercel puts the
 * message in its records is not documented closely, so the record is searched for a string that
 * is the event; a line that is not JSON is searched as plain text. `fallbackAt` stands in when
 * the record carries no time.
 */
export function eventIn(line, fallbackAt = null) {
  let record = null, text = null;
  try { record = JSON.parse(line); } catch { /* plain text */ }
  if (record) text = find(record, (v) => typeof v === 'string' && v.includes('{"mmc":"visit"'));
  else if (line.includes('{"mmc":"visit"')) text = line;
  if (!text) return null;
  const start = text.indexOf('{"mmc":"visit"');
  let e;
  try { e = JSON.parse(text.slice(start, text.indexOf('}', start) + 1)); } catch { return null; }
  if (e?.mmc !== 'visit' || (e.event !== 'join' && e.event !== 'leave') || !/^[0-9a-f]{16}$/.test(e.visitor ?? '') || typeof e.room !== 'string') return null;
  const at = timeOf(record) ?? fallbackAt;
  if (at === null) return null;
  return { event: e.event, visitor: e.visitor, room: e.room, host: e.host === true, at };
}

function find(v, ok) {
  if (ok(v)) return v;
  if (v && typeof v === 'object') for (const x of Object.values(v)) { const r = find(x, ok); if (r) return r; }
  return null;
}

/** Epoch milliseconds from a log record, or null. */
function timeOf(record) {
  const d = record?.data ?? record;
  for (const k of ['timestampInMs', 'timestamp', 'time']) {
    const t = d?.[k];
    if (typeof t === 'number') return t > 1e12 ? t : t * 1000;
    if (typeof t === 'string' && !Number.isNaN(Date.parse(t))) return Date.parse(t);
  }
  return null;
}

/**
 * Builds the visitor list from every event ever collected, oldest first.
 * `events`: { event, visitor, room, host, at }[]. Returns { visitors, rooms, online }.
 */
export function build(events, now = Date.now()) {
  const sorted = [...events].sort((a, b) => a.at - b.at);
  const visitors = new Map();
  const inside = new Map(); // visitor -> room they are in now
  const rooms = new Map();
  for (const e of sorted) {
    let v = visitors.get(e.visitor);
    if (!v) { v = { id: e.visitor, first: e.at, last: e.at, visits: 0, rooms: [], minutes: 0, joined: null }; visitors.set(e.visitor, v); }
    if (e.event === 'join') {
      if (v.visits === 0 || e.at - v.last > VISIT_GAP) v.visits++;
      if (!v.rooms.includes(e.room)) v.rooms.push(e.room);
      v.joined = e.at;
      inside.set(e.visitor, e.room);
      const r = rooms.get(e.room) ?? { room: e.room, first: e.at, last: e.at, visitors: new Set() };
      r.visitors.add(e.visitor); r.last = e.at; rooms.set(e.room, r);
    } else {
      if (v.joined !== null) { v.minutes += Math.round((e.at - v.joined) / 60000); v.joined = null; }
      inside.delete(e.visitor);
    }
    v.last = e.at;
  }
  // Someone with no leave (closed laptop, lost beacon) is taken as gone after the visit gap.
  const online = [...inside].filter(([id]) => now - visitors.get(id).last <= VISIT_GAP).map(([id, room]) => ({ id, room }));
  return {
    visitors: [...visitors.values()].map(({ joined, ...v }) => v).sort((a, b) => b.last - a.last),
    rooms: [...rooms.values()].map((r) => ({ ...r, visitors: [...r.visitors] })).sort((a, b) => b.last - a.last),
    online,
  };
}

/** Keeps the first of every identical event (same moment, visitor, event and room), so overlapping fetches do not double count. */
export function merge(known, fresh) {
  const key = (e) => `${e.at}|${e.visitor}|${e.event}|${e.room}`;
  const seen = new Set(known.map(key));
  const out = [...known];
  for (const e of fresh) if (!seen.has(key(e))) { seen.add(key(e)); out.push(e); }
  return out;
}
