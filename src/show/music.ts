/** A note name such as `C4` or `F#3` as a frequency in hertz. */
export function pitch(note: string): number {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(note);
  if (!m) throw new Error(`Not a note: ${note}`);
  const step = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1] as 'C'] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  return 440 * 2 ** ((step - 9 + (Number(m[3]) - 4) * 12) / 12);
}

/** A slow parlour waltz, eight bars round: bass note, then the chord, per bar. */
const BARS: [string, string[]][] = [
  ['C3', ['E4', 'G4', 'A4']], ['A2', ['E4', 'G4', 'C#5']], ['D3', ['F4', 'A4', 'C5']], ['G2', ['F4', 'B4', 'D5']],
  ['C3', ['E4', 'G4', 'C5']], ['E3', ['E4', 'G#4', 'D5']], ['F3', ['F4', 'A4', 'C5']], ['G2', ['D4', 'F4', 'B4']],
];
/** Seconds per beat; three beats to the bar. */
const BEAT = 0.52;

/** Which bar and beat the waltz is on at wall-clock time `ms`. Every browser in a room agrees, so the room hears one tune. */
export function position(ms: number): { bar: number; beat: number; into: number } {
  const beats = ms / 1000 / BEAT, whole = Math.floor(beats);
  return { bar: Math.floor(whole / 3) % BARS.length, beat: whole % 3, into: beats - whole };
}

/**
 * The television's programme when nothing is on the big screen: a waltz, made
 * from oscillators and squeezed through a small-speaker filter. It comes from
 * where the set stands, so it is louder beside it and leans to that ear.
 */
export class TvMusic {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private level = 0;
  private nextBeat = 0;

  constructor(private at: { x: number; y: number; z: number }) {}

  /** Browsers allow sound only after a click or key; call this from one. */
  start(): void {
    if (this.ctx) { void this.ctx.resume(); return; }
    const ctx = this.ctx = new AudioContext();
    // A small paper cone: no bass to speak of, no sparkle either.
    const high = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 220 });
    const low = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 2600, Q: 0.7 });
    const panner = new PannerNode(ctx, { panningModel: 'HRTF', distanceModel: 'inverse', refDistance: 1.6, rolloffFactor: 0.9, positionX: this.at.x, positionY: this.at.y, positionZ: this.at.z });
    this.out = new GainNode(ctx, { gain: 0 });
    high.connect(low).connect(this.out).connect(panner).connect(ctx.destination);
    this.voice = high;
    this.nextBeat = Math.ceil(Date.now() / 1000 / BEAT);
    setInterval(() => this.schedule(), 120);
  }

  private voice: AudioNode | null = null;

  /** How loud the set plays, 0..1. It glides there. */
  setLevel(level: number): void {
    this.level = level;
    if (this.ctx && this.out) this.out.gain.setTargetAtTime(level * 0.5, this.ctx.currentTime, 0.6);
  }

  /** Where the listener's ears are: the camera's position and the way it faces. */
  listen(x: number, y: number, z: number, fx: number, fy: number, fz: number): void {
    const l = this.ctx?.listener;
    if (!l) return;
    if (l.positionX) {
      l.positionX.value = x; l.positionY.value = y; l.positionZ.value = z;
      l.forwardX.value = fx; l.forwardY.value = fy; l.forwardZ.value = fz;
    } else { l.setPosition(x, y, z); l.setOrientation(fx, fy, fz, 0, 1, 0); }
  }

  /** Queues the beats that fall in the next half second. */
  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || this.level < 0.005) { this.nextBeat = Math.ceil(Date.now() / 1000 / BEAT); return; }
    const wallNow = Date.now() / 1000;
    while (this.nextBeat * BEAT < wallNow + 0.5) {
      const n = this.nextBeat++, when = ctx.currentTime + Math.max(0, n * BEAT - wallNow);
      const bar = Math.floor(n / 3) % BARS.length, beat = n % 3;
      const [bass, chord] = BARS[bar];
      if (beat === 0) this.note(pitch(bass), when, BEAT * 1.6, 0.5, 'triangle');
      else for (const c of chord) this.note(pitch(c), when, BEAT * 0.55, 0.13, 'sine');
      // The tune: one chord tone a beat, climbing and falling so it never quite repeats.
      const tone = chord[(bar * 2 + beat * (bar % 2 ? 2 : 1)) % chord.length];
      this.note(pitch(tone) * 2, when, BEAT * 0.9, 0.16, 'triangle');
    }
  }

  private note(hz: number, when: number, length: number, loud: number, type: OscillatorType): void {
    const ctx = this.ctx!;
    const osc = new OscillatorNode(ctx, { type, frequency: hz });
    const gain = new GainNode(ctx, { gain: 0 });
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(loud, when + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0008, when + length);
    osc.connect(gain).connect(this.voice!);
    osc.start(when);
    osc.stop(when + length + 0.05);
  }
}
