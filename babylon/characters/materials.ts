// The guests' own materials, native PBRMaterial set up with the values the Phase 0 conversion notes (docs/BABYLON_PLAN.md) (verified)
// produces from the game's three.js materials (characters/fur.ts, clothes.ts, character.ts,
// face.ts, cast/*.ts):
// - three's colours are sRGB hex read into linear values: here, Color3 with the exact sRGB curve.
// - Standard/Physical: metallic (three's default 0), roughness.
// - Lambert: metallic 0, roughness 1, metallicF0Factor 0 (no specular), lit by the environment like the rest.
// - Environment: three.js r187 replaces every material's envMapIntensity with scene.environmentIntensity when the material has no envMap of its own and the scene has an environment (WebGLRenderer.js, Standard, Physical and Lambert alike), and no game material has its own: so each Babylon material takes the environment at 1, and the scene's environmentIntensity sets the strength for all.
// - Sheen and clearcoat as Babylon's sheen and clearCoat; maxSimultaneousLights 8.
// - Side: Double is no culling with two-sided lighting; Back culls the front faces instead.
// Accessory and body-part cloths that the game takes from its material library (straw, felt,
// velvet, paper) come in through WardrobeMaterials, so either library can supply them.
import { Color3, PBRMaterial, type Material, type Scene } from '@babylonjs/core';

/** The library materials the wardrobe and the species use: satisfied by the game's library ported to Babylon (babylon/render). */
export interface WardrobeMaterials {
  readonly straw: Material;
  readonly paper: Material;
  readonly brass: Material;
  readonly bakelite: Material;
  felt(color: number): Material;
  velvet(color: number): Material;
}

/** An sRGB hex colour as the linear colour three.js would have used. */
export function linear(hex: number): Color3 {
  return Color3.FromHexString(`#${hex.toString(16).padStart(6, '0')}`).toLinearSpace(true);
}

function pbr(name: string, scene: Scene): PBRMaterial {
  const m = new PBRMaterial(name, scene);
  m.maxSimultaneousLights = 8;
  m.metallic = 0;
  m.roughness = 1;
  return m;
}

/** three's MeshStandardMaterial: `color`, `roughness`, metalness 0. */
export function standard(name: string, scene: Scene, color: Color3, roughness: number): PBRMaterial {
  const m = pbr(name, scene);
  m.albedoColor = color;
  m.roughness = roughness;
  return m;
}

/** three's MeshPhysicalMaterial with a clear coat. */
export function glossy(name: string, scene: Scene, color: Color3, roughness: number, clearcoat: number, clearcoatRoughness: number): PBRMaterial {
  const m = standard(name, scene, color, roughness);
  m.clearCoat.isEnabled = true;
  m.clearCoat.intensity = clearcoat;
  m.clearCoat.roughness = clearcoatRoughness;
  return m;
}

/** Drawn from both sides, lit on both (three's DoubleSide). */
export function doubleSided(m: PBRMaterial): PBRMaterial {
  m.backFaceCulling = false;
  m.twoSidedLighting = true;
  return m;
}

/** Skin and fur (fur.ts furMaterial()): three's Lambert with vertex colours, the cheapest lit shading. */
export function furry(name: string, scene: Scene): PBRMaterial {
  const m = pbr(name, scene);
  m.albedoColor = Color3.White();
  m.metallicF0Factor = 0;
  return m;
}

/** The outside of a garment (clothes.ts clothMaterial()): a soft sheen; the ClothPlugin adds creases, seams and stripes. */
export function cloth(name: string, scene: Scene, color: number): PBRMaterial {
  const c = linear(color);
  const m = standard(name, scene, c, 0.92);
  m.sheen.isEnabled = true;
  m.sheen.intensity = 0.7;
  m.sheen.roughness = 0.6;
  // three lerps the sheen toward white in linear space.
  m.sheen.color = Color3.Lerp(c, Color3.White(), 0.35);
  return m;
}

/** The inside of a garment (clothes.ts liningMaterial()): darker, drawn from the back only. */
export function lining(name: string, scene: Scene, color: number): PBRMaterial {
  const m = standard(name, scene, linear(color).scale(0.55), 0.95);
  m.backFaceCulling = true;
  m.cullBackFaces = false;
  m.twoSidedLighting = true;
  return m;
}

/** Collars and lapels (character.ts): a lapel is a shade darker, as cloth turned back on itself. */
export function trim(name: string, scene: Scene, color: number, collar: boolean): PBRMaterial {
  return doubleSided(standard(name, scene, linear(color).scale(collar ? 1 : 0.86), 0.85));
}

/** Buttons (character.ts). */
export function button(name: string, scene: Scene, color: number): PBRMaterial {
  return glossy(name, scene, linear(color), 0.35, 0.6, 0.3);
}
