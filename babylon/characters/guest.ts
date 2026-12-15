// A guest, native Babylon: a species' body on a Babylon Skeleton driven through linked
// TransformNodes, skinned meshes made straight from the tailor's arrays, fur shells as thin
// instances, clothes with the ClothPlugin, and a wardrobe of garments and accessories that can be
// changed while the guest stands there. Nothing of three.js is used; the game's Character
// (src/characters/character.ts) is the behaviour this reproduces.
import {
  Geometry, Material, Matrix, Mesh, MeshBuilder, Observable, Quaternion, TransformNode, Vector3, VertexBuffer, VertexData,
  type AbstractMesh, type PBRMaterial, type Scene,
} from '@babylonjs/core';
import type { Quality } from '../../src/render/quality';
import { BENDS, ClothPlugin, FurPlugin } from '../plugins';
import { ACCESSORIES, wearAccessory, type Worn } from './accessories';
import type { Anatomy, Outfit, SpeciesId } from './anatomy';
import { Animator, type Motion } from './animator';
import { buildFace, type Face } from './face';
import { cutGarments, GARMENTS } from './garments';
import * as look from './materials';
import { type Mounted } from './mount';
import { buildParts, type Parts } from './parts';
import { Rig } from './rig';
import { VIEW } from '../../src/player/tuning';
import { SPECIES } from './species';
import type { Tailored } from './tailor';
import type { Workshop } from './workshop';

export interface GuestOptions {
  species: SpeciesId;
  /** What to wear; the species' own outfit when left out. */
  outfit?: Outfit;
  quality: Pick<Quality, 'furShells' | 'bodyCell'>;
  /** The library materials accessories and body parts use (straw, felt, velvet, paper, brass, bakelite). */
  mats: look.WardrobeMaterials;
  /** Tailors bodies and clothes in its workers; kept for changes of clothes later. */
  workshop: Workshop;
  /** This species already tailored in this outfit's garments at quality.bodyCell (a job started early); tailored now if left out. */
  tailored?: Tailored | Promise<Tailored>;
}

export interface Guest {
  readonly name: string;
  readonly species: SpeciesId;
  /** Where the guest stands and which way they face. */
  readonly root: TransformNode;
  /** Every mesh drawn for the guest. The same array throughout: wear() changes what is in it. */
  readonly meshes: AbstractMesh[];
  /** The meshes that cast shadows. The same array throughout: wear() changes what is in it. */
  readonly casters: AbstractMesh[];
  /** Told after wear() of meshes added and removed (removed ones are disposed; Babylon takes a disposed mesh off shadow maps itself). */
  readonly onMeshesChanged: Observable<{ added: AbstractMesh[]; addedCasters: AbstractMesh[]; removed: AbstractMesh[] }>;
  readonly radius: number;
  /** Height above the feet of the point the camera orbits: just over the head (src/characters/character.ts anchor()). */
  readonly eye: number;
  /** Top of the guest above their feet, hat included, in the pose they were built in. */
  readonly height: number;
  readonly outfit: Outfit;
  /** Pose 12 times a second, like stop motion, instead of every frame. */
  stepped: boolean;
  /** Poses the guest for this frame and sends the cloth's creases (ClothPlugin.push(), for fast snapshot mode). */
  update(dt: number, motion: Motion): void;
  /** From more than 3 m away the coat is drawn with every other fur layer. True when the layer count changed: recorded draws must be recorded again. */
  setDistance(metres: number): boolean;
  /** Changes clothes and accessories. New garments are tailored in the workshop; accessories come and go without it. */
  wear(outfit: Outfit): Promise<void>;
  dispose(): void;
}

/** A guest standing still, looking ahead. */
export const idle = (): Motion => ({ speed: 0, turn: 0, seated: false, seatHeight: 0, tailCurl: 1, gazeYaw: 0, gazePitch: 0, talking: 0 });

/** Where cloth bunches: a joint, the direction of the limb through it, and the bone that bends it (clothes.ts bends()). */
interface Bend { at: Vector3; axis: Vector3; bone: string }

function bends(rig: Rig): Bend[] {
  const out: Bend[] = [];
  for (const s of ['L', 'R']) {
    const arm = rig.rest(`arm${s}`), fore = rig.rest(`fore${s}`), hand = rig.rest(`hand${s}`);
    const thigh = rig.rest(`thigh${s}`), shin = rig.rest(`shin${s}`), foot = rig.rest(`foot${s}`);
    const along = hand.subtract(arm).normalize(), down = foot.subtract(thigh).normalize();
    // Armpit, elbow, knee, and the break of the trouser over the foot.
    out.push(
      { at: Vector3.Lerp(arm, fore, 0.18), axis: along, bone: `arm${s}` }, { at: fore.clone(), axis: along, bone: `fore${s}` },
      { at: shin.clone(), axis: down, bone: `shin${s}` }, { at: Vector3.Lerp(foot, shin, 0.25), axis: down, bone: `foot${s}` },
    );
  }
  return out;
}

/** Layers are skipped beyond this distance, in metres (character.ts setDistance()). */
const THIN_FROM = 3;
/**
 * Half the band around THIN_FROM in which the fur keeps the detail it has: thinned past 3.3 m, full
 * again inside 2.7 m. The follow camera rests about 3 m from its own guest's feet (an arm of 2.6 m,
 * src/player/tuning.ts, raised above them), and with one edge its sway switched the fur back and
 * forth; each switch records the snapshot again (main.ts), so the scene flickered and stalled.
 */
const THIN_BAND = 0.3;
/** Strand density of the fur shells (character.ts furMeshes(): 190 a metre). */
const DENSITY = 190;

/** The meshes made from one tailoring: skin, fur, clothes and their finishing. */
interface Wardrobe {
  tailored: Tailored;
  skin: Mesh;
  fur: Mesh | null;
  furIndexBase: Uint32Array;
  cloth: ClothPlugin[];
  mounted: Mounted;
  owned: Material[];
  top: number;
}

class NativeGuest implements Guest {
  readonly name: string;
  readonly species: SpeciesId;
  readonly root: TransformNode;
  readonly meshes: AbstractMesh[] = [];
  readonly casters: AbstractMesh[] = [];
  readonly onMeshesChanged = new Observable<{ added: AbstractMesh[]; addedCasters: AbstractMesh[]; removed: AbstractMesh[] }>();
  readonly radius: number;
  readonly eye: number;
  stepped = false;
  outfit: Outfit;
  private anatomy: Anatomy;
  private rig: Rig;
  private face: Face;
  private animator: Animator;
  private parts: Parts;
  private creases: Bend[];
  private flex: number[];
  private wardrobe!: Wardrobe;
  private worn = new Map<string, Worn>();
  private shells: number;
  private thin = false;
  private shell: Float32Array;
  private pending = 0;
  /** Each wear() takes a ticket; a tailoring that comes back after a later wear() is dropped. */
  private ticket = 0;

  constructor(private scene: Scene, private opts: GuestOptions, tailored: Tailored) {
    const a = (this.anatomy = SPECIES[opts.species]());
    this.name = a.name;
    this.species = a.id;
    this.outfit = { garments: [...tailored.garments], accessories: [] };
    this.root = new TransformNode(a.name, scene);
    this.root.rotationQuaternion = Quaternion.Identity();
    this.rig = new Rig(a.name, a.bones, this.root, scene);
    const halfWidth = this.rig.rest('armL').x * 1.42;
    this.radius = Math.min(0.36, Math.max(0.2, halfWidth));
    // The game also raises it by the seat when seated: the Babylon build's guests do not sit.
    this.eye = this.rig.rest('head').y + VIEW.overHead;
    this.shells = a.furLength > 0 ? opts.quality.furShells : 0;
    this.shell = new Float32Array(this.shells);
    this.creases = bends(this.rig).slice(0, BENDS);
    this.flex = this.creases.map(() => 0);
    this.face = buildFace(a, this.rig, scene);
    this.parts = buildParts({ scene, rig: this.rig, anatomy: a, mats: opts.mats });
    this.animator = new Animator(this.rig, a, this.face);
    this.add(this.face.meshes, []);
    this.add(this.parts.meshes, this.parts.casters);
    this.dress(tailored);
  }

  get height(): number {
    let top = Math.max(this.wardrobe.top, this.rig.rest('head').y);
    for (const m of [...this.parts.meshes, ...[...this.worn.values()].flatMap((w) => w.meshes)]) top = Math.max(top, m.getBoundingInfo().boundingBox.maximum.y);
    return top;
  }

  private add(meshes: AbstractMesh[], casters: AbstractMesh[]): void {
    this.meshes.push(...meshes);
    this.casters.push(...casters);
  }

  private remove(meshes: AbstractMesh[]): void {
    const gone = new Set(meshes);
    for (const list of [this.meshes, this.casters]) {
      let w = 0;
      for (const m of list) if (!gone.has(m)) list[w++] = m;
      list.length = w;
    }
  }

  /** Skinned to the rig: four influences a vertex. Its bounds do not follow the bones, so it is never culled (as three's frustumCulled = false). */
  private skinned(mesh: Mesh): Mesh {
    mesh.parent = this.root;
    mesh.skeleton = this.rig.skeleton;
    mesh.numBoneInfluencers = 4;
    mesh.alwaysSelectAsActiveMesh = true;
    // The tailor's triangles wind counter-clockwise, as three's and glTF's do: in a right-handed scene Babylon's glTF loader marks its meshes so too.
    mesh.sideOrientation = Material.CounterClockWiseSideOrientation;
    mesh.receiveShadows = true;
    return mesh;
  }

  /** A skinned mesh from the tailor's arrays. */
  private fromArrays(name: string, d: { positions: Float32Array; normals: Float32Array; indices: Uint32Array; matricesIndices: Float32Array; matricesWeights: Float32Array }, extra: Record<string, [Float32Array, number, boolean?]> = {}): Mesh {
    const mesh = new Mesh(name, this.scene);
    const v = new VertexData();
    v.positions = d.positions;
    v.normals = d.normals;
    v.indices = d.indices;
    v.matricesIndices = d.matricesIndices;
    v.matricesWeights = d.matricesWeights;
    v.applyToMesh(mesh, false);
    for (const [kind, [data, size, updatable]] of Object.entries(extra)) mesh.setVerticesData(kind, data, updatable ?? false, size);
    return this.skinned(mesh);
  }

  /** Builds skin, fur and clothes from a tailoring, replacing any from before. */
  private dress(t: Tailored): void {
    const a = this.anatomy, scene = this.scene, specs = cutGarments(t.garments, a.fit);
    const owned: Material[] = [], mounted: Mounted = { meshes: [], casters: [] }, cloth: ClothPlugin[] = [];

    // Skin: the body without fur layers, with scales on bare hide (fur.ts furMaterial(0, …)).
    const skin = this.fromArrays(`${a.name}:skin`, t.skin, { [VertexBuffer.ColorKind]: [t.skin.colors, 4], fur: [t.skin.fur, 1, true] });
    const skinMat = look.furry(`${a.name}:skin`, scene);
    new FurPlugin(skinMat, 0, a.furLength, 0, a.scales ?? 0);
    skin.material = skinMat;
    owned.push(skinMat);
    mounted.meshes.push(skin); mounted.casters.push(skin);

    // Fur: the furred skin again, once for each layer, as thin instances of one mesh (one draw for the coat).
    let fur: Mesh | null = null;
    if (this.shells > 0) {
      fur = this.fromArrays(`${a.name}:fur`, t.skin, { [VertexBuffer.ColorKind]: [t.skin.colors, 4], fur: [t.skin.fur.slice(), 1, true] });
      const furMat = look.furry(`${a.name}:fur`, scene);
      new FurPlugin(furMat, this.shells, a.furLength, DENSITY, 0);
      fur.material = furMat;
      owned.push(furMat);
      const matrices = new Float32Array(this.shells * 16);
      for (let i = 0; i < this.shells; i++) Matrix.IdentityReadOnly.copyToArray(matrices, i * 16);
      fur.thinInstanceSetBuffer('matrix', matrices, 16, true);
      fur.thinInstanceSetBuffer('shell', this.shell, 1, false);
      this.layer(fur);
      mounted.meshes.push(fur);
    }

    // Clothes: the outside with the ClothPlugin, and the lining on the same geometry.
    t.clothes.forEach((g, i) => {
      const spec = specs[i];
      const outside = this.fromArrays(`${a.name}:${g.name}`, g, { limb: [g.limb, 3], sew: [g.sew, 2] });
      const mat = look.cloth(`${a.name}:${g.name}`, scene, spec.color);
      const plugin = new ClothPlugin(mat);
      if (spec.stripe !== undefined) { const s = look.linear(spec.stripe); plugin.stripe = [s.r, s.g, s.b, 1]; }
      this.creases.forEach((c, k) => {
        plugin.bend.set([c.at.x, c.at.y, c.at.z, 0], k * 4);
        plugin.axis.set([c.axis.x, c.axis.y, c.axis.z, 0], k * 4);
      });
      outside.material = mat;
      cloth.push(plugin);
      const lining = this.skinned(new Mesh(`${a.name}:${g.name}:lining`, scene));
      (outside.geometry as Geometry).applyToMesh(lining);
      const liningMat = look.lining(`${a.name}:${g.name}:lining`, scene, spec.color);
      lining.material = liningMat;
      owned.push(mat, liningMat);
      mounted.meshes.push(outside, lining); mounted.casters.push(outside);
    });

    // Collars and lapels ride on their bone (the chest), mirrored for the right-hand lapel.
    for (const tr of t.trims) {
      const spec = specs[tr.garment];
      const positions = tr.mirror ? new Float32Array(tr.positions.length * 2) : tr.positions;
      const indices = tr.mirror ? new Uint32Array(tr.indices.length * 2) : tr.indices;
      if (tr.mirror) {
        const n = tr.positions.length / 3;
        positions.set(tr.positions);
        indices.set(tr.indices);
        for (let i = 0; i < n; i++) { positions[(n + i) * 3] = -tr.positions[i * 3]; positions[(n + i) * 3 + 1] = tr.positions[i * 3 + 1]; positions[(n + i) * 3 + 2] = tr.positions[i * 3 + 2]; }
        // Mirrored, each triangle is wound the other way, so it still faces out.
        for (let k = 0; k < tr.indices.length; k += 3) {
          const o = tr.indices.length + k;
          indices[o] = tr.indices[k] + n; indices[o + 1] = tr.indices[k + 2] + n; indices[o + 2] = tr.indices[k + 1] + n;
        }
      }
      const normals = new Float32Array(positions.length);
      // Babylon's face normal is (p1 − p2) × (p3 − p2), three's the opposite; useRightHandedSystem flips it to three's.
      VertexData.ComputeNormals(positions, indices, normals, { useRightHandedSystem: true });
      const v = new VertexData();
      v.positions = positions; v.indices = indices; v.normals = normals;
      const mesh = new Mesh(`${a.name}:${tr.collar ? 'collar' : 'lapels'}`, scene);
      v.applyToMesh(mesh);
      mesh.sideOrientation = Material.CounterClockWiseSideOrientation;
      const mat = look.trim(mesh.name, scene, spec.color, tr.collar);
      mesh.material = mat;
      owned.push(mat);
      const rest = this.rig.rest(tr.bone);
      mesh.parent = this.rig.node(tr.bone);
      mesh.position.set(tr.at[0] - rest.x, tr.at[1] - rest.y, tr.at[2] - rest.z);
      mesh.rotationQuaternion = Quaternion.Identity();
      mesh.receiveShadows = true;
      mounted.meshes.push(mesh); mounted.casters.push(mesh);
    }

    // Buttons ride on whichever part of the body they sit over: a small disc with a rounded edge
    // (three's CylinderGeometry(0.0105, 0.0125, 0.006, 16)), turned from +Y to face out.
    const byBone = new Map<string, Mesh[]>();
    const buttonMats = new Map<number, PBRMaterial>();
    for (const b of t.buttons) {
      const bone = ['chest', 'spine', 'hips'].find((n) => b.at[1] >= this.rig.rest(n).y) ?? 'hips';
      let mat = buttonMats.get(b.garment);
      if (!mat) { mat = look.button(`${a.name}:button`, scene, specs[b.garment].buttons!.color); buttonMats.set(b.garment, mat); owned.push(mat); }
      const disc = MeshBuilder.CreateCylinder('button', { height: 0.006, diameterTop: 0.021, diameterBottom: 0.025, tessellation: 16 }, scene);
      disc.material = mat;
      disc.position.set(b.at[0], b.at[1], b.at[2]);
      disc.rotationQuaternion = Quaternion.FromUnitVectorsToRef(Vector3.Up(), new Vector3(b.out[0], b.out[1], b.out[2]), new Quaternion());
      const list = byBone.get(bone);
      if (list) list.push(disc); else byBone.set(bone, [disc]);
    }
    for (const [bone, discs] of byBone) {
      // Every button is smaller than a shadow worth drawing; joined by material, one mesh a bone.
      const rest = this.rig.rest(bone);
      const groups = new Map<number, Mesh[]>();
      for (const d of discs) { const id = d.material!.uniqueId; const g = groups.get(id); if (g) g.push(d); else groups.set(id, [d]); }
      for (const g of groups.values()) {
        const joined = Mesh.MergeMeshes(g, true, true)!;
        joined.name = `${a.name}:buttons:${bone}`;
        joined.parent = this.rig.node(bone);
        joined.position.copyFrom(rest.scale(-1));
        joined.rotationQuaternion = Quaternion.Identity();
        joined.receiveShadows = true;
        mounted.meshes.push(joined);
      }
    }

    // The top of the body and clothes, in the pose they were made in.
    let top = -Infinity;
    for (const arr of [t.skin.positions, ...t.clothes.map((c) => c.positions)]) for (let i = 1; i < arr.length; i += 3) if (arr[i] > top) top = arr[i];

    const old = this.wardrobe;
    this.wardrobe = { tailored: t, skin, fur, furIndexBase: t.skin.indices, cloth, mounted, owned, top };
    this.outfit = { ...this.outfit, garments: [...t.garments] };
    if (old) this.undress(old);
    this.add(mounted.meshes, mounted.casters);
  }

  private undress(w: Wardrobe): void {
    this.remove(w.mounted.meshes);
    for (const m of w.mounted.meshes) m.dispose(false, false);
    for (const m of w.owned) m.dispose(true, true);
  }

  /**
   * Presses the fur flat under whatever is worn that asks for it (a hat), and keeps the fur shells
   * to the triangles that still have fur (fur.ts: a triangle whose three vertices' fur adds up to
   * more than 0.02). The skin's own fur value is the tailor's, already pressed under clothes.
   */
  private pressFur(): void {
    const w = this.wardrobe, s = w.tailored.skin;
    const masks = [...this.worn.keys()].map((n) => ACCESSORIES[n].furMask?.(this.anatomy)).filter((m): m is NonNullable<typeof m> => !!m);
    const fur = new Float32Array(s.fur.length);
    for (let i = 0; i < fur.length; i++) {
      let f = s.fur[i];
      if (f > 0) for (const mask of masks) {
        const d = mask(s.positions[i * 3], s.positions[i * 3 + 1], s.positions[i * 3 + 2]);
        const t = Math.max(0, Math.min(1, d / 0.015));
        f *= t * t * (3 - 2 * t);
      }
      fur[i] = f;
    }
    w.skin.updateVerticesData('fur', fur);
    if (!w.fur) return;
    w.fur.updateVerticesData('fur', fur);
    const idx: number[] = [];
    const all = w.furIndexBase;
    for (let k = 0; k < all.length; k += 3) if (fur[all[k]] + fur[all[k + 1]] + fur[all[k + 2]] > 0.02) idx.push(all[k], all[k + 1], all[k + 2]);
    w.fur.setIndices(new Uint32Array(idx));
    w.fur.isVisible = idx.length > 0;
  }

  /** Writes how far out each fur layer drawn is: every layer, or every other one when thin (fur.ts thin()). */
  private layer(fur: Mesh): void {
    const stride = this.thin ? 2 : 1, count = Math.floor(this.shells / stride);
    for (let i = 0; i < count; i++) this.shell[i] = (i * stride + stride) / this.shells;
    fur.thinInstanceBufferUpdated('shell');
    fur.thinInstanceCount = count;
  }

  private async putOn(names: string[]): Promise<{ added: Worn[]; removed: Worn[] }> {
    const removed: Worn[] = [], added: Worn[] = [];
    for (const [name, m] of [...this.worn]) if (!names.includes(name)) { removed.push(m); this.worn.delete(name); }
    for (const name of names) {
      if (this.worn.has(name)) continue;
      const m = wearAccessory(name, { scene: this.scene, rig: this.rig, anatomy: this.anatomy, mats: this.opts.mats });
      this.worn.set(name, m);
      added.push(m);
    }
    return { added, removed };
  }

  async wear(outfit: Outfit): Promise<void> {
    for (const g of outfit.garments) if (!GARMENTS[g]) throw new Error(`No garment named ${g}`);
    for (const n of outfit.accessories) if (!ACCESSORIES[n]) throw new Error(`No accessory named ${n}`);
    const ticket = ++this.ticket;
    const removed: AbstractMesh[] = [], added: AbstractMesh[] = [], addedCasters: AbstractMesh[] = [];
    // Garments are compared as worn, inside out: the order an outfit lists them in does not matter.
    const order = (names: string[]): string => [...names].sort((x, y) => GARMENTS[x].layer - GARMENTS[y].layer || x.localeCompare(y)).join(',');
    if (order(outfit.garments) !== order(this.wardrobe.tailored.garments)) {
      const t = await this.opts.workshop.make({ species: this.species, garments: outfit.garments, cell: this.opts.quality.bodyCell });
      if (ticket !== this.ticket) return;
      const old = this.wardrobe;
      removed.push(...old.mounted.meshes);
      this.dress(t);
      added.push(...this.wardrobe.mounted.meshes); addedCasters.push(...this.wardrobe.mounted.casters);
    }
    const changed = await this.putOn(outfit.accessories);
    for (const m of changed.removed) { removed.push(...m.meshes); this.remove(m.meshes); for (const mesh of m.meshes) mesh.dispose(false, false); for (const mat of m.owned) mat.dispose(true, true); }
    for (const m of changed.added) { added.push(...m.meshes); addedCasters.push(...m.casters); this.add(m.meshes, m.casters); }
    this.outfit = { garments: [...this.wardrobe.tailored.garments], accessories: [...this.worn.keys()] };
    this.pressFur();
    if (this.wardrobe.fur) this.layer(this.wardrobe.fur);
    this.onMeshesChanged.notifyObservers({ added, addedCasters, removed });
  }

  update(dt: number, motion: Motion): void {
    if (!this.stepped) this.animator.update(dt, motion);
    else {
      this.pending += dt;
      if (this.pending >= 1 / 12) { this.animator.update(this.pending, motion); this.pending = 0; }
    }
    // How far each joint is bent, 0 to 1, for the creases in the cloth over it.
    this.creases.forEach((c, i) => {
      const w = this.rig.node(c.bone).rotationQuaternion!.w;
      this.flex[i] = Math.min(1, (2 * Math.acos(Math.min(1, Math.abs(w)))) / 1.3);
    });
    for (const plugin of this.wardrobe.cloth) {
      for (let i = 0; i < BENDS; i++) plugin.bend[i * 4 + 3] = this.flex[i] ?? 0;
      plugin.push();
    }
  }

  setDistance(metres: number): boolean {
    const want = this.thin ? metres > THIN_FROM - THIN_BAND : metres > THIN_FROM + THIN_BAND;
    if (want === this.thin) return false;
    this.thin = want;
    if (!this.wardrobe.fur) return false;
    this.layer(this.wardrobe.fur);
    return true;
  }

  dispose(): void {
    this.ticket++;
    this.undress(this.wardrobe);
    for (const m of this.worn.values()) { for (const mesh of m.meshes) mesh.dispose(false, false); for (const mat of m.owned) mat.dispose(true, true); }
    this.worn.clear();
    for (const m of this.parts.meshes) m.dispose(false, false);
    for (const m of this.parts.owned) m.dispose(true, true);
    this.face.dispose();
    this.rig.dispose();
    this.root.dispose();
    this.meshes.length = 0;
    this.casters.length = 0;
    this.onMeshesChanged.clear();
  }

  /** Puts on the first accessories, after the constructor (which cannot wait). */
  async start(accessories: string[]): Promise<void> {
    const { added } = await this.putOn(accessories);
    for (const m of added) this.add(m.meshes, m.casters);
    this.outfit = { garments: [...this.wardrobe.tailored.garments], accessories: [...this.worn.keys()] };
    this.pressFur();
  }
}

/**
 * Builds a guest of `opts.species` in `opts.outfit` (or the species' own): tailors the body and
 * garments in the workshop unless `opts.tailored` is given, then makes every mesh, the skeleton,
 * the face and the accessories. The guest stands at the origin, facing +Z.
 */
export async function buildGuest(scene: Scene, opts: GuestOptions): Promise<Guest> {
  const outfit = opts.outfit ?? SPECIES[opts.species]().outfit;
  const tailored = await (opts.tailored ?? opts.workshop.make({ species: opts.species, garments: outfit.garments, cell: opts.quality.bodyCell }));
  if (tailored.species !== opts.species) throw new Error(`Tailored for ${tailored.species}, not ${opts.species}`);
  const guest = new NativeGuest(scene, opts, tailored);
  await guest.start(outfit.accessories);
  // Tailored for other garments than asked (opts.tailored made for something else): put the right ones on.
  if (guest.outfit.garments.join(',') !== cutGarments(outfit.garments, SPECIES[opts.species]().fit).map((g) => g.name).join(',')) await guest.wear(outfit);
  return guest;
}
