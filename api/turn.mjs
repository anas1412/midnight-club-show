// Hands a browser a short-lived pass for the relay (Cloudflare Realtime TURN).
// Players connect browser to browser; when their networks will not allow that,
// the traffic goes through the relay instead. The key that buys passes lives in
// this project's environment on Vercel and never reaches a browser.
//
// Needs two environment variables: TURN_KEY_ID and TURN_KEY_API_TOKEN, the id and
// secret Cloudflare shows once when a TURN key is created.

/** Seconds a pass is good for. Longer than an evening in the room; a later reconnect fetches a new one. */
const TTL = 6 * 60 * 60;

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ error: 'POST only' }); return; }
  // Relayed traffic is paid for by the gigabyte, so passes go only to pages of this site.
  // A browser sends Origin on its own and a page cannot change it.
  const origin = req.headers.origin ?? '';
  let from = '';
  try { from = new URL(origin).host; } catch { /* no origin */ }
  if (!from || from !== req.headers.host) { res.status(403).json({ error: 'not from this site' }); return; }

  const id = process.env.TURN_KEY_ID, secret = process.env.TURN_KEY_API_TOKEN;
  if (!id || !secret) { res.status(503).json({ error: 'relay not configured' }); return; }
  try {
    const answer = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(id)}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: TTL }),
    });
    if (!answer.ok) {
      const why = (await answer.text()).slice(0, 200);
      res.status(502).json({ error: `relay refused: ${answer.status}`, why });
      return;
    }
    const data = await answer.json();
    res.status(200).json({ iceServers: data.iceServers, ttl: TTL });
  } catch {
    res.status(502).json({ error: 'relay unreachable' });
  }
}
