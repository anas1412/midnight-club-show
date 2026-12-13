import { CustomBlending, HalfFloatType, Mesh, OneFactor, PlaneGeometry, Scene as Stage, ShaderMaterial, ZeroFactor, Vector2, WebGLRenderTarget, type Camera, type Material, type Object3D, type Scene, type WebGLRenderer } from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { GpuTimer } from './gpu-timer';
import type { Quality } from './quality';

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, aspect: { value: 1 }, amount: { value: 1 }, fade: { value: 1 } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float time, aspect, amount, fade; varying vec2 vUv;
    float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    void main() {
      vec4 src = texture2D(tDiffuse, vUv);
      vec3 col = src.rgb;
      vec2 c = vUv - 0.5; float r2 = dot(c, c);
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      // Warm the highlights and cool the shadows a touch, like old print stock.
      col = mix(col, col * vec3(1.06, 1.0, 0.9), smoothstep(0.1, 0.9, l) * 0.6 * amount);
      col = mix(col, col * vec3(0.94, 0.98, 1.06), (1.0 - smoothstep(0.0, 0.25, l)) * 0.5 * amount);
      col *= 1.0 - smoothstep(0.18, 0.8, r2) * 0.42 * amount;
      float g = hash(floor(vUv * vec2(aspect, 1.0) * 720.0) + floor(time * 24.0));
      col += (g - 0.5) * 0.028 * amount * (0.4 + l);
      // Where the scene left a window (the television's screen) nothing is drawn, grain included.
      float solid = clamp(src.a, 0.0, 1.0);
      gl_FragColor = vec4(col * fade * solid, 1.0 - (1.0 - solid) * fade);
    }`,
};

/**
 * Ambient occlusion that skips anything flagged `userData.noAO`: light beams,
 * dust and name tags have no solid surface and must not darken what is behind them.
 */
class RoomAO extends GTAOPass {
  private skipped: Object3D[] = [];

  _overrideVisibility(): void {
    (GTAOPass.prototype as unknown as { _overrideVisibility(this: GTAOPass): void })._overrideVisibility.call(this);
    this.scene.traverse((o) => {
      if (o.userData.noAO && o.visible) { o.visible = false; this.skipped.push(o); }
    });
  }

  /** Occlusion is soft, so half resolution is enough and costs a quarter. */
  override setSize(width: number, height: number): void {
    super.setSize(Math.ceil(width / 2), Math.ceil(height / 2));
  }

  _restoreVisibility(): void {
    for (const o of this.skipped) o.visible = true;
    this.skipped.length = 0;
    (GTAOPass.prototype as unknown as { _restoreVisibility(this: GTAOPass): void })._restoreVisibility.call(this);
  }
}

/** Draws the scene into its own anti-aliased buffer, then hands the resolved picture to the effects. */
class SmoothScenePass extends Pass {
  private target: WebGLRenderTarget;
  private copy: FullScreenQuad;
  private material: ShaderMaterial;

  constructor(private scene: Scene, private camera: Camera, width: number, height: number, samples: number) {
    super();
    this.target = new WebGLRenderTarget(width, height, { type: HalfFloatType, samples });
    this.material = new ShaderMaterial({
      uniforms: { tDiffuse: { value: this.target.texture } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main() { gl_FragColor = texture2D(tDiffuse, vUv); }',
      depthTest: false, depthWrite: false,
    });
    this.copy = new FullScreenQuad(this.material);
  }

  override setSize(width: number, height: number): void {
    this.target.setSize(width, height);
  }

  override render(renderer: WebGLRenderer, writeBuffer: WebGLRenderTarget): void {
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.copy.render(renderer);
  }

  override dispose(): void {
    this.target.dispose();
    this.material.dispose();
    this.copy.dispose();
  }
}

/** The post-processing chain: scene, ambient occlusion, bloom, film grade, output. */
export class Post {
  readonly composer: EffectComposer;
  private bloom?: UnrealBloomPass;
  private ao?: RoomAO;
  private grade: ShaderPass;

  constructor(renderer: WebGLRenderer, scene: Scene, camera: Camera, quality: Quality, timer?: GpuTimer) {
    const size = renderer.getDrawingBufferSize(new Vector2());
    // Only the scene itself is anti-aliased. The effect buffers are plain, so each
    // effect is one full-screen draw instead of a 4x draw plus a resolve.
    const target = new WebGLRenderTarget(size.x, size.y, { type: HalfFloatType });
    this.composer = new EffectComposer(renderer, target);
    const labels: string[] = [];
    const add = (pass: Pass, label: string): void => { this.composer.addPass(pass); labels.push(label); };
    add(quality.msaa ? new SmoothScenePass(scene, camera, size.x, size.y, quality.msaa) : new RenderPass(scene, camera), 'scene');
    if (quality.ambientOcclusion) {
      // Occlusion draws its own half-size depth and normals. Reading the scene pass's full-size depth
      // instead was measured slower on a GTX 1650 (3.4 ms against 2.2 ms): rebuilding normals from depth costs more than the extra draw.
      const ao = new RoomAO(scene, camera, size.x, size.y);
      ao.updateGtaoMaterial({ radius: 0.42, distanceExponent: 1.6, thickness: 1.2, scale: 1.25, samples: 8 });
      ao.blendIntensity = 1.0;
      add(ao, 'occlusion');
      this.ao = ao;
    }
    if (quality.bloom) {
      this.bloom = new UnrealBloomPass(new Vector2(size.x, size.y), 0.32, 0.7, 1.0);
      // Glow is added to the colour only. Left as it comes, it would also fill in the window
      // the television's picture is seen through.
      const blend = this.bloom.blendMaterial;
      blend.blending = CustomBlending;
      blend.blendSrc = OneFactor; blend.blendDst = OneFactor;
      blend.blendSrcAlpha = ZeroFactor; blend.blendDstAlpha = OneFactor;
      add(this.bloom, 'bloom');
    }
    this.grade = new ShaderPass(GradeShader);
    add(this.grade, 'grade');
    add(new OutputPass(), 'output');
    // Each pass is timed on the graphics card under a short name, for the test readout.
    // The scene pass includes the lamps' shadow maps, which are drawn inside it.
    if (timer) {
      this.composer.passes.forEach((pass, i) => {
        const name = labels[i];
        const render = pass.render.bind(pass);
        pass.render = (...args: Parameters<Pass['render']>) => timer.time(name, () => render(...args));
      });
    }
  }

  setSize(width: number, height: number, pixelRatio: number): void {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
    this.grade.uniforms.aspect.value = width / height;
  }

  /** Frees every buffer and shader the chain holds. */
  dispose(): void {
    for (const pass of this.composer.passes) pass.dispose();
    this.composer.dispose();
  }

  /**
   * The chain's own full-screen materials, each on a quad, for building their shaders in the
   * background: they belong to no scene, so compiling the scene never reaches them. Each pass
   * draws its quad on its own, with no lights, so the stages have none. The last pass draws to
   * the screen and the rest into buffers, which want different shaders. `override` is what the
   * occlusion pass draws the whole scene in, for its normals.
   */
  stages(): { toBuffers: Stage; toScreen: Stage; override?: Material } {
    const seen = new Set<Material>();
    const find = (value: unknown, depth: number): void => {
      if (!value || typeof value !== 'object' || depth > 2) return;
      if ((value as Material).isMaterial) { if ((value as ShaderMaterial).isShaderMaterial) seen.add(value as Material); return; }
      if (Array.isArray(value)) { for (const v of value) find(v, depth + 1); return; }
      // Passes keep their materials as fields, and full-screen quads hold theirs on the quad.
      if (value instanceof FullScreenQuad) { find(value.material, depth + 1); return; }
    };
    const toBuffers = new Stage(), toScreen = new Stage();
    // Like the passes' own quads: positions and texture coordinates only, or the shaders differ.
    const plane = new PlaneGeometry(2, 2).deleteAttribute('normal');
    const passes = this.composer.passes;
    passes.forEach((pass, i) => {
      seen.clear();
      for (const value of Object.values(pass)) find(value, 0);
      for (const material of seen) {
        const quad = new Mesh(plane, material);
        quad.frustumCulled = false;
        (i === passes.length - 1 ? toScreen : toBuffers).add(quad);
      }
    });
    return { toBuffers, toScreen, override: this.ao?.normalMaterial };
  }

  /** Glow belongs to the room's lamps, not to a film being watched full-window. */
  setGlow(on: boolean): void {
    if (this.bloom) this.bloom.enabled = on;
  }

  /** `amount` scales grain, vignette and grade: 1 in the room, less while watching the film. */
  render(dt: number, time: number, amount: number, fade: number): void {
    this.grade.uniforms.time.value = time;
    this.grade.uniforms.amount.value = amount;
    this.grade.uniforms.fade.value = fade;
    this.composer.render(dt);
  }
}
