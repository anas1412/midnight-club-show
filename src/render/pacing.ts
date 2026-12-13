/**
 * Keeps the picture at sixty frames a second by drawing fewer pixels when the
 * graphics card cannot keep up, and more again when it can. It checks its own
 * work: if drawing fewer pixels did not make frames arrive sooner, the hold-up
 * is something else (a slow processor, another program using the card, a
 * browser that limits the frame rate), and the sharp picture is put back.
 */
export class Pacer {
  /** The share of the full resolution to draw at, from `floor` to 1. */
  scale = 1;
  private late = 0;
  private early = 0;
  /** Seconds of good frames to see before trying a sharper picture; grows each time that fails. */
  private patience = 8;
  private clock = 0;
  /** Running average of the frame length. */
  private pace = 1 / 60;
  private raisedAt = -1;
  /** A cut in resolution still on trial: what the pace was before it, and the scale to go back to. */
  private trial: { before: number; back: number; until: number } | null = null;
  /** No more cuts before this time: the last one did not help. */
  private restUntil = 0;

  constructor(readonly floor = 0.55) {}

  /** Takes the real length of one frame in seconds. True when `scale` changed and the picture must be resized. */
  step(dt: number): boolean {
    // A stall (a hidden tab, a file loading) says nothing about the graphics card.
    if (dt <= 0 || dt >= 0.05) return false;
    this.clock += dt;
    this.pace += (dt - this.pace) * 0.04;
    if (this.trial && this.clock >= this.trial.until) {
      const helped = this.pace < this.trial.before * 0.94, back = this.trial.back;
      this.trial = null;
      if (!helped) {
        this.scale = back;
        this.restUntil = this.clock + 45;
        this.late = this.early = 0;
        return true;
      }
    }
    // Late is a frame that missed sixty a second by more than jitter.
    if (dt > 0.0195) { this.late += dt; this.early = 0; } else { this.late = Math.max(0, this.late - dt * 0.5); this.early += dt; }
    if (this.late > 0.6 && this.scale > this.floor && !this.trial && this.clock >= this.restUntil) {
      // Falling behind straight after sharpening means that step was too much: wait longer next time.
      if (this.raisedAt >= 0 && this.clock - this.raisedAt < 6) this.patience = Math.min(120, this.patience * 2);
      this.trial = { before: this.pace, back: this.scale, until: this.clock + 2.5 };
      this.scale = Math.max(this.floor, this.scale * 0.87);
      this.late = this.early = 0;
      this.raisedAt = -1;
      return true;
    }
    if (this.early > this.patience && this.scale < 1 && !this.trial) {
      this.scale = Math.min(1, this.scale * 1.07);
      this.late = this.early = 0;
      this.raisedAt = this.clock;
      return true;
    }
    return false;
  }
}
