import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JavaScript, no types
import { build, eventIn, merge, VISIT_GAP } from '../scripts/visitor-db.mjs';

const MIN = 60000, T0 = Date.UTC(2026, 11, 16, 20, 0, 0);
const ev = (event: string, visitor: string, at: number, room = 'ABC234') => ({ event, visitor, room, host: false, at });
const A = 'a'.repeat(16), B = 'b'.repeat(16);
const message = (o: object) => JSON.stringify({ mmc: 'visit', ...o });

describe('reading log lines', () => {
  it('finds the event in a JSON record, with its time', () => {
    const line = JSON.stringify({ type: 'log', data: { message: message({ event: 'join', visitor: A, room: 'ABC234', host: true }), timestampInMs: T0 } });
    expect(eventIn(line)).toEqual({ event: 'join', visitor: A, room: 'ABC234', host: true, at: T0 });
  });
  it('finds it in plain text, with the fallback time', () => {
    expect(eventIn(`2026-12-16 ${message({ event: 'leave', visitor: A, room: 'ABC234' })}`, 5)?.at).toBe(5);
  });
  it('ignores other lines and bad events', () => {
    expect(eventIn('{"type":"log","data":{"message":"hello"}}', 1)).toBeNull();
    expect(eventIn(message({ event: 'join', visitor: 'short', room: 'ABC234' }), 1)).toBeNull();
    expect(eventIn(message({ event: 'dance', visitor: A, room: 'ABC234' }), 1)).toBeNull();
    expect(eventIn('{"summary":{}}')).toBeNull();
  });
});

describe('building the list', () => {
  it('counts a return after a gap as a new visit, a quick one as the same', () => {
    const db = build([ev('join', A, T0), ev('leave', A, T0 + 10 * MIN), ev('join', A, T0 + 20 * MIN), ev('leave', A, T0 + 50 * MIN),
      ev('join', A, T0 + 50 * MIN + VISIT_GAP + MIN)], T0 + 200 * MIN);
    const a = db.visitors[0];
    expect(a.visits).toBe(2);
    expect(a.minutes).toBe(40);
    expect(a.first).toBe(T0);
  });
  it('knows who is inside, and drops someone silent for too long', () => {
    const db = build([ev('join', A, T0), ev('join', B, T0 + MIN), ev('leave', B, T0 + 5 * MIN)], T0 + 6 * MIN);
    expect(db.online).toEqual([{ id: A, room: 'ABC234' }]);
    expect(build([ev('join', A, T0)], T0 + VISIT_GAP + MIN).online).toEqual([]);
  });
  it('lists rooms with their visitors', () => {
    const db = build([ev('join', A, T0), ev('join', B, T0 + MIN)]);
    expect(db.rooms).toHaveLength(1);
    expect(db.rooms[0].visitors.sort()).toEqual([A, B]);
  });
});

describe('merging fetches', () => {
  it('does not count an event twice when fetches overlap', () => {
    const one = [ev('join', A, T0)], two = [ev('join', A, T0), ev('leave', A, T0 + MIN)];
    expect(merge(one, two)).toHaveLength(2);
  });
});
