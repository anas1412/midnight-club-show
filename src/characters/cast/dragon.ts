import { CatmullRomCurve3, ConeGeometry, CylinderGeometry, DoubleSide, Group, MeshPhysicalMaterial, MeshStandardMaterial, Shape, ShapeGeometry, SphereGeometry, TubeGeometry, Vector3, type BufferGeometry } from 'three';
import { add } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import { brow, oval, seat, type Brow } from './hats';
import type { Rig } from '../rig';
import { capsule, ellipsoid, type Prim, type V3 } from '../sdf';
import type { GarmentSpec } from '../spec';
import type { DressedSpec } from '../dressed';
import { ball, bipedBones, bowTie, fingers, grow, limbs, sleeves, trouserLegs, type Build, type LimbLook, type Part } from './build';

/** The Dragon: "the illusionist". Violet hide, ivory horns, small wings. Top hat, black tailcoat, white tie. */
const VIOLET = 0x6a3f9a, DEEP = 0x432767, LILAC = 0xcdb7e0;
const BLACK = 0x1a1a22, WHITE = 0xf0ebe0, CHARCOAL = 0x2c2c33, IVORY = 0xe9dfc8, PLUM = 0x8a4a86;

const TAIL: V3[] = [[0, 0.6, -0.1], [0, 0.52, -0.26], [0, 0.42, -0.44], [0, 0.36, -0.63], [0, 0.4, -0.82], [0, 0.52, -0.96]];
const TAIL_R = [0.09, 0.075, 0.058, 0.042, 0.03, 0.022];
const B: Build = {
  hips: 0.6, spine: 0.72, chest: 0.89, neck: 1.05, head: [0, 1.16, 0.01],
  shoulder: [0.175, 1.0, 0], upperArm: 0.22, foreArm: 0.2,
  hipX: 0.095, hipY: 0.58, kneeY: 0.33, ankleY: 0.09,
  tail: TAIL,
};
const LOOK: LimbLook = { color: VIOLET, hand: DEEP, foot: DEEP, arm: [0.058, 0.048, 0.042], leg: [0.082, 0.06, 0.048], handR: 0.045, footR: 0.05, footLen: 0.15, fur: 0, pawFur: 0 };
const HIPS: Part = { c: [0, 0.62, 0], r: [0.15, 0.11, 0.125] };
const BELLY: Part = { c: [0, 0.77, 0.015], r: [0.145, 0.14, 0.12] };
const CHEST: Part = { c: [0, 0.94, 0.005], r: [0.16, 0.135, 0.118] };

function body(): Prim[] {
  const hide = { color: VIOLET, fur: 0 };
  const p: Prim[] = [
    ellipsoid('hips', 'hips', HIPS.c, HIPS.r, { ...hide, k: 0.05 }),
    ellipsoid('belly', 'spine', BELLY.c, BELLY.r, { ...hide, k: 0.06 }),
    ellipsoid('chest', 'chest', CHEST.c, CHEST.r, { ...hide, k: 0.06 }),
    capsule('neck', 'neck', [0, 1.03, 0], [0, 1.18, 0.015], 0.07, 0.066, { ...hide, k: 0.05 }),
    ellipsoid('skull', 'head', [0, 1.28, 0.02], [0.135, 0.115, 0.14], { ...hide, k: 0.04 }),
    ellipsoid('snout', 'head', [0, 1.255, 0.2], [0.078, 0.06, 0.125], { ...hide, k: 0.05 }),
    ellipsoid('jaw', 'head', [0, 1.212, 0.17], [0.062, 0.03, 0.11], { color: LILAC, fur: 0, k: 0.02 }),
    ellipsoid('throat', 'head', [0, 1.13, 0.07], [0.07, 0.11, 0.05], { color: LILAC, fur: 0, paint: true }),
    ...limbs(B, LOOK),
  ];
  for (let i = 0; i < TAIL.length - 1; i++) p.push(capsule(`tail${i}`, `tail${i}`, TAIL[i], TAIL[i + 1], TAIL_R[i], TAIL_R[i + 1], { color: i > 2 ? DEEP : VIOLET, fur: 0, k: 0.05 }));
  for (const side of [1, -1] as const) {
    const s = side === 1 ? 'L' : 'R';
    p.push(
      ellipsoid(`brow${s}`, 'head', [side * 0.072, 1.348, 0.095], [0.052, 0.028, 0.055], { color: DEEP, fur: 0, k: 0.03 }),
      ellipsoid(`nostril${s}`, 'head', [side * 0.034, 1.288, 0.3], [0.026, 0.024, 0.028], { color: DEEP, fur: 0, k: 0.025 }),
    );
  }
  return p;
}

function garments(): GarmentSpec[] {
  const trousers: Prim[] = [ellipsoid('seat', 'hips', HIPS.c, grow(HIPS, 0.016), { k: 0.05 }), ...trouserLegs(B, LOOK, 0.02, B.ankleY - 0.01)];
  const shirt: Prim[] = [
    ellipsoid('sChest', 'chest', CHEST.c, grow(CHEST, 0.012), { k: 0.06 }),
    ellipsoid('sBelly', 'spine', BELLY.c, grow(BELLY, 0.012), { k: 0.06 }),
    capsule('sCollar', 'neck', [0, 1.035, 0.004], [0, 1.085, 0.008], 0.086, 0.084, { k: 0.02 }),
  ];
  const coat: Prim[] = [
    ellipsoid('jChest', 'chest', CHEST.c, grow(CHEST, 0.028), { k: 0.06 }),
    ellipsoid('jBelly', 'spine', BELLY.c, grow(BELLY, 0.028), { k: 0.06 }),
    // The tails hang behind the hips.
    ellipsoid('jTails', 'hips', [0, 0.56, -0.05], [0.165, 0.19, 0.13], { k: 0.05 }),
    ...sleeves(B, LOOK, 0.022, 0.9, 'j'),
  ];
  return [
    { name: 'trousers', prims: trousers, color: CHARCOAL, carve: (_x, y) => Math.min(y - 0.105, 0.73 - y) },
    { name: 'shirt', collar: true, prims: shirt, color: WHITE, carve: (_x, y) => y - 0.66 },
    {
      name: 'tailcoat', lapels: true, buttons: { count: 2, color: 0x2c2c34 }, drape: 0.18, prims: coat, color: BLACK,
      // Open V at the chest, neck hole, and a front cut away below the waist so only the tails remain.
      carve: (x, y, z) => Math.min(ball(x, y, z, [0, 1.0, 0.15], [0.062, 0.18, 0.1]), ball(x, y, z, [0, 1.11, 0], [0.1, 0.075, 0.1]), Math.max(y - 0.685, 0.02 - z), y - 0.4),
    },
  ];
}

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

/** Horns, top hat, wings, back spines, tail spade, white tie and fingers. */
function dress(rig: Rig, mats: Materials, fit: Brow): void {
  const head = rig.bone('head'), h = rig.rest('head');
  const bone = new MeshPhysicalMaterial({ color: IVORY, roughness: 0.4, clearcoat: 0.3 });
  for (const side of [1, -1]) {
    add(head, hornGeometry([[side * 0.115, 1.3 - h.y, -0.05 - h.z], [side * 0.2, 1.35 - h.y, -0.11 - h.z], [side * 0.225, 1.45 - h.y, -0.2 - h.z], [side * 0.21, 1.51 - h.y, -0.29 - h.z]], 0.03), bone);
  }
  const felt = mats.felt(0x121117);
  // The horns grow from the sides of the head and sweep back, clear of the brim.
  const hat = seat(head, h, fit);
  hat.rotation.set(0.04, 0, -0.05);
  oval(hat, fit, [[1, 0], [1.28, -0.003], [1.35, 0.006], [1.32, 0.017], [1.03, 0.012], [1, 0.17], [1.07, 0.182], [0, 0.182]], felt);
  oval(hat, fit, [[1.03, 0.014], [1.01, 0.05]], mats.felt(PLUM));
  const dark = new MeshStandardMaterial({ color: 0x1e1230, roughness: 0.6 });
  for (const side of [1, -1]) add(head, new SphereGeometry(0.006, 8, 6), dark, { x: side * 0.036, y: 1.296 - h.y, z: 0.326 - h.z, cast: false });

  // Small wings, folded against the back.
  const chest = rig.bone('chest'), c = rig.rest('chest');
  // Each wing is drawn for its own side, `s` = 1 or -1 across x. Mirroring one with a negative scale
  // turns its faces inside out to the lights, and it shades black from behind.
  const outlineFor = (s: number): Shape => {
    const o = new Shape();
    o.moveTo(0, 0);
    o.lineTo(s * 0.1, 0.2);
    o.lineTo(s * 0.34, 0.26);
    o.quadraticCurveTo(s * 0.27, 0.12, s * 0.3, -0.02);
    o.quadraticCurveTo(s * 0.21, 0.02, s * 0.2, -0.12);
    o.quadraticCurveTo(s * 0.12, -0.06, s * 0.08, -0.2);
    o.quadraticCurveTo(s * 0.05, -0.08, 0, 0);
    return o;
  };
  const membrane = new MeshStandardMaterial({ color: PLUM, roughness: 0.75, side: DoubleSide });
  const strut = new MeshStandardMaterial({ color: DEEP, roughness: 0.6 });
  for (const side of [1, -1]) {
    const wing = new Group();
    // Rooted on the shoulder blades and swept back and out, the same on both sides.
    wing.position.set(side * 0.055, 0.99 - c.y, -0.14 - c.z);
    wing.rotation.set(0, side * 1.0, side * 0.12);
    wing.scale.setScalar(1.2);
    add(wing, new ShapeGeometry(outlineFor(side), 10), membrane);
    for (const [x, y] of [[0.34, 0.26], [0.3, -0.02], [0.2, -0.12], [0.08, -0.2]]) {
      const from = new Vector3(side * 0.1, 0.2, 0), to = new Vector3(side * x, y, 0), len = from.distanceTo(to);
      const rib = add(wing, new CylinderGeometry(0.004, 0.008, len, 6), strut, { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 });
      rib.rotation.z = Math.atan2(to.y - from.y, to.x - from.x) - Math.PI / 2;
    }
    const arm = add(wing, new CylinderGeometry(0.011, 0.008, 0.224, 6), strut, { x: side * 0.05, y: 0.1 });
    arm.rotation.z = -side * Math.atan2(0.1, 0.2);
    chest.add(wing);
  }

  // Spines down the back of the neck and along the tail, and a spade at the tip.
  const spine = new MeshStandardMaterial({ color: DEEP, roughness: 0.7 });
  const neck = rig.bone('neck'), n = rig.rest('neck');
  for (let i = 0; i < 3; i++) add(neck, new ConeGeometry(0.014, 0.045, 4), spine, { y: 1.06 + i * 0.045 - n.y, z: -0.068 - n.z, rx: -Math.PI / 2 + 0.5 }).scale.x = 0.5;
  for (let i = 0; i < TAIL.length - 1; i++) {
    const tb = rig.bone(`tail${i}`), at = rig.rest(`tail${i}`), a = TAIL[i], b = TAIL[i + 1];
    const slope = Math.atan2(b[1] - a[1], -(b[2] - a[2]));
    for (let j = 0; j < 2; j++) {
      const t = (j + 0.5) / 2, r = TAIL_R[i] + (TAIL_R[i + 1] - TAIL_R[i]) * t;
      add(tb, new ConeGeometry(r * 0.3, r * 0.6, 4), spine, {
        y: a[1] + (b[1] - a[1]) * t + r * 0.98 * Math.cos(slope) - at.y,
        z: a[2] + (b[2] - a[2]) * t + r * 0.98 * Math.sin(slope) - at.z,
        rx: slope,
      }).scale.x = 0.5;
    }
  }
  // The spade sits on the very end of the tail, pointing along its last stretch.
  const last = TAIL.length - 2, tip = TAIL[TAIL.length - 1], prev = TAIL[last], lastAt = rig.rest(`tail${last}`);
  const along = new Vector3(tip[0] - prev[0], tip[1] - prev[1], tip[2] - prev[2]).normalize();
  const blade = new ConeGeometry(0.06, 0.12, 4);
  blade.rotateY(Math.PI / 4);
  blade.scale(1, 1, 0.28);
  const spade = add(rig.bone(`tail${last}`), blade, spine, { x: tip[0] + along.x * 0.04 - lastAt.x, y: tip[1] + along.y * 0.04 - lastAt.y, z: tip[2] + along.z * 0.04 - lastAt.z });
  spade.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), along);

  bowTie(rig, mats, [0, 1.055, 0.1], 0xf0ebe0, 0.95);
  fingers(rig, B, LOOK.handR, DEEP);
}

export function dragon(): DressedSpec {
  const prims = body(), fit = brow(prims, 1.35);
  return {
    name: 'Dragon',
    bones: bipedBones(B),
    body: prims,
    garments: garments(),
    furLength: 0,
    scales: 58,
    eyes: [
      { pos: [0.072, 1.31, 0.122], radius: 0.028, iris: 0x3fc4b0, yaw: 0.35 },
      { pos: [-0.072, 1.31, 0.122], radius: 0.028, iris: 0x3fc4b0, yaw: -0.35 },
    ],
    lid: 0x3a2259,
    legs: { thigh: B.hipY - B.kneeY, shin: B.kneeY - B.ankleY, ankle: B.ankleY, hipWidth: B.hipX },
    seatRise: 0.1,
    tailBones: TAIL.length - 1,
    tailSeat: 0.4,
    dress: (rig, mats) => dress(rig, mats, fit),
  };
}
