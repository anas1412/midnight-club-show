/** How a picture of `aspect` fits inside a frame of `frame` (both width over height) without cropping. */
export function contain(aspect: number, frame: number): { x: number; y: number } {
  return aspect >= frame ? { x: 1, y: frame / aspect } : { x: aspect / frame, y: 1 };
}

/**
 * Shows a tab, window or display the player picks on the big screen. The browser's own
 * picker chooses what is shared. This is the host's half only: sending the picture to
 * other guests belongs to the network layer.
 */
export class ScreenShare {
  readonly video = document.createElement('video');
  private stream: MediaStream | null = null;
  private probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
  private nextProbe = 0;
  /** Average colour of the picture, 0..1 per channel, for the light it throws into the room. */
  readonly tint = { r: 1, g: 1, b: 1 };
  /** True while the picture is this browser's own capture, false for one received from the room. */
  own = false;
  /** Loudness of a screen received from the room; one's own capture is always silent here. */
  setSound(volume: number, muted: boolean): void {
    this.loud = muted ? 0 : volume;
    this.video.volume = this.loud;
  }

  private loud = 1;
  /** Called when sharing starts or stops, however it was stopped. */
  onChange: (active: boolean) => void = () => {};

  constructor() {
    this.video.playsInline = true;
    this.probe.canvas.width = this.probe.canvas.height = 8;
  }

  static get supported(): boolean {
    return typeof navigator.mediaDevices?.getDisplayMedia === 'function';
  }

  get active(): boolean {
    return this.stream !== null;
  }

  /** Width over height of the shared picture, or 0 until its first frame arrives. */
  get aspect(): number {
    return this.video.videoHeight ? this.video.videoWidth / this.video.videoHeight : 0;
  }

  /**
   * Must be called from a key or click handler. Resolves 'shared'; 'cancelled' if the player closed
   * the picker; or why the browser would not share, in its own words, to be told to the player.
   */
  async start(): Promise<'shared' | 'cancelled' | { failed: string }> {
    // Already showing our own capture. Someone else's picture does not stop us: ours takes its place.
    if (this.stream && this.own) return 'shared';
    if (!ScreenShare.supported) return { failed: 'this browser cannot share a screen' };
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true });
    } catch (e) {
      const err = e as DOMException;
      console.warn('Screen share refused:', err.name, err.message);
      // Closing the picker is "denied by user"; the browser or the system refusing says otherwise.
      if (err.name === 'NotAllowedError' && /by user/i.test(err.message)) return 'cancelled';
      return { failed: `${err.name}: ${err.message}` };
    }
    this.show(stream, true);
    return 'shared';
  }

  /** Shows a screen someone else in the room is sharing, with its sound. */
  watch(stream: MediaStream): void {
    if (this.stream) this.stop();
    this.show(stream, false);
  }

  get source(): MediaStream | null {
    return this.stream;
  }

  private show(stream: MediaStream, own: boolean): void {
    this.stream = stream; this.own = own;
    // The sharer already hears the tab itself; everyone else needs the sound.
    this.video.muted = own;
    this.video.volume = this.loud;
    // The browser's own "Stop sharing" button ends the track without telling anyone else.
    stream.getVideoTracks()[0]?.addEventListener('ended', () => { if (this.stream === stream) this.stop(); });
    this.video.srcObject = stream;
    void this.video.play().catch(() => {});
    this.onChange(true);
  }

  /** Browsers refuse sound until the page is clicked; call this from a click. */
  resume(): void {
    if (this.stream && this.video.paused) void this.video.play().catch(() => {});
  }

  stop(): void {
    if (!this.stream) return;
    // Only our own capture is ours to end; a received screen is just let go.
    if (this.own) for (const track of this.stream.getTracks()) track.stop();
    this.stream = null;
    // Whoever's it was, nothing is being shown now. Left set, this made the share key think a
    // share was still running and do nothing.
    this.own = false;
    this.video.srcObject = null;
    this.onChange(false);
  }

  /** Refreshes `tint` a few times a second. */
  update(time: number): void {
    if (!this.stream || time < this.nextProbe || this.video.readyState < 2) return;
    this.nextProbe = time + 0.2;
    this.probe.drawImage(this.video, 0, 0, 8, 8);
    const px = this.probe.getImageData(0, 0, 8, 8).data;
    let r = 0, g = 0, b = 0;
    for (let i = 0; i < px.length; i += 4) { r += px[i]; g += px[i + 1]; b += px[i + 2]; }
    const n = (px.length / 4) * 255;
    this.tint.r = r / n; this.tint.g = g / n; this.tint.b = b / n;
  }
}
