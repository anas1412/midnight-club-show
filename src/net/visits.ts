/**
 * Tells our own server (`api/visit.mjs`) that this browser entered or left a room, so the owner
 * can see who comes back. Fire and forget: a failure, a blocked request or a dev server without
 * the function changes nothing for the player.
 */
export function reportVisit(event: 'join' | 'leave', room: string, host: boolean): void {
  const body = JSON.stringify({ event, room, host });
  try {
    // `leave` is sent as the page goes away, which only a beacon survives.
    if (event === 'leave' && navigator.sendBeacon?.('/api/visit', new Blob([body], { type: 'text/plain' }))) return;
    void fetch('/api/visit', { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'text/plain' } }).catch(() => {});
  } catch { /* nothing to do */ }
}
