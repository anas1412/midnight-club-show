import { describe, expect, it } from 'vitest';
import { StateMachine } from '../src/core/state';
import { nearestFreeSeat, standPoint, type Seat } from '../src/player/seats';
import { boxAt, castArm, overlaps, pushApart, pushOut, type Bounds } from '../src/world/colliders';
import { contain } from '../src/show/share';
import { isMessage, pickFree, roomCode, validCode } from '../src/net/protocol';
import { FIXTURES, STANDING } from '../src/world/layout';

const bounds: Bounds = { halfWidth: 4.5, halfDepth: 4, height: 3.1 };

describe('room protocol', () => {
  it('gives a newcomer the first guest nobody plays', () => {
    expect(pickFree([0, 1, 3], 9)).toBe(2);
    expect(pickFree([0, 1], 2)).toBe(-1);
  });
  it('makes room codes that pass its own check', () => {
    for (let i = 0; i < 50; i++) expect(validCode(roomCode())).toBe(true);
    expect(validCode('abc')).toBe(false);
  });
  it('accepts a sound message and refuses a broken one', () => {
    const s = { i: 2, x: 1, z: -2, yaw: 0.5, seat: -1, speed: 1, gy: 0, gp: 0 };
    expect(isMessage({ t: 'state', s })).toBe(true);
    expect(isMessage({ t: 'state', s: { ...s, x: Infinity } })).toBe(false);
    expect(isMessage({ t: 'state', s: { ...s, i: -1 } })).toBe(false);
    expect(isMessage({ t: 'welcome', you: 1, taken: ['x'], sharing: -1 })).toBe(false);
    expect(isMessage({ t: 'hello', taken: [0, 3] })).toBe(true);
    expect(isMessage({ t: 'pick', i: 2 })).toBe(true);
    expect(isMessage({ t: 'pick', i: -1 })).toBe(false);
    expect(isMessage({ t: 'nonsense' })).toBe(false);
    expect(isMessage(null)).toBe(false);
  });
});

describe('shared picture', () => {
  it('fits a wide picture by width and a tall one by height', () => {
    expect(contain(2.4, 16 / 9)).toEqual({ x: 1, y: (16 / 9) / 2.4 });
    expect(contain(4 / 3, 16 / 9)).toEqual({ x: 0.75, y: 1 });
  });
});

describe('colliders', () => {
  it('finds furniture standing inside other furniture', () => {
    expect(overlaps([boxAt(0, 0, 2, 1, 1), boxAt(0.5, 0.2, 1, 1, 1), boxAt(5, 5, 1, 1, 1)])).toEqual([[0, 1]]);
  });
  it('keeps two guests from standing in the same spot', () => {
    const p = { x: 0.2, z: 0 };
    pushApart(p, 0.25, [{ x: 0, z: 0, r: 0.3 }]);
    expect(p.x).toBeCloseTo(0.55);
  });
  it('starts no standing guest inside a wall fixture or another guest', () => {
    const fixtures = FIXTURES.map((f) => boxAt(f.x, f.z, f.w, f.d, f.h));
    for (const s of STANDING) {
      const p = { x: s.x, z: s.z };
      pushOut(p, 0.36, fixtures, bounds);
      expect(p).toEqual({ x: s.x, z: s.z });
    }
    for (let i = 0; i < STANDING.length; i++) for (let j = i + 1; j < STANDING.length; j++) {
      expect(Math.hypot(STANDING[i].x - STANDING[j].x, STANDING[i].z - STANDING[j].z)).toBeGreaterThan(0.72);
    }
  });
  it('keeps a walker inside the room', () => {
    const p = { x: 9, z: -9 };
    pushOut(p, 0.25, [], bounds);
    expect(p).toEqual({ x: 4.25, z: -3.75 });
  });
  it('pushes a walker out of furniture by the shortest way', () => {
    const p = { x: 0.9, z: 0 };
    pushOut(p, 0.25, [boxAt(0, 0, 2, 1, 0.9)], bounds);
    expect(p.x).toBeCloseTo(1.25);
    expect(p.z).toBe(0);
  });
  it('grows a rotated box to cover its corners', () => {
    const b = boxAt(0, 0, 2, 1, 1, Math.PI / 2);
    expect(b.maxX).toBeCloseTo(0.5);
    expect(b.maxZ).toBeCloseTo(1);
  });
  it('stops the camera arm short of a wall', () => {
    const reach = castArm({ x: 0, y: 1.5, z: 3 }, { x: 0, y: 0, z: 1 }, 3, [], bounds, 0.2);
    expect(reach).toBeCloseTo(0.8);
  });
  it('stops the camera arm short of tall furniture', () => {
    const shelf = boxAt(2, 0, 0.5, 2, 2.2);
    const reach = castArm({ x: 0, y: 1.5, z: 0 }, { x: 1, y: 0, z: 0 }, 4, [shelf], bounds, 0.2);
    expect(reach).toBeCloseTo(1.55);
  });
  it('lets the camera arm pass over low furniture', () => {
    const table = boxAt(2, 0, 0.5, 2, 0.5);
    const reach = castArm({ x: 0, y: 1.5, z: 0 }, { x: 1, y: 0, z: 0 }, 3, [table], bounds, 0.2);
    expect(reach).toBe(3);
  });
});

describe('seats', () => {
  const seats: Seat[] = [
    { id: 1, x: 0, y: 0.43, z: 0, yaw: Math.PI, tail: 1, width: 0.45, occupant: null },
    { id: 2, x: 1, y: 0.43, z: 0, yaw: Math.PI, tail: -1, width: 0.45, occupant: 'Bear' },
  ];
  it('finds the nearest empty seat', () => {
    expect(nearestFreeSeat(seats, 0.8, 0.2)?.id).toBe(1);
  });
  it('ignores seats that are too far', () => {
    expect(nearestFreeSeat(seats, -3, 0)).toBeNull();
  });
  it('stands the guest up in front of the seat', () => {
    const p = standPoint(seats[0], 1);
    expect(p.x).toBeCloseTo(0);
    expect(p.z).toBeCloseTo(-1);
  });
});

describe('game state', () => {
  it('follows the allowed moves', () => {
    const s = new StateMachine();
    expect(s.go('paused')).toBe(false);
    expect(s.go('room')).toBe(true);
    expect(s.go('paused')).toBe(true);
    expect(s.go('theatre')).toBe(false);
    expect(s.go('room')).toBe(true);
  });
  it('tells listeners about each change', () => {
    const s = new StateMachine();
    const seen: string[] = [];
    s.on((to, from) => seen.push(`${from}>${to}`));
    s.go('room');
    s.go('title');
    expect(seen).toEqual(['title>room', 'room>title']);
  });
});
