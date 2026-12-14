import { Color, DoubleSide, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial, type ColorRepresentation, type Material } from 'three';
import { maps, type Baked, type PBRMaps } from '../textures/bake';
import { TEXTURES, type TextureName } from '../textures';

/** Every surface in the game comes from here, so the look stays consistent. */
export interface Materials {
  readonly floor: Material;
  readonly wallpaper: Material;
  readonly plaster: Material;
  readonly rug: Material;
  /** The hall's runner: its own design, drawn for its own long shape. */
  readonly runner: Material;
  readonly brass: Material;
  readonly iron: Material;
  readonly straw: Material;
  readonly paper: Material;
  readonly bakelite: Material;
  /** The house's outside: brick, and the dressed stone round its doors, windows and corners. */
  readonly brick: Material;
  readonly stone: Material;
  /** Polished or oiled wood in the given colour. */
  wood(color: ColorRepresentation, gloss?: number): Material;
  /** Deep-pile cloth: sofas, curtains, cushions. */
  velvet(color: ColorRepresentation): Material;
  /** Matte pressed cloth: clothes, puppet felt. */
  felt(color: ColorRepresentation): Material;
  /** A surface that gives off light. Values above 1 bloom. */
  glow(color: ColorRepresentation, strength: number): MeshBasicMaterial;
  /**
   * Hands over a texture made elsewhere (the loading worker). A texture is made once, when a
   * material first wants it: from what was handed over, or on the spot if nothing has been yet.
   */
  provide(name: TextureName, pixels: Baked): void;
}

export function createMaterials(): Materials {
  const textures = new Map<TextureName, PBRMaps>();
  const pending = new Map<TextureName, Baked>();
  const tex = (name: TextureName): PBRMaps => {
    let t = textures.get(name);
    if (!t) {
      t = maps(pending.get(name) ?? TEXTURES[name]());
      pending.delete(name);
      textures.set(name, t);
    }
    return t;
  };
  const cache = new Map<string, Material>();
  const cached = <T extends Material>(key: string, make: () => T): T => {
    if (!cache.has(key)) cache.set(key, make());
    return cache.get(key) as T;
  };
  const hex = (c: ColorRepresentation): string => new Color(c).getHexString();

  return {
    get floor() { return cached('floor', () => new MeshStandardMaterial({ ...tex('planks'), color: 0x9a6a44 })); },
    get wallpaper() { return cached('wallpaper', () => new MeshStandardMaterial({ ...tex('damask') })); },
    get plaster() { return cached('plaster', () => new MeshStandardMaterial({ ...tex('plaster'), color: 0x9b8a72 })); },
    get rug() { return cached('rug', () => new MeshStandardMaterial({ ...tex('rug') })); },
    get runner() { return cached('runner', () => new MeshStandardMaterial({ ...tex('runner') })); },
    get brass() { return cached('brass', () => new MeshStandardMaterial({ color: 0xc9a24b, metalness: 1, roughness: 0.3, envMapIntensity: 4 })); },
    get iron() { return cached('iron', () => new MeshStandardMaterial({ color: 0x1c1a18, metalness: 0.8, roughness: 0.5, envMapIntensity: 3 })); },
    get straw() { return cached('straw', () => new MeshStandardMaterial({ ...tex('straw'), color: 0xe6d3a0 })); },
    get paper() { return cached('paper', () => new MeshStandardMaterial({ color: 0xede0c4, roughness: 0.9 })); },
    get bakelite() { return cached('bakelite', () => new MeshPhysicalMaterial({ color: 0x15100d, roughness: 0.25, clearcoat: 0.6, clearcoatRoughness: 0.2, envMapIntensity: 3 })); },
    get brick() { return cached('brick', () => new MeshStandardMaterial({ ...tex('brick') })); },
    // Portland stone: the plaster's grain, paler and cooler.
    get stone() { return cached('stone', () => new MeshStandardMaterial({ ...tex('plaster'), color: 0xc9c2b2, roughness: 1 })); },
    wood: (color, gloss = 0.5) =>
      cached(`wood:${hex(color)}:${gloss}`, () =>
        new MeshStandardMaterial({ ...tex('grain'), color, roughness: 1.35 - gloss * 0.7, envMapIntensity: 1 + gloss * 2 })),
    velvet: (color) =>
      cached(`velvet:${hex(color)}`, () => {
        const sheen = new Color(color).lerp(new Color(0xffffff), 0.45);
        return new MeshPhysicalMaterial({ ...tex('pile'), color, sheen: 1, sheenColor: sheen, sheenRoughness: 0.45, side: DoubleSide });
      }),
    felt: (color) =>
      cached(`felt:${hex(color)}`, () => {
        const sheen = new Color(color).lerp(new Color(0xffffff), 0.3);
        return new MeshPhysicalMaterial({ ...tex('woven'), color, sheen: 0.6, sheenColor: sheen, sheenRoughness: 0.7 });
      }),
    glow: (color, strength) => {
      const m = new MeshBasicMaterial({ color: new Color(color).multiplyScalar(strength) });
      m.toneMapped = true;
      return m;
    },
    provide(name, pixels) {
      if (!textures.has(name)) pending.set(name, pixels);
    },
  };
}
