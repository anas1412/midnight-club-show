import { describe, expect, it } from 'vitest';
import { StateMachine } from '../src/core/state';
import { nearestFreeSeat, standPoint, type Seat } from '../src/player/seats';
import { boxAt, castArm, overlaps, pushApart, pushOut, type Bounds } from '../src/world/colliders';
import { contain } from '../src/show/share';
import { loudnessAt, quadTransform } from '../src/show/tube';
import { tidy } from '../src/ui/chat';
import { usable } from '../src/net/relay';
import { CHANNELS, readChannels, videoId } from '../src/show/channels';
import { loudness } from '../src/net/voice';
import { isMessage, pickFree, roomCode, successors, validCode } from '../src/net/protocol';
import { FIXTURES, STANDING } from '../src/world/layout';

const bounds: Bounds = { halfWidth: 4.5, halfDepth: 4, height: 3.1 };

describe('room protocol', () => {
  it('gives a newcomer the first guest nobody plays', () => {
    expect(pickFree([0, 1, 3], 9)).toBe(2);
    expect(pickFree([0, 1], 2)).toBe(-1);
  });
  it('lines up the same successors in every browser when the host goes', () => {
    expect(successors([4, 0, 2, 7], 0)).toEqual([2, 4, 7]);
    expect(successors([7, 2, 4, 0], 0)).toEqual([2, 4, 7]);
    expect(successors([3], 3)).toEqual([]);
    expect(isMessage({ t: 'welcome', you: 1, taken: [0], sharing: -1, host: 0, lock: true, show: true, channel: 0, ids: [[0, 'abc']] })).toBe(true);
    expect(isMessage({ t: 'lock', on: 'yes' })).toBe(false);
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
    expect(isMessage({ t: 'welcome', you: 1, taken: ['x'], sharing: -1, host: 0, lock: false, show: false, channel: 0, ids: [] })).toBe(false);
    expect(isMessage({ t: 'hello', taken: [0, 3] })).toBe(true);
    expect(isMessage({ t: 'pick', i: 2 })).toBe(true);
    expect(isMessage({ t: 'pick', i: -1 })).toBe(false);
    expect(isMessage({ t: 'nonsense' })).toBe(false);
    expect(isMessage(null)).toBe(false);
  });
});

describe('chat and music', () => {
  it('tidies a typed line and drops an empty one', () => {
    expect(tidy('  hello   there \n friend ')).toBe('hello there friend');
    expect(tidy('   ')).toBe('');
    expect(tidy('x'.repeat(500))).toHaveLength(200);
    expect(isMessage({ t: 'chat', by: 1, text: 'hi' })).toBe(true);
    expect(isMessage({ t: 'chat', by: 1, text: '' })).toBe(false);
    expect(isMessage({ t: 'chat', by: 1, text: 'x'.repeat(201) })).toBe(false);
  });
  it('reads speech as loud and room hiss as silence', () => {
    expect(loudness(new Float32Array(256).fill(0.005))).toBe(0);
    expect(loudness(new Float32Array(256).fill(0.2))).toBe(1);
    expect(isMessage({ t: 'join', i: 2, id: 'abc' })).toBe(true);
    expect(isMessage({ t: 'join', i: 2 })).toBe(false);
    expect(isMessage({ t: 'swap', from: 1, to: 4 })).toBe(true);
    expect(isMessage({ t: 'swap', from: 1 })).toBe(false);
    expect(isMessage({ t: 'swap', from: -1, to: 4 })).toBe(false);
  });
  it('makes the television louder beside it than across the room', () => {
    expect(loudnessAt(0)).toBe(1);
    expect(loudnessAt(1)).toBe(1);
    expect(loudnessAt(6)).toBeLessThan(0.4);
    expect(loudnessAt(6)).toBeGreaterThan(0.2);
  });
  it('lays the television picture over four points on screen', () => {
    // Straight on: a plain scale and move.
    const flat = quadTransform(640, 480, [100, 50, 420, 50, 420, 290, 100, 290]);
    expect(flat[0]).toBeCloseTo(0.5); expect(flat[5]).toBeCloseTo(0.5);
    expect(flat[12]).toBeCloseTo(100); expect(flat[13]).toBeCloseTo(50);
    // At an angle: each corner of the box must land on its point.
    const pts = [120, 80, 400, 40, 430, 300, 100, 260];
    const m = quadTransform(640, 480, pts);
    const at = (x: number, y: number): number[] => { const w = m[3] * x + m[7] * y + m[15]; return [(m[0] * x + m[4] * y + m[12]) / w, (m[1] * x + m[5] * y + m[13]) / w]; };
    [[0, 0], [640, 0], [640, 480], [0, 480]].forEach(([x, y], k) => {
      const [px, py] = at(x, y);
      expect(px).toBeCloseTo(pts[k * 2], 3); expect(py).toBeCloseTo(pts[k * 2 + 1], 3);
    });
  });
});

describe('television channels', () => {
  it('reads the video id from every kind of YouTube link', () => {
    for (const link of ['https://www.youtube.com/watch?v=nR-Zen2s2Qw', 'https://youtu.be/nR-Zen2s2Qw', 'https://www.youtube.com/live/nR-Zen2s2Qw?si=x',
      'https://www.youtube-nocookie.com/embed/nR-Zen2s2Qw', 'https://m.youtube.com/watch?v=nR-Zen2s2Qw&t=3', 'nR-Zen2s2Qw']) expect(videoId(link)).toBe('nR-Zen2s2Qw');
    expect(videoId('https://example.com/watch?v=nR-Zen2s2Qw')).toBeNull();
    expect(videoId('https://www.youtube.com/@NemosDreamscapes/streams')).toBeNull();
  });
  it('keeps readable entries once each, and names the unnamed', () => {
    const list = readChannels({ channels: [{ name: 'A', link: 'https://youtu.be/nR-Zen2s2Qw' }, { link: 'https://youtu.be/nR-Zen2s2Qw' }, { name: 'Bad', link: 'nope' }, { link: '37O8vwdgonY' }] });
    expect(list).toEqual([{ name: 'A', id: 'nR-Zen2s2Qw' }, { name: 'Channel 2', id: '37O8vwdgonY' }]);
    expect(readChannels(null)).toEqual([]);
  });
  it('reads every channel in the shipped list', () => {
    expect(CHANNELS.length).toBe(10);
  });
  it('accepts a channel message and refuses a bad one', () => {
    expect(isMessage({ t: 'channel', i: 3 })).toBe(true);
    expect(isMessage({ t: 'channel', i: -1 })).toBe(false);
  });
});

describe('relay', () => {
  it('accepts a proper relay pass and nothing else', () => {
    const pass = { iceServers: [{ urls: ['stun:stun.example:3478'] }, { urls: ['turn:turn.example:3478?transport=udp', 'turns:turn.example:443?transport=tcp'], username: 'u', credential: 'c' }] };
    expect(usable(pass)).toEqual(pass.iceServers);
    expect(usable({ iceServers: [{ urls: 'stun:one.example' }] })).toEqual([{ urls: ['stun:one.example'] }]);
    expect(usable({ error: 'relay not configured' })).toBeNull();
    expect(usable({ iceServers: [{ urls: ['https://evil.example'] }] })).toBeNull();
    expect(usable({ iceServers: [] })).toBeNull();
    expect(usable(null)).toBeNull();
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
