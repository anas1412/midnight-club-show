import type { WebGPURenderer } from 'three/webgpu';

/**
 * How long the graphics card spends drawing each frame, from the renderer's own timestamp
 * queries (WebGPURenderer, trackTimestamp). Results arrive a few frames late, so the figure is a
 * running average. Where the card or the backend offers no timestamps, nothing is reported.
 */
export class GpuTimer {
  private pending = false;
  private ms: number | null = null;
  /** Off unless someone is looking: reading the queries back costs a little. */
  active = false;

  constructor(private renderer: WebGPURenderer) {}

  get available(): boolean {
    return this.renderer.hasFeature('timestamp-query');
  }

  /** Asks for the frames drawn since the last call. Call once a frame; one read is in flight at a time. */
  collect(): void {
    if (!this.active || this.pending || !this.available) return;
    this.pending = true;
    this.renderer.resolveTimestampsAsync('render').then((ms) => {
      this.pending = false;
      if (typeof ms !== 'number' || !Number.isFinite(ms)) return;
      this.ms = this.ms === null ? ms : this.ms + (ms - this.ms) * 0.1;
    }, () => { this.pending = false; });
  }

  /** One line for the test readout. */
  report(): string {
    if (!this.available) return 'GPU timestamps not offered here';
    return this.ms === null ? 'GPU measuring…' : `GPU ${this.ms.toFixed(1)} ms`;
  }
}
