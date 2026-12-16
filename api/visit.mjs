// Notes who is in which room, as one log line each. Nothing is stored here: the line goes to
// Vercel's runtime log, and `scripts/visitors.mjs` on the owner's computer fetches the log and
// builds the visitor list from it (see README, "Visitors"). Vercel's free plan keeps runtime
// logs for one hour, so that script has to be run (or scheduled) more often than that.
//
// The visitor id is an HMAC of IP address + User-Agent under a secret, cut to 16 hex digits.
// The address and agent themselves are never logged. The same browser on the same network gives
// the same id; another network or browser gives another. Needs the environment variable
// VISITOR_SALT (any long random string). Without it nothing is logged.

import { createHmac } from 'node:crypto';

const EVENTS = new Set(['join', 'leave']);

export default function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).end(); return; }
  // Only pages of this site may report, same rule as api/turn.mjs.
  let from = '';
  try { from = new URL(req.headers.origin ?? '').host; } catch { /* no origin */ }
  if (!from || from !== req.headers.host) { res.status(403).end(); return; }

  const salt = process.env.VISITOR_SALT;
  if (!salt) { res.status(503).end(); return; }

  // sendBeacon sends text/plain, so the body may arrive as a string.
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
  const event = body?.event, room = body?.room;
  if (!EVENTS.has(event) || typeof room !== 'string' || !/^[A-Z2-9]{6}$/.test(room)) { res.status(400).end(); return; }

  const ip = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim();
  const agent = String(req.headers['user-agent'] ?? '');
  const visitor = createHmac('sha256', salt).update(`${ip}|${agent}`).digest('hex').slice(0, 16);
  console.log(JSON.stringify({ mmc: 'visit', event, visitor, room, host: body.host === true }));
  res.status(204).end();
}
