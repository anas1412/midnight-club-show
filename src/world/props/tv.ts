import { CanvasTexture, CylinderGeometry, Group, MeshBasicMaterial, Mesh, NearestFilter, NoBlending, ShaderMaterial, ShapeGeometry, Shape, SRGBColorSpace, Vector3 } from 'three';
import { add, rbox, turned } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import { PALETTE, type Prop } from '../prop';

export interface TvProp extends Prop {
  /** Redraws the static. `level` 0..1 is the tube's brightness. */
  flicker(level: number): void;
  /** How far the set is switched on: 0 is a dark tube, 1 the full live picture. In between it opens or shuts like an old tube. */
  setPower(power: number, time: number): void;
  /** The screen's corners in the world: top-left, top-right, bottom-right, bottom-left as a viewer sees them. */
  corners(): Vector3[];
  /** Turns a channel knob one stop: 0 is the top knob (forward), 1 the bottom (back). */
  turnKnob(which: 0 | 1): void;
  /** Shows the music programme: bars that bounce with the tune. `pulse` 0..1 is how fresh the beat is. */
  programme(level: number, time: number, pulse: number): void;
}

/** A 1960s wood-cabinet television on splayed legs. Faces +Z. */
export function tv(mats: Materials): TvProp {
  const g = new Group();
  const wood = mats.wood(PALETTE.oak, 0.8);
  const leg = new CylinderGeometry(0.03, 0.016, 0.34, 10);
  for (const x of [-1, 1]) for (const z of [-1, 1]) add(g, leg, mats.wood(PALETTE.walnut), { x: x * 0.48, y: 0.16, z: z * 0.16, rz: x * -0.16, rx: z * 0.16 });
  add(g, rbox(1.2, 0.62, 0.46, 0.04), wood, { y: 0.64 });
  add(g, rbox(0.7, 0.54, 0.03, 0.02), mats.bakelite, { x: -0.2, y: 0.64, z: 0.232 });

  const canvas = document.createElement('canvas');
  canvas.width = 64; canvas.height = 48;
  const ctx = canvas.getContext('2d')!;
  const tex = new CanvasTexture(canvas);
  tex.magFilter = NearestFilter; tex.colorSpace = SRGBColorSpace;
  const tube = new MeshBasicMaterial({ map: tex });
  // The picture: a 4:3 rectangle with the soft corners of an old tube, set in the dark surround.
  const SW = 0.6, SH = 0.45, r = 0.045;
  const face = new Shape();
  face.moveTo(-SW / 2 + r, -SH / 2);
  face.lineTo(SW / 2 - r, -SH / 2); face.quadraticCurveTo(SW / 2, -SH / 2, SW / 2, -SH / 2 + r);
  face.lineTo(SW / 2, SH / 2 - r); face.quadraticCurveTo(SW / 2, SH / 2, SW / 2 - r, SH / 2);
  face.lineTo(-SW / 2 + r, SH / 2); face.quadraticCurveTo(-SW / 2, SH / 2, -SW / 2, SH / 2 - r);
  face.lineTo(-SW / 2, -SH / 2 + r); face.quadraticCurveTo(-SW / 2, -SH / 2, -SW / 2 + r, -SH / 2);
  const glass = new ShapeGeometry(face, 6);
  // Stretch the picture over the whole face, corner to corner.
  const at = glass.getAttribute('position'), uv = glass.getAttribute('uv');
  for (let i = 0; i < at.count; i++) uv.setXY(i, at.getX(i) / SW + 0.5, at.getY(i) / SH + 0.5);
  add(g, glass, tube, { x: -0.2, y: 0.64, z: 0.249, cast: false });
  // The live picture is not drawn by the game: this pane leaves the canvas empty where the
  // picture should be, and the player behind the canvas shows through. Anything nearer the
  // camera still covers it. What the pane does draw is the tube itself: scan lines, dark
  // corners, and the way an old set opens from a bright line and shuts down to a dot.
  const paneMat = new ShaderMaterial({
    uniforms: { power: { value: 0 }, time: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float power, time; varying vec2 vUv;
      void main() {
        vec2 c = vUv - 0.5;
        // Switching on: a line spreads across the tube, then opens up and down.
        float wide = clamp(power / 0.3, 0.0, 1.0);
        float tall = clamp((power - 0.25) / 0.75, 0.0, 1.0);
        tall = tall * tall * (3.0 - 2.0 * tall);
        vec2 half_ = vec2(0.5 * wide, max(0.006, 0.5 * tall));
        float inside = step(abs(c.x), half_.x) * step(abs(c.y), half_.y) * step(0.001, power);
        // How much of the picture behind is covered: 1 hides it.
        float lines = 0.16 * (0.5 + 0.5 * sin(vUv.y * 3.14159 * 2.0 * 110.0));
        float roll = 0.05 * (0.5 + 0.5 * sin(vUv.y * 5.0 - time * 1.3));
        float corner = 0.55 * smoothstep(0.34, 0.74, length(c * vec2(1.0, 1.12)));
        float cover = clamp(lines + roll + corner, 0.0, 1.0);
        // The phosphor burns white while the picture is squeezed thin.
        float flash = inside * (1.0 - tall) * (1.0 - tall);
        cover = mix(1.0, cover, inside);
        cover = max(cover, flash);
        gl_FragColor = vec4(vec3(1.0, 0.97, 0.9) * flash * 1.5, cover);
      }`,
    blending: NoBlending,
  });
  const pane = new Mesh(glass, paneMat);
  pane.position.set(-0.2, 0.64, 0.2505);
  // Kept out of the merge of still meshes.
  pane.userData.dynamic = true;
  g.add(pane);

  add(g, rbox(0.3, 0.5, 0.02, 0.01), mats.felt(PALETTE.cream), { x: 0.4, y: 0.64, z: 0.236 });
  const knob = turned([[0, 0], [0.04, 0], [0.042, 0.012], [0.03, 0.03], [0, 0.032]], 16);
  // The two knobs change channel: the top one forward, the bottom one back. They turn, so they stay out of the merge.
  const knobs = [0.76, 0.62].map((y) => {
    const k = add(g, knob, mats.brass, { x: 0.4, y, z: 0.246, rx: Math.PI / 2 });
    k.userData.dynamic = true;
    // A pointer line across the face, so a turn can be seen on a round knob.
    add(k, rbox(0.008, 0.004, 0.05, 0.002), mats.bakelite, { y: 0.033, cast: false });
    return k;
  });
  add(g, turned([[0, 0], [0.05, 0], [0.04, 0.02], [0, 0.025]], 14), mats.bakelite, { y: 0.95 });
  for (const s of [-1, 1]) add(g, new CylinderGeometry(0.004, 0.004, 0.5, 6), mats.brass, { x: s * 0.11, y: 1.18, rz: s * -0.42 });

  const image = ctx.createImageData(64, 48);
  return {
    object: g,
    boxes: [{ x: 0, z: 0, w: 1.3, d: 0.6, h: 1.0 }],
    seats: [],
    turnKnob(which: 0 | 1) {
      // A click round to the next stop, an eighth of a turn.
      knobs[which].rotation.y += (which === 0 ? -1 : 1) * Math.PI / 4;
    },
    setPower(power: number, time: number) { paneMat.uniforms.power.value = power; paneMat.uniforms.time.value = time; },
    corners: () => [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]) => pane.localToWorld(new Vector3(x * SW / 2, y * SH / 2, 0))),
    programme(level: number, time: number, pulse: number) {
      ctx.fillStyle = '#10131c'; ctx.fillRect(0, 0, 64, 48);
      for (let i = 0; i < 9; i++) {
        const h = 6 + (14 + 12 * pulse) * (0.5 + 0.5 * Math.sin(time * (2.1 + i * 0.37) + i * 1.7));
        ctx.fillStyle = i % 3 === 0 ? '#e9b45a' : '#cfc7b2';
        ctx.fillRect(5 + i * 6, 42 - h, 4, h);
      }
      // A little snow over the picture: it is still an old set.
      ctx.fillStyle = 'rgba(255,255,255,.14)';
      for (let i = 0; i < 40; i++) ctx.fillRect(Math.random() * 64, Math.random() * 48, 1, 1);
      tex.needsUpdate = true;
      tube.color.setScalar(0.05 + 1.5 * level);
    },
    flicker(level: number) {
      const d = image.data;
      for (let i = 0; i < d.length; i += 4) {
        const v = Math.random() * 190 + 40;
        d[i] = v; d[i + 1] = v * 0.97; d[i + 2] = v * 0.9; d[i + 3] = 255;
      }
      ctx.putImageData(image, 0, 0);
      tex.needsUpdate = true;
      tube.color.setScalar(0.05 + 1.5 * level);
    },
  };
}
