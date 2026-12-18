import {
  ClampToEdgeWrapping, Color, DataTexture, DoubleSide, FloatType, HalfFloatType, IrradianceNode, LinearFilter, MeshLambertNodeMaterial,
  OrthographicCamera, RenderTarget, RGBAFormat, type Light, type Material, type Mesh, type Node, type NodeBuilder, type NodeMaterial, type Object3D, type Scene, type WebGPURenderer,
} from 'three/webgpu';
import { lights, normalize, normalViewGeometry, texture, uniform, uv, vec3, vec4 } from 'three/tsl';
import { DataUtils } from 'three';
import { unwrap, PAD, type Atlas } from './lightmap-uv';

/**
 * The house's light, baked. The still surfaces of each room (the merged meshes, render/merge.ts) are
 * laid out in one texture, an atlas (lightmap-uv.ts), and the light of the room's own lamps is drawn
 * into it once, shadows and all, ahead of time (`?bakeLight=1` on the dev server). In play those
 * surfaces read their light from it: the lamps are not worked out for them again, frame after frame.
 * What still changes stays live: the soft fill and environment light, the screen's spill, and the
 * guests, lit by every lamp as before.
 *
 * A texel holds the fixed lights' irradiance in rgb, and in alpha the dimmable lamps' (the cinema's
 * floor lamps, dimmed for the film), as a number of lamp-coloured units: their light is
 * `alpha × LAMP colour × dimmer`, so they dim without being baked again.
 */

/** How far up the dimmable lamps are now, 0..1 (1 = as baked). Set every frame. */
export const dimmer = uniform(1);

/** Texels per metre: indoors about 6 cm, finer than a lamp's soft pool; the street, seen from further off, 12 cm. */
export const DENSITY = { hall: 16, cinema: 16, street: 8 } as const;
export type RoomName = keyof typeof DENSITY;

/** One room's still surfaces, laid out in one atlas. */
export interface LightRoom {
  name: RoomName;
  meshes: Mesh[];
  atlas: Atlas;
}

/** A surface the bake can light: still, single lit material, opaque, unindexed (merged). */
function bakeable(m: Mesh): boolean {
  const mat = m.material as Material & { isMeshStandardMaterial?: boolean };
  if (!m.isMesh || Array.isArray(m.material) || 'isSkinnedMesh' in m || 'isInstancedMesh' in m) return false;
  if (!mat.isMeshStandardMaterial || mat.transparent || m.geometry.index) return false;
  for (let o: Object3D | null = m; o; o = o.parent) if (o.userData.dynamic || o.userData.noAO) return false;
  return true;
}

/** Lays out the still surfaces under `roots` in one atlas (each mesh gets `uv1`). */
export function prepareRoom(name: RoomName, roots: Object3D[]): LightRoom {
  const meshes: Mesh[] = [];
  for (const root of roots) root.traverse((o) => { if (bakeable(o as Mesh)) meshes.push(o as Mesh); });
  return { name, meshes, atlas: unwrap(meshes, DENSITY[name]) };
}

// ---------------------------------------------------------------------------------------------
// Baking
// ---------------------------------------------------------------------------------------------

/** The layer only the bake's camera sees: the atlas being drawn. */
const BAKE_LAYER = 3;

/**
 * Draws one room's atlas lit by the lights as they are now: each surface drawn flat at its place in
 * the atlas, lit where it really is (its world position and normal), shadows included. Returns the
 * irradiance (rgb) and, in alpha, 1 where a surface is.
 */
/**
 * Lambert, drawn into the light atlas: each triangle lands at its lightmap UV, and is lit where it is in
 * the house. Placed by setupVertex, not vertexNode: with a vertexNode three rebuilds the fragment's view
 * position from clip space (accessors/Position.js positionView), which here is the atlas, so every
 * texel would see the lights from its place in the atlas instead of its place in the room.
 */
class AtlasPaint extends MeshLambertNodeMaterial {
  override setupVertex(builder: NodeBuilder): Node {
    super.setupVertex(builder);
    const at = uv(1);
    return vec4(at.x.mul(2).sub(1), at.y.mul(-2).add(1), 0, 1);
  }
}

async function drawAtlas(renderer: WebGPURenderer, scene: Scene, room: LightRoom): Promise<Float32Array> {
  const { width, height } = room.atlas;
  // Pure diffuse, white: what comes out is the light arriving, over pi (three's Lambert term).
  const paint = new AtlasPaint({ side: DoubleSide });
  // The surface's own normal on both faces: laid flat in the atlas, a face may be drawn from behind.
  paint.normalNode = normalize(normalViewGeometry);
  const target = new RenderTarget(width, height, { type: FloatType, format: RGBAFormat, depthBuffer: false });
  const camera = new OrthographicCamera();
  camera.layers.set(BAKE_LAYER);
  const kept = room.meshes.map((m) => ({ m, material: m.material, culled: m.frustumCulled }));
  for (const m of room.meshes) { m.material = paint; m.frustumCulled = false; m.layers.enable(BAKE_LAYER); }
  const clear = renderer.getClearColor(new Color()), clearAlpha = renderer.getClearAlpha();
  renderer.setClearColor(0x000000, 0);
  renderer.setRenderTarget(target);
  try {
    // Twice: the first draw builds the pipelines and the shadow maps.
    renderer.render(scene, camera);
    renderer.render(scene, camera);
    const px = await renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height) as Float32Array;
    return Float32Array.from(px);
  } finally {
    renderer.setRenderTarget(null);
    renderer.setClearColor(clear, clearAlpha);
    for (const { m, material, culled } of kept) { m.material = material; m.frustumCulled = culled; m.layers.disable(BAKE_LAYER); }
    target.dispose();
    paint.dispose();
  }
}

/**
 * Spreads each covered texel's light into the empty texels round it, `steps` times: the margin round
 * every chart (lightmap-uv.ts PAD) takes its edge's light, so bilinear sampling never reads black.
 */
function dilate(px: Float32Array, covered: Uint8Array, w: number, h: number, steps: number): void {
  for (let s = 0; s < steps; s++) {
    const grow: number[] = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (covered[i]) continue;
        const sum = [0, 0, 0, 0];
        let n = 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h || !covered[ny * w + nx]) continue;
          for (let c = 0; c < 4; c++) sum[c] += px[(ny * w + nx) * 4 + c];
          n++;
        }
        if (n) { for (let c = 0; c < 4; c++) px[i * 4 + c] = sum[c] / n; grow.push(i); }
      }
    }
    for (const i of grow) covered[i] = 1;
  }
}

/** The lights a room is baked with: `fixed` in rgb, `dimmable` (all of one colour) in alpha. */
export interface BakeLights {
  /** Every light in the house, each set back as it was after the bake. */
  all: Light[];
  fixed: BakeLight[];
  dimmable: BakeLight[];
}
/**
 * A light the bake turns on, at `intensity`. It casts shadows unless `shadow` is false: the bulbs
 * of the fittings, whose shades shape their light, and of which there are more than a pass can hold
 * shadow maps for.
 */
export interface BakeLight { light: Light; intensity: number; shadow?: boolean }

/**
 * Waits for the renderer's next frame. A light's uniforms (its colour times intensity, where it is)
 * are written once a frame, at the first drawing that frame that uses them (three's
 * AnalyticLightNode, NodeUpdateType.FRAME), so lights changed for a pass reach its drawing only in
 * a frame begun after the change; drawn at once, it would show the lights as they were before.
 */
async function nextFrame(renderer: WebGPURenderer): Promise<void> {
  const was = renderer.info.frame;
  while (renderer.info.frame === was) await new Promise((done) => requestAnimationFrame(done));
}

/**
 * Bakes one room: its fixed lights, then its dimmable ones, every other light off and every light
 * casting shadows. Returns the room's file (gzipped header and half-float texels).
 */
export async function bakeRoom(renderer: WebGPURenderer, scene: Scene, room: LightRoom, set: BakeLights): Promise<ArrayBuffer> {
  const was = set.all.map((l) => ({ l, intensity: l.intensity, cast: l.castShadow }));
  const environment = scene.environment;
  scene.environment = null;
  // A light lights a drawing only when its camera sees the light's layer.
  for (const l of set.all) l.layers.enable(BAKE_LAYER);
  const pass = async (on: BakeLight[]): Promise<Float32Array | null> => {
    if (on.length === 0) return null;
    for (const l of set.all) l.intensity = 0;
    for (const { light, intensity, shadow: casts = true } of on) {
      light.intensity = intensity;
      light.castShadow = casts;
      // The shadow is cast by every solid thing in the house, whatever the bake's own camera sees.
      const { shadow } = light as Light & { shadow?: { camera: Object3D } };
      if (shadow) shadow.camera.layers.mask = 0b11;
    }
    await nextFrame(renderer);
    return drawAtlas(renderer, scene, room);
  };
  let fixed: Float32Array | null, dimmable: Float32Array | null;
  try {
    fixed = await pass(set.fixed);
    dimmable = await pass(set.dimmable);
  } finally {
    for (const { l, intensity, cast } of was) { l.intensity = intensity; l.castShadow = cast; l.layers.disable(BAKE_LAYER); }
    scene.environment = environment;
  }
  const { width: w, height: h } = room.atlas;
  const tone = set.dimmable[0]?.light.color ?? new Color(1, 1, 1);
  const toneDot = tone.r * tone.r + tone.g * tone.g + tone.b * tone.b;
  const px = new Float32Array(w * h * 4), covered = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    covered[i] = (fixed?.[i * 4 + 3] ?? 0) > 0.5 || (dimmable?.[i * 4 + 3] ?? 0) > 0.5 ? 1 : 0;
    // Lambert's output is the irradiance over pi.
    for (let c = 0; c < 3; c++) px[i * 4 + c] = (fixed?.[i * 4 + c] ?? 0) * Math.PI;
    // The dimmable lamps' light, in lamp-coloured units (least squares: it is the colour times a number).
    if (dimmable) px[i * 4 + 3] = (dimmable[i * 4] * tone.r + dimmable[i * 4 + 1] * tone.g + dimmable[i * 4 + 2] * tone.b) * Math.PI / toneDot;
  }
  let surfaces = 0, brightest = 0;
  for (let i = 0; i < w * h; i++) { surfaces += covered[i]; brightest = Math.max(brightest, px[i * 4], px[i * 4 + 1], px[i * 4 + 2], px[i * 4 + 3]); }
  console.info('[bake]', room.name, `${room.meshes.length} meshes, ${surfaces} of ${w * h} texels on a surface, brightest ${brightest.toFixed(3)}`);
  dilate(px, covered, w, h, PAD + 1);
  const half = new Uint16Array(px.length);
  for (let i = 0; i < px.length; i++) half[i] = DataUtils.toHalfFloat(px[i]);
  const head = new TextEncoder().encode(JSON.stringify({ version: 1, key: room.atlas.key, width: w, height: h, tone: [tone.r, tone.g, tone.b] }));
  const headBytes = Math.ceil((head.length + 4) / 8) * 8;
  const out = new Uint8Array(headBytes + half.byteLength);
  new DataView(out.buffer).setUint32(0, head.length, true);
  out.set(head, 4);
  out.set(new Uint8Array(half.buffer), headBytes);
  // Gzipped: light changes slowly across a surface, and the margins are copies.
  return new Response(new Blob([out]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
}

// ---------------------------------------------------------------------------------------------
// Playing
// ---------------------------------------------------------------------------------------------

/**
 * Loads a room's baked light and gives its surfaces materials that read it. `live` are the lights
 * still worked out for them each frame. Returns false, changing nothing, when the file is missing or
 * was baked for another layout (the house changed since): the room is then lit live, as before.
 */
export async function useBakedLight(renderer: WebGPURenderer, room: LightRoom, url: string, live: Light[]): Promise<boolean> {
  const res = await fetch(url);
  if (!res.ok || !res.body) return false;
  const buf = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const len = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len))) as { version: number; key: string; width: number; height: number; tone: [number, number, number] };
  if (head.version !== 1 || head.key !== room.atlas.key) return false;
  const data = new Uint16Array(buf, Math.ceil((len + 4) / 8) * 8, head.width * head.height * 4);
  const map = new DataTexture(data, head.width, head.height, RGBAFormat, HalfFloatType);
  map.minFilter = map.magFilter = LinearFilter;
  map.wrapS = map.wrapT = ClampToEdgeWrapping;
  map.generateMipmaps = false;
  map.needsUpdate = true;
  const texel = texture(map, uv(1));
  const light = texel.rgb.add(vec3(...head.tone).mul(texel.a).mul(dimmer));
  const liveLights = lights(live);
  // Each material of the room once, in a copy of its own: the same material elsewhere in the house
  // (another room, a guest's hat) keeps its own light.
  const copies = new Map<Material, NodeMaterial>();
  for (const m of room.meshes) {
    const from = m.material as Material;
    let copy = copies.get(from);
    if (!copy) {
      copy = renderer.library.fromMaterial(from.clone()) as NodeMaterial;
      copy.lightsNode = liveLights;
      copy.setupLightMap = () => new IrradianceNode(light);
      copies.set(from, copy);
    }
    m.material = copy;
  }
  return true;
}
