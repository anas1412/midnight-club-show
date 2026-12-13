import { Vector3, Vector4, type Camera } from 'three';

/** How long the stream's clock may stand still before the set does something about it. */
const STALL = 8000;

/** How loud the set sounds from `distance` metres away, 0..1: full beside it, fading across the room. */
export function loudnessAt(distance: number): number {
  return Math.min(1, 2.2 / (1 + Math.max(0, distance)));
}

/**
 * The CSS transform that lays a `w` by `h` box over four points on screen, given
 * as x,y pairs for its top-left, top-right, bottom-right and bottom-left corners.
 * Returns the sixteen numbers of a `matrix3d`.
 */
export function quadTransform(w: number, h: number, p: number[]): number[] {
  const basis = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number, x4: number, y4: number): number[] => {
    const m = [x1, x2, x3, y1, y2, y3, 1, 1, 1];
    const v = mulVec(adjugate(m), [x4, y4, 1]);
    return mul(m, [v[0], 0, 0, 0, v[1], 0, 0, 0, v[2]]);
  };
  const t = mul(basis(p[0], p[1], p[2], p[3], p[6], p[7], p[4], p[5]), adjugate(basis(0, 0, w, 0, 0, h, w, h)));
  for (let i = 0; i < 9; i++) t[i] /= t[8];
  return [t[0], t[3], 0, t[6], t[1], t[4], 0, t[7], 0, 0, 1, 0, t[2], t[5], 0, t[8]];
}

const adjugate = (m: number[]): number[] => [
  m[4] * m[8] - m[5] * m[7], m[2] * m[7] - m[1] * m[8], m[1] * m[5] - m[2] * m[4],
  m[5] * m[6] - m[3] * m[8], m[0] * m[8] - m[2] * m[6], m[2] * m[3] - m[0] * m[5],
  m[3] * m[7] - m[4] * m[6], m[1] * m[6] - m[0] * m[7], m[0] * m[4] - m[1] * m[3],
];
const mul = (a: number[], b: number[]): number[] => {
  const c = new Array<number>(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    let s = 0;
    for (let k = 0; k < 3; k++) s += a[3 * i + k] * b[3 * k + j];
    c[3 * i + j] = s;
  }
  return c;
};
const mulVec = (m: number[], v: number[]): number[] => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];

// The tube is 4:3 and the stream is 16:9: the player is made as tall as the tube and wider,
// and its sides fall outside the window instead of the picture being boxed in with black bars.
const W = 640, H = 480, WIDE = Math.round(H * 16 / 9), SIDE = (WIDE - W) / 2;
const clip = new Vector4();

/**
 * The television's picture: YouTube's own player, sitting behind the game's
 * canvas and seen through a window cut in the set's screen. A web page cannot
 * read a YouTube picture, so it cannot be painted on the set; it can only be
 * placed where the set is. Guests and furniture in front of the set still hide it.
 */
export class Tube {
  private layer: HTMLElement;
  private frame: HTMLIFrameElement | null = null;
  private volume = -1;
  private wanted = false;
  /** What the player last said it was doing: 1 is playing. */
  private playerState = -1;
  /** Seconds into the stream, as the player last reported. */
  time = -1;
  private lastTime = -1;
  private movedAt = 0;
  private nudged = false;
  /** Whether the player has said anything since it was loaded. */
  private heard = false;
  /** Reloads since the last time the stream played on its own; resets once it moves. */
  private reloads = 0;
  /** Recent player events, newest last: for finding out why the set goes quiet. */
  readonly log: { at: number; what: string; value: unknown }[] = [];

  private note(what: string, value: unknown): void {
    this.log.push({ at: Math.round(performance.now() / 1000), what, value });
    if (this.log.length > 60) this.log.shift();
  }

  /** Called when the current channel cannot be played and waiting will not help. */
  onDead: (id: string) => void = () => {};

  constructor(parent: HTMLElement, before: Element | null, private channel: string) {
    this.layer = document.createElement('div');
    this.layer.className = 'tube';
    parent.insertBefore(this.layer, before);
    addEventListener('message', (e) => {
      if (!this.frame || e.source !== this.frame.contentWindow || typeof e.data !== 'string') return;
      this.heard = true;
      try {
        const data = JSON.parse(e.data) as { event?: string; info?: unknown };
        const info = data.info as { playerState?: unknown; currentTime?: unknown } | number | null | undefined;
        // The player cannot show this stream at all (removed, private, not allowed here) or it has
        // ended, which for a live stream means it went off the air. Either way it will not come back by waiting.
        if (data.event === 'onError') { this.note('error', info); this.dead(); }
        if (info && typeof info === 'object') {
          if (typeof info.playerState === 'number' && info.playerState !== this.playerState) {
            this.playerState = info.playerState;
            this.note('state', info.playerState);
            if (info.playerState === 0) this.dead();
          }
          if (typeof info.currentTime === 'number') { if (info.currentTime !== this.time) this.reloads = 0; this.time = info.currentTime; }
        }
      } catch { /* not ours */ }
    });
    // Commands sent before the player is ready are lost, so the volume is said again now and then.
    setInterval(() => this.check(), 1500);
  }

  /**
   * Keeps the set playing. The channel is a live stream, and a live stream can stall,
   * end and restart, or fail, and the player does not recover from any of those alone.
   * Progress is judged by the stream's clock moving, not by what the player says it is
   * doing: a stalled stream can go on saying it is buffering for ever.
   */
  private check(): void {
    if (!this.frame || !this.wanted) return;
    // The player only reports back to a page that has asked it to, and a request sent before it
    // is ready is lost. YouTube's own embed script asks again until the first answer; so does this.
    if (!this.heard) this.listen();
    this.send('setVolume', [Math.max(0, this.volume)]);
    if (this.playerState !== 1 && this.playerState !== 3) this.send('playVideo');
    const now = performance.now();
    if (this.time !== this.lastTime) { this.lastTime = this.time; this.movedAt = now; this.nudged = false; return; }
    if (now - this.movedAt < STALL) return;
    if (!this.nudged) {
      // First try asking it to play again.
      this.nudged = true; this.movedAt = now;
      this.note('stalled', this.playerState);
      this.send('playVideo');
      return;
    }
    // Still stuck: load the player afresh, which joins the stream where it is live now.
    // Each reload that does not help waits longer before the next, so a stream that is down for good is not hammered.
    this.reloads++;
    this.note('reload', this.reloads);
    this.nudged = false;
    this.movedAt = now + Math.min(120_000, STALL * 2 ** Math.min(this.reloads, 5));
    this.playerState = -1;
    this.heard = false;
    this.frame.src = this.source();
  }

  private source(): string {
    return `https://www.youtube-nocookie.com/embed/${this.channel}?autoplay=1&controls=0&disablekb=1&enablejsapi=1&fs=0&iv_load_policy=3&playsinline=1&rel=0&origin=${encodeURIComponent(location.origin)}`;
  }

  private dead(): void {
    if (this.wanted) this.onDead(this.channel);
  }

  /** Tunes the set to another stream. */
  tune(id: string): void {
    if (id === this.channel) return;
    this.channel = id;
    this.note('tune', id);
    if (!this.frame) return;
    this.playerState = -1; this.time = -1; this.lastTime = -1;
    this.heard = false; this.nudged = false; this.reloads = 0;
    this.movedAt = performance.now();
    this.frame.src = this.source();
  }

  get playing(): boolean {
    return this.playerState === 1;
  }

  /** Switches the set on or off. The first time on must follow a click or key press, or the browser keeps it silent. */
  setOn(on: boolean): void {
    if (on === this.wanted) return;
    this.wanted = on;
    if (on && !this.frame) {
      const f = this.frame = document.createElement('iframe');
      f.width = String(WIDE); f.height = String(H);
      f.allow = 'autoplay; encrypted-media';
      f.referrerPolicy = 'strict-origin-when-cross-origin';
      f.title = 'Television';
      f.tabIndex = -1;
      f.src = this.source();
      f.addEventListener('load', () => this.listen());
      this.layer.appendChild(f);
    } else this.send(on ? 'playVideo' : 'pauseVideo');
    this.layer.classList.toggle('on', on);
    // Switching on starts the stall clock afresh; a set that was off was not stalled.
    if (on) { this.movedAt = performance.now(); this.nudged = false; }
  }

  /** 0..1. */
  setVolume(volume: number): void {
    const v = Math.round(Math.min(1, Math.max(0, volume)) * 100);
    if (v === this.volume) return;
    this.volume = v;
    this.send('setVolume', [v]);
  }

  /** Lays the player over the set's screen as the camera sees it. `corners`: top-left, top-right, bottom-right, bottom-left, in the world. */
  place(corners: readonly Vector3[], camera: Camera, width: number, height: number): void {
    if (!this.frame) return;
    const p: number[] = [];
    for (const c of corners) {
      clip.set(c.x, c.y, c.z, 1).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
      // A corner behind the camera has no place on screen; the set is out of view anyway.
      if (clip.w < 0.05) { this.frame.style.visibility = 'hidden'; return; }
      p.push((clip.x / clip.w * 0.5 + 0.5) * width, (0.5 - clip.y / clip.w * 0.5) * height);
    }
    this.frame.style.visibility = 'visible';
    this.frame.style.transform = `matrix3d(${quadTransform(W, H, p).map((n) => n.toFixed(6)).join(',')}) translateX(${-SIDE}px)`;
  }

  private listen(): void {
    this.frame?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*');
  }

  private send(func: string, args: unknown[] = []): void {
    this.frame?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
  }
}
