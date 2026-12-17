// The game's shape helpers (src/render/geometry.ts and the three.js geometries its props use),
// made with Babylon's MeshBuilder. Each helper returns a mesh at the origin, sized and turned as
// the three.js geometry of the same parameters, with the same front faces:
//
// - box: CreateBox. Its UVs are laid out per face as three's BoxGeometry lays them (the rug and the
//   runner are drawn for that layout), since Babylon's own box turns some faces' UVs.
// - cylinder: CreateCylinder. three's radiusTop/radiusBottom are Babylon's diameters halved; three
//   starts its ring at +Z, Babylon at +X, so the ring is turned a quarter round Y to put the facets
//   where three's are (it shows on 5- and 6-sided rods).
// - turned: CreateLathe, turned the same quarter for the same reason.
// - torus: CreateTorus (full rings, laid in XY as three's TorusGeometry is), CreateTube along the
//   arc for part rings (Babylon's torus has no arc). Babylon's torus has one tessellation for both
//   directions: the larger of three's two is used.
// - sphere: CreateSphere; capsule: CreateCapsule (three's length is the straight part: Babylon's
//   height is the whole capsule); plane: CreatePlane and circle: CreateDisc, both turned to face +Z
//   as three's do (Babylon's face -Z) by building their back side.
// - drape: CreateRibbon over the src grid of points, with its UVs.
// - pane: CreateRibbon between the left and right halves of a flat outline symmetric about x = 0
//   (the TV's rounded screen, the mirror's arched glass), with UVs stretched over its bounds.
// - archRing: ExtrudeShape of the moulding's section along a half circle.
// - rbox (rounded box): no Babylon builder makes one, so it is VertexData: six faces of a grid
//   whose points are pushed out onto the rounding, then world UVs (worldUV) as src does.
//
// Winding: Babylon's builders wind front faces clockwise round their normal (checked against the
// builders' own output in a right-handed scene); VertexData made here follows the same rule, so
// every mesh keeps Babylon's default side orientation and they merge together.
import {
  Curve3, Mesh, MeshBuilder, Matrix, Quaternion, TransformNode, Vector2, Vector3, VertexBuffer, VertexData, type Material, type Scene,
} from '@babylonjs/core';

/** Where a part goes in its parent, as src's add() takes it: position, Euler angles (XYZ unless said), shadows. */
export interface Place {
  x?: number; y?: number; z?: number;
  rx?: number; ry?: number; rz?: number;
  /** Euler order: three's default 'XYZ', or 'YXZ' (Babylon's own yaw-pitch-roll). */
  order?: 'XYZ' | 'YXZ';
  cast?: boolean; receive?: boolean;
}

/** Extra data every house mesh and node carries. */
export interface PartData {
  cast?: boolean;
  receive?: boolean;
  /** Left out of the merge of still meshes, with all under it (src userData.dynamic). */
  dynamic?: boolean;
  /** A merged mesh made by mergeStatic(). */
  merged?: boolean;
}

/** Quaternion of three-style Euler angles. Babylon's rotation vector is YXZ; three's default is XYZ. */
export function euler(rx = 0, ry = 0, rz = 0, order: 'XYZ' | 'YXZ' = 'XYZ'): Quaternion {
  if (order === 'YXZ') return Quaternion.RotationYawPitchRoll(ry, rx, rz);
  const qx = Quaternion.RotationAxis(Vector3.Right(), rx), qy = Quaternion.RotationAxis(Vector3.Up(), ry), qz = Quaternion.RotationAxis(new Vector3(0, 0, 1), rz);
  return qx.multiply(qy).multiply(qz);
}

/** Sets a node's position and rotation from a Place. */
export function placeNode(node: TransformNode, p: Place = {}): TransformNode {
  node.position.set(p.x ?? 0, p.y ?? 0, p.z ?? 0);
  node.rotationQuaternion = euler(p.rx, p.ry, p.rz, p.order);
  return node;
}

export function data(node: TransformNode): PartData {
  return (node.metadata ??= {}) as PartData;
}

/** A quarter turn about Y: from Babylon's ring start (+X) to three's (+Z). */
const RING_START = Matrix.RotationY(-Math.PI / 2);

/**
 * Rewrites a mesh's UVs by projecting along each vertex's dominant normal axis, in metres
 * (src worldUV): every prop then shares one texel density, whatever its size.
 */
export function worldUV(mesh: Mesh, metresPerTile = 1): Mesh {
  const pos = mesh.getVerticesData(VertexBuffer.PositionKind)!, nor = mesh.getVerticesData(VertexBuffer.NormalKind)!;
  const uv = new Float32Array((pos.length / 3) * 2), s = 1 / metresPerTile;
  for (let i = 0; i < pos.length / 3; i++) {
    const ax = Math.abs(nor[i * 3]), ay = Math.abs(nor[i * 3 + 1]), az = Math.abs(nor[i * 3 + 2]);
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    if (ay >= ax && ay >= az) { uv[i * 2] = x * s; uv[i * 2 + 1] = z * s; }
    else if (ax >= az) { uv[i * 2] = z * s; uv[i * 2 + 1] = y * s; }
    else { uv[i * 2] = x * s; uv[i * 2 + 1] = y * s; }
  }
  mesh.setVerticesData(VertexBuffer.UVKind, uv);
  return mesh;
}

/** Moves a mesh's vertices (src geometry.translate()). */
export function translate(mesh: Mesh, x: number, y: number, z: number): Mesh {
  mesh.bakeTransformIntoVertices(Matrix.Translation(x, y, z));
  return mesh;
}

/** The shape makers, for one scene. */
export class Shapes {
  private n = 0;
  constructor(readonly scene: Scene) {}

  private name(kind: string): string { return `${kind}${this.n++}`; }

  /** A new mesh on `shape`'s geometry, with what Mesh.clone() would carry over for a part: its sides and its transform. */
  private again(shape: Mesh): Mesh {
    const m = new Mesh(this.name('part'), this.scene);
    shape.geometry?.applyToMesh(m);
    m.sideOrientation = shape.sideOrientation;
    m.position.copyFrom(shape.position);
    m.scaling.copyFrom(shape.scaling);
    if (shape.rotationQuaternion) m.rotationQuaternion = shape.rotationQuaternion.clone();
    else m.rotation.copyFrom(shape.rotation);
    return m;
  }

  /** three's BoxGeometry(w, h, d), with its per-face UV layout. */
  box(w: number, h: number, d: number): Mesh {
    const m = MeshBuilder.CreateBox(this.name('box'), { width: w, height: h, depth: d }, this.scene);
    const pos = m.getVerticesData(VertexBuffer.PositionKind)!, nor = m.getVerticesData(VertexBuffer.NormalKind)!;
    const uv = new Float32Array((pos.length / 3) * 2);
    for (let i = 0; i < pos.length / 3; i++) {
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], nx = nor[i * 3], ny = nor[i * 3 + 1], nz = nor[i * 3 + 2];
      let u: number, v: number;
      if (nx > 0.5) { u = (d / 2 - z) / d; v = (y + h / 2) / h; }
      else if (nx < -0.5) { u = (z + d / 2) / d; v = (y + h / 2) / h; }
      else if (ny > 0.5) { u = (x + w / 2) / w; v = (d / 2 - z) / d; }
      else if (ny < -0.5) { u = (x + w / 2) / w; v = (z + d / 2) / d; }
      else if (nz > 0.5) { u = (x + w / 2) / w; v = (y + h / 2) / h; }
      else { u = (w / 2 - x) / w; v = (y + h / 2) / h; }
      uv[i * 2] = u; uv[i * 2 + 1] = v;
    }
    m.setVerticesData(VertexBuffer.UVKind, uv);
    return m;
  }

  /** A box with rounded edges and world-space UVs (src rbox). */
  rbox(w: number, h: number, d: number, radius = 0.015, tile = 1): Mesh {
    const r = Math.min(radius, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
    // Fat, soft edges (cushions) get a rounder bevel than thin trim.
    const segments = r > 0.04 ? 4 : r > 0.012 ? 2 : 1;
    return worldUV(this.roundedBox(w, h, d, Math.max(0, r), segments), tile);
  }

  /**
   * A rounded box: each face a grid of (2·segments + 1)² cells over the unit cube; every grid
   * point is pushed onto the rounding by the direction from the inner box (the box shrunk by
   * `radius`), the middle row of cells staying flat. No MeshBuilder shape is a rounded box.
   */
  private roundedBox(w: number, h: number, d: number, radius: number, segments: number): Mesh {
    const total = segments * 2 + 1, half = 0.5 / total;
    const inner = new Vector3(w / 2 - radius, h / 2 - radius, d / 2 - radius);
    const positions: number[] = [], normals: number[] = [], indices: number[] = [];
    // Each face: its outward axis N, and tangents U, V with U × V = N.
    const faces: [Vector3, Vector3, Vector3][] = [
      [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)],
      [new Vector3(-1, 0, 0), new Vector3(0, 0, 1), new Vector3(0, 1, 0)],
      [new Vector3(0, 1, 0), new Vector3(0, 0, 1), new Vector3(1, 0, 0)],
      [new Vector3(0, -1, 0), new Vector3(1, 0, 0), new Vector3(0, 0, 1)],
      [new Vector3(0, 0, 1), new Vector3(1, 0, 0), new Vector3(0, 1, 0)],
      [new Vector3(0, 0, -1), new Vector3(0, 1, 0), new Vector3(1, 0, 0)],
    ];
    const q = new Vector3(), n = new Vector3();
    for (const [N, U, V] of faces) {
      const base = positions.length / 3;
      for (let j = 0; j <= total; j++) for (let i = 0; i <= total; i++) {
        const a = i / total - 0.5, b = j / total - 0.5;
        // The point on the unit cube, and its direction from the shrunk cube (the middle cells flat).
        q.copyFrom(N).scaleInPlace(0.5).addInPlace(U.scale(a)).addInPlace(V.scale(b));
        n.set(q.x - Math.sign(q.x) * half, q.y - Math.sign(q.y) * half, q.z - Math.sign(q.z) * half).normalize();
        positions.push(inner.x * Math.sign(q.x) + n.x * radius, inner.y * Math.sign(q.y) + n.y * radius, inner.z * Math.sign(q.z) + n.z * radius);
        normals.push(n.x, n.y, n.z);
      }
      for (let j = 0; j < total; j++) for (let i = 0; i < total; i++) {
        const p0 = base + j * (total + 1) + i, p1 = p0 + 1, p2 = p0 + total + 2, p3 = p0 + total + 1;
        // Clockwise round N (Babylon's front faces).
        indices.push(p0, p2, p1, p0, p3, p2);
      }
    }
    const vd = new VertexData();
    vd.positions = positions; vd.normals = normals; vd.indices = indices;
    vd.uvs = new Array((positions.length / 3) * 2).fill(0);
    const m = new Mesh(this.name('rbox'), this.scene);
    vd.applyToMesh(m);
    return m;
  }

  /** A turned shape from a profile of [radius, height] points (three LatheGeometry). */
  turned(profile: [number, number][], segments = 24): Mesh {
    const m = MeshBuilder.CreateLathe(this.name('turned'), { shape: profile.map(([r, y]) => new Vector3(r, y, 0)), tessellation: segments }, this.scene);
    m.bakeTransformIntoVertices(RING_START);
    return m;
  }

  /** three's CylinderGeometry(radiusTop, radiusBottom, height, radialSegments, 1, openEnded). */
  cylinder(radiusTop: number, radiusBottom: number, height: number, radialSegments = 32, openEnded = false): Mesh {
    const m = MeshBuilder.CreateCylinder(this.name('cylinder'), {
      height, diameterTop: radiusTop * 2, diameterBottom: radiusBottom * 2, tessellation: radialSegments,
      cap: openEnded ? Mesh.NO_CAP : Mesh.CAP_ALL,
    }, this.scene);
    m.bakeTransformIntoVertices(RING_START);
    return m;
  }

  /** three's SphereGeometry(radius, widthSegments, heightSegments). */
  sphere(radius: number, _widthSegments: number, heightSegments: number): Mesh {
    // Babylon's `segments` counts the rings between the poles less two; its slices around are twice that.
    return MeshBuilder.CreateSphere(this.name('sphere'), { diameter: radius * 2, segments: Math.max(1, heightSegments - 2) }, this.scene);
  }

  /** three's TorusGeometry(radius, tube, radialSegments, tubularSegments, arc): a ring in XY round Z. */
  torus(radius: number, tube: number, radialSegments: number, tubularSegments: number, arc = Math.PI * 2): Mesh {
    if (arc >= Math.PI * 2 - 1e-6) {
      const m = MeshBuilder.CreateTorus(this.name('torus'), { diameter: radius * 2, thickness: tube * 2, tessellation: Math.max(radialSegments, tubularSegments) }, this.scene);
      // Babylon's lies in XZ round Y; three's in XY round Z.
      m.bakeTransformIntoVertices(Matrix.RotationX(Math.PI / 2));
      return m;
    }
    const path: Vector3[] = [];
    for (let i = 0; i <= tubularSegments; i++) {
      const a = (i / tubularSegments) * arc;
      path.push(new Vector3(Math.cos(a) * radius, Math.sin(a) * radius, 0));
    }
    // Closed at both ends: a bent rod seen end on is solid metal, not an open pipe.
    return MeshBuilder.CreateTube(this.name('arc'), { path, radius: tube, tessellation: radialSegments, cap: Mesh.CAP_ALL }, this.scene);
  }

  /**
   * A round rod along a cubic Bézier from `a` to `d` (control points `b`, `c`), closed at both ends:
   * a bent arm whose ends sit exactly where its parts join.
   */
  curve(a: Vector3, b: Vector3, c: Vector3, d: Vector3, tube: number, sides: number, steps = 24): Mesh {
    const path = Curve3.CreateCubicBezier(a, b, c, d, steps).getPoints();
    return MeshBuilder.CreateTube(this.name('curve'), { path, radius: tube, tessellation: sides, cap: Mesh.CAP_ALL }, this.scene);
  }

  /** three's CapsuleGeometry(radius, length, capSegments, radialSegments): `length` is the straight part. */
  capsule(radius: number, length: number, capSegments: number, radialSegments: number): Mesh {
    const m = MeshBuilder.CreateCapsule(this.name('capsule'), { radius, height: length + radius * 2, capSubdivisions: capSegments, tessellation: radialSegments, subdivisions: 1 }, this.scene);
    m.bakeTransformIntoVertices(RING_START);
    return m;
  }

  /** three's PlaneGeometry(w, h): in XY, facing +Z, u along +X and v up. */
  plane(w: number, h: number): Mesh {
    return MeshBuilder.CreatePlane(this.name('plane'), { width: w, height: h, sideOrientation: Mesh.BACKSIDE }, this.scene);
  }

  /** three's CircleGeometry(radius, segments): in XY, facing +Z. */
  circle(radius: number, segments: number): Mesh {
    return MeshBuilder.CreateDisc(this.name('circle'), { radius, tessellation: segments, sideOrientation: Mesh.BACKSIDE }, this.scene);
  }

  /** Hanging cloth with vertical folds, `width` wide when gathered; hangs from y = 0 down (src drape). */
  drape(width: number, height: number, folds: number, depth = 0.06): Mesh {
    const sx = folds * 10, sy = 8;
    const paths: Vector3[][] = [], uvs: Vector2[] = [];
    // One path per column, top to bottom: the ribbon's faces then look along +Z, as src's do.
    for (let i = 0; i <= sx; i++) {
      const path: Vector3[] = [];
      const s = i / sx, phase = s * folds * Math.PI * 2;
      for (let j = 0; j <= sy; j++) {
        const t = j / sy, flare = 0.75 + 0.25 * t;
        path.push(new Vector3((s - 0.5) * width * flare, -t * height, Math.sin(phase) * depth * (0.5 + 0.5 * t) + Math.sin(phase * 0.37 + 1) * depth * 0.3));
        uvs.push(new Vector2(s * width * 2.2, t * height));
      }
      paths.push(path);
    }
    return MeshBuilder.CreateRibbon(this.name('drape'), { pathArray: paths, uvs }, this.scene);
  }

  /**
   * A flat pane in XY facing +Z, filling an outline symmetric about x = 0: `right` is the outline's
   * right half from bottom to top (x >= 0). UVs run 0..1 over the pane's bounds (the TV's
   * picture is stretched corner to corner so).
   */
  pane(right: Vector2[]): Mesh {
    // Right path first: the ribbon then faces +Z.
    const left = right.map((p) => new Vector3(-p.x, p.y, 0)), rightPath = right.map((p) => new Vector3(p.x, p.y, 0));
    const w = Math.max(...right.map((p) => p.x)) * 2, y0 = Math.min(...right.map((p) => p.y)), y1 = Math.max(...right.map((p) => p.y));
    const uvs = [...rightPath, ...left].map((p) => new Vector2(p.x / w + 0.5, (p.y - y0) / (y1 - y0)));
    return MeshBuilder.CreateRibbon(this.name('pane'), { pathArray: [rightPath, left], uvs }, this.scene);
  }

  /**
   * A moulding round half a circle of radius `r` in XY (from +X over the top to -X), its section
   * `width` across (outward from r) and `depth` deep (along +Z from z = 0), with its edges eased
   * by `bevel` (src: an ExtrudeGeometry of the ring with a bevel; Babylon's ExtrudeShape sweeps the
   * section instead).
   */
  archRing(r: number, width: number, depth: number, bevel: number, segments: number): Mesh {
    // The section: across the moulding (s, outward from the arc) and through it (t, along +Z),
    // an octagon: the ring's outline at its two faces, grown by `bevel` between them.
    const b = bevel;
    const st: [number, number][] = [[0, -b], [width, -b], [width + b, 0], [width + b, depth], [width, depth + b], [0, depth + b], [-b, depth], [-b, 0]];
    // ExtrudeShape lays a section point (x, y) at normal * x + binormal * y: with the first normal
    // +Z on an arc in XY, the normal stays +Z and the binormal points out from the centre.
    const shape = st.map(([s, t]) => new Vector3(t, s, 0));
    const path: Vector3[] = [];
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI;
      path.push(new Vector3(Math.cos(a) * r, Math.sin(a) * r, 0));
    }
    // This section, wound so, faces in: its back side is the outside.
    return MeshBuilder.ExtrudeShape(this.name('archRing'), { shape, path, closeShape: true, cap: Mesh.CAP_ALL, firstNormal: new Vector3(0, 0, 1), sideOrientation: Mesh.BACKSIDE }, this.scene);
  }

  /**
   * A mesh at the origin added to `parent` where `p` says, with `material`. A mesh already used
   * elsewhere is cloned (sharing its vertex data), as three shares one geometry among meshes.
   */
  add(parent: TransformNode, shape: Mesh, material: Material, p: Place = {}): Mesh {
    const used = (shape.metadata as PartData | null)?.cast !== undefined;
    // A shape used again is a new mesh on the same geometry (Babylon shares a Geometry between meshes):
    // Mesh.clone() deep-copies every property of the source, about a millisecond a part, and the
    // street's railings alone are some 480 parts.
    const m = used ? this.again(shape) : shape;
    m.metadata = { cast: p.cast ?? true, receive: p.receive ?? true } satisfies PartData;
    m.material = material;
    m.parent = parent;
    m.isPickable = false;
    placeNode(m, p);
    return m;
  }

  /** An empty group under `parent` (a three Group). */
  group(parent: TransformNode | null, p: Place = {}, name = 'group'): TransformNode {
    const g = new TransformNode(this.name(name), this.scene);
    g.parent = parent;
    placeNode(g, p);
    return g;
  }
}
