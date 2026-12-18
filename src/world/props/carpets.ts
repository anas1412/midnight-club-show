import { BoxGeometry, MeshStandardMaterial, type Group, type Texture } from 'three';
import { add } from '../../render/geometry';
import { loadPhotos } from '../../render/photos';

// The house's carpets: photographs of real ones, laid at their own proportions. Both are in the
// public domain (The Metropolitan Museum of Art, Open Access, isPublicDomain checked 2026-12-18),
// cropped to the carpet's edge, the cinema's turned to lie along the room.

export const CARPETS = {
  /** Vase Carpet, Iran, 17th century, 2.08 × 1.47 m (Met 452187): crimson field, a lobed star medallion, navy border. */
  rug: { file: 'carpets/cinema-rug.jpg', aspect: 1.432 },
  /** Harshang Carpet, northwestern Iran or the Caucasus, 19th century, 6.96 × 2.69 m (Met 452024): navy field, rust border. */
  runner: { file: 'carpets/hall-runner.jpg', aspect: 2.559 },
} as const;
export type Carpet = keyof typeof CARPETS;
export type CarpetImages = Record<Carpet, Texture>;

/** Every carpet's photograph, loaded before the rooms are built. */
export function loadCarpets(base: string): Promise<CarpetImages> {
  return loadPhotos(base, { rug: CARPETS.rug.file, runner: CARPETS.runner.file });
}

/**
 * Lays a carpet `width` across (x) in `parent`, as long (z, or x if `lengthwise`) as its photograph
 * says, at (x, z). Wool: no sheen. Returns its length.
 */
export function carpet(parent: Group, images: CarpetImages, which: Carpet, width: number, at: { x: number; z: number; lengthwise?: boolean }): number {
  const length = width * CARPETS[which].aspect;
  const wool = new MeshStandardMaterial({ map: images[which], roughness: 0.95 });
  // The photograph's long side is its height (runner) or its width (the rug, turned): the box's top face maps it straight on.
  const [sx, sz] = at.lengthwise ? [length, width] : [width, length];
  add(parent, new BoxGeometry(sx, 0.016, sz), wool, { x: at.x, y: 0.008, z: at.z, cast: false });
  return length;
}
