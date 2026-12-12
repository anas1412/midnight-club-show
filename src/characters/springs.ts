/** A value that chases a target with a damped spring, so it overshoots and settles. */
export class Spring {
  value = 0;
  private velocity = 0;
  constructor(private stiffness: number, private damping: number) {}

  update(target: number, dt: number): number {
    const step = Math.min(dt, 1 / 30);
    this.velocity += ((target - this.value) * this.stiffness - this.velocity * this.damping) * step;
    this.value += this.velocity * step;
    return this.value;
  }
}
