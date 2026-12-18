import { ACESFilmicToneMapping, PCFShadowMap, PMREMGenerator, Scene, SRGBColorSpace, WebGPURenderer } from 'three/webgpu';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Quality } from './quality';

/**
 * three's node renderer, drawing with WebGL 2: older and proven on more browsers and drivers than
 * WebGPU, which every player's machine is not yet. The same scene and node materials draw with
 * WebGPU when `webgpu` is set (the page's `?gpu=1`), to compare the two on one machine. It must be
 * started (`await renderer.init()`) before it draws or compiles anything.
 */
export function createRenderer(canvas: HTMLCanvasElement, quality: Quality, webgpu = false): WebGPURenderer {
  const renderer = new WebGPURenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance', trackTimestamp: true, forceWebGL: !webgpu });
  // The canvas can be seen through in one place only: the television's screen, where its picture sits behind.
  renderer.setClearColor(0x000000, 1);
  renderer.setPixelRatio(quality.pixelRatio);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.3;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  return renderer;
}

/** Soft all-round light and reflections, so metal and glass have something to reflect. */
export function applyEnvironment(renderer: WebGPURenderer, scene: Scene): void {
  const pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.3;
  pmrem.dispose();
}

/** Which backend draws (WebGL 2, or WebGPU with `?gpu=1`), and the card when it will say. */
export function gpuName(renderer: WebGPURenderer): string {
  // The backend keeps the device, not the adapter; the device says which adapter it came from (GPUDevice.adapterInfo).
  const backend = renderer.backend as { isWebGPUBackend?: boolean; device?: { adapterInfo?: { vendor?: string; architecture?: string; description?: string } } };
  if (backend.isWebGPUBackend) {
    const info = backend.device?.adapterInfo;
    return `WebGPU ${[info?.vendor, info?.architecture, info?.description].filter(Boolean).join(' ') || ''}`.trim();
  }
  return 'WebGL 2';
}
