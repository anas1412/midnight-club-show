import { ImageBitmapLoader, SRGBColorSpace, Texture } from 'three';

/**
 * Fetches photographs (paintings, carpets) and makes each a colour texture: decoded off this thread
 * (ImageBitmapLoader), flipped there as three's textures expect, so both backends show it the right
 * way up. `files` maps each name to its path under the site's base.
 */
export async function loadPhotos<N extends string>(base: string, files: Record<N, string>): Promise<Record<N, Texture>> {
  const loader = new ImageBitmapLoader().setOptions({ imageOrientation: 'flipY' });
  const names = Object.keys(files) as N[];
  const images = await Promise.all(names.map((name) => loader.loadAsync(`${base}${files[name]}`)));
  const out = {} as Record<N, Texture>;
  names.forEach((name, i) => {
    const tex = new Texture(images[i]);
    tex.flipY = false;
    tex.colorSpace = SRGBColorSpace;
    // Seen at a slant, on walls and floors: filtered across the slant, not smeared.
    tex.anisotropy = 8;
    tex.needsUpdate = true;
    out[name] = tex;
  });
  return out;
}
