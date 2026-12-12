import { BufferAttribute, BufferGeometry, LatheGeometry, Mesh, Vector2, type Material, type Object3D } from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/**
 * Rewrites UVs by projecting along each face's dominant axis, in metres.
 * Every prop then shares one texel density, whatever its size.
 */
export function worldUV<T extends BufferGeometry>(geometry: T, metresPerTile = 1): T {
  const pos = geometry.getAttribute('position');
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
  const nor = geometry.getAttribute('normal');
  const uv = new Float32Array(pos.count * 2);
  const s = 1 / metresPerTile;
  for (let i = 0; i < pos.count; i++) {
    const ax = Math.abs(nor.getX(i)), ay = Math.abs(nor.getY(i)), az = Math.abs(nor.getZ(i));
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (ay >= ax && ay >= az) { uv[i * 2] = x * s; uv[i * 2 + 1] = z * s; }
    else if (ax >= az) { uv[i * 2] = z * s; uv[i * 2 + 1] = y * s; }
    else { uv[i * 2] = x * s; uv[i * 2 + 1] = y * s; }
  }
  geometry.setAttribute('uv', new BufferAttribute(uv, 2));
  return geometry;
}

/** A box with rounded edges and world-space UVs. */
export function rbox(w: number, h: number, d: number, radius = 0.015, tile = 1): RoundedBoxGeometry {
  const r = Math.min(radius, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
  // Fat, soft edges (cushions) get a rounder bevel than thin trim.
  return worldUV(new RoundedBoxGeometry(w, h, d, r > 0.04 ? 4 : r > 0.012 ? 2 : 1, r), tile);
}

/** A turned shape from a profile of [radius, height] points. */
export function turned(profile: [number, number][], segments = 24): LatheGeometry {
  return new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), segments);
}

export interface Place {
  x?: number; y?: number; z?: number;
  rx?: number; ry?: number; rz?: number;
  cast?: boolean; receive?: boolean;
}

/** Creates a shadowed mesh and adds it to `parent`. */
export function add(parent: Object3D, geometry: BufferGeometry, material: Material, p: Place = {}): Mesh {
  const m = new Mesh(geometry, material);
  m.position.set(p.x ?? 0, p.y ?? 0, p.z ?? 0);
  m.rotation.set(p.rx ?? 0, p.ry ?? 0, p.rz ?? 0);
  m.castShadow = p.cast ?? true;
  m.receiveShadow = p.receive ?? true;
  parent.add(m);
  return m;
}

/** Hanging cloth with vertical folds, `width` wide when gathered. Hangs from y = 0 downward. */
export function drape(width: number, height: number, folds: number, depth = 0.06): BufferGeometry {
  const sx = folds * 10, sy = 8;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= sy; j++) {
    const t = j / sy;
    for (let i = 0; i <= sx; i++) {
      const s = i / sx;
      const phase = s * folds * Math.PI * 2;
      const flare = 0.75 + 0.25 * t;
      pos.push((s - 0.5) * width * flare, -t * height, Math.sin(phase) * depth * (0.5 + 0.5 * t) + Math.sin(phase * 0.37 + 1) * depth * 0.3);
      uv.push(s * width * 2.2, t * height);
    }
  }
  for (let j = 0; j < sy; j++) for (let i = 0; i < sx; i++) {
    const a = j * (sx + 1) + i, b = a + 1, c = a + sx + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
