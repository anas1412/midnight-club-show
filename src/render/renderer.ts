import { ACESFilmicToneMapping, PCFShadowMap, PMREMGenerator, Scene, SRGBColorSpace, WebGPURenderer } from 'three/webgpu';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { Quality } from './quality';

/**
 * three's WebGPU renderer. Where the browser has no WebGPU it draws with WebGL 2 instead, the same
 * scene and the same node materials, so every player gets a picture. It must be started
 * (`await renderer.init()`) before it draws or compiles anything. `webgl` asks for WebGL 2 even
 * where WebGPU is there (the page's `?gl=1`), to compare the two on one machine.
 */
export function createRenderer(canvas: HTMLCanvasElement, quality: Quality, webgl = false): WebGPURenderer {
  const renderer = new WebGPURenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance', trackTimestamp: true, forceWebGL: webgl });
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

/** Which backend draws (WebGPU, or WebGL 2 where the browser has none), and the card when it will say. */
export function gpuName(renderer: WebGPURenderer): string {
  // The backend keeps the device, not the adapter; the device says which adapter it came from (GPUDevice.adapterInfo).
  const backend = renderer.backend as { isWebGPUBackend?: boolean; device?: { adapterInfo?: { vendor?: string; architecture?: string; description?: string } } };
  if (backend.isWebGPUBackend) {
    const info = backend.device?.adapterInfo;
    return `WebGPU ${[info?.vendor, info?.architecture, info?.description].filter(Boolean).join(' ') || ''}`.trim();
  }
  return 'WebGL 2';
}
