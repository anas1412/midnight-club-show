import { describe, expect, it } from 'vitest';
import { Rejoin, type RejoinTimes } from '../src/net/rejoin';

const T: RejoinTimes = { turn: 8000, deadline: 120000, pause: 1500 };

describe('the way back into a room', () => {
  it('lets the first in line claim at once and knocks for everyone else', () => {
    expect(new Rejoin([1, 2, 3], 1, 0, T).next(0)).toEqual({ act: 'claim' });
    expect(new Rejoin([1, 2, 3], 2, 0, T).next(0)).toEqual({ act: 'knock' });
    expect(new Rejoin([1, 2, 3], 3, 0, T).next(0)).toEqual({ act: 'knock' });
  });

  it('gives each place in the line its turn to claim, one turn apart, once the name is free', () => {
    const third = new Rejoin([1, 2, 3], 3, 1000, T);
    // Until it has seen the name free, someone holds it: claiming would only be refused.
    expect(third.next(1000 + 10 * T.turn)).toEqual({ act: 'knock' });
    expect(third.after('no-room', 1100)).toEqual({ act: 'wait', ms: T.pause });
    expect(third.turnAt).toBe(1100 + 2 * T.turn);
    expect(third.next(1100 + 2 * T.turn - 1)).toEqual({ act: 'knock' });
    expect(third.next(1100 + 2 * T.turn)).toEqual({ act: 'claim' });
  });

  it('keeps the line\'s order when the name frees late, as a crashed host\'s does', () => {
    // Everyone has been knocking at a silent name for a minute; then it frees.
    const first = new Rejoin([1, 2], 1, 0, T), second = new Rejoin([1, 2], 2, 0, T);
    for (const p of [first, second]) expect(p.after('no-answer', 60000)).toEqual({ act: 'wait', ms: T.pause });
    expect(first.after('no-room', 76000)).toEqual({ act: 'claim' });
    expect(second.after('no-room', 76000)).toEqual({ act: 'wait', ms: T.pause });
    expect(second.next(76000 + T.turn - 1)).toEqual({ act: 'knock' });
  });

  it('never claims for a browser outside the line: it only knocks', () => {
    const old = new Rejoin([], 0, 0, T);
    expect(old.next(100000)).toEqual({ act: 'knock' });
    expect(old.after('no-room', 100000)).toEqual({ act: 'wait', ms: T.pause });
  });

  it('knocks when its claim finds the name held: the room is open, or about to be', () => {
    expect(new Rejoin([1, 2], 1, 0, T).after('held', 10)).toEqual({ act: 'knock' });
  });

  it('claims after a knock finds no room, once it is its turn', () => {
    const second = new Rejoin([1, 2], 2, 0, T);
    expect(second.after('no-room', 100)).toEqual({ act: 'wait', ms: T.pause });
    expect(second.after('no-room', 100 + T.turn)).toEqual({ act: 'claim' });
  });

  it('waits rather than claims when someone holds the name but is silent', () => {
    // A crashed host keeps its name on the broker for a while: claiming would only find it held.
    expect(new Rejoin([1], 1, 0, T).after('no-answer', 50000)).toEqual({ act: 'wait', ms: T.pause });
  });

  it('waits longer when no broker answers at all', () => {
    expect(new Rejoin([1], 1, 0, T).after('unreachable', 10)).toEqual({ act: 'wait', ms: 2 * T.pause });
  });

  it('stops at the deadline, whatever happened', () => {
    const p = new Rejoin([1, 2], 2, 0, T);
    expect(p.next(T.deadline)).toEqual({ act: 'stop' });
    for (const o of ['no-room', 'no-answer', 'held', 'unreachable'] as const) expect(p.after(o, T.deadline + 1)).toEqual({ act: 'stop' });
  });

  it('never waits past the deadline', () => {
    expect(new Rejoin([2], 1, 0, T).after('no-answer', T.deadline - 200)).toEqual({ act: 'wait', ms: 200 });
  });
});
