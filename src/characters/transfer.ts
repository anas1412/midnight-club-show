import { BufferAttribute, BufferGeometry } from 'three';
import type { BuiltCharacter } from './body';

type TypedArray = Float32Array | Uint32Array | Uint16Array | Uint8Array | Int16Array | Int8Array | Int32Array;

/** A geometry as plain arrays, which can cross to and from a worker. */
interface PackedGeometry {
  index: TypedArray | null;
  attributes: Record<string, { array: TypedArray; itemSize: number; normalized: boolean }>;
}

export type PackedCharacter = Omit<BuiltCharacter, 'skin' | 'fur' | 'garments' | 'trims'> & {
  skin: PackedGeometry;
  fur: PackedGeometry;
  garments: PackedGeometry[];
  trims: (Omit<BuiltCharacter['trims'][number], 'geometry'> & { geometry: PackedGeometry })[];
};

function pack(g: BufferGeometry, buffers: Set<ArrayBufferLike>): PackedGeometry {
  const attributes: PackedGeometry['attributes'] = {};
  for (const [name, a] of Object.entries(g.attributes)) {
    const attr = a as BufferAttribute;
    if (!attr.isBufferAttribute) throw new Error(`Cannot hand over attribute ${name}`);
    attributes[name] = { array: attr.array as TypedArray, itemSize: attr.itemSize, normalized: attr.normalized };
    buffers.add(attr.array.buffer);
  }
  const index = g.index ? (g.index.array as TypedArray) : null;
  if (index) buffers.add(index.buffer);
  return { index, attributes };
}

function unpack(p: PackedGeometry): BufferGeometry {
  const g = new BufferGeometry();
  for (const [name, a] of Object.entries(p.attributes)) g.setAttribute(name, new BufferAttribute(a.array, a.itemSize, a.normalized));
  if (p.index) g.setIndex(new BufferAttribute(p.index, 1));
  return g;
}

/** A guest's built meshes as plain arrays, and the buffers to hand over rather than copy. */
export function packCharacter(b: BuiltCharacter): { packed: PackedCharacter; transfer: ArrayBuffer[] } {
  const buffers = new Set<ArrayBufferLike>();
  const packed: PackedCharacter = {
    ...b,
    skin: pack(b.skin, buffers),
    fur: pack(b.fur, buffers),
    garments: b.garments.map((g) => pack(g, buffers)),
    trims: b.trims.map((t) => ({ ...t, geometry: pack(t.geometry, buffers) })),
  };
  return { packed, transfer: [...buffers] as ArrayBuffer[] };
}

export function unpackCharacter(p: PackedCharacter): BuiltCharacter {
  return {
    ...p,
    skin: unpack(p.skin),
    fur: unpack(p.fur),
    garments: p.garments.map(unpack),
    trims: p.trims.map((t) => ({ ...t, geometry: unpack(t.geometry) })),
  };
}
