import { describe, expect, it } from 'vitest';
import { CAST } from '../src/characters/cast';

describe.each(CAST.map((make) => make()))('$name', (spec) => {
  const bones = new Set(spec.bones.map((b) => b.name));

  it('has a skeleton with unique bones and known parents', () => {
    expect(bones.size).toBe(spec.bones.length);
    for (const b of spec.bones) if (b.parent !== null) expect(bones.has(b.parent), `${b.name} -> ${b.parent}`).toBe(true);
  });

  it('attaches every body and clothing shape to a bone that exists', () => {
    const prims = [...spec.body, ...spec.garments.flatMap((g) => g.prims)];
    for (const p of prims) expect(bones.has(p.bone), `${p.name} -> ${p.bone}`).toBe(true);
  });

  it('has the bones the animator drives', () => {
    for (const side of ['L', 'R']) for (const part of ['arm', 'fore', 'hand', 'thigh', 'shin', 'foot']) expect(bones.has(part + side)).toBe(true);
    for (let i = 0; i < spec.tailBones; i++) expect(bones.has(`tail${i}`)).toBe(true);
  });

  it('stands with its feet on the floor', () => {
    expect(spec.legs.thigh + spec.legs.shin + spec.legs.ankle).toBeCloseTo(spec.bones.find((b) => b.name === 'thighL')!.pos[1], 5);
  });
});
