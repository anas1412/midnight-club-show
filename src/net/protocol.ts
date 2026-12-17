/** What every browser in a room tells the others about its guest. Sent many times a second. */
export interface GuestState {
  /** Which guest in the cast this is. */
  i: number;
  x: number; z: number; yaw: number;
  /** Index of the seat taken, or -1 when standing. */
  seat: number;
  speed: number;
  /** Where the head is turned. */
  gy: number; gp: number;
  /** How high the guest's feet stand: 0 in the hall, the cinema's floor upstairs, in between on the stairs. */
  y: number;
}

/**
 * Goes up whenever the messages change. A host and a guest on different numbers cannot
 * understand each other, which happens when one of them has an older copy of the page open.
 */
export const PROTOCOL = 13;

export type Message =
  /** Host to someone at the door: which guests are already taken. Sent again if their pick was just taken. */
  | { t: 'hello'; v?: number; taken: number[] }
  /**
   * Someone at the door asks to play guest `i`. `k` is a secret this browser keeps for as long
   * as the page is open: a browser that lost its link and comes back with the same `k` gets its
   * guest back even if the host has not noticed it was gone.
   */
  | { t: 'pick'; v?: number; i: number; k: string }
  /** Host to someone at the door whose copy of the game is a different version. */
  | { t: 'mismatch' }
  /** Host to a newcomer: the guest is yours, and who else is here. */
  | { t: 'welcome'; you: number; taken: number[]; sharing: number; host: number; lock: boolean; show: boolean; channel: number; ids: [number, string][] }
  /** Host to a newcomer when every guest is taken. */
  | { t: 'full' }
  | { t: 'state'; s: GuestState }
  /** `id` is the newcomer's address, so the others can open a voice link to them. */
  | { t: 'join'; i: number; id: string }
  | { t: 'leave'; i: number }
  /**
   * A guest to the host: I play `from` and would like to play `to`. The host to everyone: they do now.
   * The host answers the asker alone with `to` equal to `from` when it cannot be done.
   */
  | { t: 'swap'; from: number; to: number }
  /** Host to everyone: guest `to` is the host from now on. Everyone walks back in under them. */
  | { t: 'handover'; to: number }
  /** Guest `by` started (`on`) or stopped sharing a screen. */
  | { t: 'share'; on: boolean; by: number }
  /** Guest `by` said something. */
  | { t: 'chat'; by: number; text: string }
  /** Host to everyone: the show on the big screen is running (`on`) or stopped. */
  | { t: 'show'; on: boolean }
  /** The television's channel, `i` in the channel list. Anyone may turn it: a guest tells the host, the host tells everyone. */
  | { t: 'channel'; i: number }
  /** Host to everyone: only the host may share a screen (`on`), or anyone may. */
  | { t: 'lock'; on: boolean };

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const address = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 80;
const index = (v: unknown): v is number => num(v) && Number.isInteger(v) && v >= -1 && v < 64;

/** Checks something received from another browser before it is trusted. */
export function isMessage(v: unknown): v is Message {
  if (typeof v !== 'object' || v === null) return false;
  const m = v as Record<string, unknown>;
  switch (m.t) {
    case 'full': case 'mismatch': return true;
    case 'hello': return Array.isArray(m.taken) && m.taken.length < 64 && m.taken.every((n) => index(n) && n >= 0);
    case 'leave': return index(m.i) && m.i >= 0;
    case 'pick': return index(m.i) && m.i >= 0 && validKey(m.k);
    case 'handover': return index(m.to) && m.to >= 0;
    case 'swap': return index(m.from) && m.from >= 0 && index(m.to) && m.to >= 0;
    case 'join': return index(m.i) && m.i >= 0 && address(m.id);
    case 'share': return typeof m.on === 'boolean' && index(m.by) && m.by >= 0;
    case 'lock': case 'show': return typeof m.on === 'boolean';
    case 'channel': return index(m.i) && m.i >= 0;
    case 'chat': return index(m.by) && m.by >= 0 && typeof m.text === 'string' && m.text.length > 0 && m.text.length <= 200;
    case 'welcome': return index(m.you) && m.you >= 0 && index(m.sharing) && index(m.host) && m.host >= 0 && typeof m.lock === 'boolean' && typeof m.show === 'boolean' && index(m.channel) && m.channel >= 0
      && Array.isArray(m.ids) && m.ids.length < 64 && m.ids.every((p) => Array.isArray(p) && p.length === 2 && index(p[0]) && p[0] >= 0 && address(p[1])) && Array.isArray(m.taken) && m.taken.length < 64 && m.taken.every((n) => index(n) && n >= 0);
    case 'state': {
      const s = m.s as Record<string, unknown> | null;
      return typeof s === 'object' && s !== null && index(s.i) && s.i >= 0 && index(s.seat)
        && num(s.x) && num(s.z) && num(s.yaw) && num(s.speed) && num(s.gy) && num(s.gp) && num(s.y) && s.y >= -1 && s.y <= 10
        && Math.abs(s.x) < 100 && Math.abs(s.z) < 100;
    }
    default: return false;
  }
}

/** A browser's returning secret: 16 to 64 lower-case letters and digits. */
export function validKey(v: unknown): v is string {
  return typeof v === 'string' && /^[a-z0-9]{16,64}$/.test(v);
}

/** A new returning secret for this browser. */
export function newKey(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The first guest nobody is playing, or -1 when the house is full. */
export function pickFree(taken: Iterable<number>, count: number): number {
  const used = new Set(taken);
  for (let i = 0; i < count; i++) if (!used.has(i)) return i;
  return -1;
}

/** Who reopens the room when the host goes, in order: the remaining guests, lowest first. Every browser works out the same line. */
export function successors(everyone: Iterable<number>, gone: number): number[] {
  return [...new Set(everyone)].filter((i) => i !== gone).sort((a, b) => a - b);
}

// No 0/O or 1/I/L: a code gets read aloud and typed.
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** A short room code to put in an invite link. */
export function roomCode(random: () => number = Math.random): string {
  let code = '';
  for (let i = 0; i < 6; i++) code += LETTERS[Math.floor(random() * LETTERS.length)];
  return code;
}

export function validCode(code: string): boolean {
  return /^[A-Z2-9]{6}$/.test(code);
}
