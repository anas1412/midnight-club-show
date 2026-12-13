import { DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, RGBAFormat, SRGBColorSpace, type Texture } from 'three';

/** One texel of a generated surface. Colour channels are 0..1 in sRGB. */
export interface Texel {
  r: number; g: number; b: number;
  /** Height 0..1, used to derive the normal map. */
  h: number;
  /** Roughness 0..1. */
  rough: number;
}

export interface PBRMaps {
  map: Texture;
  normalMap: Texture;
  roughnessMap: Texture;
}

function finish(data: Uint8Array, size: number, srgb: boolean): Texture {
  const tex = new DataTexture(data, size, size, RGBAFormat);
  tex.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/**
 * The pixels of a generated surface, before they are textures: plain arrays, so the work can be
 * done in a worker and handed over without copying.
 */
export interface Baked {
  size: number;
  colour: Uint8Array;
  normal: Uint8Array;
  rough: Uint8Array;
}

/** Turns baked pixels into the three maps a material takes. */
export function maps(b: Baked): PBRMaps {
  return { map: finish(b.colour, b.size, true), normalMap: finish(b.normal, b.size, false), roughnessMap: finish(b.rough, b.size, false) };
}

/**
 * Generates the pixels of colour, normal and roughness maps from one function of (u, v).
 * The function must tile (unless the maps are used once, unrepeated).
 */
export function bake(size: number, fn: (u: number, v: number, out: Texel) => void, normalStrength = 2): Baked {
  const n = size * size;
  const colour = new Uint8Array(n * 4), normal = new Uint8Array(n * 4), rough = new Uint8Array(n * 4);
  const height = new Float32Array(n);
  const t: Texel = { r: 0, g: 0, b: 0, h: 0, rough: 0.5 };
  const to8 = (v: number): number => (v <= 0 ? 0 : v >= 1 ? 255 : (v * 255) | 0);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      fn((x + 0.5) / size, (y + 0.5) / size, t);
      colour[i * 4] = to8(t.r); colour[i * 4 + 1] = to8(t.g); colour[i * 4 + 2] = to8(t.b); colour[i * 4 + 3] = 255;
      // glTF convention: roughness in green, metalness in blue.
      rough[i * 4] = 255; rough[i * 4 + 1] = to8(t.rough); rough[i * 4 + 2] = 0; rough[i * 4 + 3] = 255;
      height[i] = t.h;
    }
  }
  const scale = normalStrength * (size / 256);
  for (let y = 0; y < size; y++) {
    const yu = ((y + size - 1) % size) * size, yd = ((y + 1) % size) * size;
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const dx = (height[y * size + ((x + 1) % size)] - height[y * size + ((x + size - 1) % size)]) * scale;
      const dy = (height[yd + x] - height[yu + x]) * scale;
      const inv = 1 / Math.hypot(dx, dy, 1);
      normal[i * 4] = to8(-dx * inv * 0.5 + 0.5); normal[i * 4 + 1] = to8(-dy * inv * 0.5 + 0.5);
      normal[i * 4 + 2] = to8(inv * 0.5 + 0.5); normal[i * 4 + 3] = 255;
    }
  }
  return { size, colour, normal, rough };
}
