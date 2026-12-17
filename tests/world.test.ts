import { describe, expect, it } from 'vitest';
import { StateMachine } from '../src/core/state';
import { nearestFreeSeat, standPoint, type Seat } from '../src/player/seats';
import { boxAt, castArm, PANELLING, overlaps, pushApart, pushOut, type Bounds } from '../src/world/colliders';
import { contain } from '../src/show/share';
import { loudnessAt, quadTransform } from '../src/show/tube';
import { tidy } from '../src/ui/chat';
import { usable } from '../src/net/relay';
import { CHANNELS, readChannels, videoId } from '../src/show/channels';
import { loudness } from '../src/net/voice';
import { isMessage, pickFree, roomCode, successors, validCode } from '../src/net/protocol';
import { FIXTURES, HALL, MIRROR, STAIR_PATH, STAIRS, STANDING, UP, WELL } from '../src/world/layout';
import { along, pathLength } from '../src/player/doorway';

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
    const s = { i: 2, x: 1, z: -2, yaw: 0.5, seat: -1, speed: 1, gy: 0, gp: 0, y: 3.4 };
    expect(isMessage({ t: 'state', s })).toBe(true);
    expect(isMessage({ t: 'state', s: { ...s, x: Infinity } })).toBe(false);
    expect(isMessage({ t: 'state', s: { ...s, i: -1 } })).toBe(false);
    expect(isMessage({ t: 'state', s: { ...s, y: 99 } })).toBe(false);
    expect(isMessage({ t: 'welcome', you: 1, taken: ['x'], sharing: -1, host: 0, lock: false, show: false, channel: 0, ids: [] })).toBe(false);
    expect(isMessage({ t: 'hello', taken: [0, 3] })).toBe(true);
    expect(isMessage({ t: 'pick', i: 2, k: '0123456789abcdef' })).toBe(true);
    expect(isMessage({ t: 'pick', i: -1, k: '0123456789abcdef' })).toBe(false);
    // An older copy of the game sends no returning key.
    expect(isMessage({ t: 'pick', i: 2 })).toBe(false);
    expect(isMessage({ t: 'pick', i: 2, k: 'short' })).toBe(false);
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
    expect(p.x).toBeCloseTo(4.5 - 0.25 - PANELLING);
    expect(p.z).toBeCloseTo(-4 + 0.25 + PANELLING);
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

describe('two floors', () => {
  it('climbs the stairs steadily from the hall floor to the cinema floor', () => {
    expect(STAIR_PATH[0].y).toBe(0);
    expect(STAIR_PATH[STAIR_PATH.length - 1].y).toBe(UP);
    for (let i = 1; i < STAIR_PATH.length; i++) expect(STAIR_PATH[i].y).toBeGreaterThanOrEqual(STAIR_PATH[i - 1].y);
    const total = pathLength(STAIR_PATH);
    let last = -1;
    for (let d = 0; d <= total; d += 0.1) {
      const at = along(STAIR_PATH, d);
      expect(at.y).toBeGreaterThanOrEqual(last - 1e-9);
      last = at.y;
    }
    expect(along(STAIR_PATH, total).y).toBe(UP);
  });
  it('keeps walls round a floor that is not centred on the origin', () => {
    const hall: Bounds = { halfWidth: 2, halfDepth: 1, height: 3, x: 3, z: -1 };
    const p = { x: 0, z: 0 };
    pushOut(p, 0.3, [], hall);
    expect(p.x).toBeCloseTo(1 + 0.3 + PANELLING);
    expect(p.z).toBeCloseTo(-0.3 - PANELLING);
  });
  it('lets the camera arm reach to the ceiling of an upper floor, not the ground floor', () => {
    const upper: Bounds = { halfWidth: 4, halfDepth: 4, height: 3, floor: 3.4 };
    expect(castArm({ x: 0, y: 5, z: 0 }, { x: 0, y: 1, z: 0 }, 10, [], upper, 0)).toBeCloseTo(1.4);
  });
  it('arrives at the top clear of the stairwell rail, and the foot clear of the stairs', () => {
    const top = STAIR_PATH[STAIR_PATH.length - 1];
    expect(top.x < WELL.x0 || top.z < WELL.z0).toBe(true);
    expect(STAIRS.foot.z).toBeLessThan(STAIRS.first.z0);
    expect(MIRROR.stand.x).toBeGreaterThan(HALL.x0);
  });
});

describe('turned boxes', () => {
  const open: Bounds = { halfWidth: 10, halfDepth: 10, height: 3 };
  // A 1 m square chair turned 45°: its square bounds reach 0.71 m out, its sides only 0.5 m.
  const chair = boxAt(0, 0, 1, 1, 1, Math.PI / 4);

  it('lets you stand in the corners of its bounds, beside the chair', () => {
    const p = { x: 0.6, z: 0.6 };
    pushOut(p, 0.1, [chair], open);
    expect(p).toEqual({ x: 0.6, z: 0.6 });
  });

  it('pushes you out square to the side you walked into', () => {
    // Just inside the side facing (+x, +z) on the diagonal: out along that diagonal, to 0.5 + r.
    const p = { x: 0.35, z: 0.35 };
    pushOut(p, 0.1, [chair], open);
    expect(Math.hypot(p.x, p.z)).toBeCloseTo(0.6, 5);
    expect(p.x).toBeCloseTo(p.z, 5);
  });

  it('stops the camera at the chair, not its bounds', () => {
    // Along +x through the chair's corner (0.71 m out): reaches it from 2 m out, minus the margin.
    expect(castArm({ x: 2, y: 0.5, z: 0 }, { x: -1, y: 0, z: 0 }, 5, [chair], open, 0)).toBeCloseTo(2 - Math.SQRT1_2, 5);
    // Into the corner of its bounds and no further: there is no chair there to hit, where its
    // square bounds would have stopped the arm at 0.71 m out.
    expect(castArm({ x: 0.6, y: 0.5, z: 2 }, { x: 0, y: 0, z: -1 }, 1.6, [chair], open, 0)).toBeCloseTo(1.6, 5);
  });
});
