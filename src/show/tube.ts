import { Vector3, Vector4, type Camera } from 'three';

/** The live stream the television is tuned to. */
export const CHANNEL = 'iXWGnKMCnUc';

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

  constructor(parent: HTMLElement, before: Element | null) {
    this.layer = document.createElement('div');
    this.layer.className = 'tube';
    parent.insertBefore(this.layer, before);
    addEventListener('message', (e) => {
      if (!this.frame || e.source !== this.frame.contentWindow || typeof e.data !== 'string') return;
      try {
        const data = JSON.parse(e.data) as { info?: { playerState?: unknown } };
        if (typeof data.info?.playerState === 'number') this.playerState = data.info.playerState;
      } catch { /* not ours */ }
    });
    // Commands sent before the player is ready are lost, so the volume is said again now and then.
    setInterval(() => { if (this.frame && this.wanted) { this.send('setVolume', [Math.max(0, this.volume)]); if (this.playerState !== 1 && this.playerState !== 3) this.send('playVideo'); } }, 1500);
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
      f.src = `https://www.youtube-nocookie.com/embed/${CHANNEL}?autoplay=1&controls=0&disablekb=1&enablejsapi=1&fs=0&iv_load_policy=3&playsinline=1&rel=0&origin=${encodeURIComponent(location.origin)}`;
      f.addEventListener('load', () => f.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*'));
      this.layer.appendChild(f);
    } else this.send(on ? 'playVideo' : 'pauseVideo');
    this.layer.classList.toggle('on', on);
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

  private send(func: string, args: unknown[] = []): void {
    this.frame?.contentWindow?.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
  }
}
