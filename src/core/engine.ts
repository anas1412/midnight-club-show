/** Runs the game loop. The step is the real frame time, capped so a stall cannot fling things across the room. */
export class Engine {
  time = 0;
  /** Smoothed frame time in milliseconds. */
  frameMs = 16.7;
  private last = 0;
  private running = false;

  constructor(private frame: (dt: number, time: number) => void) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const tick = (now: number): void => {
      if (!this.running) return;
      const raw = (now - this.last) / 1000;
      this.last = now;
      this.frameMs += (raw * 1000 - this.frameMs) * 0.05;
      const dt = Math.min(raw, 1 / 20);
      this.time += dt;
      this.frame(dt, this.time);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  stop(): void {
    this.running = false;
  }
}
