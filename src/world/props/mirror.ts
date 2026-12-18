import { CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshBasicNodeMaterial, Shape, ShapeGeometry, TorusGeometry, type Camera, type Object3D, type RenderTarget, type WebGPURenderer } from 'three/webgpu';
import { color, context, reflector } from 'three/tsl';
import { skipOcclusion } from '../../render/layers';
import { add, rbox, turned } from '../../render/geometry';
import type { Materials } from '../../render/materials/library';
import { PALETTE } from '../prop';

export interface MirrorProp {
  object: Group;
  /**
   * Whether the glass is drawn, and so reflects (only from inside, below the landing). Call once
   * a frame with the camera the room is drawn with: the reflection sees what it sees.
   */
  setActive(on: boolean, camera: Camera): void;
  /** Sets the height of the reflected picture, in pixels, for a window `screenHeight` pixels high. */
  setPixels(pixels: number, screenHeight: number): void;
  /**
   * Builds, in the background, the shaders of everything in `scene` as the reflection draws it:
   * into its own picture, one colour and no multisampling, so not one is the room's own. Left to
   * the first frame the glass shows, they would be built there with the page frozen meanwhile.
   */
  compileAsync(renderer: WebGPURenderer, scene: Object3D, camera: Camera): Promise<void>;
}

/**
 * A pier glass: a tall arched dressing mirror on a panelled plinth, in the same
 * walnut, mahogany and brass as the door beside it, with a candle arm on each side.
 * Origin on the floor at the wall face; faces +Z into the room.
 * `pixels` is the height of the reflected picture.
 */
export function pierGlass(mats: Materials, pixels: number): MirrorProp {
  const g = new Group();
  const walnut = mats.wood(PALETTE.walnut), mahogany = mats.wood(PALETTE.mahogany, 0.8);
  // The glass: 0.56 wide, straight sides from `foot` to `spring`, then a round arch.
  const R = 0.28, foot = 0.47, spring = 1.66;

  // Plinth, panelled like the wall below the rail.
  add(g, rbox(0.9, 0.32, 0.17, 0.012), walnut, { y: 0.16, z: 0.085 });
  add(g, rbox(0.95, 0.07, 0.19, 0.014), mahogany, { y: 0.035, z: 0.095 });
  add(g, rbox(0.62, 0.16, 0.014, 0.008), mahogany, { y: 0.185, z: 0.173, cast: false });
  add(g, rbox(0.5, 0.09, 0.012, 0.006), walnut, { y: 0.185, z: 0.182, cast: false });
  add(g, rbox(0.98, 0.045, 0.21, 0.014), mahogany, { y: 0.34, z: 0.105 });

  // Back board, standing proud of the wall's own panelling and rail.
  add(g, rbox(0.84, 1.74, 0.05, 0.012), walnut, { y: 1.23, z: 0.085 });
  // The frame round the glass: two stiles, a bottom rail and a moulded arch.
  for (const s of [-1, 1]) add(g, rbox(0.09, spring - foot + 0.09, 0.05, 0.012), mahogany, { x: s * (R + 0.045), y: (spring + foot - 0.09) / 2, z: 0.135 });
  add(g, rbox(R * 2, 0.09, 0.05, 0.012), mahogany, { y: foot - 0.045, z: 0.135 });
  const ring = new Shape();
  ring.absarc(0, 0, R + 0.09, 0, Math.PI, false);
  ring.absarc(0, 0, R, Math.PI, 0, true);
  ring.closePath();
  add(g, new ExtrudeGeometry(ring, { depth: 0.034, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2, curveSegments: 28 }), mahogany, { y: spring, z: 0.118 });
  // A gilt bead where the wood meets the glass.
  add(g, new TorusGeometry(R, 0.009, 8, 32, Math.PI), mats.brass, { y: spring, z: 0.166, cast: false });
  for (const s of [-1, 1]) add(g, new CylinderGeometry(0.009, 0.009, spring - foot, 8), mats.brass, { x: s * R, y: (spring + foot) / 2, z: 0.166, cast: false });
  add(g, new CylinderGeometry(0.009, 0.009, R * 2, 8), mats.brass, { y: foot, z: 0.166, rz: Math.PI / 2, cast: false });
  // Keystone, and a brass rosette in each corner above the arch.
  add(g, rbox(0.09, 0.14, 0.07, 0.014), mahogany, { y: spring + R + 0.06, z: 0.14 });
  const rosette = turned([[0, 0], [0.036, 0], [0.04, 0.006], [0.026, 0.012], [0.02, 0.02], [0.008, 0.026], [0, 0.026]], 16);
  for (const s of [-1, 1]) add(g, rosette, mats.brass, { x: s * 0.335, y: spring + R + 0.045, z: 0.11, rx: Math.PI / 2, cast: false });

  // Head: the same two stacked mouldings as the door's, and an urn on top.
  add(g, rbox(0.94, 0.075, 0.13, 0.015), walnut, { y: 2.135, z: 0.085 });
  add(g, rbox(1.04, 0.04, 0.17, 0.012), mahogany, { y: 2.19, z: 0.095 });
  add(g, turned([[0, 0], [0.05, 0], [0.036, 0.018], [0.018, 0.034], [0.052, 0.075], [0.044, 0.108], [0.014, 0.126], [0.02, 0.14], [0, 0.168]], 18), mats.brass, { y: 2.21, z: 0.095 });

  // A candle arm on each stile.
  const pan = turned([[0, 0], [0.012, 0], [0.034, 0.012], [0.036, 0.018], [0.014, 0.018], [0.014, 0.03], [0, 0.03]], 14);
  for (const s of [-1, 1]) {
    const x = s * (R + 0.045);
    add(g, rbox(0.05, 0.15, 0.012, 0.005), mats.brass, { x, y: 1.22, z: 0.164, cast: false });
    add(g, new TorusGeometry(0.05, 0.007, 8, 14, Math.PI / 2), mats.brass, { x, y: 1.235, z: 0.17, ry: -Math.PI / 2, rz: -Math.PI / 2, cast: false });
    add(g, pan, mats.brass, { x, y: 1.185, z: 0.22, cast: false });
    add(g, new CylinderGeometry(0.0095, 0.0105, 0.1, 10), mats.paper, { x, y: 1.265, z: 0.22, cast: false });
    add(g, new CylinderGeometry(0.0015, 0.0015, 0.012, 5), mats.iron, { x, y: 1.32, z: 0.22, cast: false });
  }

  // The glass itself, a true reflection of the room. Old silvering: a little warm, a little dim.
  const pane = new Shape();
  pane.moveTo(-R, foot); pane.lineTo(R, foot); pane.lineTo(R, spring);
  pane.absarc(0, spring, R, 0, Math.PI, false);
  pane.closePath();
  // The reflection is one more drawing of the whole room: once a frame (bounces: false makes it a
  // per-frame update, not one for every pass that draws the glass), and only while the glass is drawn.
  // Its size is a share of the window's (resolutionScale), set from the quality's height in pixels.
  const reflection = reflector({ resolutionScale: 0.5, bounces: false, generateMipmaps: false, samples: 0 });
  // The reflection is drawn from inside the room's pass, and would take that pass's corner shading
  // (render/post.ts), worked out for the room's camera, not the reflection's: its surfaces would be
  // darkened by the wrong shadows. It is drawn with a plain context of its own instead, the one its
  // compile (below) uses too, so the shaders built in the background are the ones it draws with.
  const plain = context();
  const base = reflection.reflector;
  /**
   * The reflection's picture for the room's camera. Its colour texture is named as a pass's is,
   * 'output': a material that lists its own outputs (render/window.ts) has them matched to the
   * target's textures by name (three's MRTNode), and would otherwise find nothing to write to.
   */
  const pictureFor = (camera: Camera): RenderTarget => {
    const target = base.getRenderTarget(base.getVirtualCamera(camera));
    target.texture.name = 'output';
    return target;
  };
  const drawReflection = base.updateBefore.bind(base);
  base.updateBefore = (frame) => {
    pictureFor(frame.camera as Camera);
    const renderer = frame.renderer as WebGPURenderer;
    const was = renderer.contextNode;
    renderer.contextNode = plain;
    try {
      return drawReflection(frame);
    } finally {
      renderer.contextNode = was;
    }
  };
  const glass = new Mesh(new ShapeGeometry(pane, 28), new MeshBasicNodeMaterial({ colorNode: reflection.mul(color(0x8f8a80)) }));
  glass.position.z = 0.121;
  // The glass's own plane is the mirror's: the reflector's target faces +Z with it.
  glass.add(reflection.target);
  // It casts no shadow and sits out of the occlusion's pre-pass: no other pass draws it.
  glass.castShadow = false;
  skipOcclusion(glass);
  // Dark until setActive says the hall is in view: a drawn glass draws the whole house again.
  glass.visible = false;
  glass.userData.drawsAScene = true;
  // Kept out of the merge of still meshes: it carries its own shader.
  const holder = new Group();
  holder.userData.dynamic = true;
  holder.add(glass);
  g.add(holder);

  const setPixels = (tall: number, screenHeight: number): void => {
    reflection.reflector.resolutionScale = Math.min(1, tall / Math.max(1, screenHeight));
  };
  setPixels(pixels, innerHeight * devicePixelRatio);
  return {
    object: g,
    setActive(on, camera) {
      glass.visible = on;
      // The reflection's camera draws every layer the room's camera does (fur, beams: render/layers.ts).
      if (on) reflection.reflector.getVirtualCamera(camera).layers.mask = camera.layers.mask;
    },
    setPixels,
    async compileAsync(renderer, scene, camera) {
      // As the reflection draws (three's ReflectorNode.updateBefore): its camera and picture, no
      // extra outputs, and the glass itself left out.
      const view = reflection.reflector.getVirtualCamera(camera);
      view.layers.mask = camera.layers.mask;
      const target = pictureFor(camera);
      const target0 = renderer.getRenderTarget(), mrt0 = renderer.getMRT(), context0 = renderer.contextNode, shown = glass.visible;
      glass.visible = false;
      renderer.setMRT(null);
      renderer.setRenderTarget(target);
      renderer.contextNode = plain;
      try {
        await renderer.compileAsync(scene, view);
      } finally {
        renderer.setRenderTarget(target0);
        renderer.setMRT(mrt0);
        renderer.contextNode = context0;
        glass.visible = shown;
      }
    },
  };
}
