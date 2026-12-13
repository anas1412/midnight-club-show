import type { WebGLRenderer } from 'three';

/**
 * Measures how long the graphics card spends on each named piece of a frame, using
 * the browser's GPU timer queries. Results arrive a few frames late, so each figure
 * is a running average. Browsers that do not offer the timers report nothing.
 */
export class GpuTimer {
  private gl: WebGL2RenderingContext;
  private ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private waiting: { name: string; query: WebGLQuery }[] = [];
  private open: string | null = null;
  /** Average milliseconds per frame, by name, in the order first seen. */
  readonly ms = new Map<string, number>();
  /** Off unless someone is looking: each query costs a little. */
  active = false;

  constructor(renderer: WebGLRenderer) {
    this.gl = renderer.getContext() as WebGL2RenderingContext;
    this.ext = this.gl.getExtension('EXT_disjoint_timer_query_webgl2');
  }

  get available(): boolean {
    return this.ext !== null;
  }

  /** Runs `work` and charges its GPU time to `name`. Nested calls are charged to the outer one. */
  time<T>(name: string, work: () => T): T {
    if (!this.active || !this.ext || this.open) return work();
    const query = this.gl.createQuery();
    if (!query) return work();
    this.open = name;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, query);
    try {
      return work();
    } finally {
      this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
      this.open = null;
      this.waiting.push({ name, query });
    }
  }

  /** Collects finished measurements. Call once a frame. */
  collect(): void {
    if (!this.ext) return;
    // A disjoint event (the card changed clocks, or was busy elsewhere) spoils every result in flight.
    const spoiled = this.gl.getParameter(this.ext.GPU_DISJOINT_EXT) as boolean;
    this.waiting = this.waiting.filter(({ name, query }) => {
      if (!this.gl.getQueryParameter(query, this.gl.QUERY_RESULT_AVAILABLE)) return true;
      if (!spoiled) {
        const ms = (this.gl.getQueryParameter(query, this.gl.QUERY_RESULT) as number) / 1e6;
        const was = this.ms.get(name);
        this.ms.set(name, was === undefined ? ms : was + (ms - was) * 0.1);
      }
      this.gl.deleteQuery(query);
      return false;
    });
  }

  /** One line per piece and the total, for the test readout. */
  report(): string {
    if (!this.ext) return 'GPU timers not offered by this browser';
    let total = 0;
    const parts: string[] = [];
    for (const [name, ms] of this.ms) { total += ms; parts.push(`${name} ${ms.toFixed(1)}`); }
    return parts.length ? `GPU ${total.toFixed(1)} ms: ${parts.join(' · ')}` : 'GPU measuring…';
  }
}
