import { CylinderGeometry, DoubleSide, Group, MeshStandardMaterial, type Mesh } from 'three';
import { add, rbox, turned } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import { PALETTE, type Prop } from '../prop';

export interface GramophoneProp extends Prop {
  record: Mesh;
}

/** A horn gramophone on its cabinet. Faces +Z. */
export function gramophone(mats: Materials): GramophoneProp {
  const g = new Group();
  const cab = mats.wood(PALETTE.walnut), box = mats.wood(PALETTE.mahogany, 0.9);
  const leg = turned([[0.02, 0], [0.03, 0.03], [0.024, 0.2], [0.036, 0.26]], 12);
  for (const x of [-0.27, 0.27]) for (const z of [-0.27, 0.27]) add(g, leg, cab, { x, z });
  add(g, rbox(0.66, 0.46, 0.66, 0.02), cab, { y: 0.49 });
  add(g, rbox(0.7, 0.035, 0.7, 0.012), cab, { y: 0.735 });
  for (const s of [-1, 1]) add(g, rbox(0.24, 0.3, 0.012, 0.005), mats.wood(PALETTE.mahogany), { x: s * 0.15, y: 0.49, z: 0.332 });
  add(g, turned([[0, 0], [0.012, 0], [0.016, 0.012], [0, 0.02]], 10), mats.brass, { x: -0.03, y: 0.5, z: 0.345, rx: Math.PI / 2 });

  add(g, rbox(0.46, 0.15, 0.46, 0.02), box, { y: 0.83 });
  add(g, new CylinderGeometry(0.19, 0.19, 0.012, 32), mats.velvet(PALETTE.green), { y: 0.911 });
  const vinyl = new MeshStandardMaterial({ color: 0x0c0a09, roughness: 0.32, metalness: 0.2, envMapIntensity: 5 });
  const record = add(g, new CylinderGeometry(0.175, 0.175, 0.006, 40), vinyl, { y: 0.921 });
  record.userData.dynamic = true;
  add(record, new CylinderGeometry(0.055, 0.055, 0.007, 24), mats.felt(PALETTE.oxblood), { y: 0.001, cast: false });
  add(g, new CylinderGeometry(0.006, 0.006, 0.03, 8), mats.brass, { y: 0.93 });

  // Tone arm and horn.
  add(g, turned([[0.03, 0], [0.03, 0.03], [0.014, 0.05], [0.014, 0.12]], 12), mats.brass, { x: -0.17, y: 0.905, z: -0.16 });
  add(g, new CylinderGeometry(0.009, 0.012, 0.25, 8), mats.brass, { x: -0.08, y: 0.99, z: -0.09, rz: Math.PI / 2, ry: -0.6 });
  add(g, rbox(0.04, 0.03, 0.05, 0.008), mats.iron, { x: 0.02, y: 0.975, z: -0.02 });
  const flare: [number, number][] = [];
  for (let i = 0; i <= 14; i++) { const t = i / 14; flare.push([0.022 + 0.33 * Math.pow(t, 2.3), t * 0.6]); }
  const hornMat = (mats.brass as MeshStandardMaterial).clone();
  hornMat.side = DoubleSide;
  add(g, turned(flare, 32), hornMat, { x: -0.17, y: 1.02, z: -0.16, rx: 0.95, rz: -0.38 });
  add(g, new CylinderGeometry(0.006, 0.006, 0.12, 6), mats.brass, { x: 0.25, y: 0.83, z: 0.05, rz: Math.PI / 2 });
  add(g, turned([[0, 0], [0.014, 0.004], [0.014, 0.03], [0, 0.034]], 8), box, { x: 0.31, y: 0.8, z: 0.05 });

  return { object: g, boxes: [{ x: 0, z: 0, w: 0.76, d: 0.76, h: 1.5 }], seats: [], record };
}
