// The rigid parts of a body (anatomy/types.ts BodyPart), built with three.js and fixed to their
// bones: noses, teeth, whiskers, fingers, claws, beaks, horns, wings and spines. The anatomy says
// what and where; this is only how three draws them.
import { CatmullRomCurve3, ConeGeometry, CylinderGeometry, DoubleSide, Group, MeshPhysicalMaterial, MeshStandardMaterial, Shape, ShapeGeometry, SphereGeometry, TubeGeometry, Vector3, type BufferGeometry } from 'three';
import { add, rbox } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import type { Anatomy, BodyPart, Gloss, Outline } from '../anatomy/types';
import type { Rig } from '../rig';
import type { V3 } from '../sdf';
import { fingers, nose, talons, whiskers } from './build';

const physical = (g: Gloss): MeshPhysicalMaterial => new MeshPhysicalMaterial({ color: g.color, roughness: g.roughness, clearcoat: g.clearcoat, clearcoatRoughness: g.clearcoatRoughness ?? 0 });

/** A horn: a tube that tapers to a point along a curve. */
function hornGeometry(points: V3[], radius: number): BufferGeometry {
  const curve = new CatmullRomCurve3(points.map((p) => new Vector3(...p)));
  const geo = new TubeGeometry(curve, 14, radius, 8);
  const pos = geo.attributes.position, uv = geo.attributes.uv, centre = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    const t = uv.getX(i);
    curve.getPoint(t, centre);
    const keep = 1 - 0.92 * t;
    pos.setXYZ(i, centre.x + (pos.getX(i) - centre.x) * keep, centre.y + (pos.getY(i) - centre.y) * keep, centre.z + (pos.getZ(i) - centre.z) * keep);
  }
  geo.computeVertexNormals();
  return geo;
}

/** An outline as a three Shape, mirrored across x when `s` is -1. */
function shapeOf(outline: Outline, s: number): Shape {
  const o = new Shape();
  outline.forEach((step, i) => {
    const [x, y] = step.to;
    if (i === 0) o.moveTo(s * x, y);
    else if ('via' in step) o.quadraticCurveTo(s * step.via[0], step.via[1], s * x, y);
    else o.lineTo(s * x, y);
  });
  return o;
}

function build(rig: Rig, mats: Materials, a: Anatomy, part: BodyPart): void {
  const head = rig.bone('head'), h = rig.rest('head');
  switch (part.kind) {
    case 'nose': {
      nose(rig, part.at, part.radius, part.gloss, part.squash);
      return;
    }
    case 'whiskers': whiskers(rig, part.at, part.length, part.color); return;
    case 'teeth': {
      add(head, rbox(part.size[0], part.size[1], part.size[2], part.round), mats.paper, { x: part.at[0] - h.x, y: part.at[1] - h.y, z: part.at[2] - h.z, rx: part.rx });
      return;
    }
    case 'fingers': fingers(rig, a.fit.build, part.palm, part.color, part.digits); return;
    case 'talons': talons(rig, a.fit.build, part.reach, part.color, part.size); return;
    case 'beak': {
      const horn = physical(part.gloss);
      for (const c of part.cones) {
        const m = add(head, new ConeGeometry(c.radius, c.length, c.segments), horn, { x: c.at[0] - h.x, y: c.at[1] - h.y, z: c.at[2] - h.z, rx: c.rx });
        m.scale.set(...c.scale);
      }
      return;
    }
    case 'horns': {
      const bone = physical(part.gloss);
      for (const side of [1, -1]) add(head, hornGeometry(part.path.map((p) => [side * p[0] - h.x, p[1] - h.y, p[2] - h.z]), part.radius), bone);
      return;
    }
    case 'studs': {
      const dark = new MeshStandardMaterial({ color: part.color, roughness: part.roughness });
      for (const side of [1, -1]) add(head, new SphereGeometry(part.radius, 8, 6), dark, { x: side * part.at[0] - h.x, y: part.at[1] - h.y, z: part.at[2] - h.z, cast: false });
      return;
    }
    case 'wings': {
      const chest = rig.bone('chest'), c = rig.rest('chest');
      const membrane = new MeshStandardMaterial({ color: part.membrane, roughness: 0.75, side: DoubleSide });
      const strut = new MeshStandardMaterial({ color: part.strut, roughness: 0.6 });
      for (const side of [1, -1]) {
        const wing = new Group();
        // Each wing is drawn for its own side. Mirroring one with a negative scale turns its faces
        // inside out to the lights, and it shades black from behind.
        wing.position.set(side * part.root[0] - c.x, part.root[1] - c.y, part.root[2] - c.z);
        wing.rotation.set(0, side * part.yaw, side * part.roll);
        wing.scale.setScalar(part.scale);
        add(wing, new ShapeGeometry(shapeOf(part.outline, side), 10), membrane);
        for (const [x, y] of part.fingers) {
          const from = new Vector3(side * part.hub[0], part.hub[1], 0), to = new Vector3(side * x, y, 0), len = from.distanceTo(to);
          const rib = add(wing, new CylinderGeometry(0.004, 0.008, len, 6), strut, { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 });
          rib.rotation.z = Math.atan2(to.y - from.y, to.x - from.x) - Math.PI / 2;
        }
        // The arm of the wing, from its root up to the hub the struts fan out from.
        const arm = add(wing, new CylinderGeometry(0.011, 0.008, Math.hypot(part.hub[0], part.hub[1]), 6), strut, { x: (side * part.hub[0]) / 2, y: part.hub[1] / 2 });
        arm.rotation.z = -side * Math.atan2(part.hub[0], part.hub[1]);
        chest.add(wing);
      }
      return;
    }
    case 'spines': {
      const spine = new MeshStandardMaterial({ color: part.color, roughness: 0.7 });
      const neck = rig.bone('neck'), n = rig.rest('neck'), nk = part.neck;
      for (let i = 0; i < nk.count; i++) add(neck, new ConeGeometry(0.014, 0.045, 4), spine, { y: nk.y + i * nk.step - n.y, z: nk.z - n.z, rx: -Math.PI / 2 + 0.5 }).scale.x = 0.5;
      const { joints, radii } = part.tail;
      for (let i = 0; i < joints.length - 1; i++) {
        const tb = rig.bone(`tail${i}`), at = rig.rest(`tail${i}`), p = joints[i], q = joints[i + 1];
        const slope = Math.atan2(q[1] - p[1], -(q[2] - p[2]));
        for (let j = 0; j < 2; j++) {
          const t = (j + 0.5) / 2, r = radii[i] + (radii[i + 1] - radii[i]) * t;
          add(tb, new ConeGeometry(r * 0.3, r * 0.6, 4), spine, {
            y: p[1] + (q[1] - p[1]) * t + r * 0.98 * Math.cos(slope) - at.y,
            z: p[2] + (q[2] - p[2]) * t + r * 0.98 * Math.sin(slope) - at.z,
            rx: slope,
          }).scale.x = 0.5;
        }
      }
      // The spade sits on the very end of the tail, pointing along its last stretch.
      const last = joints.length - 2, tip = joints[joints.length - 1], prev = joints[last], lastAt = rig.rest(`tail${last}`);
      const dir = new Vector3(tip[0] - prev[0], tip[1] - prev[1], tip[2] - prev[2]).normalize();
      const blade = new ConeGeometry(part.spade.radius, part.spade.length, 4);
      blade.rotateY(Math.PI / 4);
      blade.scale(1, 1, 0.28);
      const spade = add(rig.bone(`tail${last}`), blade, spine, { x: tip[0] + dir.x * 0.04 - lastAt.x, y: tip[1] + dir.y * 0.04 - lastAt.y, z: tip[2] + dir.z * 0.04 - lastAt.z });
      spade.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), dir);
      return;
    }
  }
}

/** Builds every rigid part of `a`'s body on `rig`. */
export function buildParts(rig: Rig, mats: Materials, a: Anatomy): void {
  for (const part of a.parts) build(rig, mats, a, part);
}
