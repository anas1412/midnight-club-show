/** One person's playback setting, kept per guest name. */
export interface VoiceSetting { volume: number; muted: boolean }

/** How loud a block of samples is, 0..1, with quiet room noise read as silence. */
export function loudness(samples: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  const rms = Math.sqrt(sum / Math.max(1, samples.length));
  return Math.min(1, Math.max(0, (rms - 0.012) * 9));
}

interface Heard { audio: HTMLAudioElement; meter: AnalyserNode; source: MediaStreamAudioSourceNode }

/**
 * Voice chat: this browser's microphone, and everyone else's voice played
 * through its own audio element so each can be turned down or muted alone.
 * Until the microphone is allowed, a silent track stands in for it, so the
 * links to other guests exist from the start and you can listen without speaking.
 */
export class Voice {
  /** What this browser sends to the others. Its one track is the microphone, or silence. */
  readonly out = new MediaStream();
  micOn = false;
  /** Called when the track being sent changes, so links already open can switch to it. */
  onTrack: (track: MediaStreamTrack) => void = () => {};
  private ctx: AudioContext | null = null;
  private mic: MediaStreamTrack | null = null;
  private micMeter: AnalyserNode | null = null;
  private heard = new Map<number, Heard>();
  private buffer = new Float32Array(256);

  /** Must be called from a click or key press: browsers allow sound only then. */
  arm(): void {
    if (this.ctx) { void this.ctx.resume(); return; }
    this.ctx = new AudioContext();
    this.out.addTrack(this.ctx.createMediaStreamDestination().stream.getAudioTracks()[0]);
  }

  get armed(): boolean {
    return this.ctx !== null;
  }

  /** Turns the microphone on or off. The first time on, the browser asks for permission. Resolves to whether it is on. */
  async toggleMic(): Promise<boolean> {
    if (!this.ctx) return false;
    if (!this.mic) {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      } catch {
        return false;
      }
      this.mic = stream.getAudioTracks()[0];
      for (const t of this.out.getTracks()) this.out.removeTrack(t);
      this.out.addTrack(this.mic);
      this.micMeter = new AnalyserNode(this.ctx, { fftSize: 256 });
      this.ctx.createMediaStreamSource(stream).connect(this.micMeter);
      this.onTrack(this.mic);
      this.micOn = true;
      return true;
    }
    this.micOn = !this.micOn;
    this.mic.enabled = this.micOn;
    return this.micOn;
  }

  /** Starts playing guest `i`'s voice. */
  attach(i: number, stream: MediaStream, setting: VoiceSetting): void {
    this.detach(i);
    if (!this.ctx) return;
    const audio = new Audio();
    audio.srcObject = stream;
    audio.autoplay = true;
    void audio.play().catch(() => {});
    const source = this.ctx.createMediaStreamSource(stream);
    const meter = new AnalyserNode(this.ctx, { fftSize: 256 });
    source.connect(meter);
    this.heard.set(i, { audio, meter, source });
    this.set(i, setting);
  }

  detach(i: number): void {
    const h = this.heard.get(i);
    if (!h) return;
    h.audio.pause(); h.audio.srcObject = null;
    h.source.disconnect();
    this.heard.delete(i);
  }

  /** Guest `from` plays `to` now: the same voice under a new number. */
  move(from: number, to: number): void {
    const h = this.heard.get(from);
    if (!h) return;
    this.heard.delete(from); this.heard.set(to, h);
  }

  detachAll(): void {
    for (const i of [...this.heard.keys()]) this.detach(i);
  }

  /** How loud guest `i` is played here, and whether they are muted here. Nobody else is affected. */
  set(i: number, setting: VoiceSetting): void {
    const h = this.heard.get(i);
    if (!h) return;
    h.audio.volume = Math.min(1, Math.max(0, setting.volume));
    h.audio.muted = setting.muted;
  }

  /** Browsers may hold sound back until a click; call this from one. */
  resume(): void {
    void this.ctx?.resume();
    for (const h of this.heard.values()) if (h.audio.paused) void h.audio.play().catch(() => {});
  }

  /** How loudly guest `i` is speaking right now, 0..1. */
  level(i: number): number {
    const h = this.heard.get(i);
    return h ? this.read(h.meter) : 0;
  }

  /** How loudly this browser's own microphone hears its player, 0..1. */
  myLevel(): number {
    return this.micOn && this.micMeter ? this.read(this.micMeter) : 0;
  }

  private read(meter: AnalyserNode): number {
    meter.getFloatTimeDomainData(this.buffer);
    return loudness(this.buffer);
  }
}
