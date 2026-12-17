// The game's material library (src/render/materials/library.ts) as Babylon PBR materials, with the
// conversions the Phase 0 conversion notes (docs/BABYLON_PLAN.md) established against both engines' shader sources:
// - three's Standard / Physical → PBRMaterial; Lambert → PBR, metallic 0, roughness 1, no specular
//   (metallicF0Factor 0), but lit by the environment like the rest; Basic → unlit PBR.
// - Colours: three keeps colours linear (a hex is sRGB, converted exactly); so do these.
// - Normal maps are OpenGL style (+Y up): Babylon reads them with Y inverted in a right-handed scene.
// - Roughness maps are glTF packed: roughness in green, metalness in blue, times the scalars.
// - Environment: three.js r187 replaces every material's envMapIntensity with scene.environmentIntensity when the material has no envMap of its own and the scene has an environment (WebGLRenderer.js, Standard, Physical and Lambert alike), and no game material has its own: so each Babylon material takes the environment at 1, and the scene's environmentIntensity sets the strength for all.
// - Sheen and clearcoat map one to one.
// The surfaces' textures are drawn on the GPU (render/textures.ts).
import { Color3, PBRMaterial, type BaseTexture, type Material, type Scene } from '@babylonjs/core';
import { surfaceMaps, type SurfaceMaps, type SurfaceName } from './textures';

/** A colour as the game writes one: a hex number or '#rrggbb'. */
export type ColorLike = number | string;

/** three's Color.set(hex): the sRGB hex as a linear colour, converted exactly. */
export function lin(c: ColorLike): Color3 {
  const hex = typeof c === 'number' ? `#${c.toString(16).padStart(6, '0')}` : c;
  return Color3.FromHexString(hex).toLinearSpace(true);
}

/** A colour moved `t` of the way to white as the eye sees it (mixed in sRGB, as picked), in linear space. */
export function paler(c: ColorLike, t: number): Color3 {
  return Color3.Lerp(lin(c).toGammaSpace(true), Color3.White(), t).toLinearSpace(true);
}

/** A three.js material's settings, as far as the house uses them. Colours are linear. */
export interface Look {
  color?: Color3;
  maps?: SurfaceMaps;
  /** A colour map without the rest (canvas pictures). */
  map?: BaseTexture;
  metalness?: number;
  roughness?: number;
  emissive?: Color3;
  emissiveIntensity?: number;
  emissiveMap?: BaseTexture;
  sheen?: { intensity: number; color: Color3; roughness: number };
  clearcoat?: { intensity: number; roughness: number };
  side?: 'front' | 'back' | 'double';
  /** three's MeshLambertMaterial. */
  lambert?: boolean;
  /** three's MeshBasicMaterial: unlit, its colour the pixel's. */
  basic?: boolean;
}

/** One PBR material with the look of a three.js material of the same settings. */
export function pbr(scene: Scene, name: string, l: Look): PBRMaterial {
  const p = new PBRMaterial(name, scene);
  p.maxSimultaneousLights = 8;
  p.albedoColor = l.color?.clone() ?? Color3.White();
  const map = l.maps?.map ?? l.map;
  if (map) p.albedoTexture = map;
  if (l.basic) {
    p.unlit = true;
    // Unlit uses no light, but Babylon still writes every light reaching the mesh into its shader:
    // each set of lights was a pipeline of its own (measured: six unlit pipelines, one to three
    // lights each, about 0.4 s each to build while loading). Lighting off: one shader for them all.
    p.disableLighting = true;
  } else {
    p.metallic = l.lambert ? 0 : l.metalness ?? 0;
    p.roughness = l.lambert ? 1 : l.roughness ?? 1;
    if (l.maps) {
      p.bumpTexture = l.maps.normalMap;
      p.bumpTexture.level = 1;
      p.invertNormalMapX = false; p.invertNormalMapY = true;
      p.metallicTexture = l.maps.roughnessMap;
      p.useRoughnessFromMetallicTextureGreen = true;
      p.useMetallnessFromMetallicTextureBlue = true;
      p.useRoughnessFromMetallicTextureAlpha = false;
      p.useAmbientOcclusionFromMetallicTextureRed = false;
    }
    // Babylon's own intensity, not baked into the colour: a later change to emissiveIntensity then scales the real colour.
    p.emissiveColor = l.emissive ?? Color3.Black();
    p.emissiveIntensity = l.emissiveIntensity ?? 1;
    if (l.emissiveMap) p.emissiveTexture = l.emissiveMap;
    // The environment's strength is the scene's alone (see the note at the top): the library's envMapIntensity has no effect in the game.
    p.environmentIntensity = 1;
    if (l.lambert) p.metallicF0Factor = 0;
    if (l.sheen) {
      p.sheen.isEnabled = true;
      p.sheen.intensity = l.sheen.intensity;
      p.sheen.color = l.sheen.color;
      p.sheen.roughness = l.sheen.roughness;
      // The sheen takes its light from the cloth's colour rather than adding to it (glTF
      // KHR_materials_sheen): without this a grazing view washes the cloth grey.
      p.sheen.albedoScaling = true;
    }
    if (l.clearcoat) {
      p.clearCoat.isEnabled = true;
      p.clearCoat.intensity = l.clearcoat.intensity;
      p.clearCoat.roughness = l.clearcoat.roughness;
    }
  }
  if (l.side === 'double') { p.backFaceCulling = false; p.twoSidedLighting = true; }
  if (l.side === 'back') { p.backFaceCulling = true; p.cullBackFaces = false; p.twoSidedLighting = true; }
  return p;
}

/** Every surface in the house comes from here, so the look stays consistent (library.ts). */
export interface Materials {
  readonly floor: PBRMaterial;
  readonly wallpaper: PBRMaterial;
  readonly plaster: PBRMaterial;
  readonly rug: PBRMaterial;
  /** The hall's runner: its own design, drawn for its own long shape. */
  readonly runner: PBRMaterial;
  readonly brass: PBRMaterial;
  readonly iron: PBRMaterial;
  readonly straw: PBRMaterial;
  readonly paper: PBRMaterial;
  readonly bakelite: PBRMaterial;
  /** The house's outside: brick, and the dressed stone round its doors, windows and corners. */
  readonly brick: PBRMaterial;
  readonly stone: PBRMaterial;
  /** Polished or oiled wood in the given colour. */
  wood(color: ColorLike, gloss?: number): PBRMaterial;
  /** Deep-pile cloth: sofas, curtains, cushions. */
  velvet(color: ColorLike): PBRMaterial;
  /** Matte pressed cloth: clothes, puppet felt. */
  felt(color: ColorLike): PBRMaterial;
  /** A surface that gives off light (unlit). Values above 1 bloom. A new material every call: its owner changes it. */
  glow(color: ColorLike, strength: number): PBRMaterial;
  /** Every shared material made so far. */
  readonly all: Material[];
}

/** The generated surfaces, each drawn once, on first ask: shared by every material library made from it. */
export type Surfaces = (name: SurfaceName) => SurfaceMaps;
export function surfaces(scene: Scene): Surfaces {
  const textures = new Map<SurfaceName, SurfaceMaps>();
  return (name) => {
    let t = textures.get(name);
    if (!t) { t = surfaceMaps(scene, name); textures.set(name, t); }
    return t;
  };
}

/**
 * A library of materials, each made once on first ask. Two libraries share nothing but `tex`'s
 * textures: each room of the house has its own, so it can be lit by its own bounce (world/bounce.ts).
 */
export function createMaterials(scene: Scene, tex: Surfaces = surfaces(scene)): Materials {
  const cache = new Map<string, PBRMaterial>();
  const cached = (key: string, make: () => PBRMaterial): PBRMaterial => {
    let m = cache.get(key);
    if (!m) { m = make(); cache.set(key, m); }
    return m;
  };
  const key = (c: ColorLike): string => lin(c).toHexString();
  const make = (name: string, l: Look): PBRMaterial => pbr(scene, name, l);

  return {
    get floor() { return cached('floor', () => make('floor', { maps: tex('planks'), color: lin(0x9a6a44) })); },
    get wallpaper() { return cached('wallpaper', () => make('wallpaper', { maps: tex('damask') })); },
    get plaster() { return cached('plaster', () => make('plaster', { maps: tex('plaster'), color: lin(0x9b8a72) })); },
    get rug() { return cached('rug', () => make('rug', { maps: tex('rug') })); },
    get runner() { return cached('runner', () => make('runner', { maps: tex('runner') })); },
    get brass() { return cached('brass', () => make('brass', { color: lin(0xc9a24b), metalness: 1, roughness: 0.3})); },
    get iron() { return cached('iron', () => make('iron', { color: lin(0x1c1a18), metalness: 0.8, roughness: 0.5})); },
    get straw() { return cached('straw', () => make('straw', { maps: tex('straw'), color: lin(0xe6d3a0) })); },
    get paper() { return cached('paper', () => make('paper', { color: lin(0xede0c4), roughness: 0.9 })); },
    get bakelite() { return cached('bakelite', () => make('bakelite', { color: lin(0x15100d), roughness: 0.25, clearcoat: { intensity: 0.6, roughness: 0.2 }})); },
    get brick() { return cached('brick', () => make('brick', { maps: tex('brick') })); },
    // Portland stone: the plaster's grain, paler and cooler.
    get stone() { return cached('stone', () => make('stone', { maps: tex('plaster'), color: lin(0xc9c2b2), roughness: 1 })); },
    wood: (color, gloss = 0.5) => cached(`wood:${key(color)}:${gloss}`, () =>
      make(`wood ${key(color)}`, { maps: tex('grain'), color: lin(color), roughness: 1.35 - gloss * 0.7})),
    velvet: (color) => cached(`velvet:${key(color)}`, () => {
      const sheen = paler(color, 0.45);
      return make(`velvet ${key(color)}`, { maps: tex('pile'), color: lin(color), sheen: { intensity: 1, color: sheen, roughness: 0.45 }, side: 'double' });
    }),
    felt: (color) => cached(`felt:${key(color)}`, () => {
      const sheen = paler(color, 0.3);
      return make(`felt ${key(color)}`, { maps: tex('woven'), color: lin(color), sheen: { intensity: 0.6, color: sheen, roughness: 0.7 } });
    }),
    glow: (color, strength) => make('glow', { basic: true, color: lin(color).scale(strength) }),
    get all() { return [...cache.values()]; },
  };
}
