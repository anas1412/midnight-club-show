import type { Listing } from '../ui/menu';

/**
 * The notice board's list of rooms open to all, kept by this site (api/rooms.mjs). A public
 * room's host puts it up and keeps it there by saying so every little while; a room not heard
 * from for a while drops off by itself, so a host whose browser crashed leaves nothing behind.
 */
const URL = '/api/rooms';
/** How often a public room's host says it is still open. The list forgets a room after 45 seconds. */
export const ANNOUNCE_EVERY = 20000;

/** The open rooms, newest first. Empty when the list cannot be reached. */
export async function listRooms(): Promise<Listing[]> {
  try {
    const answer = await fetch(URL, { cache: 'no-store' });
    if (!answer.ok) return [];
    const data = (await answer.json()) as { rooms?: unknown };
    return Array.isArray(data.rooms) ? data.rooms.filter(isListing) : [];
  } catch {
    return [];
  }
}

/** Puts a room up on the board, or keeps it there. */
export function announce(room: Listing): void {
  void fetch(URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(room), keepalive: true }).catch(() => { /* tried again shortly */ });
}

/** Takes a room off the board. Sent as a beacon, so it still goes when the page is closing. */
export function withdraw(code: string): void {
  const body = JSON.stringify({ code, gone: true });
  if (!navigator.sendBeacon?.(URL, new Blob([body], { type: 'application/json' }))) void fetch(URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
}

function isListing(x: unknown): x is Listing {
  const r = x as Record<string, unknown> | null;
  return typeof r === 'object' && r !== null && typeof r.code === 'string' && typeof r.guest === 'string' && typeof r.people === 'number' && typeof r.full === 'boolean';
}
